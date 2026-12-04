'use client';
import { useEffect, useState } from 'react';
import { projectData } from '../lib/api';

type Summary = { reports: number; production: {activity:string;unit:string;planned:number;actual:number}[];
  delays:{date:string;activity:string;unit:string;planned:number;actual:number}[];
  equipment:{asset:string;working:number;idle:number;downtime:number}[];
  materials:{material:string;unit:string;received:number;consumed:number;wastage:number}[];
  manpower:{crewPersonHours:number;employeeRegularHours:number;employeeOvertimeHours:number} };
function Table({title,headers,rows}:{title:string;headers:string[];rows:(string|number)[][]}) {
  return <section><h4 className="font-semibold">{title}</h4>{rows.length ? <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{headers.map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td className="border-t p-2" key={j}>{v}</td>)}</tr>)}</tbody></table></div> : <p className="text-sm">No entries for this period.</p>}</section>;
}
export default function DiarySummary({projectId}:{projectId:string}){
  const [period,setPeriod]=useState('weekly'), [date,setDate]=useState(new Date().toISOString().slice(0,10));
  const [summary,setSummary]=useState<Summary>(), [error,setError]=useState('');
  useEffect(()=>{let active=true;setSummary(undefined);setError('');
    if(projectId && date) projectData('/reports/daily/summary?'+new URLSearchParams({projectId,date,period})).then(r=>{if(active)setSummary(r)}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[projectId,date,period]);
  return <section className="space-y-4 rounded-xl border bg-surface-1 p-4"><h3 className="font-semibold">Approved diary summary</h3>
    <div className="flex gap-4"><label>Period <select value={period} onChange={e=>setPeriod(e.target.value)}><option value="weekly">Week (Monday–Sunday)</option><option value="monthly">Month</option></select></label><label>Containing date <input type="date" value={date} onChange={e=>setDate(e.target.value)} /></label></div>
    {error && <p role="alert">{error}</p>}{!projectId && <p>Select a project.</p>}{summary && <><p>{summary.reports} approved reporting days</p>
    <Table title="Production" headers={['Activity','Unit','Planned','Completed']} rows={summary.production.map(r=>[r.activity,r.unit,r.planned,r.actual])}/>
    <Table title="Daily production shortfalls" headers={['Date','Activity','Unit','Shortfall']} rows={summary.delays.map(r=>[r.date,r.activity,r.unit,r.planned-r.actual])}/>
    <Table title="Labour hours" headers={['Crew person-hours','Employee regular hours','Employee overtime']} rows={[[summary.manpower.crewPersonHours,summary.manpower.employeeRegularHours,summary.manpower.employeeOvertimeHours]]}/>
    <Table title="Equipment hours" headers={['Asset','Working','Idle','Downtime']} rows={summary.equipment.map(r=>[r.asset,r.working,r.idle,r.downtime])}/>
    <Table title="Materials" headers={['Material','Unit','Received','Consumed','Wastage']} rows={summary.materials.map(r=>[r.material,r.unit,r.received,r.consumed,r.wastage])}/></>}
  </section>
}