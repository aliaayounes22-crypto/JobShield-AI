// Actual Omega graph runner with durable checkpoints and native drain/resume.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import {
  AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineWorkflow, inputStep,
  toolStep, outputStep, tool, FileOmegaDurableTaskJournalStore
} from '@future-agi/omega-core';
import { JobStore } from './store.mjs';

const bridgeFile=fileURLToPath(new URL('./bridge.py',import.meta.url));
export function pythonBridge(op,message,detection) {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.PYTHON || 'python',[bridgeFile],{stdio:['pipe','pipe','ignore'],windowsHide:true});
    let output='', settled=false;
    const done=(err,result)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(result);};
    const timer=setTimeout(()=>{child.kill();done(new Error('bridge_timeout'));},75_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',data=>{output+=data;if(output.length>1_000_000){child.kill();done(new Error('bridge_output_limit'));}});
    child.on('error',()=>done(new Error('bridge_unavailable')));
    child.stdin.on('error',()=>done(new Error('bridge_input_failed')));
    child.on('close',code=>{
      if(code!==0)return done(new Error('bridge_failed'));
      try {const result=JSON.parse(output);if(typeof result.ok!=='boolean')throw Error();done(null,result);}
      catch {done(new Error('bridge_invalid_response'));}
    });
    child.stdin.end(JSON.stringify({op,message,detection}));
  });
}
export const workflow=defineWorkflow({
  id:'jobshield-durable-v1',
  name:'JobShield recruitment safety assessment',
  steps:[
    inputStep(),
    toolStep('validate_input','validate_input',{arguments:{message:'{{input.message}}'}}),
    toolStep('extract_indicators','extract_indicators',{arguments:{message:'{{nodes.validate_input.content.message}}'}}),
    toolStep('validate_and_report','validate_and_report',{arguments:{
      message:'{{nodes.validate_input.content.message}}', detection:'{{nodes.extract_indicators.content}}'}}),
    outputStep('final',{inputFrom:'nodes.validate_and_report.content'})
  ]
}).workflow;

const annotation={readOnly:true,idempotent:true,risk:'low'};
const schema=(properties,required)=>({type:'object',properties,required,additionalProperties:false});
const messageSchema={type:'string'};
function unwrap(result){
  if(!result?.ok) throw new Error(result?.code || 'analysis_rejected');
  return result.value;
}
export async function runJob(id,{
  storeDir, bridge=pythonBridge, pauseAfterExtraction=false, retryDelays=[1000,3000],
  afterCheckpoint=async()=>{},beforeReport=async()=>{}, storeFactory=()=>new JobStore(storeDir), journalStore=null
}={}) {
  const store=storeFactory(); let claimed=false; let extractionFailure=null;
  try {
    const job=await store.claim(id);
    if(job.status==='completed')return await store.snapshot(id);
    claimed=true;
    const drain=new AbortController();
    const registry=new ToolRegistry();
    registry.register(tool({
      name:'validate_input',description:'Validate the submitted recruitment message as untrusted text.',
      inputSchema:schema({message:messageSchema},['message']),annotations:annotation,
      execute:async({message})=>unwrap(await bridge('validate',message))
    }));
    registry.register(tool({
      name:'extract_indicators',description:'Extract evidence-backed indicators using the existing Gemini detector.',
      inputSchema:schema({message:messageSchema},['message']),annotations:{...annotation,openWorld:true},
      execute:async({message})=>{
        for(let i=0;;i++){
          await store.event(id,'provider.attempt','extract_indicators',{attempt:i+1});
          const result=await bridge('extract',message);
          if(result.ok)return result.value;
          if(!result.retryable||i>=retryDelays.length){extractionFailure=result.code;return unwrap(result);}
          await store.event(id,'provider.retry','extract_indicators',{attempt:i+1,code:result.code});
          await delay(retryDelays[i]);
        }
      }
    }));
    registry.register(tool({
      name:'validate_and_report',description:'Apply the frozen Python evidence checks, risk calculation and advice.',
      inputSchema:schema({message:messageSchema,detection:{type:'object'}},['message','detection']),annotations:annotation,
      execute:async({message,detection})=>{await beforeReport();return unwrap(await bridge('report',message,detection));}
    }));
    const runner=new AgentWorkflowRunner({
      runtime:new OmegaRuntime({tools:registry}),
      journal:{store:journalStore||new FileOmegaDurableTaskJournalStore(store.journalPath(id)),runId:id},
      maxSupersteps:12, maxConcurrency:1,
      onEvent:async event=>{
        if(event.kind==='workflow.checkpointed'){
          await store.checkpoint(id,event);
          await afterCheckpoint(event.checkpoint);
          const pauseRequested=(await store.get(id)).pause_requested;
          if((pauseAfterExtraction&&event.checkpoint.completedNodeIds.includes('extract_indicators'))||pauseRequested)
            drain.abort();
        } else if(['workflow.started','workflow.step.started','workflow.step.finished','workflow.step.failed','workflow.waiting','workflow.finished','workflow.failed'].includes(event.kind)){
          await store.event(id,event.kind,event.nodeId||null,{omegaRunId:event.workflowRunId});
        }
      }
    });
    const input={input:{message:job.message},sessionId:id,drain:drain.signal};
    const result=job.checkpoint?
      await runner.resume(workflow,input,{checkpoint:JSON.parse(job.checkpoint)}):
      await runner.run(workflow,input);
    if(result.status==='waiting'){
      await store.finish(id,'paused');
    } else if(result.status==='succeeded'||result.status==='completed'){
      const report=result.output;
      if(!report||!['low','medium','high'].includes(report.risk)||report.verification_status!=='not_verified'||!Array.isArray(report.indicators))
        throw new Error('invalid_final_report');
      await store.finish(id,'completed',{report});
    } else {
      await store.finish(id,'failed',{error:extractionFailure||'analysis_not_completed'});
    }
    return await store.snapshot(id);
  } catch(error) {
    if(claimed){
      try{await store.finish(id,'failed',{error:'execution_failed'});}catch{}
    }
    throw error;
  } finally {await store.close();}
}
