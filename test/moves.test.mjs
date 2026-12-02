import assert from 'node:assert/strict';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {morph} from '../src/morphin.mjs';

// Keyed reorders move as few nodes as possible: the longest run of items already in order stays.
const windows=[];
afterEach(()=>{for(const window of windows.splice(0))window.close();});
const list=ids=>ids.map(id=>`<li id="i${id}">${id}</li>`).join('');

function moves(from,to,options){
    const window=new JSDOM('').window;windows.push(window);
    const root=window.document.createElement('ul');root.innerHTML=list(from);window.document.body.append(root);
    const before=new Map([...root.children].map(n=>[n.id,n]));
    let count=0;
    const insertBefore=window.Node.prototype.insertBefore;
    window.Node.prototype.insertBefore=function(node,ref){if(node.parentNode===this)count++;return insertBefore.call(this,node,ref);};
    morph(root,list(to),{...options,contentOnly:true});
    window.Node.prototype.insertBefore=insertBefore;
    assert.deepEqual([...root.children].map(n=>n.textContent),to.map(String));
    for(const n of root.children)if(before.has(n.id))assert.equal(n,before.get(n.id),'identity of '+n.id);
    return count;
}

const range=n=>Array.from({length:n},(_,i)=>i);
for(const options of [undefined,{beforeUpdate:()=>{}}]){
    const label=options?' with hooks':'';
    it('moves nothing when the first item is removed'+label,()=>assert.equal(moves(range(10),range(10).slice(1),options),0));
    it('moves nothing when an item is inserted'+label,()=>assert.equal(moves(range(10),[0,1,2,99,3,4,5,6,7,8,9],options),0));
    it('moves one node when the first item goes last'+label,()=>assert.equal(moves(range(10),[...range(10).slice(1),0],options),1));
    it('moves one node when the last item goes first'+label,()=>assert.equal(moves(range(10),[9,...range(9)],options),1));
    it('moves two nodes when two items swap'+label,()=>assert.ok(moves(range(10),[0,1,7,3,4,5,6,2,8,9],options)<=2));
    it('moves n-1 nodes for a reversal'+label,()=>assert.equal(moves(range(10),range(10).reverse(),options),9));
}
