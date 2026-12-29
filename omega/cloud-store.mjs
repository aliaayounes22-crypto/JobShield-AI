// External Redis REST persistence for an isolated hosted demo. No local disk dependency.
// Optimistic compare-and-set preserves exact stored JSON and fences stale workers.
import { randomUUID } from 'node:crypto';
import { InMemoryOmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { WORKFLOW_VERSION, validId, hash } from './store.mjs';

const CAS = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL'); return 1";
const DEL = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; return redis.call('DEL',KEYS[1])";
const QUOTA = "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return 0 end; n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],86400) end; return 1";
const now=()=>new Date().toISOString();
const DEAD='Worker claim lost.';
export function redisRest({url=process.env.UPSTASH_REDIS_REST_URL,token=process.env.UPSTASH_REDIS_REST_TOKEN,fetcher=fetch}={}) {
  if(!url||!token||new URL(url).protocol!=='https:')throw Error('Missing cloud storage configuration.');
  return async (...args)=>{
    const response=await fetcher(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Cloud storage unavailable.');
    const data=await response.json();
    if(data.error||!Object.hasOwn(data,'result'))throw Error('Cloud storage unavailable.');
    return data.result;
  };
}
export class CloudStore {
  constructor({command=redisRest(),token=randomUUID(),clock=Date.now,leaseMs=90000,ttl=86400,namespace='jobshield:omega:demo:v1',dailyLimit=40}={}){
    this.command=command;this.token=token;this.clock=clock;this.leaseMs=leaseMs;this.ttl=ttl;this.namespace=namespace;this.dailyLimit=dailyLimit;
  }
  close(){}
  key(id){if(!validId(id))throw Error('Invalid job ID.');return this.namespace+':job:'+id;}
  alive(row){return row.status==='running'&&row.leaseUntil>this.clock();}
  owned(row){if(!this.alive(row)||row.worker!==this.token)throw Error(DEAD);}
  record(row,kind,node=null,meta={}){
    if(row.events.length>=250)throw Error('Job event limit reached.');
    row.events.push({seq:row.events.length+1,time:now(),kind,node,meta});row.updated_at=now();
  }
  async raw(id){const raw=await this.command('GET',this.key(id));if(raw===null)throw Error('Job not found.');return raw;}
  async get(id){return JSON.parse(await this.raw(id));}
  async update(id,fn){
    for(let attempt=0;attempt<20;attempt++){
      const raw=await this.raw(id),row=JSON.parse(raw);
      const result=await fn(row);
      if(await this.command('EVAL',CAS,1,this.key(id),raw,JSON.stringify(row))===1)return result===undefined?row:result;
    }
    throw Error('Concurrent update; retry.');
  }
  async create(message,owner){
    if(typeof message!=='string'||!message.trim()||[...message].length>20000)throw Error('Enter 1–20,000 characters.');
    if(typeof owner!=='string'||owner.length!==64)throw Error('Invalid session.');
    const allowed=await this.command('EVAL',QUOTA,1,this.namespace+':daily:'+now().slice(0,10),this.dailyLimit);
    if(!allowed)throw Error('Daily demo capacity reached.');
    const id=randomUUID(),stamp=now();
    const row={id,owner,message,input_hash:hash(message),version:WORKFLOW_VERSION,status:'queued',worker:null,leaseUntil:0,pause_requested:0,interrupt_requested:0,checkpoint:null,omega_run_id:null,report:null,error:null,created_at:stamp,updated_at:stamp,events:[],journal:[]};
    this.record(row,'job.created');
    if(await this.command('SET',this.key(id),JSON.stringify(row),'NX','EX',this.ttl)!=='OK')throw Error('Could not save job.');
    return id;
  }
  async claim(id){
    return this.update(id,row=>{
      if(row.version!==WORKFLOW_VERSION||row.input_hash!==hash(row.message))throw Error('Checkpoint input or workflow changed.');
      if(row.status==='completed')return row;
      if(this.alive(row))throw Error('Job already running.');
      if(row.events.filter(e=>e.kind==='provider.attempt').length>=5&&!(row.checkpoint&&JSON.parse(row.checkpoint).completedNodeIds.includes('extract_indicators')))throw Error('Retry limit reached.');
      row.status='running';row.worker=this.token;row.leaseUntil=this.clock()+this.leaseMs;row.pause_requested=0;row.interrupt_requested=0;row.error=null;
      this.record(row,row.checkpoint?'job.resumed':'job.started');
    });
  }
  async heartbeat(id){await this.update(id,row=>{this.owned(row);row.leaseUntil=this.clock()+this.leaseMs;});}
  async requestPause(id,owner){await this.update(id,row=>{
    if(row.owner!==owner)throw Error('Job not found.');
    if(!this.alive(row))throw Error('No active worker to pause.');
    row.pause_requested=1;this.record(row,'job.pause_requested');
  });}
  async requestInterrupt(id,owner){await this.update(id,row=>{
    if(row.owner!==owner)throw Error('Job not found.');
    if(!this.alive(row))throw Error('No active worker to interrupt.');
    if(!row.interrupt_requested){row.interrupt_requested=1;this.record(row,'job.interrupt_requested');}
  });}
  async event(id,kind,node=null,meta={}){
    await this.update(id,row=>{
      this.owned(row);
      if(kind==='provider.attempt'&&row.events.filter(e=>e.kind===kind).length>=5)throw Error('Retry limit reached.');
      this.record(row,kind,node,meta);
    });
  }
  async checkpoint(id,event){
    await this.update(id,row=>{
      this.owned(row);const c=event.checkpoint;
      row.checkpoint=JSON.stringify(c);row.omega_run_id=event.workflowRunId;
      this.record(row,'workflow.checkpointed',null,{checkpointId:c.id,phase:c.phase,completed:c.completedNodeIds,next:c.nextNodeIds,superstep:c.superstep,omegaRunId:event.workflowRunId});
    });
  }
  async finish(id,status,{report=null,error=null}={}){
    await this.update(id,row=>{
      this.owned(row);row.status=status;row.worker=null;row.leaseUntil=0;row.pause_requested=0;row.interrupt_requested=0;row.report=report;row.error=error;this.record(row,'job.'+status);
    });
  }
  async release(id,token){
    await this.update(id,row=>{
      if(row.status==='running'&&row.worker===token){row.status='interrupted';row.worker=null;row.leaseUntil=0;row.pause_requested=0;row.interrupt_requested=0;this.record(row,'job.interrupted');}
    });
  }
  async snapshot(id,owner=null){
    const row=await this.get(id);if(owner!==null&&row.owner!==owner)throw Error('Job not found.');
    const c=row.checkpoint?JSON.parse(row.checkpoint):null;
    return {id,status:row.status==='running'&&!this.alive(row)?'interrupted':row.status,omegaRunId:row.omega_run_id,
      checkpoint:c?{id:c.id,phase:c.phase,completed:c.completedNodeIds,next:c.nextNodeIds,superstep:c.superstep}:null,
      report:row.report,error:row.error,pauseRequested:!!row.pause_requested,interruptRequested:!!row.interrupt_requested,
      attempts:row.events.filter(e=>e.kind==='provider.attempt').length,events:row.events,createdAt:row.created_at,updatedAt:row.updated_at};
  }
  async remove(id,owner){
    const raw=await this.raw(id),row=JSON.parse(raw);
    if(row.owner!==owner)throw Error('Job not found.');
    if(this.alive(row))throw Error('Cannot delete a running job.');
    if(await this.command('EVAL',DEL,1,this.key(id),raw)!==1)throw Error('Concurrent update; retry.');
  }
  // Replay records through Omega's own validation/merging implementation.
  journal(id){
    const hydrate=async row=>{
      const memory=new InMemoryOmegaDurableTaskJournalStore();
      for(const record of row.journal)await memory.save(record);
      return memory;
    };
    return {
      save:input=>this.update(id,async row=>{
        this.owned(row);const memory=await hydrate(row),result=await memory.save(input);row.journal=await memory.list();return result;
      }),
      get:async key=>{const row=await this.get(id);this.owned(row);return (await hydrate(row)).get(key);},
      list:async filter=>{const row=await this.get(id);this.owned(row);return (await hydrate(row)).list(filter);}
    };
  }
}
