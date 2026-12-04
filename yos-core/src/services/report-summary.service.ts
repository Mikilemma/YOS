import { Prisma } from '@prisma/client';
import prisma from '../prisma';

export function reportingPeriod(period: string, date: string) {
  const start = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+start) || start.toISOString().slice(0,10) !== date) throw new Error('Choose a valid date.');
  if (period === 'weekly') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  else if (period === 'monthly') start.setUTCDate(1);
  else throw new Error('Select weekly or monthly.');
  const end = new Date(start);
  if (period === 'monthly') end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + 7);
  return { start, end };
}

export async function latestApprovedReportIds(projectId: string, range?: ReturnType<typeof reportingPeriod>) {
  const reports = await prisma.dailyReport.findMany({
    where: { projectId, approvalStatus: 'APPROVED', reportDate: range && { gte: range.start, lt: range.end } },
    orderBy: [{reportDate:'asc'}, {revisionNo:'desc'}], distinct: ['reportDate'], select: {id:true},
  });
  return reports.map(report => report.id);
}

export async function approvedDiarySummary(projectId: string, scope: Prisma.DailyReportWhereInput, range?: ReturnType<typeof reportingPeriod>) {
  const reports = await prisma.dailyReport.findMany({
    where: { AND: [scope], id: { in: await latestApprovedReportIds(projectId, range) } },
    orderBy: { reportDate: 'asc' },
    include: { productionLogs: true, equipmentLogs: { include: { equipment: { select: { assetCode: true } } } }, materialLogs: true, manpowerLogs: true, employeeLogs: true },
  });
  const production = new Map<string, { activity: string; unit: string; planned: number; actual: number }>();
  const materials = new Map<string, { material: string; unit: string; received: number; consumed: number; wastage: number }>();
  const equipment = new Map<string, { asset: string; working: number; idle: number; downtime: number }>();
  const manpower = { crewPersonHours: 0, employeeRegularHours: 0, employeeOvertimeHours: 0 };
  const delays = [];
  for (const report of reports) {
    const day = new Map<string, { activity: string; unit: string; planned: number; actual: number }>();
    for (const row of report.productionLogs) {
      const key = JSON.stringify([row.activityName, row.unit]);
      for (const totals of [day, production]) {
        const item = totals.get(key) || { activity: row.activityName, unit: row.unit, planned: 0, actual: 0 };
        item.planned += row.plannedQuantity; item.actual += row.quantityExecuted;
        totals.set(key, item);
      }
    }
    for (const item of day.values()) if (item.actual < item.planned) delays.push({ date: report.reportDate.toISOString().slice(0,10), ...item });
    for (const row of report.materialLogs) {
      const key = JSON.stringify([row.materialName, row.unit]);
      const item = materials.get(key) || { material: row.materialName, unit: row.unit, received: 0, consumed: 0, wastage: 0 };
      item.received += row.receivedQty; item.consumed += row.consumedQty; item.wastage += row.wastageQty;
      materials.set(key, item);
    }
    for (const row of report.equipmentLogs) {
      const item = equipment.get(row.equipmentId) || { asset: row.equipment.assetCode, working: 0, idle: 0, downtime: 0 };
      item.working += row.workingHours; item.idle += row.idleHours; item.downtime += row.downtimeHours;
      equipment.set(row.equipmentId, item);
    }
    for (const row of report.manpowerLogs) manpower.crewPersonHours += row.totalManHours;
    for (const row of report.employeeLogs) { manpower.employeeRegularHours += row.normalHours; manpower.employeeOvertimeHours += row.otHours; }
  }
  return { reports: reports.length, production: [...production.values()], materials: [...materials.values()], equipment: [...equipment.values()], manpower, delays };
}
