// Test-only worker. The production CLI/server cannot select these fixtures.
import { runJob, pythonBridge } from '../workflow.mjs';
const [dir,id,mode]=process.argv.slice(2);
const bridge=async(op,message,detection)=>{
  if(op!=='extract')return pythonBridge(op,message,detection);
  if(mode==='resume')throw new Error('Extraction must not run again');
  return {ok:true,value:{indicators:[{category:'upfront_fee',evidence:'pay a refundable processing fee of 150 EGP'}]}};
};
const result=await runJob(id,{storeDir:dir,bridge,pauseAfterExtraction:mode==='pause',
  beforeReport: mode==='hang'?()=>new Promise(()=>setInterval(()=>{},1000)):()=>{},
  afterCheckpoint: mode==='hang_finished'? cp=>cp.phase==='finished'?new Promise(()=>setInterval(()=>{},1000)):undefined:()=>{}});
console.log(JSON.stringify({status:result.status,attempts:result.attempts,risk:result.report?.risk}));
