'use client';

interface Activity {
  id:string; name:string; unit:string; plannedQty:number; actualQty:number|null; progressPct:number|null;
  startDate:string; endDate:string; requiredManpower?:string; requiredMaterials?:string; requiredEquipment?:string;
}
function resources(raw:string|undefined, kind:'crew'|'materials'|'equipment') {
  if (!raw) return '';
  try {
    return JSON.parse(raw).map((item:any) => kind==='crew' ? item.count+' '+item.trade : kind==='equipment' ? item.qty+' × '+item.name : item.qty+' '+item.unit+' '+item.name).join(', ');
  } catch {return 'Resource details unavailable';}
}
export default function ActivitySchedule({activities}:{activities:Activity[]}) {
  const today = new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Addis_Ababa'});
  const day = Date.parse(today);
  const upcoming = activities.filter(a=>Date.parse(a.startDate)>=day && Date.parse(a.startDate)<day+7*86400000);
  const overdue = activities.filter(a=>a.endDate.slice(0,10)<today && a.progressPct!==null && a.progressPct<100);
  return <section className="rounded-xl border border-border-subtle bg-surface-1 p-5 space-y-4">
    <h3 className="font-semibold">Production plan and approved output</h3>
    {activities.length===0 && <p>No WBS activities have been saved for this project.</p>}
    {activities.map(a=><div key={a.id} className="grid gap-1">
      <span>{a.name} · Planned {a.plannedQty} {a.unit} · Actual {a.actualQty ?? 'unmatched'} {a.unit}</span>
      {a.actualQty!==null && a.plannedQty>0 && <progress aria-label={a.name+' output against plan'} value={a.actualQty} max={Math.max(a.plannedQty,a.actualQty)} className="w-full"/>}
    </div>)}
    <div className="grid gap-4 sm:grid-cols-2">{[['Starting in the next seven days',upcoming],['Overdue activities',overdue]].map(([label,rows])=><div key={String(label)}>
      <h4 className="font-semibold">{String(label)}</h4>{(rows as Activity[]).length===0 && <p>None</p>}
      {(rows as Activity[]).map(a=><p key={a.id}>{a.name} · {a.startDate.slice(0,10)} to {a.endDate.slice(0,10)}</p>)}
    </div>)}</div>
    <details><summary>Required manpower, materials and equipment</summary>{activities.map(a=><p key={a.id}>{a.name} · {[resources(a.requiredManpower,'crew'), resources(a.requiredMaterials,'materials'), resources(a.requiredEquipment,'equipment')].filter(Boolean).join(' / ') || 'No requirements entered'}</p>)}</details>
  </section>;
}
