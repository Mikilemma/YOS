'use client';
import {useEffect,useState} from 'react';
import {projectData} from '../lib/api';
import {useAuth} from '../lib/authContext';
export default function BudgetControls({projectId,categories}:{projectId:string;categories:string[]}){
  const {can}=useAuth();
  const [departments,setDepartments]=useState<any[]>([]),[department,setDepartment]=useState('');
  const [rows,setRows]=useState<any[]>([]),[canEdit,setCanEdit]=useState(false),[revision,setRevision]=useState(false);
  const [version,refresh]=useState(0),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;projectData('/budget/departments/accessible').then(r=>{if(active){setDepartments(r.departments);setDepartment(r.departments[0]?.id || '')}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[]);
  useEffect(()=>{let active=true;setRows([]);setCanEdit(false);if(department)projectData('/budget/department/'+department).then(r=>{if(active){setRows(r.rows);setCanEdit(r.canEdit)}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[department,version]);
  return <section className="rounded-xl border bg-surface-1 p-4 space-y-3">
    {can('module.budget.update') && <button onClick={()=>setRevision(true)}>Revise project budget</button>}
    {revision && <div role="dialog" aria-label="Propose a budget revision"><form className="flex flex-wrap gap-3" onSubmit={async e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);setError('');setMessage('');setBusy(true);
      try{const r=await projectData('/budget/'+projectId+'/revisions',{category:f.get('category'),newAmount:Number(f.get('amount')),reason:f.get('reason')});setRevision(false);setMessage('Revision submitted to approvals. Reference '+r.request.referenceNo)}catch(e:any){setError(e.message)}finally{setBusy(false)}
    }}><label>Budget category <select name="category">{categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Proposed total (ETB) <input type="number" name="amount" min="0" step=".01" required/></label>
      <label>Reason <textarea required name="reason"/></label><button disabled={busy}>Submit for approval</button><button type="button" onClick={()=>setRevision(false)}>Cancel</button></form></div>}
    {departments.length>0 && <details><summary>Department budgets</summary><label>Department <select value={department} onChange={e=>setDepartment(e.target.value)}>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      {rows.length===0 && <p>No department budget recorded.</p>}{rows.map(r=><p key={r.id}>{r.year} · {r.category} · Approved ETB {r.approvedAmount.toLocaleString()} · Actual ETB {r.actualAmount.toLocaleString()}</p>)}
      {canEdit && <form className="flex flex-wrap gap-3" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);setBusy(true);setError('');setMessage('');
        try{await projectData('/budget/department/'+department,{year:Number(f.get('year')),category:f.get('category'),approvedAmount:Number(f.get('approved')),actualAmount:Number(f.get('actual'))});setMessage('Department budget saved.');refresh(v=>v+1)}catch(e:any){setError(e.message)}finally{setBusy(false)}
      }}><label>Year <input type="number" name="year" min="2000" max="2100" defaultValue={new Date().getFullYear()} required/></label><label>Category <input name="category" required/></label><label>Approved ETB <input type="number" name="approved" min="0" step=".01" required/></label><label>Actual ETB <input type="number" name="actual" min="0" step=".01" required/></label><button disabled={busy}>Save department budget</button></form>}
    </details>}
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </section>
}
