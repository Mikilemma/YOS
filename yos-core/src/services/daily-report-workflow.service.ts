import { Prisma } from '@prisma/client';
import prisma from '../prisma';
import { PermissionService } from './permission.service';

const ACTIVE_INSTANCE_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];
const OPEN_REPORT_STATUSES = ['SUBMITTED', 'REVIEWED'];

type RouteWithSteps = Prisma.ApprovalRouteGetPayload<{
  include: { steps: { include: { approverRole: true } } };
}>;

export class DailyReportWorkflowService {
  static async mechanicalRoute(projectId:string) {
    const routes=await prisma.approvalRoute.findMany({where:{category:'MECHANICAL_REPORT',active:true,departmentId:null,wing:null,OR:[{projectId},{projectId:null}]},include:{steps:{orderBy:{stepNo:'asc'}}},orderBy:[{priority:'desc'},{version:'desc'}]});
    const route=routes.sort((a,b)=>b.priority-a.priority || Number(!!b.projectId)-Number(!!a.projectId) || b.version-a.version)[0];
    if(!route?.steps.length || route.steps.some(s=>s.mode!=='SEQUENTIAL'))throw new Error('Configure a sequential Mechanical Report route for this project.');
    return route;
  }
  static async ensureDefaultRoute(projectId: string): Promise<RouteWithSteps> {
    const activeRoute = await prisma.approvalRoute.findFirst({
      where: { projectId, category: 'DAILY_REPORT', active: true },
      include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
      orderBy: { version: 'desc' },
    });
    if (activeRoute) return activeRoute;

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, projectCode: true },
    });
    if (!project) throw new Error('Project not found');

    const roles = await prisma.role.findMany({
      where: { roleName: { in: ['PROJECT_MANAGER', 'CIVIL_OPS_MANAGER', 'TECHNICAL_DIRECTOR'] } },
      select: { id: true, roleName: true },
    });
    const roleIds = new Map(roles.map((role) => [role.roleName, role.id]));
    const projectManagerId = roleIds.get('PROJECT_MANAGER');
    const civilOpsManagerId = roleIds.get('CIVIL_OPS_MANAGER');
    const technicalDirectorId = roleIds.get('TECHNICAL_DIRECTOR');
    if (!projectManagerId || !civilOpsManagerId || !technicalDirectorId) {
      throw new Error('Default daily-report approver roles are missing');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const concurrentRoute = await tx.approvalRoute.findFirst({
          where: { projectId, category: 'DAILY_REPORT', active: true },
          include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
          orderBy: { version: 'desc' },
        });
        if (concurrentRoute) return concurrentRoute;

        const latestRoute = await tx.approvalRoute.findFirst({
          where: { projectId, category: 'DAILY_REPORT' },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const version = (latestRoute?.version || 0) + 1;
        return tx.approvalRoute.create({
          data: {
            code: `DR-${project.projectCode}-V${version}`,
            category: 'DAILY_REPORT',
            projectId,
            version,
            maxAmount: 1000000000000,
            steps: {
              create: [
                { stepNo: 1, approverRoleId: projectManagerId, mode: 'SEQUENTIAL' },
                { stepNo: 2, approverRoleId: civilOpsManagerId, mode: 'SEQUENTIAL' },
                { stepNo: 3, approverRoleId: technicalDirectorId, mode: 'SEQUENTIAL' },
              ],
            },
          },
          include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const route = await prisma.approvalRoute.findFirst({
          where: { projectId, category: 'DAILY_REPORT', active: true },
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
    for (const project of projects) {
      routes.push(await this.ensureDefaultRoute(project.id));
    }
    return routes;
  }

  static async configureRoute(
    projectId: string,
    approverRoleIds: string[],
    actorUserId: string
  ): Promise<RouteWithSteps> {
    if (!Array.isArray(approverRoleIds) || approverRoleIds.length > 8) {
      throw new Error('A daily-report route can contain at most 8 approval steps; leave it empty to close reports at submission');
    }
    if (new Set(approverRoleIds).size !== approverRoleIds.length) {
      throw new Error('A role can only appear once in a daily-report route');
    }

    const [project, roles] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, projectCode: true },
      }),
      prisma.role.findMany({
        where: { id: { in: approverRoleIds } },
        select: { id: true, roleName: true },
      }),
    ]);
    if (!project) throw new Error('Project not found');
    if (roles.length !== approverRoleIds.length) {
      throw new Error('One or more selected approver roles do not exist');
    }
    const hasApprovalGrant = new Map<string, boolean>();
    for (const role of roles) {
      if (hasApprovalGrant.has(role.id)) continue;
      const grants = await PermissionService.resolveGrants(role.id);
      hasApprovalGrant.set(
        role.id,
        PermissionService.effectivePermissionKeys(grants).includes('module.daily_report.approve')
      );
    }
    for (const role of roles) {
      if (!hasApprovalGrant.get(role.id)) {
        throw new Error(`${role.roleName} does not have daily-report approval permission`);
      }
    }

    return prisma.$transaction(async (tx) => {
      const previousRoutes = await tx.approvalRoute.findMany({
        where: { projectId, category: 'DAILY_REPORT', active: true },
        select: { id: true, version: true },
      });
      const latestRoute = await tx.approvalRoute.findFirst({
        where: { projectId, category: 'DAILY_REPORT' },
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
          code: `DR-${project.projectCode}-V${version}`,
          category: 'DAILY_REPORT',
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
          action: 'CONFIGURE_REPORT_APPROVAL_ROUTE',
          entityType: 'ApprovalRoute',
          entityId: route.id,
          preState: JSON.stringify(previousRoutes),
          postState: JSON.stringify({
            projectId,
            version,
            approverRoleIds,
          }),
          ipAddress: '127.0.0.1',
        },
      });
      return route;
    });
  }

  static async createInstance(
    tx: Prisma.TransactionClient,
    reportId: string,
    route: Pick<RouteWithSteps, 'id' | 'version' | 'steps'>,
    authorUserId: string
  ) {
    const author = await tx.user.findUnique({
      where: { id: authorUserId },
      select: { roleId: true },
    });
    if (!author) throw new Error('Report author not found');

    const eligibleSteps = route.steps.filter((step) => step.approverRoleId !== author.roleId);
    // A route with no step after the author's role closes the report at submission.
    if (!eligibleSteps.length) return null;

    return tx.approvalInstance.create({
      data: {
        dailyReportId: reportId,
        routeId: route.id,
        routeVersion: route.version,
        status: 'UNDER_REVIEW',
        currentStep: eligibleSteps[0].stepNo,
        startedAt: new Date(),
      },
    });
  }

  static async listPendingForUser(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { roleId: true },
    });
    if (!user) throw new Error('User not found');

    const scopeFilter = await PermissionService.dailyReportScopeFilter(userId, user.roleId);
    if (!scopeFilter) return [];

    const untrackedReports = await prisma.dailyReport.findMany({
      where: {
        approvalStatus: { in: OPEN_REPORT_STATUSES },
        AND: [
          scopeFilter,
          { approvalInstances: { none: { status: { in: ACTIVE_INSTANCE_STATUSES } } } },
        ],
      },
      select: { id: true, projectId: true, preparedById: true },
    });
    for (const report of untrackedReports) {
      const route = await this.ensureDefaultRoute(report.projectId);
      const instance = await prisma.$transaction((tx) =>
        this.createInstance(tx, report.id, route, report.preparedById)
      );
      // Routes with no step after the author close at submission; nothing to track.
      if (!instance) continue;
    }

    const reports = await prisma.dailyReport.findMany({
      where: {
        approvalStatus: { in: OPEN_REPORT_STATUSES },
        AND: [
          scopeFilter,
          { approvalInstances: { some: { status: { in: ACTIVE_INSTANCE_STATUSES } } } },
        ],
      },
      include: {
        project: { select: { id: true, projectCode: true, projectName: true } },
        preparedBy: { select: { id: true, fullName: true, profileImageUrl: true, roleId: true } },
        productionLogs: true,
        manpowerLogs: true,
        employeeLogs: { include: { employee: { select: { id: true, fullName: true, employeeNo: true, profileImageUrl: true } } } },
        equipmentLogs: { include: { equipment: { select: { assetCode: true, modelName: true } } } },
        materialLogs: true,
        constraints: true,
        hseLogs: true,
        attachments: { orderBy: { createdAt: 'asc' } },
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
      orderBy: { submittedAt: 'asc' },
    });

    return reports.filter((report) => {
      const instance = report.approvalInstances[0];
      return instance?.route.steps.some(
        (step) =>
          step.stepNo === instance.currentStep &&
          step.approverRoleId === user.roleId &&
          step.approverRoleId !== report.preparedBy.roleId
      );
    });
  }
}
