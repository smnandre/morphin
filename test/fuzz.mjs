// Differential fuzzing, shared by the jsdom test and the native browser checks: random trees, morphed
// into random trees or random edits of themselves (moves across parents, removals, insertions, attribute
// and text edits). Every morph must serialize like the target, keep every node whose id is unique on
// both sides with the same tag, leave form controls in the target's live state, and do the same with
// no-op hooks. Seeds are deterministic: a failure names its seed and both trees.

const equal=(actual,expected,label)=>{if(actual!==expected)throw Error(`${label}\nactual:   ${typeof actual==='string'?actual:String(actual)}\nexpected: ${typeof expected==='string'?expected:String(expected)}`);};

function random(seed){
    return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
}

const blocks=['div','section','p','ul','li','span','b','form','label','fieldset'];
const ids=Array.from({length:14},(_,i)=>'k'+i);

function generate(rand,depth=0){
    const pick=list=>list[Math.floor(rand()*list.length)];
    const attrs=()=>{
        let s='';
        if(rand()<0.45)s+=` id="${pick(ids)}"`;
        if(rand()<0.4)s+=` class="${pick(['a','b','a b','c'])}"`;
        if(rand()<0.15)s+=` data-x="${pick(['1','2','é',''])}"`;
        if(rand()<0.1)s+=' title="t"';
        return s;
    };
    const node=()=>{
        const r=rand();
        if(r<0.18)return pick(['alpha','beta','gamma',' ','delta ']);
        if(r<0.22)return `<!--${pick(['c1','c2'])}-->`;
        if(r<0.3){
            // No radios: checked radios sharing a name uncheck each other, so their state depends on order.
            const type=pick(['text','checkbox']);
            return `<input type="${type}" name="${pick(['n','m'])}"${attrs()}${type==='text'?(rand()<0.6?` value="${pick(['x','y','z'])}"`:''):(rand()<0.5?' checked':'')}>`;
        }
        if(r<0.34)return `<textarea${attrs()}>${pick(['','one','two'])}</textarea>`;
        if(r<0.38){
            const options=Array.from({length:1+Math.floor(rand()*3)},(_,i)=>`<option${rand()<0.3?' selected':''}>${'o'+i}</option>`).join('');
            return `<select${rand()<0.25?' multiple':''}${attrs()}>${options}</select>`;
        }
        if(r<0.43&&depth<3)return `<template${attrs()}>${generate(rand,depth+1)}</template>`;
        if(r<0.46)return `<svg${attrs()}><g${attrs()}><circle r="${pick(['1','2'])}"${attrs()}></circle></g></svg>`;
        if(depth>=4)return pick(['leaf','<br>']);
        const tag=pick(blocks);
        return `<${tag}${attrs()}>${generate(rand,depth+1)}</${tag}>`;
    };
    return Array.from({length:Math.floor(rand()*(depth?4:7))},node).join('');
}

// Serialization with sorted attributes: attribute order carries no meaning, and a reused element
// keeps its own order.
const canonical=node=>[...node.childNodes].map(n=>n.nodeType===3?JSON.stringify(n.data):n.nodeType===8?`<!--${n.data}-->`:
    `<${n.namespaceURI===node.namespaceURI||n.namespaceURI==='http://www.w3.org/1999/xhtml'?'':'{'+n.namespaceURI+'}'}${n.localName}${[...n.attributes].map(a=>` ${a.name}=${JSON.stringify(a.value)}`).sort().join('')}>${canonical(n.content||n)}</${n.localName}>`).join('');
const parse=(document,html)=>{const template=document.createElement('template');template.innerHTML=html;return template.content;};

// Whether every control in a holds the live state of its counterpart in b (same markup, same order).
function assertControls(a,b,label){
    const x=a.querySelectorAll('input,textarea,select'),y=b.querySelectorAll('input,textarea,select');
    equal(x.length,y.length,label);
    for(let i=0;i<x.length;i++){
        equal(x[i].value,y[i].value,label+' value #'+i);
        if(x[i].localName==='input')equal(x[i].checked,y[i].checked,label+' checked #'+i);
        if(x[i].localName==='select')equal(String([...x[i].options].map(o=>o.selected)),String([...y[i].options].map(o=>o.selected)),label+' selection #'+i);
    }
}

// A target derived from the source: subtrees moved across parents, removed, inserted, edited.
function edit(document,html,rand){
    const root=document.createElement('div');root.innerHTML=html;
    const pick=list=>list[Math.floor(rand()*list.length)];
    for(let i=Math.floor(rand()*6);i>=0;i--){
        const all=[...root.querySelectorAll('*')].filter(n=>n.namespaceURI==='http://www.w3.org/1999/xhtml');
        const parents=[root,...all.filter(n=>!/^(input|textarea|select|option|br)$/.test(n.localName))];
        const node=all.length?pick(all):null,r=rand();
        if(node&&r<0.3){const parent=pick(parents);if(!node.contains(parent))parent.insertBefore(node,pick([...parent.childNodes,null]));}
        else if(node&&r<0.45)node.remove();
        else if(r<0.65){const parent=pick(parents);const fragment=document.createElement('template');fragment.innerHTML=generate(rand,3);parent.insertBefore(fragment.content,pick([...parent.childNodes,null]));}
        else if(node&&r<0.8)node.setAttribute(pick(['class','data-x','title']),pick(['a','z','']));
        else if(node&&r<0.9)node.removeAttribute(pick(['id','class','data-x']));
        else{const texts=[];for(const w=document.createTreeWalker(root,4);w.nextNode();)texts.push(w.currentNode);if(texts.length)pick(texts).data=pick(['edited','alpha','']);}
    }
    return root.innerHTML;
}

// A fresh container in the document; a container left by a failed check is removed first.
const stage=document=>{
    for(const old of document.querySelectorAll('[data-fuzz]'))old.remove();
    const container=document.createElement('div');
    container.setAttribute('data-fuzz','');
    document.body.append(container);
    return container;
};

// Whether node is in root's tree, template contents included (keyed nodes can move into them).
const within=(root,node)=>root.contains(node)||[...root.querySelectorAll('template')].some(t=>within(t.content,node));

// Ids unique in a tree, template contents included (Morphin indexes them too).
const unique=(root,seen=new Map())=>{
    for(const n of root.querySelectorAll('[id],template')){
        if(n.id)seen.set(n.id,seen.has(n.id)?null:n);
        if(n.localName==='template')unique(n.content,seen);
    }
    return seen;
};

function dirty(root,rand){
    for(const n of root.querySelectorAll('input,textarea,select')){
        if(rand()<0.5)continue;
        if(n.localName==='select'){if(n.options.length)n.selectedIndex=Math.floor(rand()*n.options.length);}
        else if(n.type==='checkbox'||n.type==='radio')n.checked=!n.checked;
        else n.value='dirty';
    }
}

// The default identity through a custom key: same expected results, other code paths.
// Runs a morph in one of the two scopes: 'morph' (the root, incoming given as its single node when
// the input is a node list) or 'contentOnly' (the content of current).
const apply=(morph,mode,current,source,input,options)=>mode==='morph'?morph(current,input==='nodes'?source[0]:source,options):morph(current,source,{...options,contentOnly:true});

export const customKey=()=>({key:n=>n.getAttribute('id')?'#'+n.getAttribute('id'):null});
// Children of elements with class b are rebuilt: the result must still match, identities aside.
export const rebuild=()=>({replaceContent:n=>n.classList?.contains('b')});
export const hooks=()=>({keepMissing:()=>false,beforeUpdate:()=>{}});

export function check({document,morph},seed,mode,options,input){
    const rand=random(seed);
    const from=generate(rand),to=rand()<0.5?edit(document,from,rand):generate(random(seed*7+1));
    const label=`seed ${seed} ${mode}${options?' '+Object.keys(options):''} ${input}\nfrom: ${from}\nto:   ${to}`;
    const container=stage(document);
    container.innerHTML=mode==='morph'?`<main id="root">${from}</main>`:from;
    const current=mode==='morph'?container.firstChild:container;
    dirty(current,rand);
    const before=unique(current);
    const html=mode==='morph'?`<main id="root">${to}</main>`:to;
    const expected=parse(document,html),after=unique(expected);
    const source=input==='string'?html:input==='fragment'?parse(document,html):[...parse(document,html).childNodes];
    apply(morph,mode,current,source,input,options);
    const reference=document.createElement('div');reference.append(expected.cloneNode(true));
    equal(canonical(container),canonical(reference),label);
    const result=unique(container);
    if(!options?.replaceContent)for(const [id,node] of before){
        const target=after.get(id);
        if(!node||!target||target.localName!==node.localName||target.namespaceURI!==node.namespaceURI)continue;
        equal(result.get(id),node,label+'\nidentity of '+id);
    }
    assertControls(container,reference,label);
    container.remove();
}


// Vetoes: beforeUpdate refuses elements with class c, skipContent keeps the content of elements with
// class a. A refused element keeps its attributes; nothing enters a refused subtree and what stays in it
// is untouched, but a keyed node in it may follow its key elsewhere. Kept content (skipContent), and
// with skip the elements with class c (skip instead of beforeUpdate), stay out of identity matching and
// keep every node. Removal stays allowed.
const descendants=node=>{const list=[];for(let n=node.firstChild;n;n=n.nextSibling)list.push(n,...descendants(n));return list;};
const own=n=>n.nodeType===1?String(n.getAttributeNames().map(a=>a+'='+n.getAttribute(a))):n.data;
export function checkVetoes({document,morph},seed,mode,input,skip=false){
    const rand=random(seed);
    const from=generate(rand),to=rand()<0.5?edit(document,from,rand):generate(random(seed*7+1));
    const label=`seed ${seed} ${mode} vetoes${skip?' skip':''} ${input}\nfrom: ${from}\nto:   ${to}`;
    const container=stage(document);
    container.innerHTML=mode==='morph'?`<main id="root">${from}</main>`:from;
    const current=mode==='morph'?container.firstChild:container;
    const frozen=[];
    for(const n of current.querySelectorAll('.c'))frozen.push([n,true,canonical(n),own(n),descendants(n)]);
    for(const n of current.querySelectorAll('.a:not(.c)'))frozen.push([n,false,canonical(n),'',descendants(n)]);
    const states=new Map(frozen.flatMap(f=>f[4]).map(n=>[n,own(n)]));
    const html=mode==='morph'?`<main id="root">${to}</main>`:to;
    const source=input==='string'?html:input==='fragment'?parse(document,html):[...parse(document,html).childNodes];
    // Decided on the classes before the morph: attributes change during it.
    const whole=new Set(frozen.filter(f=>f[1]).map(f=>f[0])),parts=new Set(frozen.filter(f=>!f[1]).map(f=>f[0]));
    const options={skipContent:n=>parts.has(n)};
    if(skip)options.skip=n=>whole.has(n);else options.beforeUpdate=n=>!whole.has(n)&&undefined;
    apply(morph,mode,current,source,input,options);
    for(const [n,isWhole,markup,attributes,nodes] of frozen){
        if(!within(container,n))continue;
        const what=(isWhole?'vetoed ':'children vetoed ')+n.outerHTML;
        if(isWhole)equal(own(n),attributes,label+'\nattributes of '+what);
        const now=descendants(n);
        if(skip||!isWhole){
            equal(canonical(n),markup,label+'\n'+what);
            equal(now.length,nodes.length,label+'\nnodes of '+what);
            for(let i=0;i<now.length;i++)equal(now[i],nodes[i],label+'\nnode '+i+' of '+what);
            continue;
        }
        // What stays is an ordered subset of what was there, untouched.
        let i=0;
        for(const m of now){
            while(i<nodes.length&&nodes[i]!==m)i++;
            equal(i<nodes.length,true,label+'\nnode entered or reordered in '+what+': '+(m.outerHTML||m.data));
            equal(own(m),states.get(m),label+'\nnode changed in '+what+': '+(m.outerHTML||m.data));
        }
    }
    container.remove();
}

// keepMissing keeps elements with data-x="1" that no incoming node matches: a kept element stays,
// attributes unchanged, while its ancestors stay.
export function checkKeeps({document,morph},seed,mode,input){
    const rand=random(seed);
    const from=generate(rand),to=rand()<0.5?edit(document,from,rand):generate(random(seed*7+1));
    const label=`seed ${seed} ${mode} keeps ${input}\nfrom: ${from}\nto:   ${to}`;
    const container=stage(document);
    container.innerHTML=mode==='morph'?`<main id="root">${from}</main>`:from;
    const current=mode==='morph'?container.firstChild:container;
    const kept=new Set(current.querySelectorAll('[data-x="1"]'));
    const attributes=new Map([...kept].map(n=>[n,String(n.getAttributeNames().map(a=>a+'='+n.getAttribute(a)))]));
    const ancestors=new Map([...kept].map(n=>{const list=[];for(let p=n.parentNode;p&&p!==current;p=p.parentNode)list.push(p);return [n,list];}));
    const html=mode==='morph'?`<main id="root">${to}</main>`:to;
    const expected=parse(document,html),before=unique(current),after=unique(expected);
    const matched=n=>{const id=n.id,t=id&&before.get(id)===n?after.get(id):null;return !!t&&t.localName===n.localName&&t.namespaceURI===n.namespaceURI;};
    const source=input==='string'?html:input==='fragment'?parse(document,html):[...parse(document,html).childNodes];
    apply(morph,mode,current,source,input,{keepMissing:n=>kept.has(n)});
    for(const n of kept){
        if(matched(n)||ancestors.get(n).some(p=>!within(container,p)))continue;
        equal(within(container,n),true,label+'\nkept '+n.outerHTML);
        equal(String(n.getAttributeNames().map(a=>a+'='+n.getAttribute(a))),attributes.get(n),label+'\nattributes of kept '+n.outerHTML);
    }
    container.remove();
}

// Islands: random data-morphin="false" regions and data-morphin="true" islands. An ignored region still in the
// tree keeps its attributes and everything outside its islands. Islands are server-owned: a keyed
// island can move where the incoming HTML puts it.
function decorate(document,html,rand){
    const root=document.createElement('div');root.innerHTML=html;
    for(const n of root.querySelectorAll('div,section,p,ul,li,span,b,label,fieldset')){
        const r=rand();
        if(r<0.12)n.setAttribute('data-morphin','false');else if(r<0.3)n.setAttribute('data-morphin','true');
    }
    return root.innerHTML;
}
const islandsOf=region=>[...region.querySelectorAll('[data-morphin="true"]')].filter(n=>{
    for(let p=n.parentElement;p!==region;p=p.parentElement)if(p.getAttribute('data-morphin')==='true')return false;
    return true;
});
const masked=(region,islands)=>{
    const copy=region.cloneNode(true),all=[...region.querySelectorAll('*')],copies=[...copy.querySelectorAll('*')];
    for(const island of islands)copies[all.indexOf(island)].remove();
    return canonical(copy);
};
export function checkIslands({document,morph},seed,mode,input){
    const rand=random(seed);
    const from=decorate(document,generate(rand),rand),to=rand()<0.7?edit(document,from,rand):decorate(document,generate(random(seed*7+1)),rand);
    const label=`seed ${seed} ${mode} islands ${input}\nfrom: ${from}\nto:   ${to}`;
    const container=stage(document);
    container.innerHTML=mode==='morph'?`<main id="root">${from}</main>`:from;
    const current=mode==='morph'?container.firstChild:container;
    const regions=[...current.querySelectorAll('[data-morphin="false"]')].filter(n=>!n.parentElement.closest('[data-morphin="false"]')||!current.contains(n.parentElement.closest('[data-morphin="false"]')));
    const snapshots=regions.map(n=>[n,String(n.getAttributeNames().map(a=>a+'='+n.getAttribute(a))),masked(n,islandsOf(n))]);
    const html=mode==='morph'?`<main id="root">${to}</main>`:to;
    const source=input==='string'?html:input==='fragment'?parse(document,html):[...parse(document,html).childNodes];
    apply(morph,mode,current,source,input);
    for(const [n,attributes,markup] of snapshots){
        if(!within(container,n))continue;
        equal(String(n.getAttributeNames().map(a=>a+'='+n.getAttribute(a))),attributes,label+'\nattributes of ignored '+n.outerHTML);
        equal(masked(n,islandsOf(n)),markup,label+'\nignored region '+n.outerHTML);
    }
    container.remove();
}

// Focus: a focused text field whose id is unique on both sides (same tag and type) stays focused,
// and with keepValue on the active element keeps what the user typed.
export function checkFocus({document,morph},seed,mode,input){
    const rand=random(seed);
    const from=generate(rand),to=rand()<0.7?edit(document,from,rand):generate(random(seed*7+1));
    const container=stage(document);
    container.innerHTML=mode==='morph'?`<main id="root">${from}</main>`:from;
    const current=mode==='morph'?container.firstChild:container;
    const html=mode==='morph'?`<main id="root">${to}</main>`:to;
    const parsed=parse(document,html),before=unique(current),after=unique(parsed);
    // Fields inside template contents cannot be focused.
    const field=[...current.querySelectorAll('input[type=text],textarea')].find(n=>{
        const t=n.id&&before.get(n.id)===n?after.get(n.id):null;
        return t&&t.localName===n.localName&&t.type===n.type&&t.getRootNode()===parsed;
    });
    if(!field){container.remove();return;}
    const label=`seed ${seed} ${mode} focus #${field.id} ${input}\nfrom: ${from}\nto:   ${to}`;
    field.focus();field.value='typed!';field.setSelectionRange?.(2,4);
    const source=input==='string'?html:input==='fragment'?parse(document,html):[...parse(document,html).childNodes];
    // Captured before the morph: a field moved without moveBefore() loses focus during it.
    const active=document.activeElement;
    apply(morph,mode,current,source,input,{keepValue:n=>n===active});
    equal(document.activeElement,field,label+'\nfocus');
    equal(field.value,'typed!',label+'\nvalue');
    container.remove();
}

// Runs every mode, configuration and input kind for seeds first..last; throws on the first mismatch.
export function fuzz(env,first,last){
    for(const mode of ['contentOnly','morph'])for(const options of [undefined,hooks,customKey,rebuild])
        for(let seed=first;seed<=last;seed++)check(env,seed,mode,options?.(),['string','fragment','nodes'][seed%3]);
    for(const mode of ['contentOnly','morph'])for(let seed=first;seed<=last;seed++){
        checkVetoes(env,seed,mode,['string','fragment','nodes'][seed%3]);
        checkVetoes(env,seed,mode,['string','fragment','nodes'][seed%3],true);
        checkKeeps(env,seed,mode,['string','fragment','nodes'][seed%3]);
        checkIslands(env,seed,mode,['string','fragment','nodes'][seed%3]);
        checkFocus(env,seed,mode,['string','fragment','nodes'][seed%3]);
    }
    // Two modes: four target configurations plus five policy/control scenarios per seed.
    return (last-first+1)*18;
}
