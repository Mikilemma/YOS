import ExcelJS from 'exceljs';
import { unlink, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import prisma from '../src/prisma';
import { ExportService } from '../src/services/export.service';
import { TurnoverService } from '../src/services/turnover.service';

if (!process.env.YOS_DATABASE_URL?.toLowerCase().includes('turnover-test')) {
  throw new Error('Set YOS_DATABASE_URL to a disposable database file whose name contains "turnover-test".');
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function readWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const filePath = path.join(os.tmpdir(), `yos-turnover-test-${Date.now()}-${Math.random()}.xlsx`);
  await writeFile(filePath, buffer);
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    return workbook;
  } finally {
    await unlink(filePath);
  }
}

async function main() {
  assert(
    TurnoverService.getPeriodRange('week', '2024-12-31').start.toISOString().slice(0, 10) === '2024-12-30',
    'Monday-based reporting week must begin on Monday across a calendar-year boundary'
  );
  assert(TurnoverService.getPeriodRange('week', '2024-12-31').label === '2024-12-30 to 2025-01-05', 'Week label must cover Monday through Sunday');
  assert(TurnoverService.getPeriodRange('month', '2024-12-31').end.toISOString().slice(0, 10) === '2025-01-01', 'Month range must not include the next month');
  assert(TurnoverService.getPeriodRange('year', '2024-12-31').end.toISOString().slice(0, 10) === '2025-01-01', 'Year range must not include the next year');
  let invalidDateRejected = false;
  try {
    TurnoverService.getPeriodRange('day', '2024-02-30');
  } catch {
    invalidDateRejected = true;
  }
  assert(invalidDateRejected, 'Invalid calendar dates must be rejected');

  const user = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
  assert(user, 'A seeded active user is required for the isolated turnover test');

  const project = await prisma.project.create({
    data: {
      projectCode: `TURNOVER-TEST-${Date.now()}`,
      projectName: 'Isolated turnover verification project',
      clientName: 'Test client',
      locationAddress: 'Test location',
      contractAmount: 100000,
      startDate: new Date('2024-01-01T00:00:00.000Z'),
      endDate: new Date('2026-01-01T00:00:00.000Z'),
    },
  });

  try {
    const report = await prisma.dailyReport.create({
      data: {
        projectId: project.id,
        reportDate: new Date('2024-12-30T00:00:00.000Z'),
        weekday: 'M',
        weekNumber: 1,
        preparedById: user.id,
        approvalStatus: 'APPROVED',
        revisionNo: 1,
      },
    });
    await prisma.dailyManpowerLog.create({
      data: {
        dailyReportId: report.id,
        tradeName: 'Site Engineer',
        headcount: 2,
        normalHours: 8,
        otHours: 1,
        totalManHours: 18,
      },
    });
    await prisma.dailyProductionLog.create({
      data: {
        dailyReportId: report.id,
        activityName: 'Drilling',
        soilCondition: 'HARD_ROCK',
        quantityExecuted: 5,
        unit: 'ml',
      },
    });
    await prisma.dailyMaterialLog.create({
      data: {
        dailyReportId: report.id,
        materialName: 'Diesel',
        receivedQty: 0,
        consumedQty: 10,
        balanceQty: 0,
        unit: 'liters',
      },
    });

    await prisma.dailyReport.create({
      data: {
        projectId: project.id,
        reportDate: new Date('2024-12-30T00:00:00.000Z'),
        weekday: 'M',
        weekNumber: 1,
        preparedById: user.id,
        approvalStatus: 'SUBMITTED',
        revisionNo: 2,
        supersedesId: report.id,
      },
    });
    await prisma.dailyReport.create({
      data: {
        projectId: project.id,
        reportDate: new Date('2025-01-02T00:00:00.000Z'),
        weekday: 'TH',
        weekNumber: 1,
        preparedById: user.id,
        approvalStatus: 'APPROVED',
        revisionNo: 1,
      },
    });
    await prisma.dailyReport.create({
      data: {
        projectId: project.id,
        reportDate: new Date('2025-01-02T00:00:00.000Z'),
        weekday: 'TH',
        weekNumber: 1,
        preparedById: user.id,
        approvalStatus: 'DRAFT',
        revisionNo: 2,
      },
    });
    await prisma.dailyReport.create({
      data: {
        projectId: project.id,
        reportDate: new Date('2024-12-31T00:00:00.000Z'),
        weekday: 'TU',
        weekNumber: 1,
        preparedById: user.id,
        approvalStatus: 'REJECTED',
        revisionNo: 1,
      },
    });

    await TurnoverService.saveProjectRate(project.id, 'MANPOWER', 'Site Engineer', 'hour', 100);
    await TurnoverService.saveProjectRate(project.id, 'PRODUCTION', 'Drilling', 'ml', 500);
    await TurnoverService.saveProjectRate(project.id, 'CONSUMABLE', 'Diesel', 'liter', 20);
    await TurnoverService.saveProjectRate(project.id, 'MANPOWER', 'site engineer', 'hr', 125);
    const subcontract = await TurnoverService.saveProjectExpense({
      projectId: project.id,
      category: 'SUBCONTRACT',
      amount: 100,
      referenceNo: 'TEST-1',
      description: 'Test subcontract',
      expenseDate: '2024-12-31',
    });
    await TurnoverService.saveProjectExpense({
      projectId: project.id,
      expenseId: subcontract.id,
      category: 'SUBCONTRACT',
      amount: 100,
      referenceNo: 'TEST-1',
      description: 'Updated test subcontract',
      expenseDate: '2024-12-31',
    });
    await prisma.actualExpense.createMany({
      data: [
        { projectId: project.id, category: 'ACCOMMODATION', amount: 100, referenceNo: 'TEST-2', description: 'Test accommodation', expenseDate: new Date('2024-12-31T00:00:00.000Z') },
        { projectId: project.id, category: 'PETTY_CASH', amount: 50, referenceNo: 'TEST-3', description: 'Test petty cash', expenseDate: new Date('2024-12-31T00:00:00.000Z') },
        { projectId: project.id, category: 'OTHER', amount: 20, referenceNo: 'TEST-4', description: 'Test indirect expense', expenseDate: new Date('2024-12-31T00:00:00.000Z') },
      ],
    });
    assert(
      (await TurnoverService.listProjectExpenses(project.id, 'week', '2024-12-31')).length === 4,
      'Expense list must follow the selected period and return updated actuals'
    );

    const weekly = await TurnoverService.calculatePeriodTurnover(project.id, 'week', '2024-12-31');
    assert(weekly.periodStart === '2024-12-30' && weekly.periodEnd === '2025-01-05', 'Weekly report must use Monday-Sunday date boundaries');
    assert(weekly.reportCount === 2, 'Only approved reports, one per report date, must be included');
    assert(weekly.includedReportIds.includes(report.id), 'An unapproved newer amendment must not replace the approved report');
    assert(weekly.costs.manpower === 2250, 'Manpower cost must use the configured latest matching rate');
    assert(weekly.turnoverValue === 2500, 'Executed work value must use the configured production rate');
    assert(weekly.costs.consumables === 200, 'Consumables must use the configured material rate');
    assert(weekly.costs.subcontract === 100 && weekly.costs.accommodation === 100, 'Actual expense categories must be included in the correct cost buckets');
    assert(weekly.costs.overhead === 250, 'Overhead must follow the standard 10% of executed work value');
    assert(weekly.costs.total === 2970 && weekly.grossMargin === -470, 'Direct, indirect, and turnover totals must reconcile');
    assert(weekly.missingInputs.length === 0, 'Configured test rates must not produce missing-input warnings');
    const comparison = await TurnoverService.getComparisonData(project.id, 'week', '2024-12-31');
    assert(comparison.previousToDate?.reportCount === 0 && comparison.cumulative.turnoverValue === weekly.turnoverValue, 'Period comparisons must use project history without sample values');

    const daily = await TurnoverService.calculatePeriodTurnover(project.id, 'day', '2024-12-30');
    const monthly = await TurnoverService.calculatePeriodTurnover(project.id, 'month', '2024-12-31');
    const yearly = await TurnoverService.calculatePeriodTurnover(project.id, 'year', '2024-12-31');
    assert(daily.reportCount === 1 && monthly.reportCount === 1 && yearly.reportCount === 1, 'Daily, monthly, and yearly outputs must respect their date ranges');

    const missingRateProject = await TurnoverService.getPeriodData(project.id, 'day', '2024-12-30');
    await prisma.projectTurnoverRate.deleteMany({ where: { projectId: project.id, category: 'PRODUCTION' } });
    const withoutProductionRate = await TurnoverService.calculatePeriodTurnover(project.id, 'day', '2024-12-30');
    assert(withoutProductionRate.turnoverValue === null, 'Missing production rates must not be replaced with estimates');
    assert(withoutProductionRate.missingInputs.includes('Production: Drilling (ml)'), 'Missing production rate must be surfaced');
    assert(withoutProductionRate.missingInputs.includes('Actual expenses: subcontract'), 'Unrecorded actual expense categories must be surfaced');
    assert(missingRateProject.reports.length === 1, 'Period data must expose only the latest approved report per date');

    const weeklyWorkbook = await readWorkbook(
      await ExportService.generatePeriodTurnoverExcel(project.id, 'week', '2024-12-31')
    );
    for (const sheet of ['M', 'TU', 'WED', 'TH', 'FR', 'SAT', 'SUN', 'WEEKLY TURNOVER', 'REPORT SUMMARY']) {
      assert(weeklyWorkbook.getWorksheet(sheet), `Weekly workbook must include the ${sheet} sheet`);
    }
    assert(weeklyWorkbook.worksheets.length === 9, 'Weekly workbook must match the nine-sheet standard layout');
    const summaryValues = weeklyWorkbook.getWorksheet('REPORT SUMMARY')!.getSheetValues().flat().filter((value) => typeof value === 'number');
    assert(!summaryValues.includes(30450000) && !summaryValues.includes(28850000), 'Workbook must not contain sample cumulative totals from the original spreadsheet');

    const dailyWorkbook = await readWorkbook(
      await ExportService.generatePeriodTurnoverExcel(project.id, 'day', '2024-12-30')
    );
    assert(dailyWorkbook.getWorksheet('M') && dailyWorkbook.getWorksheet('DAILY TURNOVER'), 'Daily workbook must include the day report and turnover summary');
    const monthlyWorkbook = await readWorkbook(
      await ExportService.generatePeriodTurnoverExcel(project.id, 'month', '2024-12-31')
    );
    const yearlyWorkbook = await readWorkbook(
      await ExportService.generatePeriodTurnoverExcel(project.id, 'year', '2024-12-31')
    );
    for (const workbook of [monthlyWorkbook, yearlyWorkbook]) {
      for (const sheet of ['PERIOD SUMMARY', 'COST SUMMARY', 'DAILY DETAIL', 'PRODUCTION SUMMARY', 'MANPOWER SUMMARY', 'MATERIAL SUMMARY', 'REPORT SUMMARY']) {
        assert(workbook.getWorksheet(sheet), `Compiled workbook must include the ${sheet} sheet`);
      }
    }

    console.log('[PASS] Period boundaries, approved-report selection, rate handling, cost totals, and workbook sheets');
  } finally {
    await prisma.dailyReport.deleteMany({ where: { projectId: project.id } });
    await prisma.actualExpense.deleteMany({ where: { projectId: project.id } });
    await prisma.projectTurnoverRate.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
  }
}

main().catch(async (error) => {
  console.error('[FAIL]', error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
