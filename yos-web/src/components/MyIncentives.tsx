'use client';
import {useState,useEffect} from 'react';
import {projectData,printRecord} from '../lib/api';
import ApprovalProgress from './ApprovalProgress';

export default function MyIncentives(){
  const [rows,setRows]=useState<any[]|null>(null),[error,setError]=useState('');
  useEffect(()=>{let active=true;projectData('/incentives/mine').then(r=>{if(active)setRows(r.statements)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[]);
  const now=new Date();
  const current=rows?.filter(r=>r.periodYear===now.getFullYear() && r.periodMonth===now.getMonth()+1);
  return <section className="space-y-4 rounded-xl bg-surface-1 p-5">
    <h2 className="text-xl font-semibold">My incentives</h2>
    {error && <p role="alert">{error}</p>}
    {!rows && !error && <p>Loading statements…</p>}
    {current && <div><h3 className="font-semibold">{now.toLocaleString(undefined,{month:'long',year:'numeric'})}</h3>
      {current.length===0 && <p>No statements for this month.</p>}
      {current.map(r=><p key={r.id}>{r.project?.projectCode} · ETB {r.totalPayable.toLocaleString()} · {r.appraisalRecorded?r.appraisalScorePercent+'% appraisal':'Awaiting appraisal'} · {r.status}</p>)}</div>}
    {rows && <h3 className="font-semibold">Statement history</h3>}
    {rows?.length===0 && <p>You have no incentive statements yet.</p>}
    {rows?.map(r=>{const instance=r.approvalInstances[0];let scores:Record<string,number>={};
      try{scores=JSON.parse(r.performanceBreakdown || '{}') || {}}catch{}
      return <details key={r.id} className="rounded-lg border border-border-subtle p-3"><summary>{r.periodYear}-{String(r.periodMonth).padStart(2,'0')} · {r.project?.projectName} · ETB {r.totalPayable.toLocaleString()} · {r.status}</summary>
        <p>Direct ETB {r.directAmount.toLocaleString()} · Appraisal ETB {r.appraisalAmount.toLocaleString()}</p>
        {Object.entries(scores).map(([key,value])=><label key={key} className="flex items-center gap-3">{key} <meter min={0} max={100} value={value}/> {value}%</label>)}
        {instance && <ApprovalProgress status={instance.status} currentStep={instance.currentStep} actions={instance.actions} steps={instance.route.steps.map((s:any)=>({stepNo:s.stepNo,label:s.approverRole.roleName}))}/>}
        <button type="button" onClick={()=>printRecord('/export/incentive/'+r.id+'/pdf').catch(e=>setError(e.message))}>Print statement</button>
      </details>})}
  </section>
}
