import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createOmegaServer } from '../server.mjs';
const fixtureWorker=fileURLToPath(new URL('./fixture-worker.mjs',import.meta.url));
test('local HTTP UI/API: start, pause at checkpoint, refresh status, resume and delete',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'jobshield-omega-http-')),children=[];
  const server=createOmegaServer({dir,hasKey:()=>true,launchWorker:(id,pause)=>{
    const child=spawn(process.execPath,[fixtureWorker,dir,id,pause?'pause':'resume'],{stdio:'ignore'});children.push(child);return child;
  }});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL');await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const req=(path,body,origin=base)=>fetch(base+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
  assert.match(await (await req('/')).text(),/omega\.js/);
  assert.equal((await req('/assets/omega.js')).status,200);
  assert.equal((await req('/api/metrics')).status,200);
  assert.equal((await req('/api/omega/jobs',{},'https://untrusted.example')).status,403);
  const created=await req('/api/omega/jobs',{message:'Before the internship interview, pay a refundable processing fee of 150 EGP.',pauseAfterExtraction:true});
  assert.equal(created.status,202);const {id}=await created.json();
  const path='/api/omega/jobs/'+id;
  async function waitFor(target){for(let i=0;i<200;i++){const s=await(await req(path)).json();if(s.status===target&&!s.workerActive)return s;if(s.status==='failed')throw Error('Worker failed');await delay(100);}throw Error('Timeout: '+target);}
  const paused=await waitFor('paused');assert.equal(paused.attempts,1);
  assert.deepEqual(paused.checkpoint.next,['validate_and_report']);
  const resumed=await req(path+'/resume',{});assert.equal(resumed.status,202);
  const done=await waitFor('completed');assert.equal(done.attempts,1);assert.equal(done.report.risk,'high');
  assert.equal((await req(path+'/delete',{})).status,200);
  assert.equal((await req(path)).status,404);
});
