'use strict';
const $ = (id) => document.getElementById(id);
const message=$('message'), count=$('count'), analyze=$('analyze'), status=$('status'), result=$('report-content'), empty=$('empty-report'), copy=$('copy-report');
let lastReport=null;
const examples={high:'Please pay a recruitment administration fee of 300 EGP before we arrange your interview.',medium:'Remote position available. Contact our recruiter for the employer name and job duties.',low:'Junior support assistant: 20 hours per week. Applicants should submit a CV and attend an interview.'};
const labels={upfront_fee:'Upfront payment',credential_request:'Sensitive credentials',payment_to_receive_salary:'Payment to unlock wages',unsafe_download:'Potentially unsafe download',disable_security:'Disable device security',unrealistic_pay:'Unusual earnings promise',no_interview:'Limited hiring process',missing_employer:'Unclear employer identity',restricted_channel:'Restricted communication channel',missing_details:'Missing job details'};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
function updateCount(){count.textContent=message.value.length.toLocaleString()+' / 20,000 characters';}
function clearReport(){lastReport=null;result.replaceChildren();result.classList.add('hidden');empty.classList.remove('hidden');copy.classList.add('hidden');}
function setStatus(text,isError=false){status.textContent=text;status.classList.toggle('error',isError);}
message.addEventListener('input',()=>{updateCount();if(lastReport){clearReport();setStatus('Message changed. Analyze again to see an updated report.');}});
$('clear').addEventListener('click',()=>{message.value='';updateCount();clearReport();setStatus('');message.focus();});
document.querySelectorAll('[data-example]').forEach(b=>b.addEventListener('click',()=>{message.value=examples[b.dataset.example];updateCount();clearReport();setStatus('');message.focus();}));
function renderReport(r){
  lastReport=r;empty.classList.add('hidden');result.classList.remove('hidden');copy.classList.remove('hidden');result.replaceChildren();
  const container=el('div','report-result'), risk=el('div','risk-card '+r.risk), desc=el('div');
  desc.append(el('small','','Risk level'),el('strong','',r.risk[0].toUpperCase()+r.risk.slice(1)+' risk'));risk.append(desc,el('span','risk-icon',r.risk==='high'?'!':r.risk==='medium'?'?':'✓'));container.append(risk);
  container.append(el('p','unverified','ⓘ Employer verification: Not verified'));
  const block=el('div','report-block');block.append(el('h3','',r.indicators.length?'Detected indicators ('+r.indicators.length+')':'Detected indicators'));
  if(!r.indicators.length)block.append(el('p','','No clear indicators were detected by this analysis.'));
  r.indicators.forEach(i=>{const item=el('article','evidence-item'),quote=el('blockquote','',i.evidence),explain=el('p','',i.explanation);quote.dir='auto';explain.dir='auto';item.append(el('strong','',labels[i.category]||i.category),quote,explain);block.append(item);});container.append(block);
  const steps=el('div','report-block');steps.append(el('h3','','Recommended next steps'));const ol=el('ol');r.next_steps.forEach(s=>{const li=el('li','',s);li.dir='auto';ol.append(li);});steps.append(ol);container.append(steps);
  const limits=el('p','limit-note',r.limitations);limits.dir='auto';container.append(limits);result.append(container);
}
async function callAgent(){
  const text=message.value.trim();if(!text){setStatus('Paste a job message to analyze.',true);message.focus();return;}
  analyze.disabled=true;message.disabled=true;$('clear').disabled=true;document.querySelectorAll('[data-example]').forEach(b=>b.disabled=true);
  clearReport();analyze.firstElementChild.textContent='Analyzing…';setStatus('Gemini is analyzing the message, then Python will check the evidence.');
  try{
    const res=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text})});
    const data=await res.json();if(!res.ok)throw new Error(data.error||'Analysis failed.');
    renderReport(data);setStatus('Analysis complete.');
  }catch(e){setStatus(e.message+' Please retry if the service is temporarily unavailable.',true);}
  finally{analyze.disabled=false;message.disabled=false;$('clear').disabled=false;document.querySelectorAll('[data-example]').forEach(b=>b.disabled=false);analyze.firstElementChild.textContent='Analyze message';}
}
analyze.addEventListener('click',callAgent);
copy.addEventListener('click',async()=>{if(!lastReport)return;try{await navigator.clipboard.writeText(JSON.stringify(lastReport,null,2));copy.textContent='Copied';setTimeout(()=>copy.textContent='Copy report',1800);}catch{setStatus('Clipboard not available in this browser.',true);}});
document.querySelectorAll('.nav').forEach(btn=>btn.addEventListener('click',()=>{
  const page=btn.dataset.page;
  document.querySelectorAll('.page').forEach(s=>s.classList.toggle('hidden',s.id!==page));
  document.querySelectorAll('.nav').forEach(b=>{b.classList.toggle('active',b===btn);if(b===btn)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $('breadcrumb-page').textContent={analysis:'Analyze',evaluation:'Evaluation',about:'How it works'}[page];
  if(page==='evaluation')loadMetrics();
}));
let metricsLoaded=false;
async function loadMetrics(){
  if(metricsLoaded)return;
  const target=$('evaluation-content');
  try{
    const res=await fetch('/api/metrics');if(!res.ok)throw new Error('Evaluation results unavailable.');const m=await res.json();
    target.replaceChildren();const g=el('div','evaluation-grid');
    [[m.holdout.llm.risk_correct+'/'+m.holdout.llm.cases,'Holdout risk classification','Independent synthetic cases'],[m.holdout.llm.high_risk_detected+'/'+m.holdout.llm.high_risk_total,'High-risk detection','Independent holdout'],['+75 pp','Risk accuracy improvement','Compared with fixed baseline']].forEach(([v,label,note])=>{const c=el('div','metric-card');c.append(el('span','',label),el('strong','',v),el('small','',note));g.append(c);});target.append(g);
    const chart=el('section','panel metric-chart');chart.append(el('h2','','Holdout classification accuracy'));
    [['Python baseline','25%','fill base w25'],['Gemini + validation','100%','fill w100']].forEach(([label,val,cls])=>{const row=el('div','metric-row'),track=el('div','track');track.append(el('div',cls));row.append(el('span','',label),track,el('strong','',val));chart.append(row);});target.append(chart);
    const panel=el('section','panel');panel.append(el('h2','','Fixed evaluation sets'));const wrap=el('div','table-wrap'), table=el('table'),theader=el('thead'),head=el('tr');['Metric','Baseline holdout','LLM holdout','LLM development'].forEach(c=>head.append(el('th','',c)));theader.append(head);table.append(theader);
    const b=m.holdout.baseline,l=m.holdout.llm,d=m.dev.updated;const tbody=el('tbody');
    [['Risk classification',b.risk_correct+'/'+b.cases,l.risk_correct+'/'+l.cases,d.risk_correct+'/'+d.cases],['High-risk recall',b.high_risk_detected+'/'+b.high_risk_total,l.high_risk_detected+'/'+l.high_risk_total,d.high_risk_detected+'/'+d.high_risk_total],['Exact indicator sets',b.indicator_set_correct+'/'+b.cases,l.indicator_set_correct+'/'+l.cases,d.exact_indicator_sets+'/'+d.cases],['Exact evidence quotes','None detected',l.valid_evidence_quotes+'/'+l.total_evidence_quotes,d.valid_evidence_quotes+'/'+d.total_evidence_quotes]].forEach(values=>{const tr=el('tr');values.forEach(v=>tr.append(el('td','',v)));tbody.append(tr);});table.append(tbody);wrap.append(table);panel.append(wrap);target.append(panel);metricsLoaded=true;
  }catch(e){target.textContent='Could not load evaluation metrics. Try opening this page again.';}
}
updateCount();
