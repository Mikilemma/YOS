import {Router} from 'express';
import {z} from 'zod';
import prisma from './prisma';
import {authenticateToken,AuthenticatedRequest} from './middleware/auth';
import {PermissionService} from './services/permission.service';
import {getAppraisalWeights, saveAppraisalWeights} from './services/appraisal-weights';
export const incentiveAdjustments=Router();
incentiveAdjustments.get('/appraisal-weights',authenticateToken,async(_req,res,next)=>{
  try{res.json({weights:await getAppraisalWeights()});}
  catch(e){next(e)}
});
incentiveAdjustments.put('/appraisal-weights',authenticateToken,async(req:AuthenticatedRequest,res,next)=>{
  try{
    const actor=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id},include:{role:true}});
    const grants=await PermissionService.resolveGrants(actor.roleId);
    const allowed=grants.some(g=>['module.incentives.approve','module.incentives.configure'].includes(g.key));
    if(!allowed){res.status(403).json({error:'Managing appraisal weights requires incentive approval authority.'});return;}
    const weights=await saveAppraisalWeights(req.body?.weights ?? req.body);
    await prisma.auditLog.create({data:{userId:actor.id,entityType:'SystemConfig',entityId:'incentive.appraisal_weights',action:'UPDATE_APPRAISAL_WEIGHTS',postState:JSON.stringify(weights)}});
    res.json({weights});
  }catch(e:any){res.status(400).json({error:e.message});}
});
incentiveAdjustments.patch('/:id/adjustment',authenticateToken,async(req:AuthenticatedRequest,res,next)=>{
  const parsed=z.object({action:z.enum(['ASSIGN_TASKFORCE','REMOVE_TASKFORCE','DISQUALIFY']),reason:z.string().trim().min(1).max(2000)}).safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:'Select an adjustment and enter the decision or verification reference.'});return;}
  const {action,reason}=parsed.data,actorId=req.user!.id;
  try{
    const user=await prisma.user.findUniqueOrThrow({where:{id:actorId},include:{role:true,department:true,assignments:{where:{isActive:true}}}});
    if(action!=='DISQUALIFY' && user.role.roleName!=='MANAGING_DIRECTOR'){res.status(403).json({error:'Task force membership requires Managing Director consent.'});return;}
    const grants=(await PermissionService.resolveGrants(user.roleId)).filter(g=>g.key==='module.incentives.approve' || g.key==='incentive.run.approve');
    const changed=await prisma.$transaction(async tx=>{
      const row=await tx.employeeIncentive.findUniqueOrThrow({where:{id:req.params.id},include:{employee:{include:{department:true}}}});
      const allowed=grants.some(g=>g.scopeType==='COMPANY' || (g.scopeType==='DEPARTMENT' && (g.scopeValue || user.departmentId)===row.employee.departmentId) || (g.scopeType==='WING' && (g.scopeValue || user.department.wing)===row.employee.department.wing) || (g.scopeType==='PROJECT' && (!g.scopeValue || g.scopeValue===row.projectId) && user.assignments.some(a=>a.projectId===row.projectId)));
      if(!allowed || actorId===row.employeeId || (action==='DISQUALIFY' && user.role.hierarchyLevel<3)) return 'forbidden';
      if(!['SUBMITTED','UNDER_REVIEW'].includes(row.status)) return 'closed';
      const update=action==='DISQUALIFY' ? {isDisqualified:true,status:'REJECTED',disqualificationReason:reason,totalPayable:0} : {isSpecialTaskforce:action==='ASSIGN_TASKFORCE',taskforceMultiplier:action==='ASSIGN_TASKFORCE'?2:1,totalPayable:(row.directAmount+row.appraisalAmount)*(action==='ASSIGN_TASKFORCE'?2:1)};
      const claim=await tx.employeeIncentive.updateMany({where:{id:row.id,updatedAt:row.updatedAt,status:row.status},data:update});
      if(!claim.count) return 'closed';
      if(action==='DISQUALIFY')await tx.approvalInstance.updateMany({where:{employeeIncentiveId:row.id,status:{in:['SUBMITTED','UNDER_REVIEW']}},data:{status:'REJECTED',completedAt:new Date()}});
      await tx.auditLog.create({data:{userId:actorId,entityType:'EmployeeIncentive',entityId:row.id,action,preState:JSON.stringify({totalPayable:row.totalPayable,status:row.status}),postState:JSON.stringify({...update,reason})}});
      return 'saved';
    });
    if(changed==='forbidden'){res.status(403).json({error:'Insufficient authority for this statement.'});return;}
    if(changed==='closed'){res.status(409).json({error:'Only a pending statement can be adjusted. Refresh the register.'});return;}
    res.json({saved:true});
  }catch(e){next(e)}
});
