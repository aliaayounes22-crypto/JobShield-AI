// Test only: a separate process uses a loopback REST contract double, no live provider.
import { CloudStore } from '../cloud-store.mjs';
import { runJob,pythonBridge } from '../workflow.mjs';
const [url,id,mode,token]=process.argv.slice(2);
const command=async(...args)=>{
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});
  if(!res.ok)throw Error('Fixture storage error');
  return (await res.json()).result;
};
const store=new CloudStore({command,token});
const keepAlive=setInterval(()=>{},1000);
const message='مطلوب دفع رسوم التسجيل قبل المقابلة.';
try{
  const done=await runJob(id,{storeFactory:()=>store,journalStore:store.journal(id),bridge:async(op,m,d)=>{
    if(op==='extract'){
      if(mode==='resume')throw Error('Extraction must not repeat');
      return {ok:true,value:{indicators:[{category:'upfront_fee',evidence:'دفع رسوم التسجيل قبل المقابلة'}]}};
    }
    return pythonBridge(op,m,d);
  },pauseAfterExtraction:mode==='pause',afterCheckpoint:async c=>{if(mode==='interrupt'&&c.completedNodeIds.includes('extract_indicators'))process.kill(process.pid,'SIGKILL');},beforeReport:async()=>{if(mode==='hang')await new Promise(()=>{});}});
  if(!['completed','paused'].includes(done.status))process.exitCode=1;
}catch{process.exitCode=1;}
finally{clearInterval(keepAlive);}
