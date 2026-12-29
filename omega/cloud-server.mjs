// Isolated hosted preview. Local server and original Vercel endpoints are unchanged.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { randomBytes,randomUUID,timingSafeEqual } from 'node:crypto';
import { CloudStore } from './cloud-store.mjs';
import { hash,validId } from './store.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const workerFile=fileURLToPath(new URL('./cloud-worker.mjs',import.meta.url));
const assets={
  '/assets/style.css':['web/style.css','text/css'],
  '/assets/app.js':['web/app.js','text/javascript'],
  '/assets/omega.js':['omega/ui.js','text/javascript'],
  '/assets/omega.css':['omega/ui.css','text/css'],
  '/api/metrics':['reports/public_metrics.json','application/json']
};
const header={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Strict-Transport-Security':'max-age=31536000',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"};
const page=requestBound=>readFileSync(root+'web/index.html','utf8')
  .replace('</head>','<link rel="stylesheet" href="/assets/omega.css"><script src="/assets/omega.js" defer></script></head>')
  .replace('<body','<body data-omega-hosted="true"'+(requestBound?' data-omega-request-bound="true"':''))
  .replace('Local workspace','Omega · hosted candidate')
  .replace('Gemini + Python<small>Evidence validation','Gemini + Python + Omega<small>Durable execution')
  .replace('Live hosted tracing is pending platform access.','Original Future AGI tracing and frozen evaluations are documented in the repository.');
const statuses=new Set(['queued','paused','interrupted','failed']);
const readable=new Set(['Job not found.','Enter 1–20,000 characters.','Daily demo capacity reached.','No active worker to pause.','No active worker to interrupt.','Cannot delete a running job.','Concurrent update; retry.']);
export function createCloudServer({store=new CloudStore(),hostname=process.env.RENDER_EXTERNAL_HOSTNAME,hostnames=null,requestBound=false,requestLimitMs=95000,accessCode=process.env.DEMO_ACCESS_CODE,hasKey=()=>!!process.env.GEMINI_API_KEY?.trim(),launchWorker=null}={}){
  const allowed=new Set((hostnames||[hostname]).filter(x=>typeof x==='string'&&/^[a-z0-9.-]+$/.test(x)));
  if(!allowed.size||!accessCode||accessCode.length<20)throw Error('Configure hosted demo hostname and access code.');
  const auth=hash('judge:'+accessCode);
  const workers=new Map();
  function write(res,status,data,mime='application/json',extra={}){
    res.writeHead(status,{...header,...extra,'Content-Type':mime+'; charset=utf-8'});
    res.end(typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
  }
  function authenticated(req){
    const match=req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/=]{1,4096})$/i);
    if(!match)return false;
    try{return timingSafeEqual(Buffer.from(auth,'hex'),Buffer.from(hash(Buffer.from(match[1],'base64').toString('utf8')),'hex'));}catch{return false;}
  }
  function ownerCookie(req,res){
    let value=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('js_omega_session='))?.slice('js_omega_session='.length);
    if(!value||!/^[a-f0-9]{64}$/.test(value)){
      value=randomBytes(32).toString('hex');
      res.setHeader('Set-Cookie','js_omega_session='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400');
    }
    return hash(value);
  }
  async function body(req){
    if(!req.headers['content-type']?.toLowerCase().startsWith('application/json'))throw Error('JSON required.');
    const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>160000)throw Error('Message too large.');chunks.push(c);}
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!data||typeof data!=='object'||Array.isArray(data))throw Error('JSON required.');
    return data;
  }
  const view=async(id,owner)=>({...await store.snapshot(id,owner),workerActive:workers.has(id)});
  // In Vercel's request-scoped container, await the worker rather than assuming
  // an asynchronous background process will keep running after the response.
  function start(id,mode,res=null){
    if(workers.has(id)||workers.size>=2)throw Error('Finish an active worker first.');
    const token=randomUUID();
    const child=launchWorker?launchWorker(id,token,mode==='pause',mode):spawn(process.execPath,[workerFile,id,token,mode],{stdio:'ignore',detached:true,env:process.env});
    workers.set(id,{child,token});
    let polling=false,settled=false,watch=null,deadline=null;
    let resolveDone;
    const done=new Promise(resolve=>{resolveDone=resolve;});
    function cancel(){if(!settled)stop(child);}
    if(requestBound){
      deadline=setTimeout(cancel,requestLimitMs);
      res?.once('close',cancel);
      watch=setInterval(async()=>{
        if(polling||settled)return;polling=true;
        try{
          const row=await store.get(id);
          if(row.worker===token&&row.interrupt_requested)cancel();
        }catch{/* Expired leases and failed writes fail closed. */}
        finally{polling=false;}
      },1000);
    }
    const exit=async()=>{
      if(settled)return;settled=true;
      if(watch)clearInterval(watch);if(deadline)clearTimeout(deadline);
      res?.removeListener('close',cancel);
      try{await store.release(id,token);}catch{/* Lease expiry allows recovery if storage is unavailable. */}
      workers.delete(id);resolveDone();
    };
    child.once('exit',exit);child.once('error',exit);
    return done;
  }
  function stop(child){
    if(launchWorker)child.kill('SIGKILL');
    else {try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}}
  }
  const server=createServer(async(req,res)=>{
    // Render's HTTP health probe need not expose any secrets or job data.
    if(req.method==='GET'&&req.url==='/healthz')return write(res,200,{ok:true});
    if(!allowed.has(req.headers.host))return write(res,403,{error:'Invalid host.'});
    if(!authenticated(req))return write(res,401,{error:'Demo access required.'},'application/json',{'WWW-Authenticate':'Basic realm="JobShield Omega preview", charset="UTF-8"'});
    const origin='https://'+req.headers.host,owner=ownerCookie(req,res),path=new URL(req.url,origin).pathname;
    try{
      if(req.method==='GET'){
        if(path==='/')return write(res,200,page(requestBound),'text/html');
        if(assets[path]){const [file,mime]=assets[path];return write(res,200,readFileSync(root+file),mime);}
        if(path==='/api/status')return write(res,200,{mode:'Omega + Gemini + Python',local:false,keyConfigured:hasKey()});
        const match=path.match(/^\/api\/omega\/jobs\/([a-f0-9-]+)$/);
        if(match&&validId(match[1]))return write(res,200,await view(match[1],owner));
        return write(res,404,{error:'Not found.'});
      }
      if(req.method!=='POST')return write(res,405,{error:'POST required.'});
      if(req.headers.origin!==origin)return write(res,403,{error:'Same-origin request required.'});
      const data=await body(req);
      if(path==='/api/omega/jobs'){
        if(!hasKey())return write(res,503,{error:'Demo provider configuration incomplete.'});
        if(workers.size>=2)return write(res,409,{error:'Finish an active worker first.'});
        if(data.syntheticConsent!==true)return write(res,400,{error:'Confirm the message is synthetic or fully redacted.'});
        const id=await store.create(data.message,owner);
        try{if(!requestBound)start(id,data.pauseAfterExtraction===true?'pause':'run');}catch{/* Saved queued job can be resumed. */}
        return write(res,202,await view(id,owner));
      }
      const match=path.match(/^\/api\/omega\/jobs\/([a-f0-9-]+)\/(run|resume|pause|interrupt|delete)$/);
      if(!match||!validId(match[1]))return write(res,404,{error:'Not found.'});
      const [,id,action]=match,job=await view(id,owner);
      if(action==='resume'||action==='run'){
        if(!hasKey())return write(res,503,{error:'Demo provider configuration incomplete.'});
        if(!statuses.has(job.status)||job.workerActive||workers.size>=2)return write(res,409,{error:'The job is not ready to resume.'});
        if(action==='run'&&!requestBound)return write(res,404,{error:'Not found.'});
        const mode=action==='run'&&job.status==='queued'?(data.interruptAfterExtraction===true?'interrupt':data.pauseAfterExtraction===true?'pause':'run'):'run';
        const done=start(id,mode,requestBound?res:null);
        if(requestBound){await done;if(res.destroyed)return;}
      }else if(action==='pause')await store.requestPause(id,owner);
      else if(action==='interrupt'){
        const worker=workers.get(id);
        if(requestBound){await store.requestInterrupt(id,owner);if(worker)stop(worker.child);}
        else {if(!worker||job.status!=='running')return write(res,409,{error:'No active worker owned by this server.'});stop(worker.child);}
      }else if(action==='delete'){
        if(workers.has(id))return write(res,409,{error:'Stop the worker first.'});
        await store.remove(id,owner);return write(res,200,{deleted:true});
      }
      return write(res,202,await view(id,owner));
    }catch(error){
      const msg=readable.has(error.message)?error.message:'Request could not be completed safely.';
      return write(res,msg==='Job not found.'?404:msg==='Daily demo capacity reached.'?429:400,{error:msg});
    }
  });
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const requestBound=process.env.JOBSHIELD_VERCEL==='1';
  const hostnames=requestBound?[process.env.VERCEL_PROJECT_PRODUCTION_URL,process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL,process.env.JOBSHIELD_HOSTNAME]:null;
  const server=createCloudServer({requestBound,hostnames});
  server.listen(Number(process.env.PORT||(requestBound?8080:10000)),'0.0.0.0',()=>console.log('JobShield hosted candidate ready.'));
}
