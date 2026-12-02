import assert from 'node:assert/strict';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {morph} from '../src/morphin.mjs';

// End-to-end rules of update vetoes: an element vetoed by beforeUpdate is left as it is, and so is the
// content of a skipContent element; hooks run at most once per node, parents first. A keyed node inside
// a vetoed element still follows its key elsewhere, unless skip or skipContent leaves that region out
// of identity matching.
const contentOnly=(container,incoming,options)=>morph(container,incoming,{...options,contentOnly:true});

const windows=[];
afterEach(()=>{for(const window of windows.splice(0))window.close();});
function root(markup){
    const window=new JSDOM('').window;
    windows.push(window);
    const main=window.document.createElement('main');
    main.innerHTML=markup;
    window.document.body.append(main);
    return main;
}

const variants=[
    {label:'a beforeUpdate veto lets a keyed descendant leave its element',veto:true,skip:false},
    {label:'a beforeUpdate veto with skipContent keeps a keyed descendant in its element',veto:true,skip:true},
    {label:'skipContent keeps a keyed descendant in its element',veto:false,skip:true},
];
for(const {label,veto,skip}of variants)for(const sourceFirst of [false,true])for(const destinationFirst of [false,true]){
    it(`${label} (source first: ${sourceFirst}, destination first: ${destinationFirst})`,()=>{
        const source='<section id="source" class="old"><div><i id="moving">Old</i></div></section>',destination='<aside id="destination"></aside>';
        const current=root(sourceFirst?source+destination:destination+source);
        const sourceNode=current.querySelector('section'),moving=current.querySelector('i');
        const empty='<section id="source" class="new"></section>',filled='<aside id="destination"><i id="moving">New</i></aside>';
        const calls=[];
        contentOnly(current,destinationFirst?filled+empty:empty+filled,{
            beforeUpdate:(node,target)=>{calls.push([node,target]);if(veto)return node!==sourceNode;},
            skipContent:skip?node=>node===sourceNode:undefined,
        });
        const placed=current.querySelector('aside i');
        assert.equal(placed.textContent,'New');
        if(skip){
            assert.equal(moving.parentNode.parentNode,sourceNode);
            assert.equal(moving.textContent,'Old');
            assert.notEqual(placed,moving);
        }else assert.equal(placed,moving);
        assert.equal(sourceNode.className,veto?'old':'new');
        assert.equal(calls.filter(([node])=>node===sourceNode).length,1);
    });
}

it('beforeUpdate pairs an unkeyed wrapper after an incompatible insertion before vetoing it',()=>{
    const current=root('<aside id="destination"></aside><article><section><i id="moving">Old</i></section></article>');
    const wrapper=current.querySelector('section'),moving=current.querySelector('i'),calls=[];
    contentOnly(current,'<aside id="destination"><i id="moving">New</i></aside><nav></nav><article><section title="t"></section></article>',{
        beforeUpdate:(node,target)=>{calls.push([node,target]);return node!==wrapper;},
    });
    assert.equal(current.querySelector('aside i'),moving);
    assert.equal(moving.textContent,'New');
    const [,target]=calls.find(([node])=>node===wrapper);
    assert.equal(target.localName,'section');
    assert.equal(target.getAttribute('title'),'t');
});

for(const veto of [false,true])it(`skipContent${veto?' with a beforeUpdate veto':''} keeps keyed nodes inside a nested template`,()=>{
    const current=root('<aside id="destination"></aside><template id="source"><template><i id="moving">Old</i></template></template>');
    const source=current.querySelector('template'),nested=source.content.firstChild,moving=nested.content.firstChild;
    contentOnly(current,'<aside id="destination"><i id="moving">New</i></aside><template id="source"><template title="t"></template></template>',{
        beforeUpdate:veto?node=>node!==nested:undefined,
        skipContent:node=>node===nested,
    });
    assert.equal(nested.getAttribute('title'),veto?null:'t');
    assert.equal(moving.parentNode,nested.content);
    assert.equal(moving.textContent,'Old');
    assert.equal(current.querySelector('aside i').textContent,'New');
    assert.notEqual(current.querySelector('aside i'),moving);
});

it('moves a keyed node out of an allowed source that is morphed later',()=>{
    const current=root('<aside id="destination"></aside><section id="source"><i id="moving">Old</i></section>');
    const moving=current.querySelector('i'),seen=[];
    contentOnly(current,'<aside id="destination"><i id="moving">New</i></aside><section id="source"></section>',{beforeUpdate:node=>{seen.push(node);}});
    assert.equal(current.querySelector('aside i'),moving);
    assert.equal(moving.textContent,'New');
    assert.equal(current.querySelector('section').childNodes.length,0);
    assert.equal(current.innerHTML,'<aside id="destination"><i id="moving">New</i></aside><section id="source"></section>');
});

it('moves a keyed node out of a source that is removed',()=>{
    const current=root('<aside id="destination"></aside><section><i id="moving">Old</i></section>');
    const moving=current.querySelector('i');
    contentOnly(current,'<aside id="destination"><i id="moving">New</i></aside>',{beforeUpdate:()=>{}});
    assert.equal(current.querySelector('i'),moving);
    assert.equal(current.innerHTML,'<aside id="destination"><i id="moving">New</i></aside>');
});

it('moves a match vetoed by its own decision to its incoming spot without updating it',()=>{
    const current=root('<aside id="destination"></aside><section><i id="moving">Old</i></section>');
    const moving=current.querySelector('i');
    contentOnly(current,'<aside id="destination"><i id="moving">New</i></aside><section></section>',{beforeUpdate:node=>node!==moving});
    assert.equal(moving.parentNode.localName,'aside');
    assert.equal(moving.textContent,'Old');
    assert.equal(current.querySelectorAll('i').length,1);
});

it('keeps a vetoed root and consults no hook below it',()=>{
    const current=root('<section><i id="moving">Old</i></section>');
    const section=current.firstChild,updates=[];
    morph(section,'<section class="new"><i id="moving">New</i></section>',{
        beforeUpdate:(node,target)=>{updates.push([node,target]);return false;},
        keepMissing:()=>{throw Error('keep hook under veto');},
    });
    assert.equal(updates.length,1);
    assert.equal(updates[0][0],section);
    assert.equal(section.outerHTML,'<section><i id="moving">Old</i></section>');
});

it('evaluates hooks parent-first and at most once per node',()=>{
    const current=root('<section id="source"><i id="moving">Old</i></section><aside id="destination"><b>Old</b></aside>');
    const calls=[];
    contentOnly(current,'<aside id="destination"><i id="moving">New</i><b>New</b></aside><section id="source" class="n"></section>',{
        beforeUpdate:(node,target)=>calls.push(['update',node,target]),
    });
    const nodes=calls.map(([,node])=>node);
    assert.equal(new Set(nodes).size,nodes.length,'update hooks repeat a node');
    for(const [type,node]of calls){
        for(let parent=node.parentNode;parent&&parent!==current;parent=parent.parentNode)
            assert.ok(calls.findIndex(([kind,n])=>kind===type&&n===parent)<calls.findIndex(([kind,n])=>kind===type&&n===node),'parent after child');
    }
    assert.equal(current.innerHTML,'<aside id="destination"><i id="moving">New</i><b>New</b></aside><section id="source" class="n"></section>');
});

it('keeps positional pairing of later siblings when an incoming node has no compatible match',()=>{
    const current=root('<p>A</p><section>B</section>');
    const [p,section]=current.children,seen=[];
    contentOnly(current,'<p>A2</p><aside>New</aside><section>B2</section>',{beforeUpdate:(node,target)=>{seen.push([node,target]);}});
    assert.equal(current.children[0],p);
    assert.equal(current.children[2],section);
    assert.equal(current.innerHTML,'<p>A2</p><aside>New</aside><section>B2</section>');
    assert.equal(seen.find(([node])=>node===section)[1].localName,'section');
});

it('consults keepMissing once per node and leaves kept nodes unhooked and unpaired',()=>{
    const current=root('<p data-keep>Client</p><p>Server</p><section id="gone"><b></b></section>');
    const [kept,matched]=current.children,keeps=[],seen=[];
    contentOnly(current,'<p>Server 2</p><aside></aside>',{
        keepMissing:node=>{keeps.push(node);return node===kept;},
        beforeUpdate:node=>{seen.push(node);},
    });
    assert.equal(new Set(keeps).size,keeps.length);
    assert.equal(kept.textContent,'Client');
    assert.equal(kept.parentNode,current);
    assert.equal(matched.textContent,'Server 2');
    assert.equal(seen.includes(kept),false);
    assert.equal(current.querySelector('#gone'),null);
});

it('does not consult skipContent on text or comment nodes',()=>{
    const current=root('<p>Old<!--old--></p>');
    const children=[];
    contentOnly(current,'<p>New<!--new--></p>',{skipContent:node=>{children.push(node);return false;}});
    assert.ok(children.every(node=>node.nodeType===1));
    assert.equal(current.innerHTML,'<p>New<!--new--></p>');
});

it('keeps form views out of rules while skipContent keeps keyed nodes under a form',()=>{
    const current=root('<form id="form"><section><i id="moving">Old</i></section></form>');
    const form=current.firstChild,moving=form.querySelector('i');
    for(const member of ['nodeType','localName','namespaceURI','childNodes','parentNode'])
        Object.defineProperty(form,member,{value:current.ownerDocument.createElement('input'),configurable:true});
    const seen=[];
    contentOnly(current,'<form id="form"><section></section></form><i id="moving">New</i>',{
        skipContent:node=>{seen.push(node);return node===form;},
    });
    assert.ok(seen.includes(form));
    assert.ok(seen.every(node=>node===current||node===form||node.ownerDocument===current.ownerDocument));
    assert.equal(form.querySelector('i'),moving);
    assert.equal(moving.textContent,'Old');
});

it('beforeUpdate still protects a vetoed source when a callback moves nodes during the morph',()=>{
    const current=root('<section id="source"><i id="moving">Old</i></section><aside id="destination"></aside>');
    const source=current.firstChild,destination=current.lastChild,moving=source.firstChild;
    contentOnly(current,'<section id="source"></section><aside id="destination"><i id="moving">New</i></aside>',{
        beforeUpdate:node=>{
            if(node===source&&moving.parentNode===source)destination.append(moving);
            return node!==source;
        },
    });
    assert.equal(current.querySelectorAll('#moving').length,1);
    assert.equal(current.querySelector('#moving').textContent,'New');
});

it('consults skip on current elements when current and incoming share raw nodes',()=>{
    const current=root('<section data-morphin="false"><article data-morphin="true"><i>Old</i></article></section>');
    const section=current.firstChild,island=current.querySelector('article'),text=island.firstChild.firstChild,calls=[];
    morph(current,current,{skip:node=>{calls.push(node);return node.getAttribute?.('data-morphin')==='false';}});
    assert.ok(calls.includes(section));
    assert.equal(current.querySelector('article'),island);
    assert.equal(island.firstChild.firstChild,text);
    assert.equal(island.textContent,'Old');
});
