import {Router} from 'express';
import {z} from 'zod';
import prisma from './prisma';
import {authenticateToken,AuthenticatedRequest} from './middleware/auth';
import {requirePermission} from './middleware/permission';
import {PermissionService} from './services/permission.service';
import {RequestService} from './services/request.service';

export const budgetControls=Router();
budgetControls.use(authenticateToken);
const amount=z.number().finite().nonnegative();
const budgetInput=z.object({year:z.number().int().min(2000).max(2100),category:z.string().trim().min(1).max(80),approvedAmount:amount,actualAmount:amount});
async function departments(userId:string,key:string){
  const actor=await prisma.user.findUniqueOrThrow({where:{id:userId},include:{department:true}});
  const grants=(await PermissionService.resolveGrants(actor.roleId)).filter(g=>g.key===key);
  const all=await prisma.department.findMany({select:{id:true,name:true,wing:true},orderBy:{name:'asc'}});
  return all.filter(d=>grants.some(g=>g.scopeType==='COMPANY' || (g.scopeType==='DEPARTMENT' && d.id===(g.scopeValue || actor.departmentId)) || (g.scopeType==='WING' && d.wing===(g.scopeValue || actor.department.wing))));
}
budgetControls.get('/departments/accessible',async(req:AuthenticatedRequest,res,next)=>{
  try{res.json({departments:await departments(req.user!.id,'module.budget.view')})}catch(e){next(e)}
});
budgetControls.get('/department/:departmentId',async(req:AuthenticatedRequest,res,next)=>{
  try{
    const visible=await departments(req.user!.id,'module.budget.view');
    if(!visible.some(d=>d.id===req.params.departmentId)){res.status(403).json({error:'Department budget access required.'});return;}
    const rows=await prisma.departmentBudget.findMany({where:{departmentId:req.params.departmentId},orderBy:[{year:'desc'},{category:'asc'}]});
    res.json({rows,canEdit:(await departments(req.user!.id,'module.budget.approve')).some(d=>d.id===req.params.departmentId)});
  }catch(e){next(e)}
});
budgetControls.post('/department/:departmentId',async(req:AuthenticatedRequest,res,next)=>{
  try{
    const departmentId=req.params.departmentId;
    if(!(await departments(req.user!.id,'module.budget.approve')).some(d=>d.id===departmentId)){res.status(403).json({error:'Department budget approval authority required.'});return;}
    const data=budgetInput.parse(req.body);data.category=data.category.toUpperCase();
    await prisma.$transaction(async tx=>{
      const where={departmentId_year_category:{departmentId,year:data.year,category:data.category}};
      const prior=await tx.departmentBudget.findUnique({where});
      const row=await tx.departmentBudget.upsert({where,create:{...data,departmentId},update:data});
      await tx.auditLog.create({data:{entityId:row.id,entityType:'DepartmentBudget',action:'SAVE',userId:req.user!.id,preState:JSON.stringify(prior),postState:JSON.stringify(data)}});
    });res.json({saved:true});
  }catch(e){if(e instanceof z.ZodError){res.status(400).json({error:'Enter a year, category and nonnegative amounts.'});return;}next(e)}
});
budgetControls.post('/:projectId/revisions',requirePermission('module.budget.update',{scopeValueFrom:'params',scopeValueParam:'projectId',action:'U'}),async(req:AuthenticatedRequest,res)=>{
  try{
    const {category,reason,newAmount}=z.object({category:z.string().min(1),reason:z.string().trim().min(1),newAmount:amount}).parse(req.body);
    const projectId=req.params.projectId;
    const budget=await prisma.projectBudget.findUniqueOrThrow({where:{projectId_category:{projectId,category}}});
    const user=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id}});
    const request=await RequestService.createRequest({projectId,departmentId:user.departmentId,category:'BUDGET_REVISION',estimatedAmount:newAmount,justification:reason,items:[{description:category+' budget revision',quantity:1,unit:'budget',estimatedUnitCost:newAmount}]},user.id,budget.id);
    res.status(201).json({request});
  }catch(e:any){res.status(400).json({error:e.message});}
});
budgetControls.patch('/revisions/:id/action',async(req:AuthenticatedRequest,res)=>{
  try{
    const revision=await prisma.budgetRevision.findUniqueOrThrow({where:{id:req.params.id}});
    if(!revision.requestId)throw new Error('This historical revision has no active approval route.');
    const request=await RequestService.processApprovalAction(revision.requestId,req.body.action,req.user!.id,req.body.remarks);
    res.json({request});
  }catch(e:any){res.status(400).json({error:e.message});}
});
