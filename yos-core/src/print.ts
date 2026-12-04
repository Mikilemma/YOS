import {Readable} from 'stream';
import ExcelJS from 'exceljs';
import {ExportService} from './services/export.service';
import {requirePermission} from './middleware/permission';
import {TurnoverPeriod} from './services/turnover.service';
import { Router } from 'express';
import prisma from './prisma';
import { authenticateToken, AuthenticatedRequest } from './middleware/auth';
import { PermissionService } from './services/permission.service';
import { IncentiveWorkflowService } from './services/incentive-workflow.service';

export const printRoutes=Router();
printRoutes.use(authenticateToken);
const escape=(v:unknown)=>String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function table(title:string, headers:string[], rows:unknown[][]){
 return '<h2>'+escape(title)+'</h2>'+(rows.length?'<table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>No entries</p>');
}
function document(title:string,body:string){return '<!doctype html><html lang="en"><meta charset="utf-8"><title>'+escape(title)+'</title><style>body{font:14px system-ui;margin:2rem;color:#16303c}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:.4rem;text-align:left}h2{font-size:1rem;break-after:avoid}tr{break-inside:avoid}@page{margin:14mm}@media print{body{margin:0}}</style><main><p>YAFRA Engineering Solutions</p><h1>'+escape(title)+'</h1>'+body+'</main></html>'}
printRoutes.get('/incentive/:id/pdf',async(req:AuthenticatedRequest,res,next)=>{
 try{const [s]=await IncentiveWorkflowService.listStatementsForUser(req.user!.id,false,req.params.id);
 if(!s){res.status(404).json({error:'Statement unavailable.'});return;}
 res.set('Cache-Control','no-store').send(document('Individual incentive statement',
 table(s.employee.fullName,['Period','Project','Status','Direct ETB','Appraisal ETB','Total payable ETB'],[[s.periodYear+'-'+s.periodMonth,s.project?.projectCode,s.status,s.directAmount,s.appraisalAmount,s.totalPayable]])+
 table('Calculation',['Activity','Quantity','Unit rate','Direct ETB'],s.items.map(i=>[i.activityType,i.quantity,i.rateEtb,i.directAmount]))+
 table('Performance scores',['Component','Score (%)'],s.performanceBreakdown?Object.entries(JSON.parse(s.performanceBreakdown)):[['Appraisal',s.appraisalScorePercent]])+
 table('Approval history',['Role','Action','Date'],s.approvalInstances.flatMap(i=>i.actions.map(a=>[i.route.steps.find(step=>step.stepNo===a.stepNo)?.approverRole.roleName,a.action,a.actedAt.toISOString().slice(0,10)])))));
 }catch(e){next(e)}
});
printRoutes.get('/reports/:id/pdf',async(req:AuthenticatedRequest,res,next)=>{
 try{const u=req.user!;const role=await prisma.role.findUniqueOrThrow({where:{roleName:u.roleName}});
 const view=await PermissionService.dailyReportScopeFilter(u.id,role.id),exp=await PermissionService.dailyReportScopeFilter(u.id,role.id,'module.daily_report.export');
 if(!view||!exp){res.status(403).json({error:'Report export permission required.'});return;}
 const r=await prisma.dailyReport.findFirst({where:{id:req.params.id,AND:[view,exp]},include:{project:true,preparedBy:{select:{fullName:true}},productionLogs:true,manpowerLogs:true,employeeLogs:{include:{employee:{select:{fullName:true}}}},equipmentLogs:{include:{equipment:true}},materialLogs:true,hseLogs:true,constraints:true,attachments:true}});
 if(!r){res.status(404).json({error:'Report unavailable.'});return;}
 res.set('Cache-Control','no-store').send(document('Daily site report',
 table(r.project.projectName,['Project','Date','Author','Weather','Hours','Revision','Status'],[[r.project.projectCode,r.reportDate.toISOString().slice(0,10),r.preparedBy.fullName,r.weather,r.workingHours,r.revisionNo,r.approvalStatus]])+
 table('Production',['Activity','Unit','Plan','Completed','Ground','Remarks'],r.productionLogs.map(x=>[x.activityName,x.unit,x.plannedQuantity,x.quantityExecuted,x.soilCondition,x.remarks]))+
 table('Manpower',['Trade','Count','Regular hours','Overtime'],r.manpowerLogs.map(x=>[x.tradeName,x.headcount,x.normalHours,x.otHours]))+
 table('Attendance',['Employee','Status','Regular hours','Overtime','Work'],r.employeeLogs.map(x=>[x.employee.fullName,x.attendanceStatus,x.normalHours,x.otHours,x.workDescription]))+
 table('Equipment',['Asset','Working','Idle','Down','Reason'],r.equipmentLogs.map(x=>[x.equipment.assetCode,x.workingHours,x.idleHours,x.downtimeHours,x.downtimeReason]))+
 table('Materials',['Material','Unit','Received','Used','Remaining','Wastage'],r.materialLogs.map(x=>[x.materialName,x.unit,x.receivedQty,x.consumedQty,x.balanceQty,x.wastageQty]))+
 table('Constraints',['Issue','Action','Status'],r.constraints.map(x=>[x.issueDescription,x.actionTaken,x.status]))+
 table('HSE and quality',['Observation','Incident','Inspection','Nonconformity','Correction'],r.hseLogs.map(x=>[x.safetyObservations,x.incidentsAccidents,x.qualityChecks,x.nonConformities,x.correctiveActions]))+
 table('Evidence',['File','Media type'],r.attachments.map(x=>[x.fileName,x.mimeType]))));
 }catch(e){next(e)}
});
const exportTurnover=requirePermission('module.turnover.export',{action:'P',scopeValueFrom:'params',scopeValueParam:'projectId'});
printRoutes.get('/turnover/:projectId/:kind/:value/print',exportTurnover,async(req,res,next)=>{
  try{
    const {projectId,kind,value}=req.params;
    let buffer:Buffer;
    if(kind==='week' && /^\d+$/.test(value))buffer=await ExportService.generateWeeklyTurnoverExcel(projectId,Number(value),req.query.year===undefined?undefined:Number(req.query.year));
    else if(kind==='period' && ['day','week','month','year'].includes(value) && typeof req.query.date==='string')buffer=await ExportService.generatePeriodTurnoverExcel(projectId,value as TurnoverPeriod,req.query.date);
    else {res.status(400).json({error:'Choose a valid reporting period.'});return;}
    const workbook=new ExcelJS.Workbook();
    await workbook.xlsx.read(Readable.from([buffer]));
    const sheets=workbook.worksheets.map(sheet=>{
      const rows:string[][]=[];
      sheet.eachRow(row=>{const values:string[]=[];row.eachCell({includeEmpty:true},cell=>values.push(cell.text));rows.push(values)});
      return table(sheet.name,[],rows);
    });
    res.set('Cache-Control','no-store').send(document('Turnover report',sheets.join('')));
  }catch(e){next(e)}
});