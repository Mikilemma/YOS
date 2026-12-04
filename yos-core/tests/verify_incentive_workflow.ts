import prisma from '../src/prisma';
import { IncentiveWorkflowService } from '../src/services/incentive-workflow.service';
import { PermissionService } from '../src/services/permission.service';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  let projectId: string | null = null;
  let statementId: string | null = null;
  let rateId: string | null = null;
  let employeeId: string | null = null;
  let evaluatorId: string | null = null;
  const routeIds: string[] = [];
  const periodMonth = 12;
  const periodYear = 2098;

  try {
    const [siteEngineer, foreman, projectManager, civilOpsManager] = await Promise.all([
      prisma.user.findUnique({ where: { username: 'site_eng1' }, select: { id: true, roleId: true } }),
      prisma.user.findUnique({ where: { username: 'foreman1' }, select: { id: true, roleId: true } }),
      prisma.user.findUnique({ where: { username: 'pm_kazanchis' }, select: { id: true, roleId: true } }),
      prisma.user.findUnique({ where: { username: 'civil_mgr' }, select: { id: true, roleId: true } }),
    ]);
    assert(siteEngineer && foreman && projectManager && civilOpsManager, 'Incentive workflow fixtures are missing');
    employeeId = foreman.id;
    evaluatorId = projectManager.id;
    assert(
      await PermissionService.hasPermission(siteEngineer.roleId, 'module.incentives.create', 'PROJECT') &&
      await PermissionService.hasPermission(projectManager.roleId, 'module.incentives.approve', 'PROJECT') &&
      await PermissionService.hasPermission(civilOpsManager.roleId, 'module.incentives.approve', 'WING', 'CIVIL'),
      'Site Engineer, Project Manager, and Civil Operations permissions must be seeded'
    );

    const projectCode = `INC-WORKFLOW-${Date.now()}`;
    const project = await prisma.project.create({
      data: {
        projectCode,
        projectName: 'Incentive Workflow Test',
        clientName: 'Test Client',
        locationAddress: 'Test Site',
        contractAmount: 1000000,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
        assignments: {
          create: [
            { userId: siteEngineer.id, assignmentRole: 'SITE_ENGINEER' },
            { userId: foreman.id, assignmentRole: 'FOREMAN' },
            { userId: projectManager.id, assignmentRole: 'PROJECT_MANAGER' },
          ],
        },
      },
      select: { id: true },
    });
    projectId = project.id;

    // Incentive entry requires an approved report somewhere on the project; the
    // guard is project-level, not tied to the statement's period.
    await prisma.dailyReport.create({
      data: {
        projectId,
        reportDate: new Date('2026-06-15T00:00:00.000Z'),
        weekday: 'MON',
        weekNumber: 1,
        preparedById: siteEngineer.id,
        approvalStatus: 'APPROVED',
        approvedAt: new Date('2026-06-16T00:00:00.000Z'),
      },
    });

    const rate = await prisma.incentiveRate.create({
      data: {
        activityType: 'PILING',
        soilCondition: 'WORKFLOW_TEST',
        roleName: 'Foreman',
        rateEtb: 7.5,
        unitType: 'PER_METER',
        distributionBasis: 'INDIVIDUAL',
        appraisalFactor: 0.5,
      },
    });
    rateId = rate.id;

    const defaultRoute = await IncentiveWorkflowService.ensureDefaultRoute(projectId);
    routeIds.push(defaultRoute.id);
    assert(
      defaultRoute.steps[0]?.approverRole.roleName === 'PROJECT_MANAGER',
      'New incentive routes should start with the immediate supervisor role'
    );
    const route = await IncentiveWorkflowService.configureRoute(
      projectId,
      [projectManager.roleId, civilOpsManager.roleId],
      siteEngineer.id
    );
    routeIds.push(route.id);
    assert(route.version === 2, 'Configuring a route should create a new route version');

    const statement = await IncentiveWorkflowService.createStatement({
      employeeId: foreman.id,
      projectId,
      periodMonth,
      periodYear,
      items: [{ rateId, quantity: 10 }],
    }, siteEngineer.id);
    statementId = statement.id;
    assert(statement.status === 'SUBMITTED', 'New incentive statement should enter the approval route');
    assert(statement.directAmount === 75, 'Statement amount must use the employee-specific configured rate');
    assert(statement.totalPayable === 75 && !statement.appraisalRecorded, 'Appraisal amount must remain pending supervisor evaluation');
    assert(statement.approvalInstances[0]?.currentStep === 1, 'Statement should begin at the first configured approver');

    let submitterActionRejected = false;
    try {
      await IncentiveWorkflowService.actOnStatement(statementId, siteEngineer.id, 'APPROVE', undefined, { productivity: 90, schedule: 90, quality: 90, hse: 90, equipmentCare: 90, attendance: 90 });
    } catch (error) {
      submitterActionRejected = error instanceof Error && error.message.includes('cannot approve their own');
    }
    assert(submitterActionRejected, 'The submitter must not approve their own statement');

    let outOfOrderActionRejected = false;
    try {
      await IncentiveWorkflowService.actOnStatement(statementId, civilOpsManager.id, 'APPROVE');
    } catch (error) {
      outOfOrderActionRejected = error instanceof Error && error.message.includes('different role');
    }
    assert(outOfOrderActionRejected, 'Later approvers must not bypass the Project Manager');

    let missingAppraisalRejected = false;
    try {
      await IncentiveWorkflowService.actOnStatement(statementId, projectManager.id, 'APPROVE');
    } catch (error) {
      missingAppraisalRejected = error instanceof Error && error.message.includes('appraisal score');
    }
    assert(missingAppraisalRejected, 'The first approver must provide the documented appraisal');

    await IncentiveWorkflowService.actOnStatement(statementId, projectManager.id, 'APPROVE', 'Appraisal confirmed', { productivity: 80, schedule: 80, quality: 80, hse: 80, equipmentCare: 80, attendance: 80 });
    const afterSupervisor = await prisma.employeeIncentive.findUnique({
      where: { id: statementId },
      include: { approvalInstances: true },
    });
    assert(
      afterSupervisor?.status === 'UNDER_REVIEW' &&
      afterSupervisor.appraisalRecorded &&
      afterSupervisor.appraisalAmount === 30 &&
      afterSupervisor.totalPayable === 105 &&
      afterSupervisor.approvalInstances[0]?.currentStep === 2,
      'Supervisor approval should record appraisal and advance without finalizing payment'
    );

    await IncentiveWorkflowService.actOnStatement(statementId, civilOpsManager.id, 'APPROVE');
    const completed = await prisma.employeeIncentive.findUnique({
      where: { id: statementId },
      include: { approvalInstances: { include: { actions: true } } },
    });
    assert(completed?.status === 'APPROVED', 'Final route approval should approve the statement');
    assert(completed.totalPayable === 105, 'Final approval must preserve the ETB 105 payable amount');
    assert(completed.approvalInstances[0]?.actions.length === 2, 'Both sequential approvals should be audited');

    console.log('[PASS] Individual incentive input, supervisor appraisal, and sequential approval flow');
  } finally {
    if (statementId) {
      await prisma.employeeIncentive.deleteMany({ where: { id: statementId } });
      await prisma.auditLog.deleteMany({ where: { entityId: statementId } });
    }
    if (employeeId) {
      await prisma.appraisalEvaluation.deleteMany({
        where: {
          employeeId,
          evaluatorId: evaluatorId || undefined,
          periodMonth,
          periodYear,
        },
      });
    }
    if (projectId) {
      await prisma.dailyReport.deleteMany({ where: { projectId } });
      await prisma.approvalRoute.deleteMany({ where: { projectId, category: 'INCENTIVE' } });
      await prisma.projectAssignment.deleteMany({ where: { projectId } });
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
    if (routeIds.length) {
      await prisma.auditLog.deleteMany({ where: { entityId: { in: routeIds } } });
    }
    if (rateId) await prisma.incentiveRate.deleteMany({ where: { id: rateId } });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
