'use client';
import { useState } from 'react';
import { projectData } from '../lib/api';
import { useAuth } from '../lib/authContext';

type Resource = {trade:string;count:number} | {name:string;qty:number;unit:string};
export default function ActivityEditor({projectId,activities,onSave}:{projectId:string;activities:any[];onSave:()=>void}){
 const {can}=useAuth();const [id,setId]=useState(''),[people,setPeople]=useState<Resource[]>([]),[materials,setMaterials]=useState<Resource[]>([]),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const selected=activities.find(a=>a.id===id);
 function select(id:string){setId(id);const a=activities.find(row=>row.id===id);setPeople(JSON.parse(a?.requiredManpower||'[]'));setMaterials(JSON.parse(a?.requiredMaterials||'[]'));setError('');}
 if(!projectId||!can('module.planning.create')&&!can('module.planning.update'))return null;
 function resources(rows:Resource[], material:boolean){
   const set=material?setMaterials:setPeople;
   return <fieldset className="space-y-1"><legend>{material?'Required materials':'Required manpower'}</legend>{rows.map((row,i)=><div className="flex flex-wrap gap-2" key={i}>{Object.entries(row).map(([field,value])=><label key={field}>{field} <input required className="border rounded p-1" type={typeof value==='number'?'number':'text'} min={field==='count'?1:0} step={field==='count'?1:'any'} value={value} onChange={e=>set(rows.map((r,j)=>j===i?{...r,[field]:typeof value==='number'?Number(e.target.value):e.target.value}:r))}/></label>)}<button type="button" onClick={()=>set(rows.filter((_,j)=>j!==i))}>Remove</button></div>)}<button type="button" className="underline" onClick={()=>set([...rows,material?{name:'',qty:0,unit:''}:{trade:'',count:1}])}>{material?'Add material':'Add trade'}</button></fieldset>
 }
 return <details className="rounded-xl border bg-surface-1 p-4"><summary className="font-semibold">Manage planned activities</summary><select aria-label="Choose activity" value={id} onChange={e=>select(e.target.value)}><option value="">New activity</option>{activities.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select>
 <form key={id} className="grid gap-3 my-3 text-sm" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');setMessage('');const form=e.currentTarget;const body=Object.fromEntries(new FormData(form));try{await projectData('/planning/'+projectId+'/wbs'+(id?'/'+id:''),{...body,plannedQty:Number(body.plannedQty),dailyTargetQty:Number(body.dailyTargetQty),weeklyTargetQty:Number(body.weeklyTargetQty),requiredManpower:people,requiredMaterials:materials},id?'PUT':'POST');setMessage('Activity saved.');onSave();if(!id){form.reset();select('')}}catch(e:any){setError(e.message)}finally{setBusy(false)}}}>
 <div className="grid gap-2 md:grid-cols-3">{Object.entries({code:'WBS code',name:'Activity name (as entered in diary)',category:'Category',unit:'Unit',plannedQty:'Total planned quantity',dailyTargetQty:'Daily target',weeklyTargetQty:'Weekly target',startDate:'Start date',endDate:'Finish date'}).map(([field,label])=><label key={field} className="grid">{label}<input className="rounded border p-2" name={field} type={field.endsWith('Date')?'date':field.endsWith('Qty')?'number':'text'} required min={0} step="any" defaultValue={field.endsWith('Date')?selected?.[field]?.slice(0,10):selected?.[field] ?? (field.endsWith('Qty')?0:'')}/></label>)}</div>
 {resources(people,false)}{resources(materials,true)}<button disabled={busy||!can(id?'module.planning.update':'module.planning.create')} className="justify-self-start rounded bg-brand px-3 py-2 text-on-brand">Save activity</button></form>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</details>
}