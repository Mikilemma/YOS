'use client';
import {useState,useEffect} from 'react';
import {projectData} from '../lib/api';
import {useAuth} from '../lib/authContext';

export default function MechanicalDashboard(){
  const {can}=useAuth();
  const [from,setFrom]=useState(new Date().toISOString().slice(0,10));
  const [to,setTo]=useState(new Date(Date.now()+6*86400000).toISOString().slice(0,10));
  const [project,setProject]=useState(''),[version,refresh]=useState(0);
  const [data,setData]=useState<any>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  useEffect(()=>{
    let active=true;
    setError('');setData(null);
    const query=new URLSearchParams({startDate:from,endDate:to});
    if(project) query.set('projectId',project);
    projectData('/fleet/availability?'+query).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[from,to,project,version]);
  return <section className="rounded-xl border bg-surface-1 p-5 space-y-4">
    <h2 className="text-lg font-semibold">Mechanical planning</h2>
    <div className="flex flex-wrap gap-3"><label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Through <input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <label>Project <select value={project} onChange={e=>setProject(e.target.value)}><option value="">All projects</option>{data?.projects.map((p:any)=><option key={p.id} value={p.id}>{p.projectName}</option>)}</select></label></div>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {!data && !error && <p>Loading fleet schedule…</p>}
    {data && <>
      <p>Fleet maintenance expenditure in period <strong>ETB {data.maintenanceExpenditure.toLocaleString()}</strong> · Pending equipment requests <strong>{data.pendingRequests}</strong></p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="text-left font-semibold">Equipment availability</caption>
        <thead><tr><th>Asset</th>{data.days.map((day:string)=><th className="px-2" key={day}>{day.slice(5)}</th>)}</tr></thead>
        <tbody>{data.equipment.map((asset:any)=><tr key={asset.id}><th>{asset.assetCode}</th>{asset.days.map((status:string,i:number)=><td className="border p-2" key={data.days[i]}>{status}</td>)}</tr>)}</tbody></table></div>
      <h3 className="font-semibold">Mobilization and operator assignments</h3>
      {data.equipment.flatMap((asset:any)=>asset.allocations.filter((a:any)=>!project || a.projectId===project).map((a:any)=><p key={a.id}>{asset.assetCode} · {data.projects.find((p:any)=>p.id===a.projectId)?.projectName} · {a.startDate.slice(0,10)} to {a.endDate?.slice(0,10) ?? 'open-ended'} · {a.operator?.fullName ?? 'Operator unassigned'}</p>))}
      {can('module.fleet.update','COMPANY') && <details><summary>Schedule allocation</summary><form className="flex flex-wrap gap-3" onSubmit={async e=>{
        e.preventDefault();const form=e.currentTarget;const values=Object.fromEntries(new FormData(form));
        setSaving(true);setMessage('');setError('');
        try{await projectData('/fleet/allocations',{...values,operatorId:values.operatorId || null});setMessage('Equipment allocation scheduled.');setFrom(String(values.startDate));setTo(String(values.startDate));refresh(v=>v+1)}catch(e:any){setError(e.message)}finally{setSaving(false)}
      }}>
        <label>Equipment <select required name="equipmentId">{data.assets.map((a:any)=><option key={a.id} value={a.id}>{a.assetCode}</option>)}</select></label>
        <label>Project <select required name="projectId" defaultValue={project}>{data.projects.map((p:any)=><option key={p.id} value={p.id}>{p.projectName}</option>)}</select></label>
        <label>Operator <select name="operatorId"><option value="">Unassigned</option>{data.operators.map((u:any)=><option key={u.id} value={u.id}>{u.fullName}</option>)}</select></label>
        <label>Mobilize <input required type="date" name="startDate" defaultValue={from}/></label><label>Release <input required type="date" name="endDate" defaultValue={to}/></label>
        <button disabled={saving}>Save allocation</button></form></details>}
      <h3 className="font-semibold">Open preventive maintenance</h3>
      {data.maintenance.length===0 ? <p>No open preventive job cards.</p> : data.maintenance.map((m:any)=><p key={m.jobNumber}>{m.jobNumber} · {m.equipment.assetCode} · {m.serviceType} · Opened {m.openedDate.slice(0,10)} · {m.status}</p>)}
    </>}
  </section>
}
