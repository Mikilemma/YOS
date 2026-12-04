import { Prisma } from '@prisma/client';
import prisma from '../prisma';
import { PermissionService, PermissionGrant } from './permission.service';
import { resolveProjectAssignmentRole } from './project-assignment-role';

const ACTIVE_INSTANCE_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];
const ACTIVE_STATEMENT_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];

type RouteWithSteps = Prisma.ApprovalRouteGetPayload<{
  include: { steps: { include: { approverRole: true } } };
}>;

const normalizeRoleName = (roleName: string) => roleName.toLowerCase().replace(/[^a-z0-9]/g, '');

const roleAliases: Record<string, string[]> = {
  PROJECT_MANAGER: ['projectmanager', 'sitemanager'],
  SITE_ENGINEER: ['siteengineer'],
  FOREMAN: ['foreman', 'siteforeman'],
  RIG_OPERATOR: ['rigoperator'],
  RIG_ASSISTANT_CREW: ['rigassistantcrew', 'assistant'],
  SENIOR_MECHANIC: ['seniormechanic'],
  MECHANIC: ['mechanic'],
  WELDER: ['welder'],
  SHOTCRETE_CREW: ['shotcretecrew'],
};

export class IncentiveWorkflowService {
  private static async hasProjectPermission(
    userId: string,
    roleId: string,
    permissionKey: string,
    projectId: string,
    departmentId: string,
    wing: string
  ) {
    const grants = await PermissionService.resolveGrants(roleId);
    const assignments = await prisma.projectAssignment.findMany({
      where: { userId, projectId, isActive: true },
      select: { id: true },
    });

    return grants.some((grant: PermissionGrant) => {
      if (grant.key !== permissionKey) return false;
      if (grant.scopeType === 'COMPANY') return true;
      if (grant.scopeType === 'PROJECT') {
        return (!grant.scopeValue || grant.scopeValue === projectId) && assignments.length > 0;
      }
      if (grant.scopeType === 'DEPARTMENT') {
        return !grant.scopeValue || grant.scopeValue === departmentId;
      }
      if (grant.scopeType === 'WING') {
        return !grant.scopeValue || grant.scopeValue === wing;
      }
      return false;
    });
  }

  // Policy: incentive entry opens once the project has one approved report.
  // Kept project-level because a report is approved after its month closes, so
  // a statement's period cannot be assumed to have its own approved report.
  private static async assertProjectHasApprovedReport(projectId: string) {
    const approvedReport = await prisma.dailyReport.findFirst({
      where: { projectId, approvalStatus: 'APPROVED' },
      select: { id: true },
    });
    if (!approvedReport) {
      throw new Error(
        'Incentive statements can only be entered after a daily report has been approved for this project'
      );
    }
  }

  static async ensureDefaultRoute(projectId: string): Promise<RouteWithSteps> {
    const activeRoute = await prisma.approvalRoute.findFirst({
      where: { projectId, category: 'INCENTIVE', active: true },
      include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
      orderBy: { version: 'desc' },
    });
    if (activeRoute) return activeRoute;

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, projectCode: true },
    });
    if (!project) throw new Error('Project not found');
    const projectManager = await prisma.role.findUnique({
      where: { roleName: 'PROJECT_MANAGER' },
      select: { id: true },
    });
    if (!projectManager) throw new Error('Default incentive approver role is missing');

    try {
      return await prisma.$transaction(async (tx) => {
        const concurrentRoute = await tx.approvalRoute.findFirst({
          where: { projectId, category: 'INCENTIVE', active: true },
          include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
          orderBy: { version: 'desc' },
        });
        if (concurrentRoute) return concurrentRoute;

        const latestRoute = await tx.approvalRoute.findFirst({
          where: { projectId, category: 'INCENTIVE' },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const version = (latestRoute?.version || 0) + 1;
        return tx.approvalRoute.create({
          data: {
            code: `INC-${project.projectCode}-V${version}`,
            category: 'INCENTIVE',
            projectId,
            version,
            maxAmount: 1000000000000,
            steps: {
              create: [{ stepNo: 1, approverRoleId: projectManager.id, mode: 'SEQUENTIAL' }],
            },
          },
          include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const route = await prisma.approvalRoute.findFirst({
          where: { projectId, category: 'INCENTIVE', active: true },
          include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
          orderBy: { version: 'desc' },
        });
        if (route) return route;
      }
      throw error;
    }
  }

  static async listRoutes(projectIds?: string[]) {
    const projects = await prisma.project.findMany({
      where: projectIds ? { id: { in: projectIds } } : undefined,
      select: { id: true },
    });
    const routes: RouteWithSteps[] = [];
    for (const project of projects) routes.push(await this.ensureDefaultRoute(project.id));
    return routes;
  }

  static async configureRoute(
    projectId: string,
    approverRoleIds: string[],
    actorUserId: string
  ): Promise<RouteWithSteps> {
    if (!Array.isArray(approverRoleIds) || approverRoleIds.length < 1 || approverRoleIds.length > 8) {
      throw new Error('An incentive approval route must contain between 1 and 8 approval steps');
    }
    if (new Set(approverRoleIds).size !== approverRoleIds.length) {
      throw new Error('A role can only appear once in an incentive approval route');
    }

    const [project, roles] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, projectCode: true },
      }),
      prisma.role.findMany({
        where: { id: { in: approverRoleIds } },
        select: { id: true, roleName: true, wing: true },
      }),
    ]);
    if (!project) throw new Error('Project not found');
    if (roles.length !== approverRoleIds.length) {
      throw new Error('One or more selected approver roles do not exist');
    }
    for (const role of roles) {
      const grants = await PermissionService.resolveGrants(role.id);
      const canApproveForProject = grants.some((grant) => {
        if (grant.key !== 'module.incentives.approve') return false;
        if (grant.scopeType === 'COMPANY') return true;
        if (grant.scopeType === 'PROJECT') return !grant.scopeValue || grant.scopeValue === projectId;
        if (grant.scopeType === 'WING') return !grant.scopeValue || grant.scopeValue === role.wing;
        return false;
      });
      if (!canApproveForProject) {
        throw new Error(`${role.roleName} does not have incentive approval permission for this project`);
      }
    }

    return prisma.$transaction(async (tx) => {
      const previousRoutes = await tx.approvalRoute.findMany({
        where: { projectId, category: 'INCENTIVE', active: true },
        select: { id: true, version: true },
      });
      const latestRoute = await tx.approvalRoute.findFirst({
        where: { projectId, category: 'INCENTIVE' },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (latestRoute?.version || 0) + 1;
      await tx.approvalRoute.updateMany({
        where: { id: { in: previousRoutes.map((route) => route.id) } },
        data: { active: false },
      });
      const route = await tx.approvalRoute.create({
        data: {
          code: `INC-${project.projectCode}-V${version}`,
          category: 'INCENTIVE',
          projectId,
          version,
          maxAmount: 1000000000000,
          steps: {
            create: approverRoleIds.map((approverRoleId, index) => ({
              stepNo: index + 1,
              approverRoleId,
              mode: 'SEQUENTIAL',
            })),
          },
        },
        include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: 'CONFIGURE_INCENTIVE_APPROVAL_ROUTE',
          entityType: 'ApprovalRoute',
          entityId: route.id,
          preState: JSON.stringify(previousRoutes),
          postState: JSON.stringify({ projectId, version, approverRoleIds }),
          ipAddress: '127.0.0.1',
        },
      });
      return route;
    });
  }

  static async createStatement(input: {
    employeeId: string;
    projectId: string;
    periodMonth: number;
    periodYear: number;
    items: Array<{ rateId: string; quantity: number }>;
  }, submittedById: string) {
    if (!Number.isInteger(input.periodMonth) || input.periodMonth < 1 || input.periodMonth > 12) {
      throw new Error('Period month must be between 1 and 12');
    }
    if (!Number.isInteger(input.periodYear) || input.periodYear < 2000 || input.periodYear > 2100) {
      throw new Error('Period year must be between 2000 and 2100');
    }
    if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50) {
      throw new Error('Add between 1 and 50 incentive activity entries');
    }

    const [employee, submitter] = await Promise.all([
      prisma.user.findUnique({
        where: { id: input.employeeId },
        include: { role: true, department: { select: { wing: true } } },
      }),
      prisma.user.findUnique({
        where: { id: submittedById },
        include: { role: true, department: { select: { wing: true } } },
      }),
    ]);
    if (!employee || !employee.isActive) throw new Error('Employee not found or inactive');
    if (!(employee as any).isIncentiveEligible) throw new Error('This employee is not eligible for incentive statements');
    if (!employee.isIncentiveEligible) throw new Error('Employee is ineligible for incentives');
    if (!submitter || !submitter.isActive) throw new Error('Submitting user not found or inactive');
    if (!(await this.hasProjectPermission(
      submittedById,
      submitter.roleId,
      'module.incentives.create',
      input.projectId,
      submitter.departmentId,
      submitter.department.wing
    ))) {
      throw new Error('You do not have permission to create incentive statements for this project');
    }

    const [project, employeeAssignment, existing, rates] = await Promise.all([
      prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } }),
      prisma.projectAssignment.findFirst({
        where: { projectId: input.projectId, userId: input.employeeId, isActive: true },
        select: { id: true, assignmentRole: true },
      }),
      prisma.employeeIncentive.findFirst({
        where: {
          employeeId: input.employeeId,
          projectId: input.projectId,
          periodMonth: input.periodMonth,
          periodYear: input.periodYear,
          status: { not: 'REJECTED' },
        },
        select: { id: true },
      }),
      prisma.incentiveRate.findMany({
        where: { id: { in: input.items.map((item) => item.rateId) } },
      }),
    ]);
    if (!project) throw new Error('Project not found');
    if (!employeeAssignment) throw new Error('Employee must be actively assigned to this project');
    if (existing) throw new Error('An incentive statement already exists for this employee, project, and period');
    if (rates.length !== new Set(input.items.map((item) => item.rateId)).size) {
      throw new Error('One or more selected incentive rates do not exist');
    }

    const itemData = input.items.map((item) => {
      const quantity = Number(item.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error('Each activity quantity must be a positive number');
      }
      const rate = rates.find((entry) => entry.id === item.rateId);
      if (!rate) throw new Error('Selected incentive rate not found');
      const employeeAssignmentRole = resolveProjectAssignmentRole(employeeAssignment.assignmentRole, employee.role.roleName);
      const acceptedRoles = roleAliases[employeeAssignmentRole] || [normalizeRoleName(employeeAssignmentRole)];
      if (!acceptedRoles.includes(normalizeRoleName(rate.roleName))) {
        throw new Error(`The selected rate does not apply to the employee's ${employeeAssignmentRole} site assignment`);
      }
      if (rate.distributionBasis !== 'INDIVIDUAL') {
        throw new Error('Team-distribution incentive rates cannot be submitted as an individual statement');
      }
      if (!Number.isFinite(rate.rateEtb) || rate.rateEtb < 0 ||
        !Number.isFinite(rate.appraisalFactor) || rate.appraisalFactor < 0) {
        throw new Error('Selected incentive rate contains invalid policy values');
      }
      return {
        incentiveRateId: rate.id,
        activityType: rate.activityType,
        soilCondition: rate.soilCondition,
        productionTier: rate.productionTier,
        unitType: rate.unitType,
        quantity,
        rateEtb: rate.rateEtb,
        appraisalFactor: rate.appraisalFactor,
        directAmount: quantity * rate.rateEtb,
      };
    });
    const directAmount = itemData.reduce((sum, item) => sum + item.directAmount, 0);

    const route = await this.ensureDefaultRoute(input.projectId);
    if (!route.steps.length) {
      throw new Error('The incentive approval route has no steps; configure at least one approver for this project');
    }
    await this.assertProjectHasApprovedReport(input.projectId);
    const appraisalScore = 0;
    const appraisalAmount = 0;

    return prisma.$transaction(async (tx) => {
      const statement = await tx.employeeIncentive.create({
        data: {
          employeeId: input.employeeId,
          submittedById,
          projectId: input.projectId,
          periodMonth: input.periodMonth,
          periodYear: input.periodYear,
          directAmount,
          appraisalScorePercent: appraisalScore,
          appraisalRecorded: false,
          appraisalAmount,
          totalPayable: directAmount + appraisalAmount,
          status: 'SUBMITTED',
          items: { create: itemData },
          approvalInstances: {
            create: {
              routeId: route.id,
              routeVersion: route.version,
              status: 'SUBMITTED',
              currentStep: route.steps[0].stepNo,
            },
          },
        },
        include: {
          employee: { select: { id: true, fullName: true, role: { select: { roleName: true } } } },
          submittedBy: { select: { id: true, fullName: true, role: { select: { roleName: true } } } },
          items: true,
          approvalInstances: {
            include: {
              route: {
                include: {
                  steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } },
                },
              },
              actions: { include: { approver: { select: { fullName: true } } } },
            },
          },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: submittedById,
          action: 'SUBMIT_INCENTIVE_STATEMENT',
          entityType: 'EmployeeIncentive',
          entityId: statement.id,
          postState: JSON.stringify({
            employeeId: input.employeeId,
            projectId: input.projectId,
            periodMonth: input.periodMonth,
            periodYear: input.periodYear,
            directAmount,
          }),
          ipAddress: '127.0.0.1',
        },
      });
      return statement;
    });
  }

  static async listStatementsForUser(userId: string, ownOnly = false, statementId?: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, roleId: true, departmentId: true, department: { select: { wing: true } } },
    });
    if (!user) throw new Error('User not found');
    const grants = (await PermissionService.resolveGrants(user.roleId))
      .filter((grant) => grant.key === 'module.incentives.view');
    const assignments = await prisma.projectAssignment.findMany({
      where: { userId, isActive: true },
      select: { projectId: true },
    });
    const assignedProjectIds = new Set(assignments.map((assignment) => assignment.projectId));
    const statements = await prisma.employeeIncentive.findMany({
      where: { id: statementId, employeeId: ownOnly ? userId : undefined },
      include: {
        employee: {
          select: {
            id: true,
            fullName: true,
            departmentId: true,
            department: { select: { id: true, name: true, wing: true } },
            role: { select: { roleName: true } },
          },
        },
        submittedBy: { select: { id: true, fullName: true, role: { select: { roleName: true } } } },
        items: true,
        approvalInstances: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            route: {
              include: {
                steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } },
              },
            },
            actions: { include: { approver: { select: { fullName: true } } }, orderBy: { actedAt: 'asc' } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const visibleStatements = statements.filter((statement) => statement.employeeId === userId || grants.some((grant) => {
      if (grant.scopeType === 'COMPANY') return true;
      if (grant.scopeType === 'OWN') {
        return statement.employeeId === userId || statement.submittedById === userId;
      }
      if (grant.scopeType === 'PROJECT') {
        return assignedProjectIds.has(statement.projectId) &&
          (!grant.scopeValue || grant.scopeValue === statement.projectId);
      }
      if (grant.scopeType === 'DEPARTMENT') {
        return statement.employee.departmentId === (grant.scopeValue || user.departmentId);
      }
      if (grant.scopeType === 'WING') {
        return statement.employee.department.wing === (grant.scopeValue || user.department.wing);
      }
      return false;
    }));
    const projectIds = Array.from(new Set(visibleStatements.map((statement) => statement.projectId)));
    const projects = await prisma.project.findMany({
      where: { id: { in: projectIds } },
      select: { id: true, projectCode: true, projectName: true },
    });
    const projectById = new Map(projects.map((project) => [project.id, project]));
    return visibleStatements.map((statement) => ({
      ...statement,
      project: projectById.get(statement.projectId) || null,
    }));
  }

  static async actOnStatement(
    statementId: string,
    actorUserId: string,
    action: 'APPROVE' | 'REJECT',
    remarks?: string,
    breakdown?: Record<string, number>
  ) {
    if (!['APPROVE', 'REJECT'].includes(action)) throw new Error('Unsupported incentive approval action');
    if (action === 'REJECT' && !remarks?.trim()) throw new Error('A reason is required to reject an incentive statement');

    return prisma.$transaction(async (tx) => {
      const statement = await tx.employeeIncentive.findUnique({
        where: { id: statementId },
        include: {
          employee: { select: { id: true, fullName: true, roleId: true, departmentId: true, department: { select: { wing: true } } } },
          submittedBy: { select: { id: true, roleId: true } },
          items: true,
          approvalInstances: {
            where: { status: { in: ACTIVE_INSTANCE_STATUSES } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              route: {
                include: {
                  steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } },
                },
              },
            },
          },
        },
      });
      if (!statement || !ACTIVE_STATEMENT_STATUSES.includes(statement.status)) {
        throw new Error('Incentive statement is not awaiting approval');
      }
      if (statement.employeeId === actorUserId || statement.submittedById === actorUserId) {
        throw new Error('An employee or submitter cannot approve their own incentive statement');
      }
      const instance = statement.approvalInstances[0];
      if (!instance) throw new Error('Active incentive approval instance not found');

      const actor = await tx.user.findUnique({
        where: { id: actorUserId },
        include: { department: { select: { wing: true } } },
      });
      if (!actor || !actor.isActive) throw new Error('Approver not found or inactive');
      const routeSteps = instance.route.steps;
      const currentIndex = routeSteps.findIndex((step) => step.stepNo === instance.currentStep);
      if (currentIndex === -1) throw new Error('The incentive approval route has an invalid current step');
      const currentStep = routeSteps[currentIndex];
      if (actor.roleId !== currentStep.approverRoleId) {
        throw new Error('This incentive approval step is assigned to a different role');
      }
      if (!(await this.hasProjectPermission(
        actorUserId,
        actor.roleId,
        'module.incentives.approve',
        statement.projectId,
        actor.departmentId,
        actor.department.wing
      ))) {
        throw new Error('You do not have permission to approve incentive statements for this project');
      }

      const isFirstStep = currentIndex === 0;
      let updatedStatementData: Prisma.EmployeeIncentiveUpdateInput = {};
      if (action === 'APPROVE' && isFirstStep && !statement.appraisalRecorded) {
        const weights = { productivity: 35, schedule: 20, quality: 15, hse: 15, equipmentCare: 10, attendance: 5 };
        let weighted = 0;
        const components: Record<string, number> = {};
        for (const [key, weight] of Object.entries(weights)) {
          const value = breakdown?.[key];
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
            throw new Error('Enter an appraisal score between 0 and 100 for ' + key);
          }
          components[key] = value;
          weighted += weight * value;
        }
        const appraisalScorePercent = Math.round(weighted) / 100;
        const evaluation = await tx.appraisalEvaluation.create({
          data: {
            employeeId: statement.employeeId,
            periodMonth: statement.periodMonth,
            periodYear: statement.periodYear,
            evaluatorId: actorUserId,
            scorePercent: appraisalScorePercent!,
            remarks,
          },
        });
        const appraisalAmount = statement.items.reduce(
          (sum, item) => sum + item.directAmount * item.appraisalFactor * (evaluation.scorePercent / 100),
          0
        );
        updatedStatementData = {
          performanceBreakdown: JSON.stringify(components),
          appraisalScorePercent: evaluation.scorePercent,
          appraisalRecorded: true,
          appraisalAmount,
          totalPayable: (statement.directAmount + appraisalAmount) * statement.taskforceMultiplier,
        };
      }

      const isFinalStep = currentIndex === routeSteps.length - 1;
      const advances = action === 'APPROVE' && !isFinalStep;
      const now = new Date();
      await tx.approvalStepAction.create({
        data: {
          instanceId: instance.id,
          stepNo: currentStep.stepNo,
          approverId: actorUserId,
          action,
          comment: remarks,
          actedAt: now,
        },
      });
      await tx.approvalInstance.update({
        where: { id: instance.id },
        data: {
          status: advances ? 'UNDER_REVIEW' : action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          currentStep: advances ? routeSteps[currentIndex + 1].stepNo : instance.currentStep,
          completedAt: advances ? null : now,
        },
      });
      const updated = await tx.employeeIncentive.update({
        where: { id: statement.id },
        data: {
          ...updatedStatementData,
          status: advances ? 'UNDER_REVIEW' : action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        },
        include: {
          employee: { select: { id: true, fullName: true } },
          items: true,
        },
      });
      if (advances) {
        const nextStep = routeSteps[currentIndex + 1];
        const [project, nextApprovers] = await Promise.all([
          tx.project.findUnique({
            where: { id: statement.projectId },
            select: { projectCode: true },
          }),
          tx.user.findMany({
            where: { roleId: nextStep.approverRoleId, isActive: true },
            select: { id: true },
          }),
        ]);
        for (const nextApprover of nextApprovers) {
          await tx.notification.create({
            data: {
              userId: nextApprover.id,
              type: 'INCENTIVE_APPROVAL_NEEDED',
              message: `Incentive statement for ${statement.employee.fullName} (${project?.projectCode ?? statement.projectId}) advanced to your approval step.`,
              linkEntityType: 'EmployeeIncentive',
              linkEntityId: statement.id,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: `INCENTIVE_${action}`,
          entityType: 'EmployeeIncentive',
          entityId: statementId,
          preState: JSON.stringify({ status: statement.status }),
          postState: JSON.stringify({ status: updated.status, remarks }),
          ipAddress: '127.0.0.1',
        },
      });
      return updated;
    });
  }
  static async recordPayment(statementId: string, actorUserId: string, paymentReference: string) {
    const reference = paymentReference.trim();
    if (!reference) throw new Error('Payment reference is required');

    return prisma.$transaction(async (tx) => {
      const statement = await tx.employeeIncentive.findUnique({
        where: { id: statementId },
        select: { id: true, status: true, projectId: true, totalPayable: true },
      });
      if (!statement) throw new Error('Incentive statement not found');
      if (statement.status !== 'APPROVED') throw new Error('Only approved statements can be marked paid');

      const actor = await tx.user.findUnique({
        where: { id: actorUserId },
        include: { department: { select: { wing: true } } },
      });
      if (!actor || !actor.isActive) throw new Error('Payment operator not found or inactive');
      if (!(await this.hasProjectPermission(
        actorUserId,
        actor.roleId,
        'module.incentives.update',
        statement.projectId,
        actor.departmentId,
        actor.department.wing
      ))) throw new Error('You do not have permission to record payment for this project');

      const paidAt = new Date();
      const paymentUpdate = await tx.employeeIncentive.updateMany({
        where: { id: statementId, status: 'APPROVED' },
        data: { status: 'PAID', paymentReference: reference, paidAt, paidById: actorUserId },
      });
      if (paymentUpdate.count !== 1) throw new Error('This statement has already been closed or changed');
      const updated = await tx.employeeIncentive.findUniqueOrThrow({ where: { id: statementId } });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: 'INCENTIVE_PAYMENT_RECORDED',
          entityType: 'EmployeeIncentive',
          entityId: statementId,
          preState: JSON.stringify({ status: statement.status }),
          postState: JSON.stringify({ status: 'PAID', paymentReference: reference, paidAt, amount: statement.totalPayable }),
          ipAddress: '127.0.0.1',
        },
      });
      return updated;
    });
  }
}
