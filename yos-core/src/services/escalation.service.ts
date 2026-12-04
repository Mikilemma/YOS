import prisma from '../prisma';

// Notify the next configured authority once for each overdue requisition step.
export async function escalateOverdueRequests(now=new Date()){
  const instances=await prisma.approvalInstance.findMany({where:{requestId:{not:null},status:{in:['SUBMITTED','UNDER_REVIEW']},escalatedAt:null},include:{request:{select:{referenceNo:true}},route:{include:{steps:{orderBy:{stepNo:'asc'}}}}}});
  for(const i of instances){
    const step=i.route.steps.find(s=>s.stepNo===i.currentStep);
    if(!step?.slaHours || +now-+(i.stepStartedAt||i.startedAt)<step.slaHours*3600000)continue;
    const next=i.route.steps.find(s=>s.stepNo>step.stepNo && s.mode!=='PARALLEL');
    const roleId=(step.onTimeout==='ESCALATE'?next?.approverRoleId:null)||step.approverRoleId;
    await prisma.$transaction(async tx=>{
      const recipients=await tx.user.findMany({where:{roleId,isActive:true},select:{id:true}});
      if(!recipients.length)return;
      const claimed=await tx.approvalInstance.updateMany({where:{id:i.id,actionVersion:i.actionVersion,escalatedAt:null,status:i.status},data:{escalatedAt:now,...(step.onTimeout==='ESCALATE'?{status:'ESCALATED'}:{})}});
      if(!claimed.count)return;
      await tx.notification.createMany({data:recipients.map(u=>({userId:u.id,type:'REQUEST_OVERDUE',message:'Approval overdue for '+i.request?.referenceNo,linkEntityType:'Request',linkEntityId:i.requestId!}))});
    });
  }
}