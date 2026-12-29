// Child process entrypoint: real Omega, real Python validation, durable external journal.
import { CloudStore } from './cloud-store.mjs';
import { runJob } from './workflow.mjs';
const [id,token,pause]=process.argv.slice(2);
const store=new CloudStore({token});
let heartbeatBusy=false;
const heartbeat=setInterval(async()=>{
  if(heartbeatBusy)return;
  heartbeatBusy=true;
  try{await store.heartbeat(id);}catch{/* A stale worker cannot write; storage operations fail closed. */}
  finally{heartbeatBusy=false;}
},15000);
heartbeat.unref();
try{
  await runJob(id,{storeFactory:()=>store,journalStore:store.journal(id),pauseAfterExtraction:pause==='pause'});
}catch{process.exitCode=1;}
finally{clearInterval(heartbeat);}
