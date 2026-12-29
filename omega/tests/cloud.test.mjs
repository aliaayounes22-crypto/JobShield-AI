import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer,request } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { CloudStore,redisRest } from '../cloud-store.mjs';
import { createCloudServer } from '../cloud-server.mjs';
import { runJob,pythonBridge } from '../workflow.mjs';
import { hash } from '../store.mjs';
const message='مطلوب دفع رسوم التسجيل قبل المقابلة.';
const detection={ok:true,value:{indicators:[{category:'upfront_fee',evidence:'دفع رسوم التسجيل قبل المقابلة'}]}};
const bridge=async(op,m,d)=>op==='extract'?detection:pythonBridge(op,m,d);
const owner=hash('one browser'),other=hash('another browser');
// Test double for the Redis REST command contract with atomic CAS/expiry semantics.
// No claim that this is a live Upstash service or a real Redis script execution.
function mockRedis(){
  let time=1000;const data=new Map();
  const get=k=>{const item=data.get(k);if(!item)return null;if(item.exp<=time){data.delete(k);return null;}return item.value;};
  const command=async(cmd,...args)=>{
    if(cmd==='GET')return get(args[0]);
    if(cmd==='SET'){const [k,v,nx,ex,ttl]=args;assert.equal(nx,'NX');assert.equal(ex,'EX');if(get(k)!==null)return null;data.set(k,{value:v,exp:time+ttl*1000});return 'OK';}
    assert.equal(cmd,'EVAL');
    const [script,count,k,a,b]=args;assert.equal(count,1);
    if(script.includes("redis.call('INCR'")){
      const n=Number(get(k)||0);if(n>=a)return 0;
      data.set(k,{value:String(n+1),exp:n===0?time+86400000:data.get(k).exp});return 1;
    }
    if(get(k)!==a)return 0;
    if(script.includes("'KEEPTTL'")){data.set(k,{value:b,exp:data.get(k).exp});return 1;}
    assert.ok(script.includes("redis.call('DEL'"));data.delete(k);return 1;
  };
  return {command,clock:()=>time,advance:ms=>{time+=ms;}};
}
test('remote storage adapter: native Omega pauses, new store resumes same checkpoint, extraction stays one',async()=>{
  const db=mockRedis(),first=new CloudStore(db),id=await first.create(message,owner);
  const paused=await runJob(id,{storeFactory:()=>first,journalStore:first.journal(id),bridge,pauseAfterExtraction:true});
  assert.equal(paused.status,'paused');assert.equal(paused.attempts,1);
  assert.deepEqual(paused.checkpoint.next,['validate_and_report']);
  assert.ok((await first.get(id)).journal.length>0);
  const next=new CloudStore(db);
  const done=await runJob(id,{storeFactory:()=>next,journalStore:next.journal(id),bridge:async(op,m,d)=>{assert.notEqual(op,'extract');return pythonBridge(op,m,d);}});
  assert.equal(done.id,id);assert.equal(done.status,'completed');assert.equal(done.attempts,1);assert.equal(done.report.risk,'high');
  assert.equal(done.report.indicators[0].evidence,'دفع رسوم التسجيل قبل المقابلة');
  await assert.rejects(next.snapshot(id,other),/Job not found/);
  await assert.rejects(next.remove(id,other),/Job not found/);
  await next.remove(id,owner);await assert.rejects(first.get(id),/Job not found/);
});
test('expired lease is reclaimable and previous worker cannot write or remove the new checkpoint',async()=>{
  const db=mockRedis(),first=new CloudStore({...db,leaseMs:100}),id=await first.create(message,owner);
  await first.claim(id);
  const next=new CloudStore({...db,leaseMs:100});
  await assert.rejects(next.claim(id),/already running/);
  db.advance(101);assert.equal((await next.snapshot(id,owner)).status,'interrupted');
  await next.claim(id);
  await assert.rejects(first.event(id,'provider.attempt'),/claim lost/);
  await first.release(id,first.token);assert.equal((await next.snapshot(id,owner)).status,'running');
  await next.finish(id,'paused');db.advance(86400000);
  await assert.rejects(next.get(id),/Job not found/);
});
test('REST command payload and authorization, no secret in output; quota and TTL enforced',async()=>{
  const db=mockRedis();
  const command=redisRest({url:'https://example.invalid',token:'test-token',fetcher:async(url,opts)=>{
    assert.equal(url,'https://example.invalid');assert.equal(opts.headers.Authorization,'Bearer test-token');
    const result=await db.command(...JSON.parse(opts.body));return {ok:true,json:async()=>({result})};
  }});
  const store=new CloudStore({...db,command,dailyLimit:1,ttl:4}),id=await store.create(message,owner);
  await assert.rejects(store.create(message,owner),/Daily demo capacity/);
  db.advance(3000);await store.claim(id);await store.finish(id,'paused');
  db.advance(1001);await assert.rejects(store.get(id),/Job not found/);
});
test('hosted API requires Basic auth, same-origin, explicit redaction consent and isolated browser session',async t=>{
  const db=mockRedis(),store=new CloudStore(db),hostname='candidate.example',accessCode='test-only-long-password';
  const server=createCloudServer({store,hostname,accessCode,hasKey:()=>true,launchWorker:()=>{throw Error('test fixture: no worker');}});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const port=server.address().port;
  const auth='Basic '+Buffer.from('judge:'+accessCode).toString('base64');
  const call=(path,{authorization=auth,cookie,origin='https://'+hostname,data}={})=>new Promise((resolve,reject)=>{
    const headers={Host:hostname,Origin:origin};if(authorization)headers.Authorization=authorization;if(cookie)headers.Cookie=cookie;
    if(data)headers['Content-Type']='application/json';
    const req=request({host:'127.0.0.1',port,path,method:data?'POST':'GET',headers},res=>{
      let s='';res.on('data',c=>s+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:s}));
    });req.on('error',reject);req.end(data?JSON.stringify(data):undefined);
  });
  assert.equal((await call('/',{authorization:''})).status,401);
  const first=await call('/');assert.equal(first.status,200);assert.match(first.text,/data-omega-hosted="true"/);
  const cookie=first.headers['set-cookie'][0].split(';')[0];assert.match(first.headers['set-cookie'][0],/HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await call('/api/omega/jobs',{cookie,origin:'https://bad.example',data:{message,syntheticConsent:true}})).status,403);
  assert.equal((await call('/api/omega/jobs',{cookie,data:{message}})).status,400);
  const created=await call('/api/omega/jobs',{cookie,data:{message,syntheticConsent:true}});
  assert.equal(created.status,202);const {id}=JSON.parse(created.text);
  assert.equal((await call('/api/omega/jobs/'+id,{cookie})).status,200);
  assert.equal((await call('/api/omega/jobs/'+id)).status,404);
  assert.equal((await call('/api/omega/jobs/'+id+'/delete',{cookie,data:{}})).status,200);
});

test('external REST contract double survives hard worker termination and new process resumes',async t=>{
  const db=mockRedis(),store=new CloudStore(db),id=await store.create(message,owner);
  const mockServer=createServer(async(req,res)=>{
    try{
      const chunks=[];for await(const c of req)chunks.push(c);
      const args=JSON.parse(Buffer.concat(chunks).toString('utf8')),result=await db.command(...args);
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({result}));
    }catch{res.writeHead(500);res.end();}
  });
  mockServer.listen(0,'127.0.0.1');await once(mockServer,'listening');t.after(()=>mockServer.close());
  const url='http://127.0.0.1:'+mockServer.address().port;
  const file=fileURLToPath(new URL('./cloud-fixture-worker.mjs',import.meta.url)),token=randomUUID();
  const child=spawn(process.execPath,[file,url,id,'hang',token],{stdio:'ignore'});
  const exited=once(child,'exit');t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  let ready=false;
  for(let i=0;i<200;i++){
    const s=await store.snapshot(id,owner);
    if(s.checkpoint?.completed.includes('extract_indicators')&&s.events.some(e=>e.node==='validate_and_report'&&e.kind==='workflow.step.started')){ready=true;break;}
    if(child.exitCode!==null)break;
    await delay(50);
  }
  assert.ok(ready,'saved extraction checkpoint and reached next tool');
  child.kill('SIGKILL');assert.equal((await exited)[1],'SIGKILL');
  // Same release used by cloud supervisor, not a manual edit to the checkpoint.
  await store.release(id,token);
  assert.equal((await store.snapshot(id,owner)).status,'interrupted');
  const restarted=spawn(process.execPath,[file,url,id,'resume',randomUUID()],{stdio:'ignore'});
  t.after(()=>{if(restarted.exitCode===null&&restarted.signalCode===null)restarted.kill('SIGKILL');});
  assert.equal((await once(restarted,'exit'))[0],0);
  const s=await store.snapshot(id,owner);
  assert.equal(s.status,'completed');assert.equal(s.attempts,1);assert.equal(s.report.risk,'high');
  assert.equal(s.events.filter(e=>e.kind==='workflow.step.started'&&e.node==='extract_indicators').length,1);
});

test('Vercel request-bound worker: create returns saved job, deliberate SIGKILL at extraction, resume via second instance',async t=>{
  const db=mockRedis(),store=new CloudStore(db);
  const mockServer=createServer(async(req,res)=>{
    try{
      const chunks=[];for await(const c of req)chunks.push(c);
      const result=await db.command(...JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({result}));
    }catch{res.writeHead(500);res.end();}
  });
  mockServer.listen(0,'127.0.0.1');await once(mockServer,'listening');t.after(()=>mockServer.close());
  const url='http://127.0.0.1:'+mockServer.address().port;
  const fixture=fileURLToPath(new URL('./cloud-fixture-worker.mjs',import.meta.url));
  const hostname='omega-candidate.example',accessCode='fixture-only-long-password';
  const children=[],modes=[];
  function make(override){
    return createCloudServer({store:new CloudStore(db),hostnames:[hostname,'preview.example'],requestBound:true,requestLimitMs:20000,accessCode,hasKey:()=>true,launchWorker:(id,token,pause,mode)=>{
      const picked=override||mode;modes.push(picked);
      const child=spawn(process.execPath,[fixture,url,id,picked,token],{stdio:'ignore'});
      children.push(child);return child;
    }});
  }
  const first=make(null),second=make('resume');
  for(const s of [first,second]){s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>s.close());}
  t.after(()=>children.forEach(c=>{if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL');}));
  const auth='Basic '+Buffer.from('judge:'+accessCode).toString('base64');
  const call=(server,path,{cookie='',data}={})=>new Promise((resolve,reject)=>{
    const headers={Host:hostname,Origin:'https://'+hostname,Authorization:auth,Cookie:cookie};
    if(data)headers['Content-Type']='application/json';
    const req=request({host:'127.0.0.1',port:server.address().port,path,method:data?'POST':'GET',headers},res=>{
      let s='';res.on('data',c=>s+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:s}));
    });req.on('error',reject);req.end(data?JSON.stringify(data):undefined);
  });
  const page=await call(first,'/');assert.match(page.text,/data-omega-request-bound="true"/);
  const cookie=page.headers['set-cookie'][0].split(';')[0];
  const created=await call(first,'/api/omega/jobs',{cookie,data:{message,syntheticConsent:true}});
  assert.equal(created.status,202);const job=JSON.parse(created.text);assert.equal(job.status,'queued');assert.equal(modes.length,0);
  const stopped=await call(first,'/api/omega/jobs/'+job.id+'/run',{cookie,data:{interruptAfterExtraction:true}});
  assert.equal(stopped.status,202);const saved=JSON.parse(stopped.text);
  assert.equal(saved.status,'interrupted');assert.equal(saved.attempts,1);assert.deepEqual(saved.checkpoint.next,['validate_and_report']);
  assert.equal(children[0].signalCode,'SIGKILL');
  const restored=await call(second,'/api/omega/jobs/'+job.id,{cookie});assert.equal(JSON.parse(restored.text).status,'interrupted');
  const complete=await call(second,'/api/omega/jobs/'+job.id+'/resume',{cookie,data:{}});
  assert.equal(complete.status,202);const result=JSON.parse(complete.text);
  assert.equal(result.status,'completed');assert.equal(result.attempts,1);assert.equal(result.report.risk,'high');assert.equal(result.id,job.id);
  assert.deepEqual(modes,['interrupt','resume']);
  assert.equal((await store.get(job.id)).events.filter(e=>e.kind==='provider.attempt').length,1);
});

test('Vercel distributed interruption flag is owner-scoped and reset on resume',async()=>{
  const db=mockRedis(),a=new CloudStore(db),id=await a.create(message,owner);
  await a.claim(id);
  const b=new CloudStore(db);
  await assert.rejects(b.requestInterrupt(id,other),/Job not found/);
  await b.requestInterrupt(id,owner);
  assert.equal((await a.get(id)).interrupt_requested,1);
  assert.equal((await b.snapshot(id,owner)).interruptRequested,true);
  await a.release(id,a.token);
  assert.equal((await b.snapshot(id,owner)).status,'interrupted');
  await b.claim(id);assert.equal((await b.get(id)).interrupt_requested,0);
});
