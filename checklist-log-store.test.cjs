const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const store = require('./checklist-log-store.js');
const first = {id:'request-000000000001',at:'2026-12-11 22:10:03',task:'room-loan',label:'매장 대여품 확인',checked:true};
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'ione-log-test-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const directory = {
    async getFileHandle(name,options={}) {
      const target = path.join(root,name);
      try { await fs.access(target); }
      catch (_) { if (!options.create) throw new DOMException('missing','NotFoundError'); await fs.writeFile(target,''); }
      return {
        async getFile() { const bytes=await fs.readFile(target); return {size:bytes.length,text:async()=>bytes.toString()}; },
        async createWritable() {
          let bytes = await fs.readFile(target), position = 0;
          return {
            async seek(p) { position=p; },
            async write(text) { const addition=Buffer.from(text); bytes=Buffer.concat([bytes.subarray(0,position),addition,bytes.subarray(position+addition.length)]); },
            async close() { if (directory.failClose) throw new Error('disk failure'); await fs.writeFile(target,bytes); },
            async abort() {}
          };
        }
      };
    }
  };
  return {root,directory};
}
test('real UTF-8 file: append, uncheck, restore latest state, safe duplicate retries',async t => {
  const {root,directory}=await fixture(t);
  assert.deepEqual((await store.read(directory,'2026-12-11')).state,{});
  assert.deepEqual(await fs.readdir(root),[]);
  await store.append(directory,'2026-12-11',[first]);
  const initial=await fs.readFile(path.join(root,'2026-12-11.log'),'utf8');
  assert.match(initial,/22:10:03 \| 완료 \| 매장 대여품 확인/);
  await store.append(directory,'2026-12-11',[{checked:true,label:first.label,task:first.task,at:first.at,id:first.id}]);
  assert.equal(await fs.readFile(path.join(root,'2026-12-11.log'),'utf8'),initial);
  const second={...first,id:'request-000000000002',at:'2026-12-11 22:12:03',checked:false};
  await store.append(directory,'2026-12-11',[second]);
  const result=await store.read(directory,'2026-12-11');
  assert.equal(result.events.length,2);assert.equal(result.state['room-loan'],false);
  assert.ok(result.text.startsWith(initial),'must preserve previous log bytes');
  const tomorrow={...first,id:'request-000000000003',at:'2026-12-12 00:01:00'};
  await store.append(directory,'2026-12-12',[tomorrow]);
  assert.equal((await store.read(directory,'2026-12-11')).events.length,2);
});
test('write failure preserves old bytes and the same event can be retried',async t => {
  const {root,directory}=await fixture(t);
  await store.append(directory,'2026-12-11',[first]);
  const before=await fs.readFile(path.join(root,'2026-12-11.log'));
  const second={...first,id:'request-000000000002',checked:false};
  directory.failClose=true;
  await assert.rejects(store.append(directory,'2026-12-11',[second]),/disk failure/);
  assert.deepEqual(await fs.readFile(path.join(root,'2026-12-11.log')),before);
  directory.failClose=false;
  await store.append(directory,'2026-12-11',[second]);
  assert.equal((await store.read(directory,'2026-12-11')).state['room-loan'],false);
});
test('foreign/malformed log and conflicting IDs are never overwritten',async t => {
  const {root,directory}=await fixture(t), target=path.join(root,'2026-12-11.log');
  await fs.writeFile(target,'existing unrelated document');
  await assert.rejects(store.append(directory,'2026-12-11',[first]),/아이원 로그 형식/);
  assert.equal(await fs.readFile(target,'utf8'),'existing unrelated document');
  await fs.writeFile(target,store.HEADER+'broken line\n');
  await assert.rejects(store.append(directory,'2026-12-11',[first]),/3행/);
  assert.equal(await fs.readFile(target,'utf8'),store.HEADER+'broken line\n');
  await fs.writeFile(target,store.HEADER+store.encode(first,'2026-12-11'));
  await assert.rejects(store.append(directory,'2026-12-11',[{...first,checked:false}]),/동일 기록 번호/);
});
test('date, time and record delimiters are validated; KST rollover is correct',() => {
  assert.equal(store.validDate('2026-02-30'),false);
  assert.equal(store.validDate('../notes'),false);
  assert.equal(store.timestamp(new Date('2026-12-11T15:00:00Z')),'2026-12-12 00:00:00');
  assert.throws(()=>store.encode({...first,label:'item\nnew line'},'2026-12-11'));
  assert.throws(()=>store.encode({...first,at:'2026-12-11 24:00:00'},'2026-12-11'));
  assert.throws(()=>store.encode(first,'2026-12-12'));
});
