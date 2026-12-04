import prisma from '../prisma';
import { latestApprovedReportIds } from './report-summary.service';
import { z } from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
  const parsed = new Date(s);
  return Number.isFinite(+parsed) && parsed.toISOString().startsWith(s);
});
const label = z.string().trim().min(1).max(160);
const quantity = z.number().finite().nonnegative();
const activityInput = z.object({ code: label, name: label, category: label, unit: label, plannedQty: quantity,
  dailyTargetQty: quantity, weeklyTargetQty: quantity, startDate: date, endDate: date,
  requiredManpower: z.array(z.object({trade:label,count:z.number().int().positive()})).max(100),
  requiredMaterials: z.array(z.object({name:label,qty:quantity,unit:label})).max(100),
}).refine(a => a.endDate >= a.startDate, {message:'Finish date precedes start date.'});
export class PlanningService {
  static async saveActivity(projectId:string, body:unknown, id?:string) {
    const a=activityInput.parse(body);
    const data={...a,projectId,startDate:new Date(a.startDate),endDate:new Date(a.endDate),requiredMaterials:JSON.stringify(a.requiredMaterials),requiredManpower:JSON.stringify(a.requiredManpower)};
    return id ? prisma.wbsActivity.update({where:{id,projectId},data}) : prisma.wbsActivity.create({data});
  }
  static async getProjectWBS(projectId:string) {
    const [activities, reports] = await Promise.all([
      prisma.wbsActivity.findMany({where:{projectId}, orderBy:{code:'asc'}}),
      latestApprovedReportIds(projectId),
    ]);
    const production = await prisma.dailyProductionLog.groupBy({
      by: ['activityName', 'unit'], where: {dailyReportId: {in: reports}}, _sum: {quantityExecuted:true},
    });
    return activities.map(a=>{
      const matches=production.filter(p=>p.activityName.toLowerCase()===a.name.toLowerCase() && p.unit===a.unit);
      const unique=activities.filter(other=>other.name.toLowerCase()===a.name.toLowerCase() && other.unit===a.unit).length===1;
      const actualQty=unique ? matches.reduce((n,m)=>n+(m._sum.quantityExecuted ?? 0),0) : null;
      return {...a,actualQty,progressPct:actualQty!==null && a.plannedQty>0 ? Math.min(100,100*actualQty/a.plannedQty) : null};
    });
  }
  static async getSCurveForecast(projectId:string) {
    const project=await prisma.project.findUniqueOrThrow({where:{id:projectId}});
    const activities=await this.getProjectWBS(projectId);
    return {projectCode:project.projectCode,projectName:project.projectName,currentProgressPct:null,scheduleVarianceDays:null,sCurveData:[],activities};
  }
}