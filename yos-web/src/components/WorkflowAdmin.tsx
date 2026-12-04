'use client';
import {useState,useEffect} from 'react';
import {projectData} from '../lib/api';
import {requestCategories} from './RequestApprovalModule';
export default function WorkflowAdmin({kind,users,roles,permissions,projects}:{kind:'routes'|'delegations';users:any[];roles:any[];permissions:any[];projects:any[]}){
  const [rows,setRows]=useState<any[]>([]),[version,refresh]=useState(0),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [steps,setSteps]=useState([{role:'',mode:'SEQUENTIAL',sla:'',limit:''}]);
  const [category,setCategory]=useState('MATERIAL');
  const routes=kind==='routes',endpoint=routes?'/approvals/routes':'/delegations';
  useEffect(()=>{let active=true;setError('');projectData(endpoint).then(r=>{if(active)setRows(routes?r.routes:r.delegations)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[endpoint,version,routes]);
  return <section className="rounded-xl border bg-surface-1 p-5 space-y-3"><h3 className="text-lg font-semibold">{routes?'Request and mechanical report routes':'Delegations'}</h3>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {rows.filter(r=>!routes || [...requestCategories,'BUDGET_REVISION','MECHANICAL_REPORT'].includes(r.category)).map(r=><details key={r.id}><summary>{routes?r.category+' · '+(projects.find(p=>p.id===r.projectId)?.projectCode || 'Company')+' · Version '+r.version:r.fromUser.fullName+' → '+r.toUser.fullName}</summary>
      {routes?<p>ETB {r.minAmount}–{r.maxAmount} · {r.steps.map((s:any)=>roles.find(o=>o.id===s.approverRoleId)?.roleName+' ('+s.mode+')').join(' → ')}</p>:<p>{r.scope} · {r.startsAt.slice(0,10)} to {r.endsAt.slice(0,10)} · {r.reason}</p>}</details>)}
    <details><summary>{routes?'Configure route':'Add delegation'}</summary><form className="grid gap-3 mt-3" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      setError('');setMessage('');setBusy(true);
      try{
        const body=routes?{category,projectId:f.get('projectId') || null,minAmount:Number(f.get('min')),maxAmount:Number(f.get('max')),priority:Number(f.get('priority')),steps:steps.map(s=>({approverRoleId:s.role,mode:s.mode,slaHours:s.sla?Number(s.sla):null,approvalLimit:s.limit?Number(s.limit):null}))}
          :{...Object.fromEntries(f),startsAt:new Date(String(f.get('startsAt'))).toISOString(),endsAt:new Date(String(f.get('endsAt'))).toISOString()};
        await projectData(endpoint,body);setMessage(routes?'Route saved. New submissions will use the configured version.':'Delegation saved.');refresh(v=>v+1)
      }catch(e:any){setError(e.message)}finally{setBusy(false)}
    }}>
      {routes?<><label>Category <select value={category} onChange={e=>setCategory(e.target.value)}>{[...requestCategories,'BUDGET_REVISION','MECHANICAL_REPORT'].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Project <select name="projectId"><option value="">Company default</option>{projects.map(p=><option key={p.id} value={p.id}>{p.projectName}</option>)}</select></label>
        <label>Minimum ETB <input type="number" name="min" defaultValue="0" min="0" required/></label><label>Maximum ETB <input type="number" name="max" min="0" required/></label><label>Priority <input type="number" name="priority" defaultValue="0" required/></label>
        {steps.map((s,i)=><fieldset className="flex flex-wrap gap-2" key={i}><legend>Step {i+1}</legend>
          <label>Role <select required value={s.role} onChange={e=>setSteps(steps.map((v,j)=>j===i?{...v,role:e.target.value}:v))}><option value="">Select role</option>{roles.map(r=><option key={r.id} value={r.id}>{r.roleName}</option>)}</select></label>
          <label>Mode <select value={s.mode} onChange={e=>setSteps(steps.map((v,j)=>j===i?{...v,mode:e.target.value}:v))}><option>SEQUENTIAL</option><option>PARALLEL</option></select></label>
          <label>SLA hours <input type="number" min="1" value={s.sla} onChange={e=>setSteps(steps.map((v,j)=>j===i?{...v,sla:e.target.value}:v))}/></label><label>Approval limit ETB <input type="number" min="0" value={s.limit} onChange={e=>setSteps(steps.map((v,j)=>j===i?{...v,limit:e.target.value}:v))}/></label>
          {steps.length>1 && <button type="button" onClick={()=>setSteps(steps.filter((_,j)=>j!==i))}>Remove step</button>}</fieldset>)}
        <button type="button" onClick={()=>setSteps([...steps,{role:'',mode:'SEQUENTIAL',sla:'',limit:''}])}>Add step</button>
      </>:<>{['fromUserId','toUserId'].map((name,i)=><label key={name}>{i?'Delegate to':'Delegate from'} <select name={name} required><option value="">Select employee</option>{users.filter(u=>u.isActive).map(u=><option key={u.id} value={u.id}>{u.fullName}</option>)}</select></label>)}
        <label>Permission <select required name="scope">{permissions.map(p=><option key={p.key} value={p.key}>{p.key}</option>)}</select></label><label>Starts <input required type="datetime-local" name="startsAt"/></label><label>Ends <input required type="datetime-local" name="endsAt"/></label><label>Reason <textarea required name="reason"/></label></>}
      <button disabled={busy}>Save {routes?'route':'delegation'}</button></form></details>
  </section>
}
