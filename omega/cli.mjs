// Local command-line entry point. Credentials are read only from the private environment.
import { readFileSync } from 'node:fs';
import { JobStore, defaultDir } from './store.mjs';
import { runJob } from './workflow.mjs';
process.umask(0o077);
const [command,idOrFlag,...rest]=process.argv.slice(2);
const storeDir=defaultDir();
function withStore(fn){const s=new JobStore(storeDir);try{return fn(s);}finally{s.close();}}
function needKey(){if(!process.env.GEMINI_API_KEY?.trim())throw Error('Set GEMINI_API_KEY privately in the environment.');}
try{
  let result;
  if(command==='start'){
    needKey();
    const message=readFileSync(0,'utf8');
    const id=withStore(s=>s.create(message));
    console.error('Job ID:',id);
    result=await runJob(id,{storeDir,pauseAfterExtraction:idOrFlag==='--pause-after-extraction'});
  } else if(command==='worker'){
    needKey();result=await runJob(idOrFlag,{storeDir,pauseAfterExtraction:rest.includes('--pause-after-extraction')});
  } else if(command==='resume'){
    needKey();result=await runJob(idOrFlag,{storeDir});
  } else if(command==='status'){
    result=withStore(s=>s.snapshot(idOrFlag));
  } else if(command==='pause'){
    withStore(s=>s.requestPause(idOrFlag));result=withStore(s=>s.snapshot(idOrFlag));
  } else if(command==='delete'){
    withStore(s=>s.remove(idOrFlag));result={deleted:true};
  } else {
    console.error('Usage: node omega/cli.mjs start [--pause-after-extraction] < message.txt | status ID | pause ID | resume ID | delete ID');
    process.exitCode=2;
  }
  if(result){console.log(JSON.stringify(result,null,2));if(result.status==='failed')process.exitCode=1;}
} catch(error) {
  // Do not print raw provider errors or keys.
  console.error(['Set GEMINI_API_KEY privately in the environment.','Invalid job ID.','Job not found.','Job already running.',
    'Enter 1–20,000 characters.','Cannot delete a running job.','No active worker to pause.'].includes(error.message)?error.message:'Operation failed safely. Inspect job status; no assessment is implied.');
  process.exitCode=1;
}
