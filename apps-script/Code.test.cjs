const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const values = [], notes = [];
let lock = false;
const sheet = {
  getName: () => '체크',
  getLastColumn: () => Math.max(0,...values.map(r => r.length)),
  getLastRow: () => values.length,
  getMaxColumns: () => 26, getMaxRows: () => 1000,
  setColumnWidth() {}, setFrozenRows() {},
  getRange(row,col,height=1,width=1) {
    function read(data) { return Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>data[row-1+i]?.[col-1+j] || '')); }
    function write(data,input) { input.forEach((r,i)=>r.forEach((v,j)=>{ (data[row-1+i] ||= [])[col-1+j] = v; })); }
    return {
      getDisplayValues: () => read(values), getNotes: () => read(notes),
      setValues(input) { write(values,input); return this; },
      setValue(input) { write(values,[[input]]); return this; },
      setNotes(input) { write(notes,input); return this; },
      setNumberFormat() { return this; }, setFontWeight() { return this; },
      setBackground() { return this; }, setWrap() { return this; }
    };
  }
};
const context = vm.createContext({
  SpreadsheetApp: {openById: id => { assert.equal(id,'18gcL24MoZKXojWD4Q5mnyBXBGAGE2j43rExpkVpwdpw'); return {getSheetById: id => {assert.equal(id,1027886127); return sheet;}}; },flush() {}},
  Utilities: {formatDate: (_date,tz,format) => {assert.equal(tz,'Asia/Seoul'); return format==='yyyy-MM-dd' ? '2026-12-11' : '19:01:02';}},
  LockService: {getScriptLock: () => ({waitLock() {assert.equal(lock,false);lock=true;},releaseLock() {lock=false;}})}
});
vm.runInContext(fs.readFileSync(__dirname+'/Code.gs','utf8'),context);
const save = (id,changes,date='2026-12-11') => context.saveChecklist({date,requestId:id,changes});
assert.equal(Object.keys(context.loadChecklist('2026-12-11').state).length,0);
assert.equal(values.length,0,'reading an empty day must not create columns');
save('test-request-00000001',[{task:'room-loan',checked:true}]);
assert.equal(values[0][0],'2026-12-11');
assert.match(values[1][0],/☑ 완료.*매장 대여품 확인/);
save('test-request-00000001',[{task:'room-loan',checked:true}]);
assert.equal(values.length,2,'network retries must not duplicate events');
save('test-request-00000002',[{task:'room-trash',checked:true}]);
assert.equal(context.loadChecklist('2026-12-11').state['room-loan'],true,'another task must not overwrite the first task');
save('test-request-00000003',[{task:'room-loan',checked:false}]);
assert.equal(context.loadChecklist('2026-12-11').state['room-loan'],false);
assert.equal(values.length,4,'unchecking must append instead of deleting');
assert.throws(()=>save('test-request-00000004',[{task:'room-loan',checked:true}],'2026-12-10'),/조회만/);
assert.throws(()=>save('test-request-00000005',[{task:'not-a-task',checked:true}]),/알 수 없는/);
assert.throws(()=>context.loadChecklist('2026-02-30'),/올바른/);
assert.throws(()=>save('test-request-00000006',[{task:'room-loan',checked:'true'}]),/알 수 없는/);
context.checkDate_('2026-12-12');
vm.runInContext("column_(sheet_(),'2026-12-12',true)",context);
assert.equal(values[0][1],'2026-12-12','each date must get a new column');
assert.match(values[1][0],/매장 대여품 확인/,'a new day must preserve the old column');
assert.equal(lock,false);
console.log('PASS: date columns, append-only events, latest state, idempotency, independent tasks, validation and historical write protection');
