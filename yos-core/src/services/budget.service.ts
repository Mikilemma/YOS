import prisma from '../prisma';

export interface BudgetVarianceSummary {
  projectId: string;
  projectCode: string;
  projectName: string;
  contractAmount: number;
  totalApprovedBudget: number;
  totalActualCost: number;
  budgetUtilizationPct: number | null;
  costVariance: number;
  estimatedCostAtCompletion: number | null;
  costPerProductionUnit: number | null;
  earnedValue: number | null;
  costPerformanceIndex: number | null;
  schedulePerformanceIndex: number | null;
  costPerMeterDrilled: number | null;
  metricAvailability: {
    earnedValue: string;
    costPerformanceIndex: string;
    schedulePerformanceIndex: string;
    costPerMeterDrilled: string;
  };
  categories: Array<{
    category: string;
    approved: number;
    actual: number;
    variance: number;
    utilizationPct: number | null;
    status: 'FAVORABLE' | 'WARNING' | 'OVER_BUDGET' | 'NO_BUDGET';
  }>;
  equipmentTransferLedger: Array<{
    week: number;
    rigCode: string;
    operatingHours: number;
    idleHours: number;
    downtimeHours: number;
    civilBilledAmount: number;
    mechAbsorbedDowntime: number;
  }>;
}

const BUDGET_CATEGORIES = [
  'EQUIPMENT',
  'MOBILIZATION',
  'MANPOWER',
  'MATERIALS',
  'CONSUMABLES',
  'SUBCONTRACT',
  'OTHER',
];

export class BudgetService {
  static async getBudgetAnalytics(projectId: string): Promise<BudgetVarianceSummary> {
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new Error('Project not found');

    const [dbBudgets, dbExpenses, dbTransfers, wbsActivities, productionLogs] = await Promise.all([
      prisma.projectBudget.findMany({
        where: { projectId, status: { in: ['APPROVED', 'REVISED'] } },
      }),
      prisma.actualExpense.findMany({ where: { projectId } }),
      prisma.equipmentCostTransfer.findMany({
        where: { projectId },
        orderBy: [{ weekNumber: 'asc' }, { equipmentId: 'asc' }],
      }),
      prisma.wbsActivity.findMany({ where: { projectId } }),
      prisma.dailyProductionLog.findMany({
        where: { dailyReport: { projectId, approvalStatus: 'APPROVED' } },
        select: { quantityExecuted: true },
      }),
    ]);

    const approvedMap: Record<string, number> = {};
    for (const budget of dbBudgets) {
      approvedMap[budget.category] = budget.revisedAmount ?? budget.approvedAmount;
    }

    const actualMap: Record<string, number> = {};
    for (const expense of dbExpenses) {
      actualMap[expense.category] = (actualMap[expense.category] || 0) + expense.amount;
    }

    let totalApproved = 0;
    let totalActual = 0;
    const categories = BUDGET_CATEGORIES.map((category) => {
      const approved = approvedMap[category] ?? 0;
      const actual = actualMap[category] ?? 0;
      const variance = approved - actual;
      const utilizationPct = approved > 0 ? (actual / approved) * 100 : null;
      totalApproved += approved;
      totalActual += actual;

      return {
        category,
        approved,
        actual,
        variance,
        utilizationPct: utilizationPct === null ? null : Number(utilizationPct.toFixed(1)),
        status: (utilizationPct === null
          ? 'NO_BUDGET'
          : utilizationPct > 100
            ? 'OVER_BUDGET'
            : utilizationPct > 85
              ? 'WARNING'
              : 'FAVORABLE') as BudgetVarianceSummary['categories'][number]['status'],
      };
    });

    // EAC: based on average WBS progress
    const avgProgress = wbsActivities.length > 0
      ? wbsActivities.reduce((sum, a) => sum + a.progressPct, 0) / wbsActivities.length
      : 0;
    const estimatedCostAtCompletion = avgProgress > 0
      ? Number((totalActual / (avgProgress / 100)).toFixed(2))
      : null;

    // Cost per production unit
    const totalQty = productionLogs.reduce((sum, p) => sum + p.quantityExecuted, 0);
    const costPerProductionUnit = totalQty > 0
      ? Number((totalActual / totalQty).toFixed(2))
      : null;

    return {
      projectId: project.id,
      projectCode: project.projectCode,
      projectName: project.projectName,
      contractAmount: project.contractAmount,
      totalApprovedBudget: totalApproved,
      totalActualCost: totalActual,
      budgetUtilizationPct: totalApproved > 0 ? Number(((totalActual / totalApproved) * 100).toFixed(1)) : null,
      costVariance: totalApproved - totalActual,
      estimatedCostAtCompletion,
      costPerProductionUnit,
      earnedValue: null,
      costPerformanceIndex: null,
      schedulePerformanceIndex: null,
      costPerMeterDrilled: null,
      metricAvailability: {
        earnedValue: 'Unavailable: no approved cost-loaded WBS baseline is configured.',
        costPerformanceIndex: 'Unavailable: earned value cannot be calculated without an approved cost-loaded WBS baseline.',
        schedulePerformanceIndex: 'Unavailable: no approved time-phased project baseline is configured.',
        costPerMeterDrilled: 'Unavailable: the system does not allocate actual costs to compatible drilled-meter production.',
      },
      categories,
      equipmentTransferLedger: dbTransfers.map((transfer) => ({
        week: transfer.weekNumber,
        rigCode: transfer.equipmentId,
        operatingHours: transfer.operatingHours,
        idleHours: transfer.idleHours,
        downtimeHours: transfer.downtimeHours,
        civilBilledAmount: transfer.billableCostCivil,
        mechAbsorbedDowntime: transfer.downtimeCostMech,
      })),
    };
  }

  static async getRevenueSummary() {
    const currentYear = new Date().getFullYear();
    const [targets, projects] = await Promise.all([
      prisma.companyTarget.findMany({
        where: { year: currentYear, metric: 'REVENUE' },
      }),
      prisma.project.findMany({
        where: { status: { in: ['ACTIVE', 'COMPLETED'] } },
        select: { contractAmount: true },
      }),
    ]);
    const targetValue = targets.reduce((sum, t) => sum + t.targetValue, 0);
    const achieved = projects.reduce((sum, p) => sum + p.contractAmount, 0);
    return {
      year: currentYear,
      targetValue,
      achieved,
      achievementPct: targetValue > 0 ? Number(((achieved / targetValue) * 100).toFixed(1)) : null,
    };
  }

  static async getDepartmentBudgets(departmentId: string) {
    return prisma.departmentBudget.findMany({
      where: { departmentId },
      orderBy: [{ year: 'desc' }, { category: 'asc' }],
    });
  }

  static async upsertDepartmentBudget(departmentId: string, year: number, category: string, approvedAmount: number) {
    return prisma.departmentBudget.upsert({
      where: { departmentId_year_category: { departmentId, year, category } },
      update: { approvedAmount },
      create: { departmentId, year, category, approvedAmount },
    });
  }
}
