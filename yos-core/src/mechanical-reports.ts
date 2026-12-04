import {Router} from 'express';
import {z} from 'zod';
import prisma from './prisma';
import {authenticateToken,AuthenticatedRequest} from './middleware/auth';
import {requirePermission} from './middleware/permission';
import {DailyReportWorkflowService} from './services/daily-report-workflow.service';

export const mechanicalReports=Router();
mechanicalReports.use(authenticateToken);
const view=requirePermission('module.fleet.view',{scopeValueFrom:'params',scopeValueParam:'projectId'});
const hours=z.number().nonnegative().max(24);
const input=z.object({equipmentId:z.string().min(1),reportDate:z.string().date(),operatingHours:hours,idleHours:hours,downtimeHours:hours,observations:z.string().trim().min(1).max(5000)}).refine(v=>v.operatingHours+v.idleHours+v.downtimeHours<=24);
mechanicalReports.get('/:projectId',view,async(req:AuthenticatedRequest,res,next)=>{
  try{
    const actor=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id},include:{department:true}});
    const isMechanical=actor.department.wing==='MECH';
    const reports=await prisma.mechanicalReport.findMany({where:{projectId:req.params.projectId,...(!isMechanical?{OR:[{authorId:actor.id},{route:{steps:{some:{approverRoleId:actor.roleId}}}}]}:{})},
      include:{author:{select:{fullName:true}},equipment:{select:{assetCode:true}},history:{orderBy:{stepNo:'asc'}},route:{include:{steps:{include:{approverRole:{select:{roleName:true}}},orderBy:{stepNo:'asc'}}}}},orderBy:{reportDate:'desc'}});
    res.json({reports,canSubmit:isMechanical});
  }catch(e){next(e)}
});
mechanicalReports.post('/:projectId',view,async(req:AuthenticatedRequest,res)=>{
  try{
    const actor=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id},include:{department:true}});
    if(actor.department.wing!=='MECH'){res.status(403).json({error:'Mechanical wing access required.'});return;}
    const data=input.parse(req.body);
    const projectId=req.params.projectId;
    const route=await DailyReportWorkflowService.mechanicalRoute(projectId);
    if(route.steps.some(s=>s.approverRoleId===actor.roleId) && route.steps.every(s=>s.approverRoleId===actor.roleId) && await prisma.user.count({where:{id:{not:actor.id},roleId:actor.roleId,isActive:true}})===0){res.status(409).json({error:'Configure an independent mechanical approver.'});return;}
    const record=await prisma.mechanicalReport.create({data:{...data,projectId,authorId:actor.id,reportDate:new Date(data.reportDate),routeId:route.id,currentStep:route.steps[0].stepNo}});
    res.status(201).json({report:record});
  }catch(e:any){res.status(400).json({error:e instanceof z.ZodError?'Enter the equipment, report date, observations and up to 24 total hours.':e.message});}
});
mechanicalReports.patch('/:projectId/:id',view,async(req:AuthenticatedRequest,res)=>{
  try{
    const {action,remarks}=z.object({action:z.enum(['APPROVE','REJECT']),remarks:z.string().trim().max(2000).optional()}).parse(req.body);
    if(action==='REJECT' && !remarks){res.status(400).json({error:'Enter a rejection reason.'});return;}
    await prisma.$transaction(async tx=>{
      const row=await tx.mechanicalReport.findFirstOrThrow({where:{id:req.params.id,projectId:req.params.projectId,status:{in:['SUBMITTED','UNDER_REVIEW']}},include:{route:{include:{steps:{orderBy:{stepNo:'asc'}}}}}});
      const actor=await tx.user.findUniqueOrThrow({where:{id:req.user!.id}});
      const index=row.route.steps.findIndex(s=>s.stepNo===row.currentStep);
      if(actor.id===row.authorId || row.route.steps[index]?.approverRoleId!==actor.roleId)throw new Error('An independent approver assigned to this step is required.');
      const next=row.route.steps[index+1];
      const status=action==='REJECT'?'REJECTED':next?'UNDER_REVIEW':'APPROVED';
      await tx.mechanicalReport.update({where:{id:row.id,currentStep:row.currentStep,status:row.status},data:{currentStep:action==='APPROVE' && next?next.stepNo:row.currentStep,status}});
      await tx.mechanicalReportAction.create({data:{reportId:row.id,actorId:actor.id,stepNo:row.currentStep,action,remarks}});
    });res.json({saved:true});
  }catch(e:any){res.status(400).json({error:e.message});}
});
