'use client';
import {useEffect,useState} from 'react';
import {projectData} from '../lib/api';
export default function OperationsOverview({projects,initialProject=''}:{projects:any[];initialProject?:string}){
  const now=new Date().toISOString().slice(0,10);
  const [from,setFrom]=useState(now.slice(0,7)+'-01'),[to,setTo]=useState(now),[project,setProject]=useState(initialProject),[department,setDepartment]=useState('');
  const [data,setData]=useState<any>(),[error,setError]=useState(''),[departments,setDepartments]=useState<any[]>([]);
  useEffect(()=>{let active=true;setData(undefined);setError('');
    const q=new URLSearchParams({from,to});if(project)q.set('projectId',project);if(department)q.set('departmentId',department);
    projectData('/dashboard?'+q).then(r=>{if(active){setData(r);setDepartments(r.departments)}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false};
  },[from,to,project,department]);
  return <section className="rounded-xl border bg-surface-1 p-4 space-y-3"><h3 className="font-semibold">Wing and project performance</h3>
    <div className="flex flex-wrap gap-3"><label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Through <input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
    <label>Project <select value={project} onChange={e=>setProject(e.target.value)}><option value="">All accessible projects</option>{projects.map(p=><option key={p.id} value={p.id}>{p.projectName}</option>)}</select></label>
    <label>Reporting department <select value={department} onChange={e=>setDepartment(e.target.value)}><option value="">All</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></div>
    {error && <p role="alert">{error}</p>}{!data && !error && <p>Loading performance records…</p>}
    {data && <><p>Approved reports in period · Civil {data.civilReports ?? 'unavailable'} · Mechanical {data.mechanicalReports ?? 'unavailable'}</p>
    {department && <p>Budget and WBS totals are recorded at project level. Select all departments to see those totals.</p>}
    {data.profit!==null && <p>Portfolio contract value less recorded cost through {to} · <strong>ETB {data.profit.toLocaleString()}</strong></p>}
    {data.projects.map((p:any)=><details key={p.id}><summary>{p.name}{p.profit!==null && ' · Contract less cost ETB '+p.profit.toLocaleString()}</summary>
      {p.production.length===0 && <p>No comparable WBS activities in this view.</p>}
      {p.production.map((a:any)=><div key={a.id} className="my-2"><p>{a.name} · Plan {a.planned} {a.unit} · Actual {a.actual ?? 'unavailable'} {a.unit} {a.overdue && <strong className="text-danger">Overdue</strong>}</p>
      {a.actual!==null && a.planned>0 && <progress max={a.planned} value={Math.min(a.actual,a.planned)} aria-label={a.name+' progress'}/>}</div>)}</details>)}</>}
  </section>
}
