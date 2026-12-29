'use strict';
// Local preview overlay only. Existing report renderer, navigation, sources and metrics remain unchanged.
(() => {
  const hosted=document.body.dataset.omegaHosted==='true';
  const requestBound=document.body.dataset.omegaRequestBound==='true';
  const root=el('section','omega-box');
  root.setAttribute('aria-label','Durable workflow');
  const heading=el('div','omega-line');heading.append(el('strong','','Omega workflow'),el('span','omega-badge','Ready'));
  const note=el('p','omega-note',hosted?'Hosted demo: synthetic or fully redacted text only. Remote checkpoints expire after 24 hours or upon deletion.':'Use only synthetic or fully redacted text. Checkpoints are stored locally until you delete the job.');
  const check=document.createElement('input');check.type='checkbox';check.checked=true;
  const label=el('label','omega-option');label.append(check,document.createTextNode('Pause after extraction (judge demonstration)'));
  const crashCheck=document.createElement('input');crashCheck.type='checkbox';
  const crashLabel=el('label','omega-option');crashLabel.append(crashCheck,document.createTextNode('Terminate worker after saved extraction (judge test)'));
  crashCheck.onchange=()=>{if(crashCheck.checked)check.checked=false;};check.onchange=()=>{if(check.checked)crashCheck.checked=false;};
  const progress=el('ol','omega-steps');
  const steps=[['validate_input','Validate message'],['extract_indicators','Extract with Gemini'],['validate_and_report','Check evidence & risk'],['final','Complete report']];
  const lines=steps.map(([id,text])=>{const item=el('li','',text);progress.append(item);return [id,item];});
  const detail=el('p','omega-detail','No active job.');
  const actions=el('div','omega-actions');
  const pause=el('button','','Pause'),kill=el('button','','Interrupt worker'),resume=el('button','','Resume'),del=el('button','','Delete saved job');
  for(const button of [pause,kill,resume,del]){button.type='button';button.disabled=true;actions.append(button);}
  const consent=document.createElement('input');consent.type='checkbox';
  const consentLabel=el('label','omega-option');consentLabel.append(consent,document.createTextNode('I confirm that this is synthetic or fully redacted text.'));
  root.append(heading,note);if(hosted)root.append(consentLabel);root.append(label);if(requestBound)root.append(crashLabel);root.append(progress,detail,actions);
  analyze.before(root);
  analyze.removeEventListener('click',callAgent);
  analyze.firstElementChild.textContent='Start durable analysis';
  let jobId=null,timer=null,busy=false,runInFlight=false;
  const saveId=id=>{jobId=id;try{id?localStorage.setItem('jobshieldOmegaJob',id):localStorage.removeItem('jobshieldOmegaJob');}catch{}};
  const request=async(path,body)=>{
    const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
    const response=await fetch(path,options),data=await response.json();
    if(!response.ok)throw new Error(data.error||'Request failed.');
    return data;
  };
  const url=(action='')=>'/api/omega/jobs/'+encodeURIComponent(jobId)+(action?'/'+action:'');
  function show(s){
    const active=s.workerActive||s.status==='running'||runInFlight;
    heading.lastChild.textContent=s.status.replaceAll('_',' ');
    heading.lastChild.dataset.state=s.status;
    pause.disabled=!active||s.status!=='running'||s.pauseRequested;
    kill.disabled=s.status!=='running'||s.interruptRequested;
    resume.disabled=!['paused','interrupted','failed','queued'].includes(s.status)||active;
    del.disabled=active;analyze.disabled=!!jobId;
    message.disabled=active;check.disabled=active;crashCheck.disabled=active;
    $('clear').disabled=active;document.querySelectorAll('[data-example]').forEach(b=>b.disabled=active);
    const completed=s.checkpoint?.completed||[];
    for(const [id,line] of lines)line.classList.toggle('saved',completed.includes(id));
    detail.textContent='Job '+s.id+' · '+s.attempts+' extraction attempt(s)'+(s.checkpoint?' · Checkpoint '+s.checkpoint.superstep:'');
    if(s.report&&s.status==='completed'){renderReport(s.report);setStatus('Analysis complete.');}
    else if(s.status==='paused'||s.status==='interrupted')setStatus('Execution stopped. Resume the same saved job.');
    else if(s.status==='failed')setStatus('No assessment produced. Check the provider configuration or retry.',true);
    else if(s.status==='queued'&&!active)setStatus('Saved job is queued. Click Resume to start its worker.');
    else setStatus(s.interruptRequested?'Worker termination requested.':s.pauseRequested?'Pause requested; waiting for a saved boundary.':'Omega is processing the message…');
    clearTimeout(timer);
    // Poll briefly after queued/active transitions; the UI never reruns a completed job.
    if(active)timer=setTimeout(refresh,hosted?1500:350);
  }
  async function refresh(){if(!jobId)return;try{show(await request(url()));}catch(e){
    if(e.message==='Job not found.'){saveId(null);analyze.disabled=false;message.disabled=false;check.disabled=false;detail.textContent='No saved job found.';}
    setStatus(e.message,true);if(hosted&&jobId)timer=setTimeout(refresh,5000);}}
  async function runBound(action,options={}){
    if(!jobId||runInFlight)return;
    runInFlight=true;resume.disabled=true;del.disabled=true;
    setStatus('Omega worker is starting…');
    clearTimeout(timer);timer=setTimeout(refresh,500);
    try{
      const s=await request(url(action),options);
      runInFlight=false;show(s);
    }catch(e){runInFlight=false;setStatus('Worker request ended. Checking the saved job…',true);clearTimeout(timer);timer=setTimeout(refresh,1500);}
  }
  analyze.addEventListener('click',async()=>{
    if(busy||!message.value.trim()){if(!busy)setStatus('Paste a job message first.',true);return;}
    if(jobId){setStatus('Delete the previous saved job before starting a new analysis.');return;}
    if(hosted&&!consent.checked){setStatus('Confirm the message is synthetic or fully redacted.',true);return;}
    busy=true;analyze.disabled=true;clearReport();
    try{const s=await request('/api/omega/jobs',{message:message.value.trim(),pauseAfterExtraction:check.checked,syntheticConsent:hosted&&consent.checked});saveId(s.id);show(s);if(requestBound)runBound('run',{pauseAfterExtraction:check.checked,interruptAfterExtraction:crashCheck.checked});}
    catch(e){setStatus(e.message,true);analyze.disabled=false;}
    finally{busy=false;}
  });
  async function act(action){
    if(!jobId||busy)return;if(requestBound&&action==='resume'){runBound('resume');return;}busy=true;
    try{
      if(action==='delete'&&!confirm(hosted?'Delete this saved job and remote checkpoint?':'Delete this saved local job and checkpoint?'))return;
      const s=await request(url(action),{});
      if(action==='delete'){
        saveId(null);clearReport();setStatus('Saved job deleted.');heading.lastChild.textContent='Ready';
        detail.textContent='No active job.';for(const [,line] of lines)line.classList.remove('saved');
        for(const button of [pause,kill,resume,del])button.disabled=true;analyze.disabled=false;message.disabled=false;
      }else{show(s);if(action==='resume'||action==='interrupt')timer=setTimeout(refresh,450);}
    }catch(e){setStatus(e.message,true);}
    finally{busy=false;}
  }
  pause.onclick=()=>act('pause');kill.onclick=()=>act('interrupt');resume.onclick=()=>act('resume');del.onclick=()=>act('delete');
  try{const prior=localStorage.getItem('jobshieldOmegaJob');if(prior){saveId(prior);refresh();}}catch{}
})();
