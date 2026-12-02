import assert from 'node:assert/strict';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {morph} from '../src/morphin.mjs';

const windows=[];
const documentWith=markup=>{
    const window=new JSDOM(markup).window;
    windows.push(window);
    return window.document;
};
afterEach(()=>{for(const window of windows.splice(0))window.close();});

it('does not borrow island matches from outside a skipped container',()=>{
    const document=documentWith('<aside><p id="outside">Outside</p></aside><main data-morphin="false"><p data-morphin="true">Old</p></main>');
    const root=document.querySelector('main'),original=root.firstChild,outside=document.querySelector('#outside');
    const template=document.createElement('template');template.innerHTML='<p id="outside" data-morphin="true">Updated</p>';
    morph(root,template.content,{contentOnly:true});
    assert.equal(outside.parentNode,document.querySelector('aside'));
    assert.equal(outside.textContent,'Outside');
    assert.equal(root.firstChild,original);
    assert.equal(original.textContent,'Updated');
});

it('preserves anonymous skipped regions while updating their islands',()=>{
    for(const marker of ['data-morphin="false"']){
        const document=documentWith(`<main><section ${marker}><p>Keep</p><b data-morphin="true">Old</b></section><p>Old</p></main>`);
        const root=document.querySelector('main'),kept=root.querySelector('p'),island=root.querySelector('b');
        morph(root,`<section ${marker}><p>Changed</p><b data-morphin="true">New</b></section><p>New</p>`,{contentOnly:true});
        assert.equal(kept.textContent,'Keep');
        assert.equal(island.textContent,'New');
        assert.equal(root.lastChild.textContent,'New');
        assert.equal(root.querySelector('b'),island);
    }
});

it('updates anonymous text, comments and namespaced attributes without replacing nodes',()=>{
    const document=documentWith('<main><article class="old">One<!--old--><svg><use></use></svg></article><article>Two</article></main>');
    const root=document.querySelector('main'),first=root.firstChild,text=first.firstChild,comment=text.nextSibling;
    const incoming=root.cloneNode(true);
    incoming.firstChild.className='new';
    incoming.firstChild.firstChild.data='Two';
    incoming.firstChild.childNodes[1].data='new';
    incoming.querySelector('use').setAttributeNS('urn:test','test:href','new');
    incoming.lastChild.textContent='One';
    morph(root,incoming.childNodes,{contentOnly:true});
    assert.equal(root.innerHTML,incoming.innerHTML);
    assert.equal(root.firstChild,first);
    assert.equal(first.firstChild,text);
    assert.equal(text.nextSibling,comment);
});

it('rechecks skipped regions introduced by a previous anonymous update',()=>{
    const document=documentWith('<main><section><p>Old</p><b data-morphin="true">Old</b></section></main>');
    const root=document.querySelector('main');
    morph(root,'<section data-morphin="false"><p>First</p><b data-morphin="true">First</b></section>',{contentOnly:true});
    assert.equal(root.querySelector('p').textContent,'First');
    morph(root,'<section data-morphin="false"><p>Second</p><b data-morphin="true">Second</b></section>',{contentOnly:true});
    assert.equal(root.querySelector('p').textContent,'First');
    assert.equal(root.querySelector('b').textContent,'Second');
});

it('honors skipped regions introduced synchronously by custom elements',()=>{
    for(const marker of ['data-morphin']){
        const document=documentWith('<main><boundary-flip data-update="old"></boundary-flip><section><p>Keep</p><b data-morphin="true">Old</b></section></main>');
        const root=document.querySelector('main'),section=root.querySelector('section');
        document.defaultView.customElements.define('boundary-flip',class extends document.defaultView.HTMLElement{
            static observedAttributes=['data-update'];
            attributeChangedCallback(name,old,value){if(value==='new')section.setAttribute(marker,'false');}
        });
        morph(root,'<boundary-flip data-update="new"></boundary-flip><section><p>Changed</p><b data-morphin="true">New</b></section>',{contentOnly:true});
        assert.equal(section.hasAttribute(marker),true);
        assert.equal(section.querySelector('p').textContent,'Keep');
        assert.equal(section.querySelector('b').textContent,'New');
    }
});

it('retains a descendant moved into a new keyed subtree among new identities',()=>{
    for(const destinationFirst of [false,true]){
        const source='<section id="source"><input id="moving" value="old"></section>';
        const destination='<aside id="destination"></aside>';
        const document=documentWith('<main>'+(destinationFirst?destination+source:source+destination)+'</main>');
        const root=document.querySelector('main'),field=root.querySelector('input');
        const template=document.createElement('template');
        const target='<aside id="destination"><fieldset id="new-row"><label id="new-label">Label</label><div id="new-wrapper"><input id="moving" value="new"></div></fieldset></aside>';
        const empty='<section id="source"></section>';
        template.innerHTML=destinationFirst?target+empty:empty+target;
        const markup=template.innerHTML;

        morph(root,template.content,{contentOnly:true});

        assert.equal(root.querySelector('#new-wrapper input'),field);
        assert.equal(field.value,'new');
        assert.equal(root.innerHTML,markup);
        assert.equal(template.innerHTML,markup);
    }
});

it('moves a node between parents using a custom key function or attribute name',()=>{
    for(const key of [node=>node.getAttribute?.('data-key'),'data-key']){
        const document=documentWith('<main><section><input data-key="field" value="old"></section><aside></aside></main>');
        const root=document.querySelector('main'),field=root.querySelector('input');
        morph(root,'<main><section></section><aside><input data-key="field" value="new"></aside></main>',{key});
        assert.equal(root.querySelector('aside input'),field);
        assert.equal(field.value,'new');
    }
});

it('indexes identities inside explicitly enabled regions for cross-parent moves',()=>{
    const document=documentWith('<main><section data-morphin="true"><input id="field" value="old"></section><aside></aside></main>');
    const root=document.querySelector('main'),field=root.querySelector('input');
    morph(root,'<section data-morphin="true"></section><aside><input id="field" value="new"></aside>',{contentOnly:true});
    assert.equal(root.querySelector('aside input'),field);
    assert.equal(field.value,'new');
});

it('treats duplicate text-only IDs as ambiguous instead of matching by position',()=>{
    const document=documentWith('<ul><li id="duplicate">A</li><li id="duplicate">B</li></ul>');
    const list=document.querySelector('ul'),old=[...list.children];
    morph(list,'<li id="duplicate">C</li><li id="duplicate">D</li>',{contentOnly:true});
    assert.equal(list.innerHTML,'<li id="duplicate">C</li><li id="duplicate">D</li>');
    assert.ok(old.every(node=>node.parentNode===null));
});

it('reads a non-enumerable option',()=>{
    const document=documentWith('<main><button data-k="a">Old</button></main>');
    const root=document.querySelector('main'),button=root.firstChild;
    const options=Object.defineProperty({},'key',{value:'data-k'});
    morph(root,'<main><b>New</b><button data-k="a">Old</button></main>',options);
    assert.equal(root.lastChild,button);
});

it('reads a non-enumerable option with contentOnly',()=>{
    const document=documentWith('<main><p class="client">Client</p></main>');
    const root=document.querySelector('main'),kept=root.firstChild;
    const options=Object.defineProperty({contentOnly:true},'keepMissing',{value:'.client'});
    morph(root,'<b>New</b>',options);
    assert.equal(kept.parentNode,root);
    assert.equal(root.querySelector('b').textContent,'New');
});

it('reads skip and skipContent rules inherited through the options prototype',()=>{
    const document=documentWith('<main><section data-private><p>Client</p></section></main>');
    const root=document.querySelector('main'),privateNode=root.querySelector('p');
    const boundary=Object.create({skip:'[data-private]'});
    morph(root,'<main><section data-private><p>Server</p></section></main>',boundary);
    assert.equal(root.querySelector('p'),privateNode);
    assert.equal(privateNode.textContent,'Client');

    root.innerHTML='<section><i id="private">Old</i></section><aside></aside>';
    const old=root.querySelector('i');
    const indexing=Object.create({skipContent:node=>node.localName==='section'});
    morph(root,'<main><section></section><aside><i id="private">New</i></aside></main>',indexing);
    assert.notEqual(root.querySelector('aside i'),old);
    assert.equal(root.querySelector('aside i').textContent,'New');
});

it('replaces children with replaceContent rather than retaining compatible nodes',()=>{
    const document=documentWith('<main><p>Old</p></main>');
    const root=document.querySelector('main'),old=root.firstChild;
    morph(root,'<p>New</p>',{contentOnly:true,replaceContent:node=>node===root});
    assert.notEqual(root.firstChild,old);
    assert.equal(root.innerHTML,'<p>New</p>');
    assert.equal(old.parentNode,null);
});

it('retains keepMissing nodes and removes the others when the incoming content is empty',()=>{
    const document=documentWith('<main><p id="keep">Keep</p><b>Remove</b></main>');
    const root=document.querySelector('main'),[keep,remove]=root.children;
    morph(root,'',{contentOnly:true,keepMissing:'#keep'});
    assert.deepEqual([...root.childNodes],[keep]);
    assert.equal(remove.parentNode,null);
});

it('beforeUpdate copying the value attribute into incoming, with keepValue, preserves both the attribute and dirty live value',()=>{
    const document=documentWith('<input value="initial" class="old">');
    const input=document.querySelector('input');input.value='typed';
    morph(input,'<input value="server" class="new">',{
        beforeUpdate:(node,next)=>{next.setAttribute('value',node.getAttribute('value'));},
        keepValue:true,
    });
    assert.equal(input.value,'typed');
    assert.equal(input.getAttribute('value'),'initial');
    assert.equal(input.className,'new');
});

it('retains attribute names and namespaces with an update hook',()=>{
    const document=documentWith('<main><button @click="old"></button><svg><use></use></svg></main>');
    const root=document.querySelector('main'),incoming=root.cloneNode(true);
    incoming.querySelector('button').setAttributeNode(document.createAttribute('data-new'));
    incoming.querySelector('button').getAttributeNode('@click').value='new';
    const attr=document.createAttributeNS(null,'CamelCase');attr.value='new';
    incoming.querySelector('button').setAttributeNodeNS(attr);
    root.querySelector('use').setAttributeNS('urn:test','old:href','old');
    incoming.querySelector('use').setAttributeNS('urn:test','new:href','new');
    morph(root,incoming,{beforeUpdate:()=>{}});
    assert.equal(root.querySelector('button').getAttribute('@click'),'new');
    assert.equal(root.querySelector('button').getAttributeNodeNS(null,'CamelCase').name,'CamelCase');
    assert.equal(root.querySelector('use').getAttributeNodeNS('urn:test','href').name,'new:href');
    assert.equal(root.querySelector('use').getAttributeNS('urn:test','href'),'new');
});

it('retains existing attribute objects and updates qualified names with equal values',()=>{
    for(const options of [undefined,{beforeUpdate:()=>{}}]){
        const document=documentWith('<main><button class="old"></button><svg><use></use></svg></main>');
        const root=document.querySelector('main'),button=root.querySelector('button');
        const attr=button.getAttributeNode('class'),incoming=root.cloneNode(true);
        incoming.querySelector('button').className='new';
        root.querySelector('use').setAttributeNS('urn:test','old:href','same');
        // A prefix-only change is invisible to isEqualNode; the sibling class change keeps <use> on the diff path.
        root.querySelector('use').setAttribute('class','old');
        incoming.querySelector('use').setAttributeNS('urn:test','new:href','same');
        incoming.querySelector('use').setAttribute('class','new');
        morph(root,incoming,options);
        assert.equal(button.getAttributeNode('class'),attr);
        assert.equal(attr.value,'new');
        assert.equal(root.querySelector('use').getAttributeNodeNS('urn:test','href').name,'new:href');
        assert.equal(root.querySelector('use').getAttributeNS('urn:test','href'),'same');
    }
});

it('treats a prefix-only attribute change in an otherwise identical subtree as unchanged',()=>{
    for(const options of [undefined,{beforeUpdate:()=>{}}]){
        const document=documentWith('<main><p id="key">Text</p><svg><use></use></svg></main>');
        const root=document.querySelector('main'),incoming=root.cloneNode(true);
        root.querySelector('use').setAttributeNS('urn:test','old:href','same');
        incoming.querySelector('use').setAttributeNS('urn:test','new:href','same');
        morph(root,incoming,options);
        assert.equal(root.querySelector('use').getAttributeNodeNS('urn:test','href').name,'old:href');
    }
});
