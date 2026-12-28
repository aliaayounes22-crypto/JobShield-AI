import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { JobStore } from '../store.mjs';
import { runJob, pythonBridge } from '../workflow.mjs';

const english='Before the internship interview, pay a refundable processing fee of 150 EGP.';
const arabic='برجاء دفع 300 جنيه لتحديد ميعاد مقابلة التدريب.';
const detected=(category,evidence)=>({ok:true,value:{indicators:[{category,evidence}]}});
const fixture=detected('upfront_fee','pay a refundable processing fee of 150 EGP');
const bridgeWith=value=>async(op,message,detection)=>op==='extract'?value:pythonBridge(op,message,detection);
const fixtureWorker=fileURLToPath(new URL('./fixture-worker.mjs',import.meta.url));
function setup(t,message=english){
  const dir=mkdtempSync(join(tmpdir(),'jobshield-omega-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=new JobStore(dir),id=s.create(message);s.close();
  return {dir,id};
}
function inspect(dir,id){const s=new JobStore(dir);try{return s.snapshot(id);}finally{s.close();}}

test('official Omega drain + resume skips extraction; same report and stable application job ID',async t=>{
  const {dir,id}=setup(t);
  const paused=await runJob(id,{storeDir:dir,bridge:bridgeWith(fixture),pauseAfterExtraction:true});
  assert.equal(paused.status,'paused');assert.equal(paused.attempts,1);assert.equal(paused.report,null);
  assert.deepEqual(paused.checkpoint.next,['validate_and_report']);
  const resumed=await runJob(id,{storeDir:dir,bridge:async(op,m,d)=>{
    assert.notEqual(op,'extract');return pythonBridge(op,m,d);
  }});
  const freshStore=new JobStore(dir),freshId=freshStore.create(english);freshStore.close();
  const fresh=await runJob(freshId,{storeDir:dir,bridge:bridgeWith(fixture)});
  assert.equal(resumed.id,id);assert.equal(resumed.status,'completed');assert.equal(resumed.attempts,1);
  assert.deepEqual(resumed.report,fresh.report);
  assert.equal(resumed.report.risk,'high');
  assert.equal(resumed.report.verification_status,'not_verified');
  assert.equal(resumed.events.filter(e=>e.kind==='workflow.step.started'&&e.node==='extract_indicators').length,1);
  const repeated=await runJob(id,{storeDir:dir,bridge:()=>{throw Error('Must not run');}});
  assert.equal(repeated.attempts,1);assert.deepEqual(repeated.report,resumed.report);
});

test('SIGKILL during the third tool; restart a new process with SQLite and Omega checkpoint',async t=>{
  const {dir,id}=setup(t);
  const child=spawn(process.execPath,[fixtureWorker,dir,id,'hang'],{stdio:'ignore'});
  const exited=once(child,'exit');
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  let ready=false;
  for(let i=0;i<400;i++){
    const s=inspect(dir,id);
    if(s.events.some(e=>e.kind==='workflow.step.started'&&e.node==='validate_and_report')&&s.checkpoint?.completed.includes('extract_indicators')){ready=true;break;}
    if(child.exitCode!==null)break;
    await delay(50);
  }
  assert.equal(ready,true,'worker reached next tool after durable checkpoint');
  child.kill('SIGKILL');const [,signal]=await exited;assert.equal(signal,'SIGKILL');
  const interrupted=inspect(dir,id);
  assert.equal(interrupted.status,'interrupted');assert.equal(interrupted.attempts,1);
  assert.equal(interrupted.report,null);
  // This is a distinct OS process and any attempted fixture extraction throws.
  const restart=spawnSync(process.execPath,[fixtureWorker,dir,id,'resume'],{encoding:'utf8',timeout:30_000});
  assert.equal(restart.status,0,restart.stderr);
  const resumed=inspect(dir,id);
  assert.equal(resumed.status,'completed');assert.equal(resumed.attempts,1);
  assert.equal(resumed.report.risk,'high');
  assert.equal(resumed.events.filter(e=>e.kind==='workflow.step.started'&&e.node==='extract_indicators').length,1);
  console.log('SIGKILL verified:',JSON.stringify({saved:interrupted.checkpoint.completed,
    next:interrupted.checkpoint.next,before:interrupted.attempts,after:resumed.attempts,
    status:resumed.status,risk:resumed.report.risk}));
});

test('Arabic evidence survives a pause/resume unchanged',async t=>{
  const {dir,id}=setup(t,arabic);
  const paused=await runJob(id,{storeDir:dir,bridge:bridgeWith(detected('upfront_fee','دفع 300 جنيه لتحديد ميعاد مقابلة التدريب')),pauseAfterExtraction:true});
  assert.equal(paused.status,'paused');
  const done=await runJob(id,{storeDir:dir,bridge:bridgeWith(fixture)});
  assert.equal(done.status,'completed');assert.equal(done.attempts,1);
  assert.equal(done.report.indicators[0].evidence,'دفع 300 جنيه لتحديد ميعاد مقابلة التدريب');
  assert.equal(done.report.risk,'high');
});

test('malformed or fabricated evidence fails closed; no report',async t=>{
  const {dir,id}=setup(t);
  const done=await runJob(id,{storeDir:dir,bridge:bridgeWith(detected('upfront_fee','not in the input'))});
  assert.equal(done.status,'failed');assert.equal(done.report,null);
});

test('transient provider failure retries and one successful checkpoint is resumed',async t=>{
  const {dir,id}=setup(t);let n=0;
  const bridge=async(op,m,d)=>op==='extract'?(++n===1?{ok:false,code:'temporary_provider_error',retryable:true}:fixture):pythonBridge(op,m,d);
  const paused=await runJob(id,{storeDir:dir,bridge,retryDelays:[1],pauseAfterExtraction:true});
  assert.equal(paused.status,'paused');assert.equal(paused.attempts,2);
  const done=await runJob(id,{storeDir:dir,bridge});
  assert.equal(done.status,'completed');assert.equal(done.attempts,2);assert.equal(n,2);
});

test('permanent provider failure gives no assessment and does not retry',async t=>{
  const {dir,id}=setup(t);
  const done=await runJob(id,{storeDir:dir,bridge:bridgeWith({ok:false,code:'missing_key',retryable:false})});
  assert.equal(done.status,'failed');assert.equal(done.attempts,1);assert.equal(done.report,null);
});

test('job identity is protected and running claim rejects duplicate worker',async t=>{
  const {dir,id}=setup(t);const s=new JobStore(dir);
  try{
    s.claim(id);assert.throws(()=>s.claim(id),/already running/);
    assert.throws(()=>s.remove(id),/running/);
    assert.throws(()=>s.get('../outside'),/Invalid job ID/);
    s.finish(id,'failed');s.remove(id);assert.throws(()=>s.get(id),/not found/);
  }finally{s.close();}
});

test('crash after finished checkpoint but before application result commit',async t=>{
  const {dir,id}=setup(t);
  const child=spawn(process.execPath,[fixtureWorker,dir,id,'hang_finished'],{stdio:'ignore'});
  const exited=once(child,'exit');
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  let ready=false;
  for(let i=0;i<400;i++){
    const current=inspect(dir,id);
    if(current.checkpoint?.phase==='finished'){ready=true;break;}
    if(child.exitCode!==null)break;
    await delay(50);
  }
  assert.equal(ready,true);child.kill('SIGKILL');await exited;
  const done=await runJob(id,{storeDir:dir,bridge:()=>{throw Error('No repeated steps allowed');}});
  assert.equal(done.status,'completed');assert.equal(done.report.risk,'high');assert.equal(done.attempts,1);
});

test('Python bridge transports Arabic literally even with a non-UTF-8 Windows-style code page',()=>{
  const bridgeFile=fileURLToPath(new URL('../bridge.py',import.meta.url));
  for (const codePage of ['cp1252','cp1256']) {
    const invoke=(op,detection)=>{
      const result=spawnSync(process.env.PYTHON||'python',[bridgeFile],{
        env:{...process.env,PYTHONIOENCODING:codePage,PYTHONUTF8:'0'},
        input:JSON.stringify({op,message:arabic,detection}),encoding:'utf8',
      });
      assert.equal(result.status,0,result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(invoke('validate'),{ok:true,value:{message:arabic}},codePage);
    const report=invoke('report',detected('upfront_fee','دفع 300 جنيه لتحديد ميعاد مقابلة التدريب').value);
    assert.equal(report.ok,true,codePage);
    assert.equal(report.value.risk,'high',codePage);
    assert.equal(report.value.indicators[0].evidence,'دفع 300 جنيه لتحديد ميعاد مقابلة التدريب',codePage);
  }
});
