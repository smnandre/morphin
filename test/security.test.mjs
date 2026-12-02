import assert from 'node:assert/strict';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {morph} from '../src/morphin.mjs';

const windows=[];
function documentWith(html='<main></main>'){
    const window=new JSDOM(html).window;
    windows.push(window);
    return window.document;
}
afterEach(()=>{for(const window of windows.splice(0))window.close();});

it('rejects a multi-root replacement before changing the current root',()=>{
    for(const input of ['<i></i><b></b>',''])for(const kind of ['string','fragment']){
        const document=documentWith('<main>Old</main>'),root=document.querySelector('main');
        const template=document.createElement('template');template.innerHTML=input;
        assert.throws(()=>morph(root,kind==='string'?input:template.content),TypeError);
        assert.equal(document.body.firstChild,root);
        assert.equal(document.body.childNodes.length,1);
        assert.equal(root.textContent,'Old');
    }
    const document=documentWith('<main>Old</main>'),root=document.querySelector('main');
    assert.throws(()=>morph(root,'<i></i><b></b>'),/one root/);
});

it('replaceContent removes every old child and inserts the incoming content',()=>{
    const document=documentWith('<main><i>Keep</i><b>Remove</b></main>'),root=document.querySelector('main');
    const [first,second]=root.children;
    morph(root,'<strong>New</strong>',{contentOnly:true,replaceContent:n=>n===root});
    assert.equal(first.parentNode,null);
    assert.equal(second.parentNode,null);
    assert.equal(root.innerHTML,'<strong>New</strong>');
});

it('an islands selector keeps islands under a private region out of reach',()=>{
    const document=documentWith('<main data-morphin="false"><section data-private><b id="secret" data-morphin="true">Secret</b></section><b id="public" data-morphin="true">Old</b></main>');
    const root=document.querySelector('main'),secret=root.querySelector('#secret');
    morph(root,'<main data-morphin="false"><section data-private><b id="secret" data-morphin="true">Changed</b></section><b id="public" data-morphin="true">New</b></main>',{
        islands:'[data-morphin="true"]:not([data-private] *)',
    });
    assert.equal(root.querySelector('#secret'),secret);
    assert.equal(secret.textContent,'Secret');
    assert.equal(root.querySelector('#public').textContent,'New');
});

const regions=[
    {label:'skip',options:owner=>({skip:node=>node===owner}),veto:false},
    {label:'skipContent',options:owner=>({skipContent:node=>node===owner}),veto:false},
    {label:'skipContent with a beforeUpdate veto',options:owner=>({skipContent:node=>node===owner}),veto:true},
];
for(const {label,options,veto}of regions)for(const destinationFirst of [false,true]){
    it(`${label} keeps keyed descendants with destination first=${destinationFirst}`,()=>{
        const source='<section id="source"><input id="field" value="client"></section>',destination='<aside id="destination"></aside>';
        const document=documentWith('<main>'+(destinationFirst?destination+source:source+destination)+'</main>');
        const root=document.querySelector('main'),owner=root.querySelector('section'),field=root.querySelector('input');
        const nextSource='<section id="source"></section>',nextDestination='<aside id="destination"><input id="field" value="server"></aside>';
        const calls=new Map();
        morph(root,'<main>'+(destinationFirst?nextDestination+nextSource:nextSource+nextDestination)+'</main>',{
            ...options(owner),
            beforeUpdate(node){calls.set(node,(calls.get(node)??0)+1);if(veto)return node!==owner;},
        });
        assert.equal(owner.querySelector('input'),field);
        assert.equal(field.value,'client');
        assert.notEqual(root.querySelector('aside input'),field);
        assert.equal(root.querySelector('aside input').value,'server');
        assert.ok([...calls.values()].every(count=>count===1));
    });
}

it('keeps later unkeyed siblings when an incompatible sibling is inserted',()=>{
    const document=documentWith('<main><input value="old"><button>Keep</button></main>'),root=document.querySelector('main');
    const [input,button]=root.children;
    morph(root,'<strong>Inserted</strong><input value="new"><button>Keep</button>',{contentOnly:true});
    assert.equal(root.children[1],input);
    assert.equal(root.children[2],button);
    assert.equal(input.value,'new');
});

it('uses fragments as select and template children carriers',()=>{
    const document=documentWith('<select><option>Old</option></select><template><b>Old</b></template>');
    const select=document.querySelector('select'),template=document.querySelector('template');
    assert.equal(morph(select,'<option>A</option><option selected>B</option>',{contentOnly:true}),select);
    assert.equal(select.childNodes.length,2);
    assert.equal(select.selectedIndex,1);
    assert.equal(morph(template,'<strong>New</strong>',{contentOnly:true}),template);
    const nodes=[...template.content.childNodes];
    assert.equal(nodes.length,1);
    assert.equal(nodes[0].localName,'strong');
    assert.equal(nodes[0].textContent,'New');
    assert.equal(template.childNodes.length,0);
});

it('gives beforeUpdate templates rather than their content fragments',()=>{
    const document=documentWith('<main><template><b>Old</b></template></main>'),root=document.querySelector('main'),template=root.querySelector('template');
    const seen=[];
    morph(root,'<main><template><b>New</b></template></main>',{beforeUpdate:node=>{seen.push(node);}});
    assert.ok(seen.includes(template));
    assert.ok(seen.every(node=>node.nodeType!==11));
    assert.equal(template.innerHTML,'<b>New</b>');
});
