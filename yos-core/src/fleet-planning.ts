import { Router } from 'express';
import { z } from 'zod';
import prisma from './prisma';
import { authenticateToken } from './middleware/auth';
import { requirePermission } from './middleware/permission';

const date = z.string().date().transform(day => new Date(day + 'T00:00:00Z'));
const filters = z.object({startDate:date, endDate:date, projectId:z.string().min(1).optional()})
  .refine(f => f.startDate <= f.endDate && +f.endDate - +f.startDate <= 90 * 86400000);
const allocationFields = z.object({equipmentId:z.string().min(1), projectId:z.string().min(1), operatorId:z.string().min(1).nullish(), startDate:date, endDate:date})
  .refine(f => f.startDate <= f.endDate);
const identity = {id:true, fullName:true};
export const fleetPlanning = Router();
fleetPlanning.use(authenticateToken);
fleetPlanning.get('/availability', requirePermission('module.fleet.view', {scopeType:'COMPANY'}), async (req,res,next) => {
  const input = filters.safeParse(req.query);
  if (!input.success) { res.status(400).json({error:'Choose a date range of up to 91 days.'}); return; }
  try {
    const {startDate,endDate,projectId} = input.data;
    const through = new Date(+endDate + 86400000);
    const [assets,projects,operators,maintenance,spend,pendingRequests] = await Promise.all([
      prisma.equipmentMaster.findMany({orderBy:{assetCode:'asc'},select:{id:true,assetCode:true,operationalStatus:true,allocations:{
        where:{startDate:{lt:through},OR:[{endDate:null},{endDate:{gte:startDate}}],status:{in:['ACTIVE','SCHEDULED']}},
        orderBy:{startDate:'asc'},include:{operator:{select:identity}},
      }}}),
      prisma.project.findMany({select:{id:true,projectCode:true,projectName:true},orderBy:{projectCode:'asc'}}),
      prisma.user.findMany({where:{isActive:true,role:{roleName:'FOREMAN'}},select:identity,orderBy:{fullName:'asc'}}),
      prisma.jobCard.findMany({where:{serviceType:{startsWith:'PREVENTIVE'},status:{not:'COMPLETED'}},select:{jobNumber:true,openedDate:true,status:true,serviceType:true,equipment:{select:{id:true,assetCode:true}}},orderBy:{openedDate:'asc'}}),
      prisma.jobCard.aggregate({where:{status:'COMPLETED',completedDate:{gte:startDate,lt:through}},_sum:{totalCost:true}}),
      prisma.request.count({where:{projectId,category:{in:['EQUIPMENT','EQUIPMENT_PROCUREMENT','EQUIPMENT_MOBILIZATION']},currentStatus:{in:['SUBMITTED','UNDER_REVIEW','ESCALATED']}}}),
    ]);
    const days:string[] = [];
    for(let time=+startDate; time<+through; time+=86400000) days.push(new Date(time).toISOString().slice(0,10));
    const equipment = assets.filter(a => !projectId || a.allocations.some(v=>v.projectId===projectId)).map(asset=>({
      ...asset, days:days.map(day=>{
        const allocations = asset.allocations.filter(a=>a.startDate.toISOString().slice(0,10)<=day && (!a.endDate || a.endDate.toISOString().slice(0,10)>=day));
        return allocations.length ? allocations.map(a=>projects.find(p=>p.id===a.projectId)?.projectCode ?? a.projectId).join(', ') : 'Unallocated';
      }),
    }));
    res.json({days,equipment,projects,operators,assets:assets.map(({id,assetCode})=>({id,assetCode})),maintenance:maintenance.filter(m=>!projectId || equipment.some(a=>a.id===m.equipment.id)),maintenanceExpenditure:spend._sum.totalCost ?? 0,pendingRequests});
  } catch(error){next(error);}
});
fleetPlanning.post('/allocations',requirePermission('module.fleet.update',{scopeType:'COMPANY',action:'U'}),async(req,res,next)=>{
  const input=allocationFields.safeParse(req.body);
  if(!input.success){res.status(400).json({error:'Select equipment, a project and valid mobilization dates.'});return;}
  try {
    const data=input.data;
    const result=await prisma.$transaction(async tx=>{
      const project=await tx.project.findUnique({where:{id:data.projectId},select:{id:true}});
      const asset=await tx.equipmentMaster.findUnique({where:{id:data.equipmentId},select:{id:true}});
      const operator=data.operatorId ? await tx.user.findFirst({where:{id:data.operatorId,isActive:true,role:{roleName:'FOREMAN'}},select:{id:true}}) : null;
      if(!project || !asset || (data.operatorId && !operator)) return null;
      const conflict=await tx.equipmentAllocation.findFirst({where:{AND:[
        {OR:[{equipmentId:data.equipmentId},...(data.operatorId?[{operatorId:data.operatorId}]:[])]},
        {status:{in:['SCHEDULED','ACTIVE']},startDate:{lt:new Date(+data.endDate+86400000)},OR:[{endDate:null},{endDate:{gte:data.startDate}}]},
      ]}});
      if(conflict) return 'overlap';
      return tx.equipmentAllocation.create({data});
    });
    if(!result){res.status(400).json({error:'Select a registered project, asset and eligible operator.'});return;}
    if(result==='overlap'){res.status(409).json({error:'The asset or operator already has an allocation in this period.'});return;}
    res.status(201).json({allocation:result});
  }catch(e){next(e);}
});
