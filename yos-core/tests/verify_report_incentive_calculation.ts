import prisma from '../src/prisma';
import { ReportIncentiveService } from '../src/services/report-incentive.service';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  let projectId: string | null = null;
  let reportId: string | null = null;
  try {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      orderBy: { username: 'asc' },
      take: 6,
      select: { id: true, username: true },
    });
    assert(users.length >= 6, 'Six active seeded users are needed for this isolated calculation test');
    const [operator, assistantA, assistantB, crewA, crewB, author] = users;
    const project = await prisma.project.create({
      data: {
        projectCode: `INC-CALC-${Date.now()}`,
        projectName: 'Incentive Calculation Verification',
        clientName: 'Test Fixture',
        locationAddress: 'Isolated test database',
        contractAmount: 1,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        assignments: { create: [
          { userId: operator.id, assignmentRole: 'RIG_OPERATOR' },
          { userId: assistantA.id, assignmentRole: 'RIG_ASSISTANT_CREW' },
          { userId: assistantB.id, assignmentRole: 'RIG_ASSISTANT_CREW' },
          { userId: crewA.id, assignmentRole: 'SHOTCRETE_CREW' },
          { userId: crewB.id, assignmentRole: 'SHOTCRETE_CREW' },
          { userId: author.id, assignmentRole: 'SITE_ENGINEER' },
        ] },
      },
      select: { id: true },
    });
    projectId = project.id;
    const report = await prisma.dailyReport.create({
      data: {
        projectId,
        reportDate: new Date('2026-06-15T00:00:00.000Z'),
        weekday: 'MON',
        weekNumber: 25,
        preparedById: author.id,
        productionLogs: { create: [
          { activityName: 'Piling Dia 600mm', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: 10, unit: 'ml' },
          { activityName: 'Shotcrete', soilCondition: 'N/A', quantityExecuted: 90, unit: 'm2' },
          { activityName: 'Shotcrete', soilCondition: 'N/A', quantityExecuted: 120, unit: 'm2' },
          { activityName: 'Shotcrete', soilCondition: 'N/A', quantityExecuted: 151, unit: 'm2' },
          { activityName: 'Piling Dia 600mm', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: 10, unit: 'kg' },
        ] },
      },
      include: { productionLogs: true },
    });
    reportId = report.id;
    const [piling, low, middle, high, invalidUnit] = report.productionLogs;
    await ReportIncentiveService.saveEntries(report.id, [
      { productionLogId: piling.id, employees: [{ userId: operator.id }] },
      { productionLogId: low.id, employees: [{ userId: crewA.id }, { userId: crewB.id }] },
      { productionLogId: middle.id, employees: [{ userId: crewA.id }, { userId: crewB.id }] },
      { productionLogId: high.id, employees: [{ userId: crewA.id }, { userId: crewB.id }] },
    ], author.id);

    const rows = await prisma.reportIncentiveEntry.findMany({ where: { reportId: report.id } });
    const amountForLog = (id: string) => rows.filter((row) => row.productionLogId === id).reduce((sum, row) => sum + row.calculatedAmount, 0);
    assert(amountForLog(piling.id) === 130, 'Rig Operator should receive 10 ml × ETB 13 per meter');
    assert(amountForLog(low.id) === 1800, 'Daily quantity below 100 should use the low Shotcrete tier');
    assert(amountForLog(middle.id) === 4800, 'Daily quantity from 100 through 150 should use the middle Shotcrete tier');
    assert(amountForLog(high.id) === 9060, 'Daily quantity above 150 should use the high Shotcrete tier');
    assert(rows.filter((row) => row.productionLogId === low.id).every((row) => row.assignmentRole === 'SHOTCRETE_CREW'), 'Site assignment role must be snapshotted on each report incentive entry');

    let rejected = false;
    try {
      await ReportIncentiveService.saveEntries(report.id, [
        { productionLogId: invalidUnit.id, employees: [{ userId: operator.id }] },
      ], author.id);
    } catch (error) {
      rejected = error instanceof Error && error.message.includes('No incentive rate matches');
    }
    assert(rejected, 'A rate with incompatible units must be rejected rather than producing an amount');
    assert((await prisma.reportIncentiveEntry.count({ where: { reportId: report.id } })) === rows.length, 'A failed replacement must preserve the existing tagged entries');
    console.log('[PASS] Assignment-role rates, units, daily Shotcrete tiers, team splits, and atomic validation');
  } finally {
    if (reportId) await prisma.dailyReport.deleteMany({ where: { id: reportId } });
    if (projectId) {
      await prisma.projectAssignment.deleteMany({ where: { projectId } });
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
