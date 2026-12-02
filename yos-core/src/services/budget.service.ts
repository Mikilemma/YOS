import prisma from '../prisma';

export interface BudgetVarianceSummary {
  projectId: string;
  projectCode: string;
  projectName: string;
  contractAmount: number;
  totalApprovedBudget: number;
  totalActualCost: number;
  budgetUtilizationPct: number | null;
  // These measures need a cost-loaded WBS and an approved time-phased baseline.
  // The current schema has neither, so return null instead of plausible-looking estimates.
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

    const [dbBudgets, dbExpenses, dbTransfers] = await Promise.all([
      prisma.projectBudget.findMany({
        where: { projectId, status: { in: ['APPROVED', 'REVISED'] } },
      }),
      prisma.actualExpense.findMany({ where: { projectId } }),
      prisma.equipmentCostTransfer.findMany({
        where: { projectId },
        orderBy: [{ weekNumber: 'asc' }, { equipmentId: 'asc' }],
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

    return {
      projectId: project.id,
      projectCode: project.projectCode,
      projectName: project.projectName,
      contractAmount: project.contractAmount,
      totalApprovedBudget: totalApproved,
      totalActualCost: totalActual,
      budgetUtilizationPct: totalApproved > 0 ? Number(((totalActual / totalApproved) * 100).toFixed(1)) : null,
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
}