'use client';
import {useState} from 'react';
import {useAuth} from '../lib/authContext';
import {projectData,uploadRequestAttachment,downloadRequestAttachment} from '../lib/api';
import ModalOverlay from './ModalOverlay';

export const requestCategories=['MATERIAL','MANPOWER','EQUIPMENT','FUEL','SPARE_PARTS','PAYMENT','WORKSHOP','ADMINISTRATIVE','EQUIPMENT_MOBILIZATION','EQUIPMENT_PROCUREMENT','WORKSHOP_MATERIAL'];
const nextStatus:Record<string,string>={APPROVED:'PROCESSING',PROCESSING:'COMPLETED',COMPLETED:'CLOSED'};
export default function RequestApprovalModule({rows,projectId,refresh}:{rows:any[];projectId:string;refresh:()=>Promise<void>}){
  const {role,can}=useAuth();
  const [pending,setPending]=useState<{row:any;action:string}|null>(null),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  async function run(work:()=>Promise<void>){
    if(busy)return;setBusy(true);setError('');setMessage('');
    try{await work()}catch(e:any){setError(e.message)}finally{setBusy(false);await refresh()}
  }
  return <section className="space-y-4"><h2 className="text-xl font-semibold">Requisitions and approvals</h2>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {can('module.approvals.create') && <details className="rounded-xl border bg-surface-1 p-4"><summary>Create requisition</summary>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const f=new FormData(form);
        void run(async()=>{const quantity=Number(f.get('quantity')),rate=Number(f.get('rate'));
          const {request}=await projectData('/requests',{category:f.get('category'),justification:f.get('reason'),projectId:projectId || undefined,estimatedAmount:Math.round(quantity*rate*100)/100,items:[{description:f.get('item'),unit:f.get('unit'),quantity,estimatedUnitCost:rate}]});
          setMessage('Requisition '+request.referenceNo+' submitted.');
          const file=f.get('attachment') as File;form.reset();
          if(file?.size)try{await uploadRequestAttachment(request.id,file)}catch(e:any){throw new Error('Requisition saved. Retry the attachment on its record. '+e.message)}
        })}}>
        <label>Category <select name="category">{requestCategories.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Item or service <input name="item" required/></label><label>Quantity <input name="quantity" type="number" min=".001" step="any" required/></label><label>Unit <input name="unit" required/></label>
        <label>Estimated unit cost (ETB) <input type="number" name="rate" min="0" step=".01" required/></label>
        <label>Justification <textarea name="reason" required/></label><label>Attachment <input type="file" name="attachment" accept="image/*,video/*,.pdf"/></label><button disabled={busy}>Submit requisition</button>
      </form></details>}
    {rows.length===0 && <p>No requisitions available.</p>}
    {rows.map(row=>{
      const instance=row.approvalInstances?.[0],steps=instance?.route.steps || [];
      const start=steps.findIndex((s:any)=>s.stepNo===instance?.currentStep);
      const group:any[]=start<0?[]:[steps[start]];
      if(group[0]?.mode==='PARALLEL') for(const s of steps.slice(start+1)){if(s.mode!=='PARALLEL')break;group.push(s)}
      const outstanding=group.filter(s=>!instance.actions.some((a:any)=>a.stepNo===s.stepNo && ['REVIEW','RECOMMEND'].includes(a.action)));
      const assigned=['SUBMITTED','UNDER_REVIEW','ESCALATED'].includes(row.currentStatus) && outstanding.some(s=>s.approverRole.roleName===role?.roleName);
      const actions:string[]=[];
      if(assigned && start+group.length<steps.length && can('module.approvals.review'))actions.push('REVIEW','RECOMMEND');
      if(assigned && start+group.length===steps.length && can('module.approvals.approve') && role?.id!==row.requestedById)actions.push('APPROVE');
      if(assigned && can('module.approvals.review'))actions.push('RETURN','REJECT');
      if(nextStatus[row.currentStatus] && can('module.approvals.update'))actions.push(nextStatus[row.currentStatus]);
      return <article key={row.id} className="rounded-xl border bg-surface-1 p-4 space-y-2"><h3 className="font-semibold">{row.justification}</h3>
        <p>{row.referenceNo} · {row.category} · {row.currentStatus} · ETB {row.estimatedAmount.toLocaleString()}</p>
        <p>{row.project?.projectCode} · {row.requestedBy?.fullName}</p>
        {assigned && <p>Awaiting {outstanding.map(s=>s.approverRole.roleName).join(', ')}</p>}
        {row.attachments?.map((a:any)=><button key={a.id} onClick={()=>downloadRequestAttachment(row.id,a).catch(e=>setError(e.message))}>{a.fileName}</button>)}
        {role?.id===row.requestedById && ['SUBMITTED','RETURNED'].includes(row.currentStatus) && <label>Add attachment <input type="file" disabled={busy} accept="image/*,video/*,.pdf" onChange={e=>{const file=e.target.files?.[0];if(file)void run(async()=>{await uploadRequestAttachment(row.id,file);setMessage('Attachment added.')})}}/></label>}
        <div className="flex flex-wrap gap-3">{actions.map(action=><button key={action} disabled={busy} onClick={()=>{setPending({row,action});setReason('')}}>{action.replaceAll('_',' ')}</button>)}</div>
        <details><summary>Action history</summary>{row.approvalHistory.map((h:any)=><p key={h.id}>{h.actionType} · {h.actionBy?.fullName} · {h.remarks}</p>)}</details>
      </article>
    })}
    {pending && <ModalOverlay className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-3"><form role="alertdialog" aria-modal="true" aria-label="Confirm requisition action" className="space-y-3 rounded-xl bg-surface-1 p-5" onSubmit={e=>{e.preventDefault();void run(async()=>{
      const {row,action}=pending;const transition=nextStatus[row.currentStatus]===action;
      await projectData('/requests/'+row.id+(transition?'/status':'/action'),transition?{status:action}:{action,remarks:reason},'PATCH');
      setPending(null);setMessage('Requisition updated.');
    })}}><h3>Confirm {pending.action.toLowerCase()} for {pending.row.referenceNo}</h3>
      {['REJECT','RETURN'].includes(pending.action) && <label>Reason <textarea required value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      {error && <p role="alert">{error}</p>}<button type="button" disabled={busy} onClick={()=>setPending(null)}>Cancel</button> <button disabled={busy}>Confirm</button>
    </form></ModalOverlay>}
  </section>
}
