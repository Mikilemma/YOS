import { Prisma, PrismaClient } from '@prisma/client';
import prisma from '../prisma';
import { IncentiveWorkflowService } from './incentive-workflow.service';
import { resolveProjectAssignmentRole } from './project-assignment-role';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface IncentiveEntryInput {
  productionLogId: string;
  employees: Array<{ userId: string }>;
}

interface StatementItemData {
  incentiveRateId: string;
  activityType: string;
  soilCondition: string | null;
  productionTier: string | null;
  unitType: string;
  quantity: number;
  rateEtb: number;
  appraisalFactor: number;
  directAmount: number;
}

const normalizeRoleName = (r: string) => r.toLowerCase().replace(/[^a-z0-9]/g, '');
const roleAliases: Record<string, string[]> = {
  PROJECT_MANAGER: ['projectmanager', 'sitemanager'],
  SITE_ENGINEER: ['siteengineer'],
  FOREMAN: ['foreman', 'siteforeman'],
};

function canonicalActivity(value: string): string {
  const normalized = normalizeRoleName(value);
  if (normalized.startsWith('piling') || normalized.startsWith('boredpile')) return 'piling';
  if (normalized.startsWith('groundanchoring') || normalized === 'anchoring') return 'anchoring';
  if (normalized.startsWith('shotcrete')) return 'shotcrete';
  return normalized;
}

function canonicalSoil(value: string): string {
  const normalized = normalizeRoleName(value);
  return normalized === 'dthrock' || normalized === 'flightauger' ? 'flightaugerdth' : normalized;
}

function unitMatches(unitType: string, unit: string): boolean {
  const normalizedUnit = normalizeRoleName(unit);
  if (unitType === 'PER_METER') return ['m', 'ml', 'meter', 'meters', 'linearmeter'].includes(normalizedUnit);
  if (unitType === 'PER_M2') return ['m2', 'sqm', 'squaremeter', 'squaremeters'].includes(normalizedUnit);
  return false;
}

/** Select a rate only when activity, soil policy, role and measured unit agree. */
async function matchRate(activityName: string, soilCondition: string, unit: string, roleName: string, quantity: number) {
  const rates = await prisma.incentiveRate.findMany();
  const accepted = roleAliases[roleName] ?? [normalizeRoleName(roleName)];
  const activity = canonicalActivity(activityName);
  const soil = canonicalSoil(soilCondition);
  const tier = activity === 'shotcrete'
    ? quantity < 100 ? '<100' : quantity <= 150 ? '100-150' : '>150'
    : null;
  return rates.filter((r) => {
    const roleMatch = accepted.includes(normalizeRoleName(r.roleName));
    const actMatch = canonicalActivity(r.activityType) === activity;
    const soilMatch = !r.soilCondition || canonicalSoil(r.soilCondition) === soil;
    return roleMatch && actMatch && soilMatch && unitMatches(r.unitType, unit) && r.productionTier === tier;
  }).sort((a, b) => Number(!!b.soilCondition) - Number(!!a.soilCondition))[0] ?? null;
}

async function createNotification(
  userId: string,
  type: string,
  message: string,
  linkEntityType?: string,
  linkEntityId?: string
) {
  await prisma.notification.create({
    data: { userId, type, message, linkEntityType, linkEntityId },
  });
}

/** Build the amount-bearing items for a set of entries belonging to one employee. */
async function buildItemData(
  entries: Array<{
    calculatedAmount: number;
    splitShare: number;
    incentiveRate: { id: string; unitType: string; rateEtb: number; appraisalFactor: number; productionTier: string | null };
    productionLog: { activityName: string; soilCondition: string; quantityExecuted: number; unit: string };
  }>
): Promise<StatementItemData[]> {
  const items: StatementItemData[] = [];
  for (const e of entries) {
    items.push({
      incentiveRateId: e.incentiveRate.id,
      activityType: e.productionLog.activityName,
      soilCondition: e.productionLog.soilCondition,
      productionTier: e.incentiveRate.productionTier,
      unitType: e.incentiveRate.unitType,
      quantity: e.productionLog.quantityExecuted * e.splitShare,
      rateEtb: e.incentiveRate.rateEtb,
      appraisalFactor: e.incentiveRate.appraisalFactor,
      directAmount: e.calculatedAmount,
    });
  }
  return items;
}

export class ReportIncentiveService {
  /**
   * Save incentive entries for a report's production logs.
   * Replaces all existing non-amendment entries for this report.
   * Called at submission time (entries may be empty = skipped).
   * Pass the active transaction client when called inside $transaction.
   */
  static async saveEntries(
    reportId: string,
    entries: IncentiveEntryInput[],
    addedById: string,
    db: DbClient = prisma
  ): Promise<any[]> {
    if ('$transaction' in db) {
      return (db as PrismaClient).$transaction((tx) => this.saveEntries(reportId, entries, addedById, tx));
    }
    const report = await db.dailyReport.findUnique({
      where: { id: reportId },
      include: { productionLogs: true },
    });
    if (!report) throw new Error('Report not found');

    await db.reportIncentiveEntry.deleteMany({
      where: { reportId, isAmendment: false },
    });

    if (!entries.length) return [];

    const created: any[] = [];
    for (const entry of entries) {
      const log = report.productionLogs.find((l) => l.id === entry.productionLogId);
      if (!log) throw new Error(`Production log ${entry.productionLogId} not found on this report`);
      if (!entry.employees.length) continue;
      if (!Number.isFinite(log.quantityExecuted) || log.quantityExecuted <= 0) {
        throw new Error(`Production quantity must be positive before employees can be tagged for ${log.activityName}`);
      }

      const assignments = await db.projectAssignment.findMany({
        where: {
          userId: { in: entry.employees.map((e) => e.userId) },
          projectId: report.projectId,
          isActive: true,
          user: { isActive: true },
        },
        include: { user: { include: { role: true } } },
      });
      if (assignments.some(a=>!a.user.isIncentiveEligible)) throw new Error('A selected employee is ineligible for incentives');
      if (assignments.length !== entry.employees.length) {
        throw new Error('One or more tagged employees are inactive or not assigned to this project');
      }
      const users = assignments.map((assignment) => ({
        ...assignment.user,
        assignmentRole: resolveProjectAssignmentRole(assignment.assignmentRole, assignment.user.role.roleName),
      }));

      // Group by role — employees sharing a role split that role's amount equally
      const roleGroups = new Map<string, typeof users>();
      for (const u of users) {
        const existing = roleGroups.get(u.assignmentRole) ?? [];
        existing.push(u);
        roleGroups.set(u.assignmentRole, existing);
      }

      for (const [roleName, groupUsers] of roleGroups) {
        const rate = await matchRate(log.activityName, log.soilCondition, log.unit, roleName, log.quantityExecuted);
        if (!rate) {
          throw new Error(`No incentive rate matches ${roleName} for ${log.activityName}, ${log.soilCondition}, unit ${log.unit}`);
        }
        const totalAmount = log.quantityExecuted * rate.rateEtb;
        const splitShare = 1 / groupUsers.length;

        for (const u of groupUsers) {
          const row = await db.reportIncentiveEntry.create({
            data: {
              reportId,
              productionLogId: log.id,
              userId: u.id,
              roleId: u.roleId,
              assignmentRole: u.assignmentRole,
              incentiveRateId: rate.id,
              splitShare,
              calculatedAmount: totalAmount * splitShare,
              isAmendment: false,
              addedById,
            },
          });
          created.push(row);
        }
      }
    }
    return created;
  }

  /** Get all incentive entries for a report with user/role/log details. */
  static async getEntriesForReport(reportId: string) {
    return prisma.reportIncentiveEntry.findMany({
      where: { reportId },
      include: {
        user: { select: { id: true, fullName: true, role: { select: { roleName: true } } } },
        incentiveRate: true,
        productionLog: {
          select: { id: true, activityName: true, soilCondition: true, quantityExecuted: true, unit: true },
        },
        addedBy: { select: { fullName: true } },
      },
      orderBy: { addedAt: 'asc' },
    });
  }

  /** Create one statement plus its approval instance for an employee/period. */
  private static async createStatementForEmployee(params: {
    employeeId: string;
    projectId: string;
    sourceReportId: string;
    submittedById: string;
    periodMonth: number;
    periodYear: number;
    items: StatementItemData[];
    directAmount: number;
    routeId: string;
    routeVersion: number;
    firstStepNo: number | null;
    isAmendment: boolean;
    amendmentNote?: string;
  }) {
    if (params.firstStepNo === null) throw new Error('Incentive approval route has no steps; configure at least one approver for this project');
    return prisma.employeeIncentive.create({
      data: {
        employeeId: params.employeeId,
        submittedById: params.submittedById,
        sourceReportId: params.sourceReportId,
        isAmendment: params.isAmendment,
        amendmentNote: params.amendmentNote,
        projectId: params.projectId,
        periodMonth: params.periodMonth,
        periodYear: params.periodYear,
        directAmount: params.directAmount,
        appraisalScorePercent: 0,
        appraisalRecorded: false,
        appraisalAmount: 0,
        totalPayable: params.directAmount,
        status: 'SUBMITTED',
        items: { create: params.items },
        approvalInstances: {
          create: {
            routeId: params.routeId,
            routeVersion: params.routeVersion,
            status: 'SUBMITTED',
            currentStep: params.firstStepNo,
          },
        },
      },
    });
  }

  /**
   * Called when a report reaches final approval.
   * Groups entries by employee and either extends the employee's open statement
   * for the same period or creates a new (amendment) statement when the period
   * is already under review or approved. Notifies the submitter and first approver.
   */
  static async triggerIncentiveWorkflow(reportId: string, submittedById: string) {
    const report = await prisma.dailyReport.findUnique({
      where: { id: reportId },
      include: {
        project: { select: { id: true, projectCode: true } },
        preparedBy: { select: { id: true, fullName: true } },
      },
    });
    if (!report) return;

    const entries = await prisma.reportIncentiveEntry.findMany({
      where: { reportId, isAmendment: false },
      include: { user: { include: { role: true } }, productionLog: true, incentiveRate: true },
    });

    if (!entries.length) {
      await createNotification(
        report.preparedBy.id,
        'INCENTIVE_SKIPPED',
        `Report for ${report.project.projectCode} approved. No incentive entries were tagged — you can add them from the report history.`,
        'DailyReport',
        reportId
      );
      return;
    }

    const reportDate = report.reportDate.toISOString().slice(0, 10);
    const periodMonth = report.reportDate.getMonth() + 1;
    const periodYear = report.reportDate.getFullYear();

    const byEmployee = new Map<string, typeof entries>();
    for (const e of entries) {
      const list = byEmployee.get(e.userId) ?? [];
      list.push(e);
      byEmployee.set(e.userId, list);
    }

    const route = await IncentiveWorkflowService.ensureDefaultRoute(report.project.id);
    const firstStep = route.steps[0] ?? null;

    for (const [employeeId, empEntries] of byEmployee) {
      const employee = empEntries[0].user;
      if (!employee.isIncentiveEligible) continue;
      const items = await buildItemData(empEntries);
      const directAmount = empEntries.reduce((sum, e) => sum + e.calculatedAmount, 0);

      const existing = await prisma.employeeIncentive.findFirst({
        where: {
          employeeId,
          projectId: report.project.id,
          periodMonth,
          periodYear,
          status: { notIn: ['REJECTED'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existing && existing.status === 'SUBMITTED') {
        // Nobody has acted yet — extend the open statement for this period.
        await prisma.$transaction([
          prisma.employeeIncentiveItem.createMany({
            data: items.map((item) => ({ ...item, incentiveId: existing.id })),
          }),
          prisma.employeeIncentive.update({
            where: { id: existing.id },
            data: {
              directAmount: existing.directAmount + directAmount,
              totalPayable:
                existing.totalPayable + directAmount * (existing.taskforceMultiplier || 1),
            },
          }),
        ]);

        await createNotification(
          submittedById,
          'INCENTIVE_TRIGGERED',
          `Incentive for ${employee.fullName} from report ${reportDate} (${report.project.projectCode}) was added to the existing ${periodMonth}/${periodYear} statement.`,
          'EmployeeIncentive',
          existing.id
        );
        continue;
      }

      const isAmendment = !!existing;
      const statement = await this.createStatementForEmployee({
        employeeId,
        projectId: report.project.id,
        sourceReportId: reportId,
        submittedById,
        periodMonth,
        periodYear,
        items,
        directAmount,
        routeId: route.id,
        routeVersion: route.version,
        firstStepNo: firstStep?.stepNo ?? null,
        isAmendment,
        amendmentNote: isAmendment
          ? `Amendment for report ${reportDate}; the ${periodMonth}/${periodYear} statement is already ${existing!.status}`
          : undefined,
      });

      await createNotification(
        submittedById,
        isAmendment ? 'INCENTIVE_AMENDMENT' : 'INCENTIVE_TRIGGERED',
        isAmendment
          ? `Amendment incentive statement created for ${employee.fullName} (${report.project.projectCode}, ${reportDate}) because the period already has an ${existing!.status} statement.`
          : `Incentive statement created for ${employee.fullName} from report ${reportDate} (${report.project.projectCode}).`,
        'EmployeeIncentive',
        statement.id
      );

      if (firstStep) {
        const approvers = await prisma.user.findMany({
          where: { roleId: firstStep.approverRoleId, isActive: true },
          select: { id: true },
        });
        for (const approver of approvers) {
          await createNotification(
            approver.id,
            'INCENTIVE_APPROVAL_NEEDED',
            `Incentive statement for ${employee.fullName} (${report.project.projectCode}) is awaiting your approval.`,
            'EmployeeIncentive',
            statement.id
          );
        }
      }
    }
  }

  /**
   * Add amendment entries to an already-approved report.
   * Creates new EmployeeIncentive records marked as amendments and notifies
   * the route approvers that this is an amendment to an existing statement.
   */
  static async addAmendmentEntries(
    reportId: string,
    entries: IncentiveEntryInput[],
    addedById: string
  ) {
    const report = await prisma.dailyReport.findUnique({
      where: { id: reportId },
      include: {
        project: { select: { id: true, projectCode: true } },
        productionLogs: true,
      },
    });
    if (!report) throw new Error('Report not found');
    if (report.approvalStatus !== 'APPROVED') {
      throw new Error('Incentive entries can only be amended on approved reports');
    }
    if (!entries?.length) throw new Error('Tag at least one employee before saving an amendment');

    const amendmentEntries = await this.saveEntriesAsAmendment(reportId, entries, addedById);
    if (!amendmentEntries.length) return [];

    const periodMonth = report.reportDate.getMonth() + 1;
    const periodYear = report.reportDate.getFullYear();
    const reportDate = report.reportDate.toISOString().slice(0, 10);

    const byEmployee = new Map<string, typeof amendmentEntries>();
    for (const e of amendmentEntries) {
      const list = byEmployee.get(e.userId) ?? [];
      list.push(e);
      byEmployee.set(e.userId, list);
    }

    const route = await IncentiveWorkflowService.ensureDefaultRoute(report.project.id);
    const firstStep = route.steps[0] ?? null;

    const statements: any[] = [];
    for (const [employeeId, empEntries] of byEmployee) {
      const user = await prisma.user.findUnique({
        where: { id: employeeId },
        include: { role: true },
      });
      if (!user?.isIncentiveEligible) continue;

      const items = await buildItemData(empEntries);
      const directAmount = empEntries.reduce((sum, e) => sum + e.calculatedAmount, 0);
      const existing = await prisma.employeeIncentive.findFirst({
        where: { employeeId, projectId: report.project.id, periodMonth, periodYear },
        orderBy: { createdAt: 'desc' },
        select: { status: true },
      });

      const statement = await this.createStatementForEmployee({
        employeeId,
        projectId: report.project.id,
        sourceReportId: reportId,
        submittedById: addedById,
        periodMonth,
        periodYear,
        items,
        directAmount,
        routeId: route.id,
        routeVersion: route.version,
        firstStepNo: firstStep?.stepNo ?? null,
        isAmendment: true,
        amendmentNote: `Amendment added ${new Date().toISOString().slice(0, 10)} for report ${reportDate}${
          existing ? ` (existing statement is ${existing.status})` : ''
        }`,
      });
      statements.push(statement);

      await createNotification(
        addedById,
        'INCENTIVE_AMENDMENT',
        `Amendment incentive statement created for ${user.fullName} (${report.project.projectCode}, ${reportDate}).`,
        'EmployeeIncentive',
        statement.id
      );

      if (firstStep) {
        const approvers = await prisma.user.findMany({
          where: { roleId: firstStep.approverRoleId, isActive: true },
          select: { id: true },
        });
        for (const approver of approvers) {
          await createNotification(
            approver.id,
            'INCENTIVE_AMENDMENT',
            `Amendment incentive for ${user.fullName} (${report.project.projectCode}) needs your approval. This is an amendment to an existing approved statement.`,
            'EmployeeIncentive',
            statement.id
          );
        }
      }
    }

    return statements;
  }

  private static async saveEntriesAsAmendment(
    reportId: string,
    entries: IncentiveEntryInput[],
    addedById: string
  ) {
    const report = await prisma.dailyReport.findUnique({
      where: { id: reportId },
      include: { productionLogs: true },
    });
    if (!report) throw new Error('Report not found');

    const created: any[] = [];
    for (const entry of entries) {
      const log = report.productionLogs.find((l) => l.id === entry.productionLogId);
      if (!log || !entry.employees.length) continue;

      const assignments = await prisma.projectAssignment.findMany({
        where: {
          userId: { in: entry.employees.map((e) => e.userId) },
          projectId: report.projectId,
          isActive: true,
          user: { isActive: true },
        },
        include: { user: { include: { role: true } } },
      });
      if (assignments.some(a=>!a.user.isIncentiveEligible)) throw new Error('A selected employee is ineligible for incentives');
      if (assignments.length !== entry.employees.length) {
        throw new Error('One or more tagged employees are inactive or not assigned to this project');
      }
      const users = assignments.map((assignment) => ({
        ...assignment.user,
        assignmentRole: resolveProjectAssignmentRole(assignment.assignmentRole, assignment.user.role.roleName),
      }));

      const roleGroups = new Map<string, typeof users>();
      for (const u of users) {
        const existing = roleGroups.get(u.assignmentRole) ?? [];
        existing.push(u);
        roleGroups.set(u.assignmentRole, existing);
      }

      for (const [roleName, groupUsers] of roleGroups) {
        const rate = await matchRate(log.activityName, log.soilCondition, log.unit, roleName, log.quantityExecuted);
        if (!rate) {
          throw new Error(`No incentive rate matches ${roleName} for ${log.activityName}, ${log.soilCondition}, unit ${log.unit}`);
        }
        const totalAmount = log.quantityExecuted * rate.rateEtb;
        const splitShare = 1 / groupUsers.length;

        for (const u of groupUsers) {
          const row = await prisma.reportIncentiveEntry.create({
            data: {
              reportId,
              productionLogId: log.id,
              userId: u.id,
              roleId: u.roleId,
              assignmentRole: u.assignmentRole,
              incentiveRateId: rate.id,
              splitShare,
              calculatedAmount: totalAmount * splitShare,
              isAmendment: true,
              addedById,
            },
            include: { productionLog: true, incentiveRate: true },
          });
          created.push(row);
        }
      }
    }
    return created;
  }
}
