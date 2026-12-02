import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {afterEach,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {dom} from '../src/dom.mjs';

const windows=[];
const documentWith=markup=>{
    const window=new JSDOM(markup).window;
    windows.push(window);
    return window.document;
};
afterEach(()=>{for(const window of windows.splice(0))window.close();});

const getters=['nodeType','localName','nodeName','tagName','namespaceURI','ownerDocument',
    'attributes','children','childNodes','firstChild','lastChild','firstElementChild',
    'parentNode','parentElement','previousSibling','nextSibling','isConnected',
    'id','name','method','action','textContent','innerHTML','outerHTML','elements','length'];
const methods=['querySelector','querySelectorAll','getAttribute','getAttributeNS','hasAttribute',
    'setAttribute','removeAttribute','cloneNode','isEqualNode','contains','getRootNode',
    'insertBefore','appendChild','removeChild','remove','matches','closest',
    'addEventListener','dispatchEvent'];
const extras=['actualize','Symbol.toStringTag'];
const names=[...getters,...methods,...extras];
const markup=attribute=>'<form id="form" data-state="old">'+names.map(name=>
    `<input ${attribute}="${name}">`).join('')+'</form>';
const shadow=(form,attribute)=>{
    // jsdom does not implement form named-property overrides.
    const controls=form.querySelectorAll('input');
    for(const control of controls)Object.defineProperty(form,control.getAttribute(attribute),{
        configurable:true,writable:true,value:control,
    });
};

it('imports without DOM globals and returns non-forms unchanged',()=>{
    execFileSync(process.execPath,['--input-type=module','-e',`
        import assert from 'node:assert/strict';
        for(const key of ['window','document','Node','Element','HTMLFormElement'])
            Object.defineProperty(globalThis,key,{get(){throw Error('DOM global read: '+key);}});
        const {dom}=await import(${JSON.stringify(new URL('../src/dom.mjs',import.meta.url).href)});
        for(const value of [null,undefined,{},0,'form'])assert.equal(dom(value),value);
    `]);
    const document=documentWith('<div></div>');
    for(const node of [document,document.querySelector('div'),document.createTextNode('text'),
        document.createComment('comment'),document.createDocumentFragment(),
        document.createElementNS('http://www.w3.org/2000/svg','form')])assert.equal(dom(node),node);
});

for(const attribute of ['name','id'])it(`reads native members on clobbered current and incoming forms (${attribute})`,()=>{
    const document=documentWith('<main>'+markup(attribute)+'</main>');
    const current=document.querySelector('form');
    const template=document.createElement('template');template.innerHTML=markup(attribute);
    const incoming=template.content.firstChild;
    for(const form of [current,incoming]){
        const prototype=Object.getPrototypeOf(form);
        const expected=new Map(getters.map(key=>[key,Reflect.get(prototype,key,form)]));
        shadow(form,attribute);
        const view=dom(form);
        assert.notEqual(view,form);
        assert.equal(dom(form),view);
        for(const key of getters){
            assert.notEqual(form[key],expected.get(key),key);
            assert.equal(view[key],expected.get(key),key);
        }
        for(const key of methods){
            assert.equal(typeof form[key],'object',key);
            assert.equal(typeof view[key],'function',key);
        }
        for(const key of extras)assert.equal(view[key],undefined,key);
        assert.equal(view[Symbol.toStringTag],'HTMLFormElement');
        assert.equal(view.querySelector('input'),view.children[0]);
        assert.equal(view.querySelectorAll('input').length,names.length);
        assert.equal(view.getAttribute('data-state'),'old');
        assert.equal(view.matches('form'),true);
        assert.equal(view.contains(view.firstChild),true);
        view.id='updated';
        assert.equal(view.getAttribute('id'),'updated');
    }
    assert.notEqual(dom(current),dom(incoming));
    assert.equal(dom(current).isEqualNode(incoming),true);
});

it('binds native methods to the raw form and returns raw native results',()=>{
    const document=documentWith('<main>'+markup('name')+'</main>');
    const form=document.querySelector('form');shadow(form,'name');
    const view=dom(form),child=document.createElement('span');
    const {insertBefore,removeChild,cloneNode,remove,setAttribute}=view;
    setAttribute.call(null,'data-state','new');
    assert.equal(view.getAttribute('data-state'),'new');
    assert.equal(insertBefore.call(null,child,view.firstChild),child);
    assert.equal(child.parentNode,form);
    assert.equal(view.querySelector('span'),child);
    assert.equal(view.children[0],child);
    assert.equal(removeChild(child),child);
    assert.equal(child.parentNode,null);
    const clone=cloneNode(true);
    assert.equal(clone[Symbol.toStringTag],'HTMLFormElement');
    assert.equal(view.isEqualNode(clone),true);
    assert.equal(dom(clone).ownerDocument,document);
    assert.notEqual(dom(clone),view);
    assert.equal(view.getRootNode(),document);
    assert.equal(view.closest('form'),form);
    const parent=document.querySelector('main');
    let observed;
    view.addEventListener('check',function(event){
        observed=[this,event.target,event.currentTarget];
    });
    assert.equal(view.dispatchEvent(new document.defaultView.Event('check')),true);
    assert.deepEqual(observed,[form,form,form]);
    const identities=new Map([[form,'current']]);
    assert.equal(identities.get(parent.firstChild),'current');
    remove();
    assert.equal(parent.firstChild,null);
    assert.equal(view.parentNode,null);
});

it('uses native setters with the raw receiver despite own-property shadows',()=>{
    const document=documentWith(markup('name'));
    const form=document.querySelector('form');shadow(form,'name');
    const view=dom(form),idControl=form.id,textControl=form.textContent;
    view.id='renamed';
    assert.equal(view.id,'renamed');
    assert.equal(view.getAttribute('id'),'renamed');
    assert.equal(form.id,idControl);
    const methodControl=form.method;
    view.method='post';
    assert.equal(view.method,'post');
    assert.equal(view.getAttribute('method'),'post');
    assert.equal(form.method,methodControl);
    view.innerHTML='<b>Updated</b>';
    assert.equal(view.children.length,1);
    assert.equal(view.firstChild.localName,'b');
    view.textContent='Native text';
    assert.equal(view.innerHTML,'Native text');
    assert.equal(form.textContent,textControl);
    assert.equal(Reflect.set(view,'nodeType',9),false);
    assert.equal(view.nodeType,1);
});

it('supports foreign realms, detached documents, and adoption with cached views',()=>{
    const document=documentWith('');
    const foreign=documentWith(markup('id'));
    const parsed=new foreign.defaultView.DOMParser().parseFromString(markup('name'),'text/html');
    const detached=document.implementation.createHTMLDocument('detached');
    detached.body.innerHTML=markup('name');
    for(const source of [foreign,parsed,detached]){
        const form=source.querySelector('form');
        assert.equal(form instanceof document.defaultView.HTMLFormElement,source===detached);
        if(source!==foreign)assert.equal(source.defaultView,null);
        shadow(form,source===foreign?'id':'name');
        const view=dom(form);
        assert.equal(view.ownerDocument,source);
        assert.equal(view.nodeType,1);
        assert.equal(view.localName,'form');
        view.setAttribute('data-realm','safe');
        assert.equal(view.getAttribute('data-realm'),'safe');
        view.id='adopted';
        assert.equal(view.getAttribute('id'),'adopted');
        assert.equal(document.adoptNode(form),form);
        document.body.appendChild(form);
        assert.equal(dom(form),view);
        assert.equal(view.ownerDocument,document);
        assert.equal(view.parentNode,document.body);
        assert.equal(document.body.lastChild,form);
    }
});
