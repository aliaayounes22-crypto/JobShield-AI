// Replay saved Gemini extraction fields only, never use holdout labels to tune the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { JobStore } from '../store.mjs';
import { runJob, pythonBridge } from '../workflow.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const extractFixtures=`
import csv,json
from evaluate_holdout import verify_frozen
verify_frozen()
cases=[]
for dataset,report,key in [('data/dev.csv','llm_dev_results_v021_resumed.json',None),('JobShield_Holdout_v02_1.csv','holdout_results_v021.json','llm')]:
 with open(dataset,encoding='utf-8-sig',newline='') as f: rows={r['id']:r for r in csv.DictReader(f)}
 with open(report,encoding='utf-8') as f: data=json.load(f)
 if key: data=data[key]
 for r in data['results']:
  cases.append({'id':r['id'],'message':rows[r['id']]['message'],'report':r['output']})
print(json.dumps(cases,ensure_ascii=False))
`;
test('frozen hashes verified; all 20 saved cases retain identical reports after Omega wrapping',async t=>{
  const result=spawnSync(process.env.PYTHON||'python',['-c',extractFixtures],{cwd:root,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const cases=JSON.parse(result.stdout);assert.equal(cases.length,20);
  const dir=mkdtempSync(join(tmpdir(),'jobshield-omega-regression-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const fixture of cases){
    const store=new JobStore(dir),id=store.create(fixture.message);store.close();
    const detection={indicators:fixture.report.indicators.map(({category,evidence})=>({category,evidence}))};
    const bridge=(op,message,data)=>op==='extract'?Promise.resolve({ok:true,value:detection}):pythonBridge(op,message,data);
    const done=await runJob(id,{storeDir:dir,bridge});
    assert.equal(done.status,'completed',fixture.id);
    assert.deepEqual(done.report,fixture.report,fixture.id);
  }
  console.log('Regression: 12/12 development + 8/8 holdout saved reports reproduced exactly (no fresh Gemini calls).');
});
