'use client';
import { useEffect,useState } from 'react';
import { projectData } from '../lib/api';
import { useAuth } from '../lib/authContext';
export default function RevenueSummary(){
  const {can}=useAuth(); const [year,setYear]=useState(new Date().getFullYear()),[version,reload]=useState(0);
  const [data,setData]=useState<{target:number|null;achieved:number;achievementPct:number|null;canPost:boolean}>(),[error,setError]=useState(''),[receipt,setReceipt]=useState(''),[saving,setSaving]=useState(false);
  useEffect(()=>{let active=true;setData(undefined);setError('');projectData('/company-targets/summary?year='+year).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)});return ()=>{active=false}},[year,version]);
  return <section className="rounded-xl border bg-surface-1 p-4 space-y-2"><h3 className="font-semibold">Recognized revenue</h3><label>Reporting year <input type="number" value={year} min="2000" max="2100" onChange={e=>setYear(Number(e.target.value))}/></label>
  {data && <p>Finance posted ETB {data.achieved.toLocaleString()} · Annual target {data.target===null?'unavailable':'ETB '+data.target.toLocaleString()} {data.achievementPct!==null && '('+data.achievementPct.toFixed(1)+'%)'}</p>}
  {data?.canPost && can('module.budget.approve','COMPANY') && <details><summary>Post recognized revenue</summary><form className="flex flex-wrap gap-3" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;const body=Object.fromEntries(new FormData(form));setSaving(true);setError('');setReceipt('');try{await projectData('/company-targets/revenue',body);setYear(Number(String(body.postingDate).slice(0,4)));setReceipt('Revenue posted.');form.reset();reload(v=>v+1)}catch(e:any){setError(e.message)}finally{setSaving(false)}}}>
  <label>Finance reference <input name="reference" required/></label><label>Posting date <input name="postingDate" type="date" required/></label><label>Amount (ETB) <input name="amount" type="number" step=".01" min=".01" required/></label><label>Wing <select name="wing">{['CIVIL','MECHANICAL','CENTRAL'].map(v=><option key={v}>{v}</option>)}</select></label><button disabled={saving}>Post revenue</button></form></details>}
  {error && <p role="alert">{error}</p>}{receipt && <p role="status">{receipt}</p>}</section>
}