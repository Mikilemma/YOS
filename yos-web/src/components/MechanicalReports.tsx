'use client';
import {useEffect,useState} from 'react';
import {projectData} from '../lib/api';
import {useAuth} from '../lib/authContext';
export default function MechanicalReports({projectId,assets}:{projectId:string;assets:any[]}){
  const {role}=useAuth();
  const [data,setData]=useState<any>(),[version,refresh]=useState(0),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const endpoint='/mechanical-reports/'+projectId;
  useEffect(()=>{let active=true;setData(undefined);setError('');if(projectId)projectData(endpoint).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[endpoint,version,projectId]);
  async function save(path:string,body:object,method='POST'){
    setBusy(true);setError('');setMessage('');
    try{await projectData(path,body,method);setMessage(method==='POST'?'Mechanical report submitted.':'Decision saved.');refresh(v=>v+1)}catch(e:any){setError(e.message)}finally{setBusy(false)}
  }
  return <section className="space-y-3"><h3 className="font-semibold">Mechanical operating reports</h3>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {data?.canSubmit && <form className="flex flex-wrap gap-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void save(endpoint,{...Object.fromEntries(f),operatingHours:Number(f.get('operatingHours')),idleHours:Number(f.get('idleHours')),downtimeHours:Number(f.get('downtimeHours'))})}}>
      <label>Report date <input type="date" required name="reportDate"/></label><label>Asset <select name="equipmentId" required>{assets.map(a=><option key={a.id} value={a.id}>{a.assetCode}</option>)}</select></label>
      {[['operatingHours','Operating hours'],['idleHours','Idle hours'],['downtimeHours','Downtime hours']].map(([key,label])=><label key={key}>{label} <input type="number" required min="0" max="24" step=".01" defaultValue="0" name={key}/></label>)}
      <label>Operations and maintenance observations <textarea name="observations" required/></label><button disabled={busy}>Submit mechanical report</button></form>}
    {data?.reports.length===0 && <p>No operating reports for this project.</p>}
    {data?.reports.map((r:any)=>{const step=r.route.steps.find((s:any)=>s.stepNo===r.currentStep);return <div key={r.id} className="border-t py-2">
      <strong>{r.reportDate.slice(0,10)} · {r.equipment.assetCode} · {r.status}</strong><p>{r.author.fullName} · Operating {r.operatingHours} h · Idle {r.idleHours} h · Downtime {r.downtimeHours} h</p><p>{r.observations}</p>
      {r.history.map((a:any)=><p key={a.id}>Step {a.stepNo} · {a.action} · {a.remarks}</p>)}
      {['SUBMITTED','UNDER_REVIEW'].includes(r.status) && <p>Awaiting {step?.approverRole.roleName}</p>}
      {['SUBMITTED','UNDER_REVIEW'].includes(r.status) && step?.approverRole.roleName===role?.roleName && r.authorId!==role?.id && <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void save(endpoint+'/'+r.id,Object.fromEntries(f),'PATCH')}}><label>Decision <select name="action"><option>APPROVE</option><option>REJECT</option></select></label> <label>Remarks <input name="remarks"/></label> <button disabled={busy}>Confirm decision</button></form>}
    </div>})}</section>
}
