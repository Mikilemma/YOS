import prisma from '../src/prisma';
import { PermissionService } from '../src/services/permission.service';
import { DailyReportWorkflowService } from '../src/services/daily-report-workflow.service';
import { ReportingService } from '../src/services/reporting.service';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  let testReportId: string | null = null;
  let siteEngineerReportId: string | null = null;
  try {
    const [project, foreman, siteEngineer, projectManager, civilOpsManager, technicalDirector] = await Promise.all([
      prisma.project.findUnique({
        where: { projectCode: 'YAF-2026-004' },
        select: { id: true, projectCode: true },
      }),
      prisma.user.findUnique({
        where: { username: 'foreman1' },
        include: { role: { select: { roleName: true } } },
      }),
      prisma.user.findUnique({
        where: { username: 'site_eng1' },
        include: { role: { select: { roleName: true } } },
      }),
      prisma.user.findUnique({
        where: { username: 'pm_kazanchis' },
        include: { role: { select: { roleName: true } } },
      }),
      prisma.user.findUnique({
        where: { username: 'civil_mgr' },
        include: { role: { select: { roleName: true } } },
      }),
      prisma.user.findUnique({
        where: { username: 'td' },
        include: { role: { select: { roleName: true } } },
      }),
    ]);
    assert(
      project && foreman && siteEngineer && projectManager && civilOpsManager && technicalDirector,
      'Required workflow test fixtures are missing'
    );
    assert(foreman.role.roleName === 'FOREMAN', 'foreman1 must have the FOREMAN role');
    assert(siteEngineer.role.roleName === 'SITE_ENGINEER', 'site_eng1 must have the SITE_ENGINEER role');
    assert(projectManager.role.roleName === 'PROJECT_MANAGER', 'pm_kazanchis must have the PROJECT_MANAGER role');
    assert(civilOpsManager.role.roleName === 'CIVIL_OPS_MANAGER', 'civil_mgr must have the CIVIL_OPS_MANAGER role');
    assert(technicalDirector.role.roleName === 'TECHNICAL_DIRECTOR', 'td must have the TECHNICAL_DIRECTOR role');
    assert(
      await PermissionService.hasPermission(foreman.roleId, 'module.daily_report.create', 'PROJECT', project.id) &&
      await PermissionService.hasPermission(foreman.roleId, 'module.daily_report.submit', 'PROJECT', project.id),
      'Foreman role must be granted report creation and submission on assigned projects'
    );
    assert(
      await PermissionService.hasPermission(projectManager.roleId, 'module.daily_report.approve', 'PROJECT', project.id),
      'Project Manager role must be granted project-scoped report approval permission'
    );
    assert(
      await PermissionService.hasPermission(civilOpsManager.roleId, 'module.daily_report.approve', 'WING', 'CIVIL'),
      'Civil Operations Manager role must be granted Civil-wing report approval permission'
    );
    assert(
      await PermissionService.hasPermission(technicalDirector.roleId, 'module.daily_report.approve', 'COMPANY'),
      'Technical Director role must be granted company-wide report approval permission'
    );

    const assigned = await prisma.projectAssignment.findMany({
      where: {
        projectId: project.id,
        isActive: true,
        userId: { in: [foreman.id, siteEngineer.id, projectManager.id] },
      },
      select: { userId: true },
    });
    const assignedUserIds = new Set(assigned.map((assignment) => assignment.userId));
    assert(
      [foreman.id, siteEngineer.id, projectManager.id].every((id) => assignedUserIds.has(id)),
      'Workflow test users must all be assigned to the test project'
    );
    const managementAssignments = await prisma.projectAssignment.findMany({
      where: {
        projectId: project.id,
        isActive: true,
        userId: { in: [civilOpsManager.id, technicalDirector.id] },
      },
      select: { userId: true },
    });
    assert(
      managementAssignments.length === 0,
      'Civil Operations Manager and Technical Director fixtures must not require project assignments'
    );

    const route = await DailyReportWorkflowService.ensureDefaultRoute(project.id);
    const routeRoles = route.steps.map((step) => step.approverRole.roleName);
    assert(
      routeRoles.join(',') === 'PROJECT_MANAGER,CIVIL_OPS_MANAGER,TECHNICAL_DIRECTOR',
      'The test project must use the agreed Project Manager, Civil Operations, then Technical Director route'
    );

    let reportDate = new Date();
    reportDate.setUTCDate(reportDate.getUTCDate() + 1);
    reportDate.setUTCHours(0, 0, 0, 0);
    for (let attempt = 0; attempt < 365; attempt += 1) {
      const existing = await prisma.dailyReport.findFirst({
        where: { projectId: project.id, reportDate },
        select: { id: true },
      });
      if (!existing) break;
      reportDate.setUTCDate(reportDate.getUTCDate() + 1);
    }

    const submitted = await ReportingService.submitDailyReport({
      projectId: project.id,
      reportDate: reportDate.toISOString().slice(0, 10),
      weekday: 'MON',
      weekNumber: 1,
      weather: 'Clear',
      workingHours: 8,
      manpowerLogs: [{ tradeName: 'Workflow Test Crew', headcount: 2, normalHours: 8, otHours: 0 }],
      equipmentLogs: [],
      productionLogs: [{
        activityName: 'Workflow Test Production',
        soilCondition: 'Test',
        quantityExecuted: 12.5,
        unit: 'm',
      }],
      materialLogs: [],
    }, foreman.id);
    assert(submitted, 'Report submission did not return a report');
    testReportId = submitted.id;
    assert(submitted.approvalStatus === 'SUBMITTED', 'New report should be submitted');

    let selfActionRejected = false;
    try {
      await ReportingService.updateReportStatus(testReportId, 'APPROVE', foreman.id);
    } catch (error) {
      selfActionRejected = error instanceof Error && error.message.includes('own report');
    }
    assert(selfActionRejected, 'The report author must not review their own report');

    let outOfOrderActionRejected = false;
    try {
      await ReportingService.updateReportStatus(testReportId, 'APPROVE', civilOpsManager.id);
    } catch (error) {
      outOfOrderActionRejected = error instanceof Error && error.message.includes('different role');
    }
    assert(outOfOrderActionRejected, 'Civil Operations must not bypass the Project Manager approval step');

    const projectManagerQueue = await DailyReportWorkflowService.listPendingForUser(projectManager.id);
    assert(
      projectManagerQueue.some((report) => report.id === testReportId),
      'Submitted report should appear in the Project Manager queue'
    );
    let reviewOnlyRejected = false;
    try {
      await ReportingService.updateReportStatus(testReportId, 'REVIEW', projectManager.id);
    } catch (error) {
      reviewOnlyRejected = error instanceof Error && error.message.includes('Approve or reject');
    }
    assert(reviewOnlyRejected, 'A review-only action must not advance a configured report route');
    await ReportingService.updateReportStatus(testReportId, 'APPROVE', projectManager.id);
    const afterProjectManagerApproval = await prisma.dailyReport.findUnique({
      where: { id: testReportId },
      select: { approvalStatus: true, approvedAt: true },
    });
    assert(
      afterProjectManagerApproval?.approvalStatus === 'REVIEWED' &&
      afterProjectManagerApproval.approvedAt === null,
      'Project Manager approval must advance the workflow without marking the report fully approved'
    );
    const civilOpsQueue = await DailyReportWorkflowService.listPendingForUser(civilOpsManager.id);
    assert(
      civilOpsQueue.some((report) => report.id === testReportId),
      'Reviewed report should advance to the Civil Operations queue without requiring a project assignment'
    );
    let technicalDirectorOutOfOrderRejected = false;
    try {
      await ReportingService.updateReportStatus(testReportId, 'APPROVE', technicalDirector.id);
    } catch (error) {
      technicalDirectorOutOfOrderRejected = error instanceof Error && error.message.includes('different role');
    }
    assert(
      technicalDirectorOutOfOrderRejected,
      'The Technical Director must not bypass the Civil Operations approval step'
    );
    await ReportingService.updateReportStatus(testReportId, 'APPROVE', civilOpsManager.id);
    const technicalDirectorQueue = await DailyReportWorkflowService.listPendingForUser(technicalDirector.id);
    assert(
      technicalDirectorQueue.some((report) => report.id === testReportId),
      'Reviewed report should advance to the Technical Director queue without requiring a project assignment'
    );
    await ReportingService.updateReportStatus(testReportId, 'APPROVE', technicalDirector.id);

    const completed = await prisma.dailyReport.findUnique({
      where: { id: testReportId },
      include: { approvalInstances: { include: { actions: true } } },
    });
    assert(completed?.approvalStatus === 'APPROVED', 'Final route step should approve the report');
    assert(
      completed.approvalInstances[0]?.actions.length === 3,
      'Each configured approval and the final approval should be recorded'
    );

    let siteEngineerReportDate = new Date(reportDate);
    siteEngineerReportDate.setUTCDate(siteEngineerReportDate.getUTCDate() + 1);
    for (let attempt = 0; attempt < 365; attempt += 1) {
      const existing = await prisma.dailyReport.findFirst({
        where: { projectId: project.id, reportDate: siteEngineerReportDate },
        select: { id: true },
      });
      if (!existing) break;
      siteEngineerReportDate.setUTCDate(siteEngineerReportDate.getUTCDate() + 1);
    }
    const siteEngineerSubmission = await ReportingService.submitDailyReport({
      projectId: project.id,
      reportDate: siteEngineerReportDate.toISOString().slice(0, 10),
      weekday: 'MON',
      weekNumber: 1,
      weather: 'Clear',
      workingHours: 8,
      manpowerLogs: [{ tradeName: 'Workflow Test Crew', headcount: 1, normalHours: 8, otHours: 0 }],
      equipmentLogs: [],
      productionLogs: [],
      materialLogs: [],
    }, siteEngineer.id);
    assert(siteEngineerSubmission, 'Site Engineer report submission did not return a report');
    siteEngineerReportId = siteEngineerSubmission.id;
    const siteEngineerInstance = await prisma.approvalInstance.findFirst({
      where: { dailyReportId: siteEngineerReportId },
      select: {
        currentStep: true,
        route: {
          select: {
            steps: {
              select: { approverRole: { select: { roleName: true } } },
            },
          },
        },
      },
    });
    assert(
      siteEngineerInstance?.currentStep === 1 &&
      siteEngineerInstance.route.steps[0]?.approverRole.roleName === 'PROJECT_MANAGER',
      'Site Engineer submissions must start at the Project Manager step'
    );
    const siteEngineerSubmissionQueue = await DailyReportWorkflowService.listPendingForUser(projectManager.id);
    assert(
      siteEngineerSubmissionQueue.some((report) => report.id === siteEngineerReportId),
      'Site Engineer submission should enter the Project Manager queue'
    );

    const [foremanScope, engineerScope, foremanAnalytics, engineerAnalytics] = await Promise.all([
      PermissionService.dailyReportScopeFilter(foreman.id, foreman.roleId),
      PermissionService.dailyReportScopeFilter(siteEngineer.id, siteEngineer.roleId),
      ReportingService.getDailyReportAnalytics(project.id, foreman.id, foreman.roleId),
      ReportingService.getDailyReportAnalytics(project.id, siteEngineer.id, siteEngineer.roleId),
    ]);
    assert(foremanScope && engineerScope, 'Report view scopes should be resolved');
    const [foremanVisibleReports, engineerVisibleReports] = await Promise.all([
      prisma.dailyReport.findMany({
        where: { projectId: project.id, AND: [foremanScope] },
        select: { preparedById: true },
      }),
      prisma.dailyReport.findMany({
        where: { projectId: project.id, AND: [engineerScope] },
        select: { id: true },
      }),
    ]);
    assert(
      foremanVisibleReports.every((report) => report.preparedById === foreman.id),
      'Foreman report visibility must remain limited to their own reports'
    );
    assert(
      engineerVisibleReports.some((report) => report.id === testReportId),
      'Assigned Site Engineer should see reports for the project'
    );
    assert(
      foremanAnalytics.charts.production?.some((row) => row.label === 'Workflow Test Production'),
      'Foreman chart should include their own production data'
    );
    assert(
      engineerAnalytics.charts.production?.some((row) => row.label === 'Workflow Test Production'),
      'Site Engineer chart should include project-scoped production data'
    );

    const maker = await prisma.user.findFirst({
      where: { role: { roleName: 'MAKER' } },
      select: { id: true, roleId: true },
    });
    if (maker) {
      const [makerViewScope, makerProductionScope] = await Promise.all([
        PermissionService.dailyReportScopeFilter(maker.id, maker.roleId),
        PermissionService.dailyReportScopeFilter(
          maker.id,
          maker.roleId,
          'report.daily.chart.production.view'
        ),
      ]);
      if (makerViewScope && !makerProductionScope) {
        const restrictedAnalytics = await ReportingService.getDailyReportAnalytics(
          project.id,
          maker.id,
          maker.roleId
        );
        assert(
          restrictedAnalytics.charts.production === null,
          'A role without production-chart permission must not receive production analytics'
        );
      }
    }

    console.log('Daily report workflow, scope, and chart checks passed.');
  } finally {
    if (testReportId) {
      await prisma.dailyReport.delete({ where: { id: testReportId } });
    }
    if (siteEngineerReportId) {
      await prisma.dailyReport.delete({ where: { id: siteEngineerReportId } });
    }
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
