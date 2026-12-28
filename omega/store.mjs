// Single-host durable job store. Checkpoints contain private synthetic/redacted inputs.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

export const WORKFLOW_VERSION = 'jobshield-omega/v1';
export const defaultDir = () => resolve(process.env.JOBSHIELD_OMEGA_DIR || '.jobshield-omega');
const timestamp = () => new Date().toISOString();
export const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export const hash = text => createHash('sha256').update(text).digest('hex');
export function processAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; return true; }
}
export class JobStore {
  constructor(dir = defaultDir()) {
    this.dir = resolve(dir);
    mkdirSync(this.dir, {recursive:true, mode:0o700});
    chmodSync(this.dir, 0o700);
    this.db = new DatabaseSync(join(this.dir, 'jobs.sqlite'));
    chmodSync(join(this.dir, 'jobs.sqlite'), 0o600);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, message TEXT NOT NULL, input_hash TEXT NOT NULL,
        version TEXT NOT NULL, status TEXT NOT NULL, worker INTEGER, pause_requested INTEGER DEFAULT 0,
        checkpoint TEXT, omega_run_id TEXT, report TEXT, error TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, time TEXT NOT NULL,
        kind TEXT NOT NULL, node TEXT, meta TEXT NOT NULL
      );`);
  }
  close(){this.db.close();}
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {const result=fn();this.db.exec('COMMIT');return result;}
    catch (err) {this.db.exec('ROLLBACK');throw err;}
  }
  get(id) {
    if(!validId(id))throw new Error('Invalid job ID.');
    const row=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if(!row)throw new Error('Job not found.');
    return row;
  }
  event(id,kind,node=null,meta={}) {
    this.db.prepare('INSERT INTO events(job_id,time,kind,node,meta) VALUES (?,?,?,?,?)')
      .run(id,timestamp(),kind,node,JSON.stringify(meta));
  }
  create(message) {
    if(typeof message!=='string'||!message.trim()||[...message].length>20000)throw new Error('Enter 1–20,000 characters.');
    const id=randomUUID(), now=timestamp();
    this.transaction(()=>{
      this.db.prepare('INSERT INTO jobs(id,message,input_hash,version,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(id,message,hash(message),WORKFLOW_VERSION,'queued',now,now);
      this.event(id,'job.created');
    });
    return id;
  }
  claim(id) {
    return this.transaction(()=>{
      const row=this.get(id);
      if(row.version!==WORKFLOW_VERSION||row.input_hash!==hash(row.message))throw new Error('Checkpoint input or workflow changed.');
      if(row.status==='completed')return row;
      if(row.status==='running'&&processAlive(row.worker))throw new Error('Job already running.');
      this.db.prepare("UPDATE jobs SET status='running',worker=?,pause_requested=0,error=NULL,updated_at=? WHERE id=?")
        .run(process.pid,timestamp(),id);
      this.event(id,row.checkpoint?'job.resumed':'job.started');
      return this.get(id);
    });
  }
  requestPause(id) {
    return this.transaction(()=>{
      const row=this.get(id);
      if(row.status!=='running'||!processAlive(row.worker))throw new Error('No active worker to pause.');
      this.db.prepare('UPDATE jobs SET pause_requested=1,updated_at=? WHERE id=?').run(timestamp(),id);
      this.event(id,'job.pause_requested');
    });
  }
  checkpoint(id,event) {
    const c=event.checkpoint;
    this.transaction(()=>{
      const row=this.get(id);
      if(row.worker!==process.pid||row.status!=='running')throw new Error('Worker claim lost.');
      this.db.prepare('UPDATE jobs SET checkpoint=?,omega_run_id=?,updated_at=? WHERE id=?')
        .run(JSON.stringify(c),event.workflowRunId,timestamp(),id);
      this.event(id,'workflow.checkpointed',null,{checkpointId:c.id,phase:c.phase,
        completed:c.completedNodeIds,next:c.nextNodeIds,superstep:c.superstep,omegaRunId:event.workflowRunId});
    });
  }
  finish(id,status,{report=null,error=null}={}) {
    this.transaction(()=>{
      const row=this.get(id);
      if(row.worker!==process.pid||row.status!=='running')throw new Error('Worker claim lost.');
      this.db.prepare('UPDATE jobs SET status=?,worker=NULL,pause_requested=0,report=?,error=?,updated_at=? WHERE id=?')
        .run(status,report===null?null:JSON.stringify(report),error,timestamp(),id);
      this.event(id,'job.'+status);
    });
  }
  snapshot(id) {
    const row=this.get(id), checkpoint=row.checkpoint?JSON.parse(row.checkpoint):null;
    const events=this.db.prepare('SELECT seq,time,kind,node,meta FROM events WHERE job_id=? ORDER BY seq').all(id)
      .map(e=>({...e,meta:JSON.parse(e.meta)}));
    return {id,status:row.status==='running'&&!processAlive(row.worker)?'interrupted':row.status,
      omegaRunId:row.omega_run_id, checkpoint:checkpoint?{id:checkpoint.id,phase:checkpoint.phase,
        completed:checkpoint.completedNodeIds,next:checkpoint.nextNodeIds,superstep:checkpoint.superstep}:null,
      report:row.report?JSON.parse(row.report):null,error:row.error,pauseRequested:!!row.pause_requested,
      attempts:events.filter(e=>e.kind==='provider.attempt').length,events,createdAt:row.created_at,updatedAt:row.updated_at};
  }
  journalPath(id){if(!validId(id))throw new Error('Invalid job ID.');return join(this.dir,id+'.journal.jsonl');}
  remove(id) {
    this.transaction(()=>{
      const row=this.get(id);
      if(row.status==='running'&&processAlive(row.worker))throw new Error('Cannot delete a running job.');
      this.db.prepare('DELETE FROM events WHERE job_id=?').run(id);
      this.db.prepare('DELETE FROM jobs WHERE id=?').run(id);
      rmSync(this.journalPath(id),{force:true});
    });
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;');
  }
}
