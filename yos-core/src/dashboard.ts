import {Router} from 'express';
import {z} from 'zod';
import prisma from './prisma';
import {authenticateToken,AuthenticatedRequest} from './middleware/auth';
import {requireAnyScopePermission} from './middleware/permission';
import {PermissionService} from './services/permission.service';
import {ProjectService} from './services/project.service';
import {PlanningService} from './services/planning.service';
import {latestApprovedReportIds} from './services/report-summary.service';

export const dashboard=Router();
dashboard.get('/civil',authenticateToken,requireAnyScopePermission('module.civil.view','module.executive.view'),async(req:AuthenticatedRequest,res,next)=>{
  try{
    const actor=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id},include:{role:true}});
    const projects=await ProjectService.listProjects(actor.id,actor.role.hierarchyLevel);
    const today=new Date();today.setUTCHours(0,0,0,0);

    const rows=await Promise.all(projects.map(async project=>{
      const [activities,expense,budget,pendingRequests]=await Promise.all([
        PlanningService.getProjectWBS(project.id),
        prisma.actualExpense.aggregate({where:{projectId:project.id},_sum:{amount:true}}),
        prisma.projectBudget.findMany({where:{projectId:project.id,status:{in:['APPROVED','REVISED']}},select:{approvedAmount:true,revisedAmount:true,status:true}}),
        prisma.request.count({where:{projectId:project.id,currentStatus:{in:['SUBMITTED','UNDER_REVIEW','ESCALATED']}}}),
      ]);
      // Activities use different units (LS, ml, m2, m3), so quantities cannot be summed.
      // Progress is the mean of each activity's own completion percentage.
      const measured=activities.filter(a=>a.progressPct!==null && Number.isFinite(a.progressPct));
      const progressPct=measured.length?Number((measured.reduce((n,a)=>n+(a.progressPct ?? 0),0)/measured.length).toFixed(1)):null;
      const spent=expense._sum.amount ?? 0;
      const approved=budget.reduce((n,b)=>n+(b.status==='REVISED' ? (b.revisedAmount ?? b.approvedAmount) : b.approvedAmount),0);
      const delayed=activities.filter(a=>new Date(a.endDate)<today && (a.progressPct ?? 0)<100);

      const start=new Date(project.startDate),end=new Date(project.endDate);
      const duration=Math.max(1,+end-+start);
      const elapsed=Math.min(1,Math.max(0,(+today-+start)/duration));
      let rag:'GREEN'|'AMBER'|'RED'|'UNKNOWN'='UNKNOWN';
      if(progressPct!==null){
        const gap=100*elapsed-progressPct;
        rag=gap<=5?'GREEN':gap<=20?'AMBER':'RED';
      }

      return {
        id:project.id,projectCode:project.projectCode,projectName:project.projectName,clientName:project.clientName,
        status:project.status,category:project.category,contractAmount:project.contractAmount,
        startDate:project.startDate,endDate:project.endDate,
        progressPct,
        activities:activities.map(a=>({id:a.id,code:a.code,name:a.name,unit:a.unit,plannedQty:a.plannedQty,actualQty:a.actualQty,progressPct:a.progressPct})),
        expenditure:spent,approvedBudget:approved,
        budgetUtilizationPct:approved>0?Number((100*spent/approved).toFixed(1)):null,
        profitability:project.contractAmount-spent,
        pendingRequests,delayedActivities:delayed.map(a=>({id:a.id,code:a.code,name:a.name,plannedEndDate:a.endDate,progressPct:a.progressPct})),
        rag,
      };
    }));
    res.json({projects:rows,generatedAt:new Date().toISOString()});
  }catch(e){next(e)}
});
dashboard.get('/',authenticateToken,requireAnyScopePermission('module.executive.view','module.civil.view','module.daily_report.view'),async(req:AuthenticatedRequest,res,next)=>{
  const parsed=z.object({from:z.string().date(),to:z.string().date(),projectId:z.string().optional(),departmentId:z.string().optional()}).safeParse(req.query);
  if(!parsed.success || parsed.data.to<parsed.data.from){res.status(400).json({error:'Choose a valid reporting period.'});return;}
  try{
    const {from,to,projectId,departmentId}=parsed.data;
    const start=new Date(from),end=new Date(+new Date(to)+86400000);
    const actor=await prisma.user.findUniqueOrThrow({where:{id:req.user!.id},include:{role:true,department:true,assignments:{where:{isActive:true}}}});
    const grants=await PermissionService.resolveGrants(actor.roleId);
    const can=(key:string,id:string)=>grants.some(g=>g.key===key && (g.scopeType==='COMPANY' || (g.scopeType==='PROJECT' && (!g.scopeValue || g.scopeValue===id) && actor.assignments.some(a=>a.projectId===id))));
    const scope=await PermissionService.dailyReportScopeFilter(actor.id,actor.roleId);
    const projects=(await ProjectService.listProjects(actor.id,actor.role.hierarchyLevel)).filter(p=>!projectId || projectId===p.id);
    const departmentOptions=await prisma.department.findMany({select:{id:true,name:true},orderBy:{name:'asc'}});
    let civilReports=0,mechanicalReports=0,profit=0,valuedProjects=0,mechVisible=false;
    const results=[];
    for(const project of projects){
      const id=project.id;
      const ids=await latestApprovedReportIds(id,{start:new Date(0),end});
      const reports=scope?await prisma.dailyReport.findMany({where:{id:{in:ids},AND:[scope],preparedBy:{departmentId}},select:{id:true,reportDate:true,productionLogs:{select:{quantityExecuted:true,unit:true,activityName:true}}}}):[];
      civilReports+=reports.filter(r=>r.reportDate>=start).length;
      if(can('module.fleet.view',id) && (actor.department.wing==='MECH' || actor.role.wing==='CENTRAL')){
        mechVisible=true;
        mechanicalReports+=await prisma.mechanicalReport.count({where:{projectId:id,reportDate:{gte:start,lt:end},status:'APPROVED',author:{departmentId}}});
      }
      const activities=can('module.planning.view',id) && !departmentId?await prisma.wbsActivity.findMany({where:{projectId:id,startDate:{lt:end}},select:{id:true,name:true,unit:true,plannedQty:true,endDate:true,startDate:true}}):[];
      const sameUnit=(a:{name:string;unit:string},b:{name:string;unit:string})=>a.name.toLowerCase()===b.name.toLowerCase() && a.unit===b.unit;
      const production=activities.map(a=>{
        const comparable=scope && activities.filter(b=>sameUnit(a,b)).length===1;
        const actual=comparable?reports.flatMap(r=>r.productionLogs).filter(log=>sameUnit(a,{name:log.activityName,unit:log.unit})).reduce((n,l)=>n+l.quantityExecuted,0):null;
        return {id:a.id,name:a.name,unit:a.unit,planned:a.plannedQty,actual,overdue:actual!==null && a.endDate<new Date(to) && actual<a.plannedQty};
      });
      let surplus:number|null=null;
      if(!departmentId && can('module.budget.view',id)){
        const expenses=await prisma.actualExpense.aggregate({where:{projectId:id,expenseDate:{lt:end}},_sum:{amount:true}});
        surplus=project.contractAmount-(expenses._sum.amount ?? 0);profit+=surplus;valuedProjects++;
      }
      results.push({id,name:project.projectName,production,profit:surplus});
    }
    res.json({projects:results,departments:departmentOptions,civilReports:scope?civilReports:null,mechanicalReports:mechVisible?mechanicalReports:null,profit:valuedProjects?profit:null});
  }catch(e){next(e)}
});
