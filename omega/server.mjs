// LOCAL ONLY. Reuses the existing JobShield interface and all report rendering.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JobStore,defaultDir,validId } from './store.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url));
const paths={
  '/assets/style.css':['web/style.css','text/css'],
  '/assets/app.js':['web/app.js','text/javascript'],
  '/assets/omega.js':['omega/ui.js','text/javascript'],
  '/assets/omega.css':['omega/ui.css','text/css'],
  '/api/metrics':['reports/public_metrics.json','application/json']
};
const goodStatuses=new Set(['queued','paused','interrupted','failed']);
const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
};
const html=()=>readFileSync(root+'web/index.html','utf8')
  .replace('</head>','<link rel="stylesheet" href="/assets/omega.css"><script src="/assets/omega.js" defer></script></head>')
  .replace('Local workspace','Omega · local preview')
  .replace('Gemini + Python<small>Evidence validation','Gemini + Python + Omega<small>Durable execution')
  .replace('Live hosted tracing is pending platform access.','The original hosted Future AGI trace and saved evaluation scores are documented in the repository.');
export function createOmegaServer({dir=defaultDir(),port=8766,launchWorker=null,hasKey=()=>!!process.env.GEMINI_API_KEY?.trim()}={}){
  const store=new JobStore(dir), workers=new Map();
  const snapshot=id=>({...store.snapshot(id),workerActive:workers.has(id)});
  function startWorker(id,pause){
    if(workers.has(id))throw Error('Worker already starting.');
    const child=launchWorker?launchWorker(id,pause,dir):spawn(process.execPath,[cli,'worker',id,...(pause?['--pause-after-extraction']:[])],{
      stdio:'ignore',env:{...process.env,JOBSHIELD_OMEGA_DIR:dir},windowsHide:true
    });
    workers.set(id,child);
    const release=()=>workers.delete(id);
    child.once('exit',release);child.once('error',release);
  }
  function write(res,status,body,mime='application/json'){
    const data=typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body);
    res.writeHead(status,{...headers,'Content-Type':mime+'; charset=utf-8'});res.end(data);
  }
  async function readBody(req){
    if(!req.headers['content-type']?.toLowerCase().startsWith('application/json'))throw Error('JSON required.');
    const chunks=[];let bytes=0;
    for await(const chunk of req){bytes+=chunk.length;if(bytes>160000)throw Error('Message too large.');chunks.push(chunk);}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  const server=createServer(async(req,res)=>{
    const actualPort=server.address().port,host=req.headers.host;
    const validHosts=new Set(['127.0.0.1:'+actualPort,'localhost:'+actualPort]);
    if(!validHosts.has(host))return write(res,403,{error:'Localhost required.'});
    const path=new URL(req.url,'http://'+host).pathname;
    if(req.method==='GET'){
      if(path==='/')return write(res,200,html(),'text/html');
      if(paths[path]){const [file,mime]=paths[path];return write(res,200,readFileSync(root+file),mime);}
      if(path==='/api/status')return write(res,200,{mode:'Omega + Gemini + Python',local:true,keyConfigured:hasKey()});
      const match=path.match(/^\/api\/omega\/jobs\/([a-f0-9-]+)$/);
      if(match&&validId(match[1])){
        try{return write(res,200,snapshot(match[1]));}catch{return write(res,404,{error:'Job not found.'});}
      }
      return write(res,404,{error:'Not found.'});
    }
    if(req.method!=='POST')return write(res,405,{error:'POST required.'});
    if(req.headers.origin!=='http://'+host)return write(res,403,{error:'Same-origin request required.'});
    try {
      const data=await readBody(req);
      if(path==='/api/omega/jobs'){
        if(!hasKey())return write(res,503,{error:'Set GEMINI_API_KEY privately before starting the local server.'});
        if(workers.size)return write(res,409,{error:'Finish the active worker first.'});
        const id=store.create(data.message);
        startWorker(id,data.pauseAfterExtraction===true);
        return write(res,202,snapshot(id));
      }
      const match=path.match(/^\/api\/omega\/jobs\/([a-f0-9-]+)\/(resume|pause|interrupt|delete)$/);
      if(!match||!validId(match[1]))return write(res,404,{error:'Not found.'});
      const [,id,action]=match, job=snapshot(id);
      if(action==='resume'){
        if(!hasKey())return write(res,503,{error:'Set GEMINI_API_KEY before resuming.'});
        if(!goodStatuses.has(job.status)||workers.size)return write(res,409,{error:'The job is not ready to resume.'});
        startWorker(id,false);
      }else if(action==='pause'){
        store.requestPause(id);
      }else if(action==='interrupt'){
        const child=workers.get(id);
        if(!child||job.status!=='running')return write(res,409,{error:'No active worker owned by this server.'});
        child.kill('SIGKILL');
      }else if(action==='delete'){
        if(workers.has(id))return write(res,409,{error:'Stop the worker first.'});
        store.remove(id);return write(res,200,{deleted:true});
      }
      return write(res,202,snapshot(id));
    }catch(error){
      return write(res,400,{error:['Enter 1–20,000 characters.','No active worker to pause.','Cannot delete a running job.'].includes(error.message)?error.message:'Request could not be completed safely.'});
    }
  });
  server.on('close',()=>store.close());
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077);
  const port=Number(process.env.PORT||8766);
  const server=createOmegaServer({port});
  server.listen(port,'127.0.0.1',()=>console.log('JobShield Omega local preview: http://127.0.0.1:'+server.address().port));
}
