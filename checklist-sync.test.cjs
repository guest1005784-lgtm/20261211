// Run the real UI controller with deferred file I/O to reproduce rapid user input.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {randomUUID} = require('node:crypto');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
  for (let i=0;i<200;i++) { if (predicate()) return; await tick(); }
  throw new Error('UI did not reach expected state');
}
function deferred() { let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject}; }
function setup() {
  class Element {
    constructor(id) { this.id=id;this.listeners={};this.dataset={};this.checked=false;this.disabled=false;this.value='';this.hidden=false; }
    set disabled(value) { this._disabled=!!value; }
    get disabled() { return this._disabled; }
    addEventListener(name,fn) { this.listeners[name]=fn; }
    setAttribute() {}
    closest() { return {querySelector:()=>({textContent:this.dataset.task})}; }
    click() { if (this.disabled) return;this.checked=!this.checked;return this.listeners.change?.(); }
  }
  const nodes=new Map(), get=id=>{if(!nodes.has(id)) nodes.set(id,new Element(id));return nodes.get(id);};
  const tasks=['room-loan','room-trash','room-back-balls'].map(id=>{const t=new Element(id);t.dataset={task:id,group:'room'};if(id==='room-back-balls')t.dataset.weekdays='2,5';return t;});
  const directory={name:'test-logs',queryPermission:async()=> 'granted',requestPermission:async()=> 'granted'};
  let saved={directory,pending:[]}, history=[], active=0,maxActive=0, appends=0, failure=false;
  const firstWrite=deferred();let delayedRead;
  const state=()=>Object.fromEntries(history.map(e=>[e.task,e.checked]));
  const log={
    timestamp:()=> '2026-12-11 22:00:00',validDate:()=>true,encode:()=>'',
    async read() { const captured={...state()};if(delayedRead) {const gate=delayedRead;delayedRead=null;await gate.promise;}return {state:captured}; },
    async append(_directory,_date,batch) {
      ++appends;++active;maxActive=Math.max(maxActive,active);
      try {
        if(appends===1)await firstWrite.promise;
        if(failure)throw new Error('disk failure');
        history.push(...batch.filter(e=>!history.some(old=>old.id===e.id)));
        return {state:state()};
      } finally {--active;}
    }
  };
  const db={transaction() {
    const tx={objectStore:()=>({
      get() { const r={};setImmediate(()=>{r.result=saved;tx.oncomplete?.();});return r; },
      put(value) {const r={};const copy={directory:value.directory,pending:value.pending.map(e=>({...e}))};setImmediate(()=>{saved=copy;tx.oncomplete?.();});return r;}
    })};return tx;
  }};
  let interval;
  const window={IoneLogStore:log,showDirectoryPicker:async()=>directory,addEventListener(){}};
  const document={hidden:false,getElementById:get,addEventListener(){},querySelectorAll:selector=>selector.includes('input[data-task]')?tasks:[]};
  const context=vm.createContext({window,document,navigator:{locks:{request:(_name,_opts,fn)=>Promise.resolve(fn({}))}},
    indexedDB:{open(){const r={};setImmediate(()=>{r.result=db;r.onsuccess();});return r;}},
    crypto:{randomUUID},DOMException,console,confirm:()=>true,location:{reload(){}},setInterval(fn){interval=fn;}});
  vm.runInContext(fs.readFileSync(__dirname+'/checklist-sync.js','utf8'),context);
  return {tasks,get,firstWrite,history,log,
    saved:()=>saved,appends:()=>appends,maxActive:()=>maxActive,
    fail:value=>{failure=value;},
    backgroundRead:()=>{delayedRead=deferred();const gate=delayedRead;interval();return gate;}
  };
}
test('rapid toggles stay enabled and every event is journalled and written in order',async()=>{
  const h=setup();await until(()=>!h.tasks[0].disabled);
  const promises=[h.tasks[0].click()];
  await until(()=>h.appends()===1);
  assert.equal(h.tasks[1].disabled,false,'saving one task must not block another checkbox');
  promises.push(h.tasks[1].click(),h.tasks[0].click(),h.tasks[0].click(),h.tasks[1].click());
  await until(()=>h.saved().pending.length===5);
  assert.equal(h.tasks[0].checked,true);assert.equal(h.tasks[1].checked,false);
  h.firstWrite.resolve();await Promise.all(promises);
  assert.deepEqual(h.history.map(e=>[e.task,e.checked]),[
    ['room-loan',true],['room-trash',true],['room-loan',false],['room-loan',true],['room-trash',false]
  ]);
  assert.equal(new Set(h.history.map(e=>e.id)).size,5);
  assert.equal(h.maxActive(),1,'only one file write may run at a time');
  assert.equal(h.saved().pending.length,0);
  assert.equal(h.tasks[0].checked,true);assert.equal(h.tasks[1].checked,false);
});
test('a failed write preserves all rapid clicks for a successful retry',async()=>{
  const h=setup();await until(()=>!h.tasks[0].disabled);
  h.fail(true);
  const promises=[h.tasks[0].click(),h.tasks[1].click(),h.tasks[0].click()];
  await until(()=>h.appends()===1);h.firstWrite.resolve();await Promise.all(promises);
  assert.equal(h.saved().pending.length,3);assert.equal(h.history.length,0);
  assert.equal(h.tasks[0].disabled,true,'an actual error should block further edits');
  h.fail(false);
  await h.get('check-retry').listeners.click();
  await until(()=>h.saved().pending.length===0);
  assert.equal(h.history.length,3);assert.equal(h.tasks[0].checked,false);assert.equal(h.tasks[1].checked,true);
});
test('a stale background read cannot undo a newer check',async()=>{
  const h=setup();await until(()=>!h.tasks[0].disabled);
  const gate=h.backgroundRead();
  assert.equal(h.tasks[0].disabled,false,'background reads must not block clicks');
  const write=h.tasks[0].click();await until(()=>h.appends()===1);h.firstWrite.resolve();await write;
  gate.resolve();await tick();await tick();
  assert.equal(h.tasks[0].checked,true);assert.equal(h.history.length,1);
});
