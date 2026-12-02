import assert from 'node:assert/strict';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {keepsNode,rule} from '../src/policy.mjs';
import {morph} from '../src/morphin.mjs';

const windows=[];
afterEach(()=>{for(const window of windows.splice(0))window.close();});
function main(markup){
    const window=new JSDOM('').window;
    windows.push(window);
    const element=window.document.createElement('main');
    element.innerHTML=markup;
    return element;
}
const state=options=>({_nodes:new Map(),_beforeUpdate:options.beforeUpdate,_keepUnmatched:options.keepMissing});

it('allows updates without hooks',()=>{
    const current=main('<p>A</p>'),node=current.firstChild;
    morph(current,'<p>B</p>',{contentOnly:true});
    assert.equal(current.firstChild,node);
    assert.equal(node.textContent,'B');
});

it('asks the update hook once per element and honors false only',()=>{
    for(const result of [false,0,undefined]){
        const current=main('<p>A</p>'),node=current.firstChild,calls=[];
        morph(current,'<p>B</p>',{contentOnly:true,beforeUpdate:(n,t)=>{calls.push([n,t]);return result;}});
        assert.equal(calls.length,1);
        assert.equal(calls[0][0],node);
        assert.equal(calls[0][1].textContent,'B');
        assert.equal(current.firstChild,node);
        assert.equal(node.textContent,result===false?'A':'B');
    }
});

it('asks keepMissing once per kept element, never about text',()=>{
    const current=main('<p>Kept</p>Text'),calls=[];
    const s=state({keepMissing:n=>{calls.push(n);return true;}});
    assert.equal(keepsNode(current.firstChild,s),true);
    assert.equal(keepsNode(current.firstChild,s),true);
    assert.equal(keepsNode(current.lastChild,s),false);
    assert.deepEqual(calls,[current.firstChild]);
    assert.equal(keepsNode(current.firstChild,state({})),false);
});

it('turns a selector or a function into an element predicate, and nothing into null',()=>{
    const current=main('<p class="keep">A</p><p>B</p>Text'),[kept,other]=current.children,text=current.lastChild;
    const selector=rule('.keep');
    assert.equal(selector(kept),true);
    assert.equal(selector(other),false);
    assert.equal(selector(text),false);
    const fn=n=>n===other;
    assert.equal(rule(fn),fn);
    assert.equal(rule(undefined),null);
    assert.equal(rule(null),null);
});
