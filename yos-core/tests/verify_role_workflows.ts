/**
 * RBAC workflow integration test.
 *
 * Creates three throwaway roles (report creator, incentive manager, no grants)
 * with one user each, then drives the real HTTP API to verify authorization,
 * approval state transitions and the report -> incentive hand-off.
 *
 * Run with: npm run test:role-workflows
 */
import * as net from 'net';
import prisma from '../src/prisma';
import { UserService } from '../src/services/user.service';
import { PermissionService } from '../src/services/permission.service';
import { DailyReportWorkflowService } from '../src/services/daily-report-workflow.service';
import { IncentiveWorkflowService } from '../src/services/incentive-workflow.service';
import { ReportingService } from '../src/services/reporting.service';
import { RequestService } from '../src/services/request.service';
import { BudgetService } from '../src/services/budget.service';
import { removeStoredMedia } from '../src/services/media.service';
import { INHERIT_USER_ROLE } from '../src/services/project-assignment-role';

const DEMO_PASSWORD = 'Yafra2026!';
const TEST_PASSWORD = 'WorkflowTest2026!';

type ApiResponse = { status: number; body: any };

let baseUrl = '';
let checks = 0;
const mediaStoragePaths: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function pass(label: string) {
  checks += 1;
  console.log(`  [PASS] ${label}`);
}

function describe(response: ApiResponse): string {
  return `${response.status} ${JSON.stringify(response.body)}`;
}

async function api(
  method: string,
  path: string,
  token?: string,
  body?: unknown
): Promise<ApiResponse> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed };
}

async function expectStatus(response: ApiResponse, status: number, label: string): Promise<any> {
  assert(response.status === status, `${label} failed: ${describe(response)}`);
  return response.body;
}

async function uploadRaw(path: string, token: string, fileName: string, mimeType: string, bytes: Buffer): Promise<ApiResponse> {
  const query = new URLSearchParams({ fileName });
  const response = await fetch(`${baseUrl}${path}?${query}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType },
    body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: response.status, body: parsed };
}
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForListening(server: import('http').Server) {
  if (server.listening) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server did not start within 5s')), 5000);
    server.once('listening', () => {
      clearTimeout(timer);
      resolve();
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function stopServer(server: import('http').Server) {
  if (!server.listening) return;
  server.closeAllConnections?.();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server did not stop within 5s')), 5000);
    server.close((error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
  });
}

type Fixtures = {
  projectId: string | null;
  additionalProjectId: string | null;
  roleIds: string[];
  userIds: string[];
  entityIds: string[];
  rateIds: string[];
  appraisalEmployeeIds: string[];
  startedAt: Date;
};

async function cleanup(fixtures: Fixtures, server: import('http').Server | null): Promise<Error[]> {
  const errors: Error[] = [];
  const step = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(new Error(`${label}: ${detail}`));
    }
  };

  await step('uploaded test media', async () => {
    for (const storagePath of mediaStoragePaths.splice(0)) await removeStoredMedia(storagePath);
  });
  if (fixtures.projectId) {
    const projectId = fixtures.projectId;
    await step('appraisal evaluations', () =>
      prisma.appraisalEvaluation.deleteMany({
        where: {
          employeeId: { in: fixtures.appraisalEmployeeIds },
          createdAt: { gte: fixtures.startedAt },
        },
      })
    );
    await step('test requests', () => prisma.request.deleteMany({ where: { id: { in: fixtures.entityIds } } }));
    await step('test actual expenses', () => prisma.actualExpense.deleteMany({ where: { projectId } }));
    await step('test project budgets', () => prisma.projectBudget.deleteMany({ where: { projectId } }));
    await step('incentive statements', () => prisma.employeeIncentive.deleteMany({ where: { projectId } }));
    await step('daily reports', () => prisma.dailyReport.deleteMany({ where: { projectId } }));
    await step('approval routes', () => prisma.approvalRoute.deleteMany({ where: { projectId } }));
    await step('project assignments', () => prisma.projectAssignment.deleteMany({ where: { projectId: { in: [projectId, ...(fixtures.additionalProjectId ? [fixtures.additionalProjectId] : [])] } } }));
  }
  await step('incentive rates', () =>
    prisma.incentiveRate.deleteMany({ where: { id: { in: fixtures.rateIds } } })
  );
  // Audit rows are free-standing: remove every row that points at a test actor
  // or entity before the referenced records themselves are deleted.
  await step('test audit rows', () =>
    prisma.auditLog.deleteMany({
      where: {
        OR: [
          { userId: { in: fixtures.userIds } },
          { entityId: { in: [...fixtures.userIds, ...fixtures.roleIds, ...fixtures.entityIds] } },
        ],
      },
    })
  );
  await step('test notifications', () => prisma.notification.deleteMany({ where: { userId: { in: fixtures.userIds } } }));
  await step('test financial limits', () => prisma.financialLimit.deleteMany({ where: { roleId: { in: fixtures.roleIds } } }));
  await step('test users', () => prisma.user.deleteMany({ where: { id: { in: fixtures.userIds } } }));
  await step('role grants', () =>
    prisma.rolePermission.deleteMany({ where: { roleId: { in: fixtures.roleIds } } })
  );
  await step('test roles', () => prisma.role.deleteMany({ where: { id: { in: fixtures.roleIds } } }));
  await step('uploaded test media', async () => {
    for (const storagePath of mediaStoragePaths.splice(0)) await removeStoredMedia(storagePath);
  });
  if (fixtures.projectId) {
    await step('test project', () => prisma.project.deleteMany({ where: { id: fixtures.projectId! } }));
  }
  if (fixtures.additionalProjectId) {
    await step('additional test project', () => prisma.project.deleteMany({ where: { id: fixtures.additionalProjectId! } }));
  }
  if (server) await step('http server', () => stopServer(server));
  await step('prisma disconnect', () => prisma.$disconnect());
  return errors;
}

async function main() {
  const suffix = `${Date.now() % 1000000}`;
  const creatorRoleName = `TEST_REPORT_CREATOR_${suffix}`;
  const incentiveRoleName = `TEST_INCENTIVE_MANAGER_${suffix}`;

  const fixtures: Fixtures = {
    projectId: null,
    additionalProjectId: null,
    roleIds: [],
    userIds: [],
    entityIds: [],
    rateIds: [],
    appraisalEmployeeIds: [],
    startedAt: new Date(),
  };
  let httpServer: import('http').Server | null = null;
  let scenarioError: unknown = null;

  try {
    const department = await prisma.department.findFirst({
      where: { code: 'CIVIL_OPS' },
      select: { id: true },
    });
    assert(department, 'CIVIL_OPS department is required by this test');

    const [projectManager, siteEngineer, foreman, generalManager] = await Promise.all([
      prisma.user.findUnique({
        where: { username: 'pm_kazanchis' },
        include: { role: { select: { id: true, roleName: true } } },
      }),
      prisma.user.findUnique({ where: { username: 'site_eng1' }, include: { role: { select: { id: true, roleName: true } } } }),
      prisma.user.findUnique({ where: { username: 'foreman1' }, include: { role: { select: { roleName: true } } } }),
      prisma.user.findFirst({ where: { isActive: true, role: { roleName: 'GENERAL_MANAGER' } }, include: { role: { select: { id: true, roleName: true } } } }),
    ]);
    assert(projectManager && siteEngineer && foreman && generalManager, 'Seeded PM, Site Engineer, Foreman and General Manager users are required');
    assert(projectManager.role.roleName === 'PROJECT_MANAGER', 'pm_kazanchis must hold PROJECT_MANAGER');
    fixtures.appraisalEmployeeIds.push(foreman.id);

    const port = await freePort();
    process.env.PORT = String(port);
    const { server } = await import('../src/server');
    httpServer = server;
    await waitForListening(server);
    const address = server.address();
    assert(address && typeof address === 'object', 'Test server has no TCP address');
    baseUrl = `http://127.0.0.1:${address.port}`;

    // ---------------------------------------------------------------
    // Fixtures: three custom roles, one user each, one isolated project.
    // ---------------------------------------------------------------
    const creatorRole = await UserService.createRole({
      roleName: creatorRoleName,
      hierarchyLevel: 2,
      wing: 'CIVIL',
      description: 'Automated test: report entry only',
    });
    fixtures.roleIds.push(creatorRole.id);
    await PermissionService.replaceRoleGrants(creatorRole.id, [
      { permissionKey: 'module.daily_report.view', scopeType: 'OWN' },
      { permissionKey: 'module.daily_report.create', scopeType: 'PROJECT' },
      { permissionKey: 'module.daily_report.submit', scopeType: 'PROJECT' },
    ]);

    const incentiveRole = await UserService.createRole({
      roleName: incentiveRoleName,
      hierarchyLevel: 3,
      wing: 'CIVIL',
      description: 'Automated test: incentive entry and approval only',
    });
    fixtures.roleIds.push(incentiveRole.id);
    await PermissionService.replaceRoleGrants(incentiveRole.id, [
      { permissionKey: 'module.incentives.view', scopeType: 'PROJECT' },
      { permissionKey: 'module.incentives.create', scopeType: 'PROJECT' },
      { permissionKey: 'module.incentives.approve', scopeType: 'PROJECT' },
    ]);

    // The schema requires a role on every user, so "no role" is a role with no grants.
    const noAccessRole = await UserService.createRole({
      roleName: `TEST_NO_ACCESS_${suffix}`,
      hierarchyLevel: 1,
      wing: 'CIVIL',
      description: 'Automated test: authenticated but unprivileged',
    });
    fixtures.roleIds.push(noAccessRole.id);

    const requestSubmitterRole = await UserService.createRole({
      roleName: `TEST_REQUEST_SUBMITTER_${suffix}`,
      hierarchyLevel: 2,
      wing: 'CIVIL',
      description: 'Automated requisition route submitter',
    });
    fixtures.roleIds.push(requestSubmitterRole.id);
    await PermissionService.replaceRoleGrants(requestSubmitterRole.id, [
      { permissionKey: 'request.create', scopeType: 'PROJECT' },
      { permissionKey: 'request.review', scopeType: 'PROJECT' },
    ]);
    const requestApproverRole = await UserService.createRole({
      roleName: `TEST_REQUEST_APPROVER_${suffix}`,
      hierarchyLevel: 4,
      wing: 'CIVIL',
      description: 'Automated requisition route approver',
    });
    fixtures.roleIds.push(requestApproverRole.id);
    await PermissionService.replaceRoleGrants(requestApproverRole.id, [
      { permissionKey: 'request.review', scopeType: 'PROJECT' },
      { permissionKey: 'request.approve', scopeType: 'PROJECT' },
    ]);
    const overlapRole = await UserService.createRole({
      roleName: `TEST_SITE_ENGINEER_OVERLAP_${suffix}`,
      hierarchyLevel: 2,
      wing: 'CIVIL',
      description: 'Automated test: report approval and incentive creation are independent grants',
    });
    fixtures.roleIds.push(overlapRole.id);
    await PermissionService.replaceRoleGrants(overlapRole.id, [
      { permissionKey: 'module.daily_report.view', scopeType: 'PROJECT' },
      { permissionKey: 'module.daily_report.create', scopeType: 'PROJECT' },
      { permissionKey: 'module.daily_report.submit', scopeType: 'PROJECT' },
      { permissionKey: 'module.daily_report.approve', scopeType: 'PROJECT' },
      { permissionKey: 'module.incentives.create', scopeType: 'PROJECT' },
    ]);

    const createUser = async (username: string, fullName: string, roleId: string) => {
      const user = await UserService.createUser({
        username: `wf_${username}_${suffix}`,
        email: `wf_${username}_${suffix}@yos.test`,
        password: TEST_PASSWORD,
        fullName,
        roleId,
        departmentId: department.id,
      });
      fixtures.userIds.push(user.id);
      return user;
    };
    const creator = await createUser('creator', 'Workflow Report Creator', creatorRole.id);
    const incentiveManager = await createUser('incentive', 'Workflow Incentive Manager', incentiveRole.id);
    const noAccessUser = await createUser('noaccess', 'Workflow Unprivileged User', noAccessRole.id);
    const overlapUser = await createUser('siteengineer', 'Workflow Site Engineer With Overlap Grants', overlapRole.id);
    const requestSubmitter = await createUser('requestsubmitter', 'Workflow Request Submitter', requestSubmitterRole.id);
    const requestApprover = await createUser('requestapprover', 'Workflow Request Approver', requestApproverRole.id);
    fixtures.appraisalEmployeeIds.push(creator.id);

    const project = await prisma.project.create({
      data: {
        projectCode: `WF-${suffix}`,
        projectName: 'Custom Role Workflow Test',
        clientName: 'YOS Test',
        locationAddress: 'Test Site',
        contractAmount: 1000000,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2028-12-31T00:00:00.000Z'),
        assignments: {
          create: [
            { userId: creator.id, assignmentRole: 'SITE_ENGINEER' },
            { userId: incentiveManager.id, assignmentRole: 'PROJECT_MANAGER' },
            { userId: projectManager.id, assignmentRole: 'PROJECT_MANAGER' },
            { userId: siteEngineer.id, assignmentRole: 'SITE_ENGINEER' },
            { userId: foreman.id, assignmentRole: 'FOREMAN' },
            { userId: overlapUser.id, assignmentRole: 'SITE_ENGINEER' },
            { userId: requestSubmitter.id, assignmentRole: 'SITE_ENGINEER' },
            { userId: requestApprover.id, assignmentRole: 'PROJECT_MANAGER' },
          ],
        },
      },
      select: { id: true },
    });
    fixtures.projectId = project.id;
    const projectId = project.id;
    const requestRoute = await prisma.approvalRoute.create({
      data: {
        code: `WF-REQ-${suffix}`,
        category: 'MATERIAL',
        projectId,
        departmentId: department.id,
        wing: 'CIVIL',
        minAmount: 0,
        maxAmount: 10000,
        priority: 100,
        steps: { create: [
          { stepNo: 1, mode: 'SEQUENTIAL', approverRoleId: requestSubmitterRole.id },
          { stepNo: 2, mode: 'SEQUENTIAL', approverRoleId: requestApproverRole.id },
        ] },
      },
    });
    fixtures.entityIds.push(requestRoute.id);
    await PermissionService.setFinancialLimit(requestApproverRole.id, 'REQUEST', 10000);
    const additionalProject = await prisma.project.create({
      data: {
        projectCode: `WF2-${suffix}`,
        projectName: 'Custom Role Workflow Test Site 2',
        clientName: 'YOS Test',
        locationAddress: 'Test Site 2',
        contractAmount: 500000,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2028-12-31T00:00:00.000Z'),
      },
      select: { id: true },
    });
    fixtures.additionalProjectId = additionalProject.id;

    const reportRoute = await DailyReportWorkflowService.configureRoute(
      projectId,
      [projectManager.role.id],
      projectManager.id
    );
    const incentiveRoute = await IncentiveWorkflowService.configureRoute(
      projectId,
      [projectManager.role.id, incentiveRole.id],
      projectManager.id
    );
    fixtures.entityIds.push(reportRoute.id, incentiveRoute.id);

    const createRate = async (roleName: string, rateEtb: number) => {
      const rate = await prisma.incentiveRate.create({
        data: {
          activityType: 'PILING',
          soilCondition: 'WF_TEST',
          roleName,
          rateEtb,
          unitType: 'PER_METER',
          distributionBasis: 'INDIVIDUAL',
          appraisalFactor: 1,
        },
        select: { id: true },
      });
      fixtures.rateIds.push(rate.id);
      return rate;
    };
    const creatorRate = await createRate('Site Engineer', 10);
    const foremanRate = await createRate('Foreman', 20);

    const login = async (username: string, password: string) => {
      const body = await expectStatus(
        await api('POST', '/api/auth/login', undefined, { username, password }),
        200,
        `Login for ${username}`
      );
      assert(body.token, `Login for ${username} returned no token`);
      return body.token as string;
    };
    const creatorToken = await login(creator.username, TEST_PASSWORD);
    const incentiveToken = await login(incentiveManager.username, TEST_PASSWORD);
    const noAccessToken = await login(noAccessUser.username, TEST_PASSWORD);
    const overlapToken = await login(overlapUser.username, TEST_PASSWORD);
    const managerToken = await login('pm_kazanchis', DEMO_PASSWORD);
    const engineerToken = await login('site_eng1', DEMO_PASSWORD);
    const mechanicalManagerToken = await login('mech_mgr', DEMO_PASSWORD);
    const foremanToken = await login(foreman.username, DEMO_PASSWORD);
    const generalManagerToken = await login(generalManager.username, DEMO_PASSWORD);
    const adminToken = await login('admin', DEMO_PASSWORD);

    const siteEngineerFleetCards = await api('GET', '/api/fleet/job-cards', engineerToken);
    assert(siteEngineerFleetCards.status === 403, `Project-scoped fleet access must not expose company job cards: ${describe(siteEngineerFleetCards)}`);
    await expectStatus(await api('GET', '/api/fleet/job-cards', mechanicalManagerToken), 200, 'Mechanical manager company fleet access');
    pass('Company workshop data is restricted to company-scoped fleet privileges');

    const [engineerCanApproveReports, engineerCanCreateIncentives] = await Promise.all([
      PermissionService.hasPermission(overlapRole.id, 'module.daily_report.approve', 'PROJECT', projectId),
      PermissionService.hasPermission(overlapRole.id, 'module.incentives.create', 'PROJECT', projectId),
    ]);
    assert(engineerCanApproveReports, 'Overlap role must have project-scoped report approval access');
    assert(engineerCanCreateIncentives, 'Overlap role must have project-scoped incentive creation access');
    pass('Isolated Site Engineer scenario has both report-approval and incentive-creation grants');

    const assignedEmployees = await expectStatus(
      await api('GET', `/api/projects/${projectId}/employees`, creatorToken),
      200,
      'List employees assigned to project'
    );
    assert(
      assignedEmployees.employees.length === 8 &&
      assignedEmployees.employees.some((employee: any) => employee.id === creator.id && employee.assignmentRole === 'SITE_ENGINEER') &&
      assignedEmployees.employees.some((employee: any) => employee.id === requestSubmitter.id) &&
      assignedEmployees.employees.some((employee: any) => employee.id === requestApprover.id),
      'Project employee list must contain active project assignments and their site roles'
    );
    const unassignedEmployees = await api('GET', `/api/projects/${additionalProject.id}/employees`, creatorToken);
    assert(unassignedEmployees.status === 403, 'A user must not list employees for a project they are not assigned to');
    pass('Daily-report employee list is project-specific and assignment-protected');

    console.log('\n0b. Role and user management API lifecycle');
    const managedRole = await expectStatus(
      await api('POST', '/api/roles', adminToken, {
        roleName: `test_rbac_${suffix}`,
        hierarchyLevel: 2,
        wing: 'CIVIL',
        description: 'Automated role-management coverage',
      }),
      201,
      'Create role'
    );
    fixtures.roleIds.push(managedRole.role.id);
    assert(managedRole.role.roleName === `TEST_RBAC_${suffix}`, 'Role name must be normalized');
    const duplicateRole = await api('POST', '/api/roles', adminToken, {
      roleName: ` TEST_RBAC_${suffix} `,
      hierarchyLevel: 2,
      wing: 'CIVIL',
    });
    assert(duplicateRole.status === 400, `Duplicate normalized role name must be rejected: ${describe(duplicateRole)}`);

    const updatedManagedRole = await expectStatus(
      await api('PATCH', `/api/roles/${managedRole.role.id}`, adminToken, {
        roleName: `test_rbac_renamed_${suffix}`,
        hierarchyLevel: 3,
        wing: 'CENTRAL',
        description: 'Updated automated role-management coverage',
      }),
      200,
      'Update role'
    );
    assert(updatedManagedRole.role.roleName === `TEST_RBAC_RENAMED_${suffix}`, 'Updated role name must be normalized');

    await expectStatus(
      await api('PUT', `/api/roles/${managedRole.role.id}/permissions`, adminToken, {
        grants: [{ permissionKey: 'module.civil.view', scopeType: 'PROJECT' }],
      }),
      200,
      'Replace role grants'
    );
    const grantsRead = await expectStatus(
      await api('GET', `/api/roles/${managedRole.role.id}/permissions`, adminToken),
      200,
      'Read role grants'
    );
    assert(grantsRead.grants.length === 1 && grantsRead.grants[0].key === 'module.civil.view', 'Role must retain only the explicitly configured grant');
    const managementRoleList = await expectStatus(await api('GET', '/api/roles', adminToken), 200, 'List roles');
    assert(managementRoleList.roles.some((role: any) => role.id === managedRole.role.id), 'Created role must appear in role listing');
    const systemAdminRole = managementRoleList.roles.find((role: any) => role.roleName === 'SYSTEM_ADMIN');
    assert(systemAdminRole, 'Reserved System Administrator role must exist');
    const reservedRoleDelete = await api('DELETE', `/api/roles/${systemAdminRole.id}`, adminToken);
    assert(reservedRoleDelete.status === 400, 'The reserved System Administrator role must not be deleted');
    const unauthorizedPermissionChange = await api('PUT', `/api/roles/${managedRole.role.id}/permissions`, noAccessToken, { grants: [] });
    assert(unauthorizedPermissionChange.status === 403, 'A role without user-configure permission must not modify grants');

    const managedUserResponse = await expectStatus(
      await api('POST', '/api/users', adminToken, {
        username: `rbac_user_${suffix}`,
        email: `rbac_user_${suffix}@yos.test`,
        fullName: 'RBAC Management Test User',
        password: TEST_PASSWORD,
        roleId: managedRole.role.id,
        departmentId: department.id,
      }),
      201,
      'Create user with role'
    );
    const managedUser = managedUserResponse.user;
    fixtures.userIds.push(managedUser.id);
    assert(!('passwordHash' in managedUser), 'Create-user response must never expose password hashes');
    const listedUsers = await expectStatus(await api('GET', '/api/users', adminToken), 200, 'List users');
    const listedManagedUser = listedUsers.users.find((user: any) => user.id === managedUser.id);
    assert(listedManagedUser?.roleId === managedRole.role.id, 'User list must reflect its assigned role');
    assert(!('passwordHash' in listedManagedUser), 'User list must never expose password hashes');
    const missingRoleCreate = await api('POST', '/api/users', adminToken, {
      username: `missing_role_${suffix}`,
      email: `missing_role_${suffix}@yos.test`,
      fullName: 'Missing Role Test User',
      password: TEST_PASSWORD,
      departmentId: department.id,
    });
    assert(missingRoleCreate.status === 400, 'User creation must reject missing role assignments');

    const managedUserToken = await login(managedUser.username, TEST_PASSWORD);
    const initialManagedPermissions = await expectStatus(
      await api('GET', '/api/auth/me/permissions', managedUserToken),
      200,
      'Read assigned-user permissions'
    );
    assert(initialManagedPermissions.permissions.length === 1 && initialManagedPermissions.permissions[0] === 'module.civil.view', 'User must receive exactly its role grants');
    const managedProjectAssignment = await expectStatus(
      await api('POST', `/api/users/${managedUser.id}/assign-project`, adminToken, {
        projectIds: [projectId, projectId],
        assignmentRole: 'SITE_ENGINEER',
      }),
      201,
      'Assign test user to project'
    );
    assert(managedProjectAssignment.assignments.length === 1, 'Duplicate project ids must not create duplicate assignments');
    await expectStatus(await api('GET', `/api/projects/${projectId}`, managedUserToken), 200, 'Read assigned project');
    const unassignedProjectResponse = await api('GET', `/api/projects/${additionalProject.id}`, managedUserToken);
    assert(unassignedProjectResponse.status === 403, `Project-scoped permission must not reveal an unassigned project: ${describe(unassignedProjectResponse)}`);

    const unauthorizedRoleRead = await api('GET', '/api/roles', noAccessToken);
    assert(unauthorizedRoleRead.status === 403, 'A role without user-view permission must not list roles');
    const unauthorizedRoleCreate = await api('POST', '/api/roles', noAccessToken, {
      roleName: `UNAUTHORIZED_${suffix}`, hierarchyLevel: 1, wing: 'CIVIL',
    });
    assert(unauthorizedRoleCreate.status === 403, 'A role without user-create permission must not create roles');
    const unauthorizedUserUpdate = await api('PATCH', `/api/users/${managedUser.id}`, noAccessToken, { roleId: noAccessRole.id });
    assert(unauthorizedUserUpdate.status === 403, 'A role without user-update permission must not reassign users');

    const invalidUserRole = await api('PATCH', `/api/users/${managedUser.id}`, adminToken, { roleId: 'missing-role-id' });
    assert(invalidUserRole.status === 400, 'Unknown role ids must be rejected');
    const roleRemoval = await api('PATCH', `/api/users/${managedUser.id}`, adminToken, { roleId: null });
    assert(roleRemoval.status === 400, 'Required user-role relationship must reject a null role');
    const blockedRoleDelete = await api('DELETE', `/api/roles/${managedRole.role.id}`, adminToken);
    assert(blockedRoleDelete.status === 400 && /user account/i.test(String(blockedRoleDelete.body?.error)), 'A role assigned to a user must not be deleted');

    const roleChange = await expectStatus(
      await api('PATCH', `/api/users/${managedUser.id}`, adminToken, { roleId: noAccessRole.id }),
      200,
      'Change user role'
    );
    assert(roleChange.user.roleId === noAccessRole.id && !('passwordHash' in roleChange.user), 'User role updates must return safe, current user data');
    const changedRolePermissions = await expectStatus(
      await api('GET', '/api/auth/me/permissions', managedUserToken),
      200,
      'Observe role change without reauthentication'
    );
    assert(changedRolePermissions.permissions.length === 0, 'Existing tokens must immediately use the user’s newly assigned role');
    assert(await prisma.auditLog.findFirst({ where: { entityId: managedUser.id, action: 'UPDATE_USER' } }), 'Role reassignment must create an audit record');

    const managedUserDeactivation = await expectStatus(
      await api('PATCH', `/api/users/${managedUser.id}/toggle-status`, adminToken),
      200,
      'Deactivate user'
    );
    assert(managedUserDeactivation.user.isActive === false && !('passwordHash' in managedUserDeactivation.user), 'Deactivation must return safe user data');
    assert((await api('POST', '/api/auth/login', undefined, { username: managedUser.username, password: TEST_PASSWORD })).status === 401, 'Inactive accounts must not authenticate');
    const managedUserReactivation = await expectStatus(
      await api('PATCH', `/api/users/${managedUser.id}/toggle-status`, adminToken),
      200,
      'Reactivate user'
    );
    assert(managedUserReactivation.user.isActive === true, 'Administrator must be able to reactivate a user');

    const disposableRole = await expectStatus(
      await api('POST', '/api/roles', adminToken, { roleName: `TEST_DELETE_${suffix}`, hierarchyLevel: 1, wing: 'CIVIL' }),
      201,
      'Create disposable role'
    );
    fixtures.roleIds.push(disposableRole.role.id);
    await expectStatus(await api('DELETE', `/api/roles/${disposableRole.role.id}`, adminToken), 200, 'Delete unused role');
    fixtures.roleIds = fixtures.roleIds.filter((roleId) => roleId !== disposableRole.role.id);
    assert(await prisma.auditLog.findFirst({ where: { entityId: disposableRole.role.id, action: 'DELETE_ROLE' } }), 'Role deletion must create an audit record');
    pass('Role CRUD, grant boundaries, user assignment/change, validation, immediate effect, deactivation, audit, and hash privacy');

    console.log('\n0a. Signed-in users can change and restore their own password');
    const changedPassword = `${TEST_PASSWORD}-Changed`;
    await expectStatus(
      await api('POST', '/api/auth/change-password', creatorToken, {
        currentPassword: TEST_PASSWORD,
        newPassword: changedPassword,
      }),
      200,
      'Change own password'
    );
    const changedPasswordToken = await login(creator.username, changedPassword);
    await expectStatus(
      await api('POST', '/api/auth/change-password', changedPasswordToken, {
        currentPassword: changedPassword,
        newPassword: TEST_PASSWORD,
      }),
      200,
      'Restore test account password'
    );
    pass('Password change verifies the current password and stores the new credential');

    const siteEngineerProjects = await expectStatus(
      await api('GET', '/api/projects', engineerToken),
      200,
      'Site Engineer project listing'
    );
    const siteEngineerProjectIds = siteEngineerProjects.projects.map((candidate: any) => candidate.id);
    assert(siteEngineerProjectIds.includes(projectId), 'Site Engineer must see a project to which they are actively assigned');
    assert(!siteEngineerProjectIds.includes(additionalProject.id), 'Site Engineer must not see a project to which they are not assigned');
    pass('Site Engineer project list accepts civil/report access and remains assignment-scoped');

    console.log('\n0. Multi-site assignment updates all selected sites in one request');
    const multiSiteAssignment = await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, {
        projectIds: [projectId, additionalProject.id],
        assignmentRole: 'SITE_ENGINEER',
      }),
      201,
      'Assign user to multiple sites'
    );
    assert(multiSiteAssignment.assignments.length === 2, 'Both selected site assignments must be returned');
    assert(
      await prisma.projectAssignment.count({ where: { userId: creator.id, projectId: { in: [projectId, additionalProject.id] }, isActive: true } }) === 2,
      'Both selected site assignments must be active'
    );
    await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, {
        projectIds: [projectId],
        assignmentRole: 'SITE_ENGINEER',
      }),
      201,
      'Update selected site assignments'
    );
    assert(
      await prisma.projectAssignment.count({ where: { userId: creator.id, projectId: additionalProject.id, isActive: true } }) === 0,
      'Unselected site assignments must be deactivated'
    );
    const perProjectDuties = await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, {
        assignments: [
          { projectId, assignmentRole: 'PROJECT_MANAGER' },
          { projectId: additionalProject.id, assignmentRole: 'SITE_ENGINEER' },
        ],
      }),
      201,
      'Save different site duties in one access update'
    );
    assert(perProjectDuties.assignments.length === 2, 'Both site duties must be returned');
    const storedSiteDuties = await prisma.projectAssignment.findMany({
      where: { userId: creator.id, isActive: true },
      select: { projectId: true, assignmentRole: true },
    });
    assert(storedSiteDuties.find((assignment) => assignment.projectId === projectId)?.assignmentRole === 'PROJECT_MANAGER', 'The first site must keep its selected project manager duty');
    assert(storedSiteDuties.find((assignment) => assignment.projectId === additionalProject.id)?.assignmentRole === 'SITE_ENGINEER', 'The second site must keep its separate site engineer duty');
    await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, {
        assignments: [
          { projectId, assignmentRole: '' },
          { projectId: additionalProject.id, assignmentRole: 'SITE_ENGINEER' },
        ],
      }),
      201,
      'Use account role by default and keep one explicit site override'
    );
    assert(await prisma.projectAssignment.findUnique({ where: { userId_projectId: { userId: creator.id, projectId } } }).then((assignment) => assignment?.assignmentRole === INHERIT_USER_ROLE), 'Blank site role must be stored as inherited from the account role');
    const resolvedEmployees = await expectStatus(await api('GET', `/api/projects/${projectId}/employees`, adminToken), 200, 'Read project employee classifications');
    assert(resolvedEmployees.employees.some((employee: any) => employee.id === creator.id && employee.assignmentRole === creatorRoleName), 'Daily reporting employee list must expose the inherited account role');
    await expectStatus(await api('PATCH', `/api/users/${creator.id}`, adminToken, { roleId: noAccessRole.id }), 200, 'Change role of user with inherited project membership');
    const reclassifiedEmployees = await expectStatus(await api('GET', `/api/projects/${projectId}/employees`, adminToken), 200, 'Read employees after account role change');
    assert(reclassifiedEmployees.employees.some((employee: any) => employee.id === creator.id && employee.assignmentRole === noAccessRole.roleName), 'Inherited project classification must follow account role changes');
    assert(await prisma.projectAssignment.findUnique({ where: { userId_projectId: { userId: creator.id, projectId: additionalProject.id } } }).then((assignment) => assignment?.assignmentRole === 'SITE_ENGINEER'), 'Explicit site role overrides must be preserved when account role changes');
    await expectStatus(await api('PATCH', `/api/users/${creator.id}`, adminToken, { roleId: creatorRole.id }), 200, 'Restore account role after inheritance check');
    await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, { assignments: [] }),
      201,
      'Remove all selected project duties'
    );
    assert(await prisma.projectAssignment.count({ where: { userId: creator.id, isActive: true } }) === 0, 'Saving no project duties must deactivate all active project assignments');
    await expectStatus(
      await api('POST', `/api/users/${creator.id}/assign-project`, adminToken, {
        projectIds: [projectId, additionalProject.id],
        assignmentRole: 'SITE_ENGINEER',
      }),
      201,
      'Restore multi-site assignment for remaining workflow checks'
    );
    pass('Project assignments support independent per-site duties, replacement, and clearing');

    const now = new Date();
    const periodYear = now.getUTCFullYear();
    const periodMonth = now.getUTCMonth() + 1;
    const reportDate = new Date(Date.UTC(periodYear, periodMonth - 1, 1)).toISOString().slice(0, 10);
    const nextMonth = new Date(Date.UTC(periodYear, periodMonth, 1));
    const nextReportDate = nextMonth.toISOString().slice(0, 10);

    const reportBody = (date: string) => ({
      projectId,
      reportDate: date,
      weekday: 'MON',
      weekNumber: 1,
      weather: 'Clear',
      workingHours: 8,
      manpowerLogs: [{ tradeName: 'Workflow Crew', headcount: 1, normalHours: 8, otHours: 0 }],
      employeeLogs: [{
        userId: creator.id,
        attendanceStatus: 'PRESENT',
        tradeName: 'SITE_ENGINEER',
        normalHours: 8,
        otHours: 1,
        workDescription: 'Supervised piling operations',
      }],
      equipmentLogs: [],
      productionLogs: [
        { activityName: 'Piling Dia 600mm', soilCondition: 'WF_TEST', quantityExecuted: 5, unit: 'm' },
      ],
      materialLogs: [],
    });
    const incentiveBody = (overrides: Record<string, unknown> = {}) => ({
      employeeId: creator.id,
      projectId,
      periodMonth,
      periodYear,
      items: [{ rateId: creatorRate.id, quantity: 10 }],
      ...overrides,
    });

    console.log('\n1. Custom roles expose exactly their intended permissions');
    const routedRequest = await RequestService.createRequest({
      projectId,
      departmentId: department.id,
      category: 'MATERIAL',
      estimatedAmount: 250,
      justification: 'Integration test requisition for route validation',
      items: [{ description: 'Test materials', quantity: 1, unit: 'LS', estimatedUnitCost: 250 }],
    }, requestSubmitter.id);
    fixtures.entityIds.push(routedRequest.id);
    assert(/^REQ-\d{4}-[A-F0-9]{32}$/.test(routedRequest.referenceNo), 'Request reference must use a generated unique identifier');
    const routedInstance = await prisma.approvalInstance.findFirst({ where: { requestId: routedRequest.id } });
    assert(routedInstance?.routeId === requestRoute.id && routedInstance.currentStep === 1, 'Request must attach to the scope-matched route at its first step');
    let selfApprovalRejected = false;
    try {
      await RequestService.processApprovalAction(routedRequest.id, 'APPROVE', requestSubmitter.id, 'Self approval');
    } catch (error: any) {
      selfApprovalRejected = /cannot approve your own/i.test(error.message);
    }
    assert(selfApprovalRejected, 'Request authors must not approve their own request');
    const reviewedRequest = await RequestService.processApprovalAction(routedRequest.id, 'REVIEW', requestSubmitter.id, 'Reviewed by the configured first role');
    assert(reviewedRequest.currentStatus === 'UNDER_REVIEW', 'Intermediate route action must keep the request under review');
    const approvedRequest = await RequestService.processApprovalAction(routedRequest.id, 'APPROVE', requestApprover.id, 'Approved by the configured final role');
    assert(approvedRequest.currentStatus === 'APPROVED', 'Configured final route step must approve the request');
    const completedInstance = await prisma.approvalInstance.findFirst({ where: { requestId: routedRequest.id } });
    assert(completedInstance?.status === 'APPROVED', 'Approval instance must close with the request');
    pass('Requisition reference, scoped route selection, self-approval block and ordered route progression');
    await prisma.projectBudget.create({
      data: { projectId, category: 'EQUIPMENT', approvedAmount: 5000, revisedAmount: 4500, status: 'REVISED' },
    });
    await prisma.actualExpense.create({
      data: {
        projectId,
        category: 'EQUIPMENT',
        amount: 2000,
        referenceNo: `WF-EXP-${suffix}`,
        description: 'Budget analytics integration test',
        expenseDate: new Date(),
      },
    });
    const budgetAnalytics = await BudgetService.getBudgetAnalytics(projectId);
    const equipmentBudget = budgetAnalytics.categories.find((category) => category.category === 'EQUIPMENT');
    assert(budgetAnalytics.totalApprovedBudget === 4500 && budgetAnalytics.totalActualCost === 2000, 'Budget analytics must use revised budgets and persisted expenses');
    assert(equipmentBudget?.variance === 2500 && equipmentBudget.utilizationPct === 44.4, 'Budget category variance and utilization must derive from records');
    assert(budgetAnalytics.earnedValue === null && budgetAnalytics.costPerformanceIndex === null && budgetAnalytics.schedulePerformanceIndex === null && budgetAnalytics.costPerMeterDrilled === null, 'Unsupported baseline metrics must remain unavailable, not estimated');
    pass('Budget analytics uses revised and actual records and leaves unsupported baseline metrics unavailable');
    const permissionsOf = async (token: string) => {
      const body = await expectStatus(
        await api('GET', '/api/auth/me/permissions', token),
        200,
        'Permission read'
      );
      return body.permissions as string[];
    };
    const hasExactly = (keys: string[], expected: string[]) =>
      keys.length === expected.length && expected.every((key) => keys.includes(key));
    const [creatorKeys, incentiveKeys, noAccessKeys] = await Promise.all([
      permissionsOf(creatorToken),
      permissionsOf(incentiveToken),
      permissionsOf(noAccessToken),
    ]);
    assert(
      hasExactly(creatorKeys, [
        'module.daily_report.view',
        'module.daily_report.create',
        'module.daily_report.submit',
      ]),
      `Report Creator grants are wrong: ${creatorKeys.join(', ')}`
    );
    assert(
      hasExactly(incentiveKeys, [
        'module.incentives.view',
        'module.incentives.create',
        'module.incentives.approve',
      ]),
      `Incentive Manager grants are wrong: ${incentiveKeys.join(', ')}`
    );
    assert(hasExactly(noAccessKeys, []), `No-grant role received permissions: ${noAccessKeys.join(', ')}`);
    pass('Custom roles hold exactly their intended grants');

    console.log('\n2. Report Creator: submit only, never approve or enter incentives');
    const createdReport = await expectStatus(
      await api('POST', '/api/reports/daily', creatorToken, reportBody(reportDate)),
      201,
      'Report submission'
    );
    assert(createdReport.report.approvalStatus === 'SUBMITTED', 'New report must be SUBMITTED');
    assert(
      createdReport.report.employeeLogs?.length === 1 &&
      createdReport.report.employeeLogs[0].employeeId === creator.id &&
      createdReport.report.employeeLogs[0].otHours === 1,
      'Daily report must persist individual employee attendance and work details'
    );
    const reportId: string = createdReport.report.id;
    fixtures.entityIds.push(reportId);
    const managedReportQuery = new URLSearchParams({
      projectId,
      departmentId: creator.departmentId,
      status: 'SUBMITTED',
      fromDate: reportDate,
      toDate: reportDate,
      search: creator.fullName,
      page: '1',
      pageSize: '25',
    });
    const managedReportList = await expectStatus(
      await api('GET', `/api/reports/daily/recent?${managedReportQuery}`, creatorToken),
      200,
      'Filtered managed report list'
    );
    assert(
      managedReportList.total === 1 &&
        managedReportList.reports[0]?.id === reportId &&
        managedReportList.departments.some((department: any) => department.id === creator.departmentId) &&
        managedReportList.page === 1 &&
        managedReportList.pageSize === 25,
      'Managed report list must apply project, author department, status, date, search and pagination filters'
    );
    const noMatchingManagedReports = await expectStatus(
      await api(
        'GET',
        `/api/reports/daily/recent?${new URLSearchParams({
          projectId,
          status: 'APPROVED',
          fromDate: reportDate,
          toDate: reportDate,
        })}`,
        creatorToken
      ),
      200,
      'Managed report list with no matching status'
    );
    assert(noMatchingManagedReports.total === 0 && noMatchingManagedReports.reports.length === 0, 'Managed report list must return an empty page when filters have no matches');
    pass('Managed report list applies permission-scoped filters and returns accessible departments and page metadata');
    const prematureEngineerIncentive = await api('POST', '/api/incentives', overlapToken, {
      employeeId: foreman.id,
      projectId,
      periodMonth,
      periodYear,
      items: [{ rateId: foremanRate.id, quantity: 1 }],
    });
    assert(
      prematureEngineerIncentive.status === 400 && /approved.*report|report.*approved/i.test(String(prematureEngineerIncentive.body?.error)),
      `Site Engineer incentive creation must remain blocked until a project report is approved: ${describe(prematureEngineerIncentive)}`
    );
    pass('Site Engineer incentive grant does not bypass the approved-report gate');
    const firstReportLog = await prisma.dailyProductionLog.findFirst({ where: { dailyReportId: reportId }, select: { id: true } });
    const adminActor = await prisma.user.findUnique({ where: { username: 'admin' }, select: { id: true } });
    assert(firstReportLog && adminActor, 'Report and administrator fixtures are required for role-reference test');
    const roleReferenceEntry = await prisma.reportIncentiveEntry.create({
      data: {
        reportId,
        productionLogId: firstReportLog.id,
        userId: managedUser.id,
        roleId: managedRole.role.id,
        assignmentRole: 'SITE_ENGINEER',
        incentiveRateId: foremanRate.id,
        splitShare: 1,
        calculatedAmount: 0,
        isAmendment: false,
        addedById: adminActor.id,
      },
    });
    const referencedRoleDelete = await api('DELETE', `/api/roles/${managedRole.role.id}`, adminToken);
    assert(referencedRoleDelete.status === 400 && /report incentive entr/i.test(String(referencedRoleDelete.body?.error)), 'A role used by historical report incentive entries must not be deleted');
    const roleListWithReference = await expectStatus(await api('GET', '/api/roles', adminToken), 200, 'Read role history references');
    assert(roleListWithReference.roles.find((role: any) => role.id === managedRole.role.id)?._count?.incentiveEntries === 1, 'Role list must expose report incentive references for deletion warnings');
    await prisma.reportIncentiveEntry.delete({ where: { id: roleReferenceEntry.id } });
    const reportImage = await uploadRaw(`/api/reports/daily/${reportId}/attachments`, creatorToken, 'site-photo.png', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    assert(reportImage.status === 201 && reportImage.body.attachment.mimeType === 'image/png' && reportImage.body.attachment.byteSize === 8, `PNG report attachment upload failed: ${describe(reportImage)}`);
    mediaStoragePaths.push(reportImage.body.attachment.storagePath);
    const reportVideo = await uploadRaw(`/api/reports/daily/${reportId}/attachments`, creatorToken, 'site-video.mp4', 'video/mp4', Buffer.from('00000018667479706d703432'));
    assert(reportVideo.status === 201 && reportVideo.body.attachment.mimeType === 'video/mp4', `MP4 report attachment upload failed: ${describe(reportVideo)}`);
    mediaStoragePaths.push(reportVideo.body.attachment.storagePath);
    const profileImage = await uploadRaw(`/api/users/${creator.id}/profile-image`, adminToken, 'employee-photo.png', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    assert(profileImage.status === 201 && /^\/media\/profiles\/[a-f0-9-]+\.png$/i.test(profileImage.body.user.profileImageUrl), `Employee profile photo upload failed: ${describe(profileImage)}`);
    mediaStoragePaths.push(profileImage.body.user.profileImageUrl.slice('/media/'.length));
    pass('Daily reports accept image and video files; employee profile photos save and return renderable media URLs');
    pass('Report Creator creates and submits a report');

    for (const action of ['APPROVE', 'REJECT']) {
      const response = await api('PATCH', `/api/reports/${reportId}/status`, creatorToken, {
        action,
        remarks: 'Self-action must be denied',
      });
      assert(
        response.status === 400 && /own report/i.test(String(response.body?.error)),
        `Report Creator must not ${action} its own report: ${describe(response)}`
      );
    }
    pass('Report Creator cannot approve or reject its own report');

    const creatorIncentive = await api('POST', '/api/incentives', creatorToken, incentiveBody());
    assert(
      creatorIncentive.status === 403 && creatorIncentive.body?.permission === 'module.incentives.create',
      `Report Creator must be denied incentive entry: ${describe(creatorIncentive)}`
    );
    pass('Report Creator cannot create incentives (403)');

    console.log('\n3. Incentive Manager: no report rights, no incentives before approval');
    const managerReport = await api('POST', '/api/reports/daily', incentiveToken, reportBody(reportDate));
    assert(
      managerReport.status === 403 && managerReport.body?.permission === 'module.daily_report.create',
      `Incentive Manager must be denied report entry: ${describe(managerReport)}`
    );
    for (const action of ['APPROVE', 'REJECT']) {
      const response = await api('PATCH', `/api/reports/${reportId}/status`, incentiveToken, { action });
      assert(
        response.status === 403 && response.body?.permission === 'module.daily_report.view',
        `Incentive Manager must not ${action} reports: ${describe(response)}`
      );
    }
    pass('Incentive Manager cannot create, submit, approve or reject reports (403)');

    const preApproval = await api('POST', '/api/incentives', incentiveToken, incentiveBody());
    assert(
      preApproval.status === 400 && /daily report.*approved|approved.*daily report/i.test(String(preApproval.body?.error)),
      `Incentives must stay blocked until a report is approved: ${describe(preApproval)}`
    );
    assert(
      (await prisma.employeeIncentive.count({ where: { projectId, employeeId: creator.id } })) === 0,
      'A blocked incentive attempt must not persist a statement'
    );
    pass('Incentive entry is refused before the project has an approved report');

    console.log('\n4. Unprivileged and anonymous callers');
    const denied: Array<[string, string, unknown, string]> = [
      ['POST', '/api/reports/daily', reportBody(reportDate), 'module.daily_report.create'],
      ['PATCH', `/api/reports/${reportId}/status`, { action: 'APPROVE' }, 'module.daily_report.view'],
      ['POST', '/api/incentives', incentiveBody(), 'module.incentives.create'],
    ];
    for (const [method, path, body, permission] of denied) {
      const response = await api(method, path, noAccessToken, body);
      assert(
        response.status === 403 && response.body?.permission === permission,
        `No-grant user must be denied ${method} ${path}: ${describe(response)}`
      );
    }
    pass('No-grant user is denied report and incentive actions (403)');

    const anonymous = await Promise.all([
      api('POST', '/api/reports/daily', undefined, reportBody(reportDate)),
      api('PATCH', `/api/reports/${reportId}/status`, undefined, { action: 'APPROVE' }),
      api('POST', '/api/incentives', undefined, incentiveBody()),
    ]);
    assert(
      anonymous.every((response) => response.status === 401),
      `Anonymous workflow calls must return 401: ${anonymous.map(describe).join(', ')}`
    );
    pass('Anonymous workflow calls return 401');

    console.log('\n5. Approval moves the report and opens the incentive flow');
    const approval = await expectStatus(
      await api('PATCH', `/api/reports/${reportId}/status`, managerToken, {
        action: 'APPROVE',
        remarks: 'Approved by workflow test',
      }),
      200,
      'Report approval'
    );
    assert(
      approval.report.approvalStatus === 'APPROVED' && !!approval.report.approvedAt,
      `Approval must set APPROVED with an approval date: ${JSON.stringify(approval.report)}`
    );
    assert(
      (await prisma.approvalInstance.findFirst({
        where: { dailyReportId: reportId },
        select: { status: true },
        orderBy: { createdAt: 'desc' },
      }))?.status === 'APPROVED',
      'Report approval instance must be closed as APPROVED'
    );
    pass('Approval changes SUBMITTED -> APPROVED and closes the instance');
    let skippedIncentiveNotification = await prisma.notification.findFirst({
      where: {
        userId: creator.id,
        type: 'INCENTIVE_SKIPPED',
        linkEntityType: 'DailyReport',
        linkEntityId: reportId,
      },
    });
    for (let attempt = 0; attempt < 50 && !skippedIncentiveNotification; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      skippedIncentiveNotification = await prisma.notification.findFirst({
        where: {
          userId: creator.id,
          type: 'INCENTIVE_SKIPPED',
          linkEntityType: 'DailyReport',
          linkEntityId: reportId,
        },
      });
    }
    assert(
      (await prisma.employeeIncentive.count({ where: { sourceReportId: reportId } })) === 0 &&
        skippedIncentiveNotification,
      'An approved report without tagged employees must not create statements and must notify its author'
    );
    pass('Missing report incentive tags create no statement and notify the author');
    const duplicateReportApproval = await api(
      'PATCH',
      `/api/reports/${reportId}/status`,
      managerToken,
      { action: 'APPROVE' }
    );
    assert(
      duplicateReportApproval.status === 400 &&
        /cannot be acted on while it is APPROVED/i.test(String(duplicateReportApproval.body?.error)),
      `A completed report approval must not be applied twice: ${describe(duplicateReportApproval)}`
    );
    pass('A completed report approval cannot be repeated');

    const statement = await expectStatus(
      await api('POST', '/api/incentives', overlapToken, incentiveBody()),
      201,
      'Incentive creation after approval'
    );
    assert(
      statement.statement.status === 'SUBMITTED' &&
        statement.statement.directAmount === 100 &&
        statement.statement.approvalInstances?.[0]?.currentStep === 1,
      `Incentive must start at step 1 with the configured rate: ${JSON.stringify(statement.statement)}`
    );
    const statementId: string = statement.statement.id;
    fixtures.entityIds.push(statementId);
    pass('Approved report unlocks incentive entry (SUBMITTED at step 1)');

    const register = await expectStatus(
      await api('GET', '/api/incentives', incentiveToken),
      200,
      'Incentive register read'
    );
    const managedStatement = register.statements.find((entry: any) => entry.id === statementId);
    assert(
      managedStatement?.employee.department.id === department.id &&
        typeof managedStatement.employee.department.name === 'string' &&
        managedStatement.employee.department.name.length > 0 &&
        Number.isFinite(Date.parse(managedStatement.createdAt)),
      'Managed incentive statements must include employee department and creation date for filtering'
    );
    pass('Incentive Manager can manage and filter statements by department and creation date');

    const supervised = await expectStatus(
      await api('PATCH', `/api/incentives/${statementId}/approval`, managerToken, {
        action: 'APPROVE',
        performanceBreakdown: { productivity: 80, schedule: 80, quality: 80, hse: 80, equipmentCare: 80, attendance: 80 },
      }),
      200,
      'Incentive approval'
    );
    assert(
      supervised.statement.status === 'UNDER_REVIEW' &&
        supervised.statement.appraisalAmount === 80 &&
        supervised.statement.totalPayable === 180,
      `Supervisor approval must record the appraisal and advance the statement: ${JSON.stringify(supervised.statement)}`
    );
    const finalApproval = await expectStatus(
      await api('PATCH', `/api/incentives/${statementId}/approval`, incentiveToken, {
        action: 'APPROVE',
      }),
      200,
      'Final incentive approval'
    );
    assert(
      finalApproval.statement.status === 'APPROVED',
      `Incentive Manager must finalize the statement: ${JSON.stringify(finalApproval.statement)}`
    );
    const registerAfterApproval = await expectStatus(await api('GET', '/api/incentives', incentiveToken), 200, 'Read approved payable');
    const payable = registerAfterApproval.statements.find((entry: any) => entry.id === statementId);
    assert(payable?.status === 'APPROVED' && payable.totalPayable === 180, 'Approved register must expose ETB 180 as total payable');
    const duplicateIncentiveApproval = await api(
      'PATCH',
      `/api/incentives/${statementId}/approval`,
      incentiveToken,
      { action: 'APPROVE' }
    );
    assert(
      duplicateIncentiveApproval.status === 400 &&
        /not awaiting approval/i.test(String(duplicateIncentiveApproval.body?.error)),
      `A completed incentive approval must not be applied twice: ${describe(duplicateIncentiveApproval)}`
    );
    pass('Supervisor appraisal advances the statement; Incentive Manager finalizes it');
    pass('A completed incentive approval cannot be repeated');

    // A role cannot approve its own entry, so the Incentive Manager's approval
    // step is only reachable when someone else submits the statement.
    const engineerStatement = await expectStatus(
      await api('POST', '/api/incentives', overlapToken, {
        employeeId: foreman.id,
        projectId,
        periodMonth,
        periodYear,
        items: [{ rateId: foremanRate.id, quantity: 5 }],
      }),
      201,
      'Site Engineer incentive submission'
    );
    const secondStatementId: string = engineerStatement.statement.id;
    fixtures.entityIds.push(secondStatementId);
    const stepOne = await expectStatus(
      await api('PATCH', `/api/incentives/${secondStatementId}/approval`, managerToken, {
        action: 'APPROVE',
        performanceBreakdown: { productivity: 75, schedule: 75, quality: 75, hse: 75, equipmentCare: 75, attendance: 75 },
      }),
      200,
      'First incentive step'
    );
    assert(stepOne.statement.status === 'UNDER_REVIEW', 'First step must advance, not finalise');
    const stepTwo = await expectStatus(
      await api('PATCH', `/api/incentives/${secondStatementId}/approval`, incentiveToken, { action: 'APPROVE' }),
      200,
      'Incentive Manager step'
    );
    assert(stepTwo.statement.status === 'APPROVED', 'Final step must approve the statement');
    pass('Incentive Manager approves at its assigned route step');

    console.log('\n6. Rejection returns the report and creates no incentive');
    const rejectedReport = await expectStatus(
      await api('POST', '/api/reports/daily', creatorToken, reportBody(nextReportDate)),
      201,
      'Second report submission'
    );
    const rejectedReportId: string = rejectedReport.report.id;
    fixtures.entityIds.push(rejectedReportId);

    const rejectionWithoutReason = await api(
      'PATCH',
      `/api/reports/${rejectedReportId}/status`,
      managerToken,
      { action: 'REJECT' }
    );
    assert(
      rejectionWithoutReason.status === 400 &&
        /reason is required/i.test(String(rejectionWithoutReason.body?.error)),
      `The API must require a rejection reason: ${describe(rejectionWithoutReason)}`
    );
    assert(
      (await prisma.dailyReport.findUnique({
        where: { id: rejectedReportId },
        select: { approvalStatus: true },
      }))?.approvalStatus === 'SUBMITTED',
      'A rejection without a reason must leave the report pending'
    );
    pass('API requires a report rejection reason and preserves pending status when it is missing');

    const rejection = await expectStatus(
      await api('PATCH', `/api/reports/${rejectedReportId}/status`, managerToken, {
        action: 'REJECT',
        remarks: 'Workflow test rejection',
      }),
      200,
      'Report rejection'
    );
    assert(
      rejection.report.approvalStatus === 'REJECTED' && rejection.report.approvedAt === null,
      `Rejection must set REJECTED without an approval date: ${JSON.stringify(rejection.report)}`
    );
    assert(
      (await prisma.approvalInstance.findFirst({
        where: { dailyReportId: rejectedReportId },
        select: { status: true },
        orderBy: { createdAt: 'desc' },
      }))?.status === 'REJECTED',
      'Report rejection instance must be closed as REJECTED'
    );
    pass('Rejection returns SUBMITTED -> REJECTED and closes the instance');

    assert(
      (await prisma.employeeIncentive.count({
        where: {
          projectId,
          periodMonth: nextMonth.getUTCMonth() + 1,
          periodYear: nextMonth.getUTCFullYear(),
        },
      })) === 0,
      'Rejection must not create an incentive statement'
    );
    pass('Rejection creates no incentive statement');

    // Pin the gate's scope: once the project has one approved report, a period
    // without its own approved report is accepted. Prevents a period rule
    // from being reintroduced silently.
    const unrelatedPeriod = new Date(Date.UTC(periodYear, periodMonth + 2, 1));
    const otherPeriodStatement = await expectStatus(
      await api('POST', '/api/incentives', incentiveToken,
        incentiveBody({
          periodMonth: unrelatedPeriod.getUTCMonth() + 1,
          periodYear: unrelatedPeriod.getUTCFullYear(),
          items: [{ rateId: creatorRate.id, quantity: 1 }],
        })
      ),
      201,
      'Incentive entry for another period'
    );
    fixtures.entityIds.push(otherPeriodStatement.statement.id);
    pass('Approved-report gate is project-level, not same-period');

    console.log('\n7. Overlapping Site Engineer grants keep report and incentive flows separate');
    const overlapReportRoute = await DailyReportWorkflowService.configureRoute(
      projectId,
      [overlapRole.id, generalManager.role.id],
      projectManager.id
    );
    fixtures.entityIds.push(overlapReportRoute.id);
    const activeIncentiveRoute = await prisma.approvalRoute.findFirst({
      where: { projectId, category: 'INCENTIVE', active: true },
      include: { steps: { orderBy: { stepNo: 'asc' }, include: { approverRole: { select: { roleName: true } } } } },
    });
    assert(
      activeIncentiveRoute?.steps.map((step) => step.approverRole.roleName).join('>') === `${projectManager.role.roleName}>${incentiveRole.roleName}`,
      'The incentive route must remain independent of the daily-report route'
    );

    let overlapDate = new Date(Date.UTC(periodYear, periodMonth + 3, 1));
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const month = overlapDate.getUTCMonth() + 1;
      const year = overlapDate.getUTCFullYear();
      const [reportExists, incentiveExists] = await Promise.all([
        prisma.dailyReport.findFirst({ where: { projectId, reportDate: overlapDate }, select: { id: true } }),
        prisma.employeeIncentive.findFirst({ where: { projectId, employeeId: foreman.id, periodMonth: month, periodYear: year, status: { not: 'REJECTED' } }, select: { id: true } }),
      ]);
      if (!reportExists && !incentiveExists) break;
      overlapDate = new Date(Date.UTC(year, month, 1));
    }
    const overlapReportDate = overlapDate.toISOString().slice(0, 10);
    const overlapMonth = overlapDate.getUTCMonth() + 1;
    const overlapYear = overlapDate.getUTCFullYear();

    const engineerTaggedReport = await expectStatus(
      await api('POST', '/api/reports/daily', overlapToken, {
        ...reportBody(overlapReportDate),
        productionLogs: [{ activityName: 'Piling Dia 600mm', soilCondition: 'WF_TEST', quantityExecuted: 5, unit: 'm' }],
        incentiveEntries: [{ productionLogIndex: 0, employees: [{ userId: foreman.id }] }],
      }),
      201,
      'Site Engineer report with incentive tagging'
    );
    const engineerReportId: string = engineerTaggedReport.report.id;
    fixtures.entityIds.push(engineerReportId);
    const engineerReportInstance = await prisma.approvalInstance.findFirst({
      where: { dailyReportId: engineerReportId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      include: { route: { include: { steps: { orderBy: { stepNo: 'asc' }, include: { approverRole: { select: { roleName: true } } } } } } },
    });
    assert(
      engineerReportInstance?.route.category === 'DAILY_REPORT' &&
      engineerReportInstance.currentStep === 2 &&
      engineerReportInstance.route.steps[1]?.approverRole.roleName === generalManager.role.roleName,
      'A Site Engineer submission must skip its own approval step and enter the General Manager report queue'
    );
    assert(
      (await prisma.employeeIncentive.count({ where: { sourceReportId: engineerReportId } })) === 0,
      'Incentive statements tagged on a report must wait for final report approval'
    );
    const engineerOwnReportAction = await api('PATCH', `/api/reports/${engineerReportId}/status`, overlapToken, { action: 'APPROVE' });
    assert(
      engineerOwnReportAction.status === 400 && /own report/i.test(String(engineerOwnReportAction.body?.error)),
      'Report approval permission must not let a Site Engineer approve their own report'
    );
    const reportPendingAtGeneralManager = await expectStatus(
      await api('GET', '/api/reports/daily/pending', generalManagerToken),
      200,
      'General Manager report queue'
    );
    assert(reportPendingAtGeneralManager.reports.some((report: any) => report.id === engineerReportId), 'The tagged report must appear in the General Manager report queue');

    await expectStatus(
      await api('PATCH', `/api/reports/${engineerReportId}/status`, generalManagerToken, { action: 'APPROVE', remarks: 'Approve report before incentive workflow' }),
      200,
      'General Manager report approval'
    );
    let generatedStatement = await prisma.employeeIncentive.findFirst({
      where: { sourceReportId: engineerReportId },
      select: {
        id: true,
        status: true,
        sourceReportId: true,
        directAmount: true,
        items: { select: { quantity: true, directAmount: true } },
        approvalInstances: {
          select: {
            currentStep: true,
            route: {
              select: {
                category: true,
                steps: { orderBy: { stepNo: 'asc' }, select: { approverRole: { select: { roleName: true } } } },
              },
            },
          },
        },
      },
    });
    for (let attempt = 0; attempt < 50 && !generatedStatement; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      generatedStatement = await prisma.employeeIncentive.findFirst({
        where: { sourceReportId: engineerReportId },
        select: {
          id: true,
          status: true,
          sourceReportId: true,
          directAmount: true,
          items: { select: { quantity: true, directAmount: true } },
          approvalInstances: {
            select: {
              currentStep: true,
              route: {
                select: {
                  category: true,
                  steps: { orderBy: { stepNo: 'asc' }, select: { approverRole: { select: { roleName: true } } } },
                },
              },
            },
          },
        },
      });
    }
    assert(
      generatedStatement?.status === 'SUBMITTED' &&
      generatedStatement.sourceReportId === engineerReportId &&
      generatedStatement.directAmount === 100 &&
      generatedStatement.items.length === 1 &&
      generatedStatement.items[0].quantity === 5 &&
      generatedStatement.items[0].directAmount === 100 &&
      generatedStatement.approvalInstances[0]?.route.category === 'INCENTIVE' &&
      generatedStatement.approvalInstances[0]?.currentStep === 1 &&
      generatedStatement.approvalInstances[0]?.route.steps[0]?.approverRole.roleName === projectManager.role.roleName,
      'Report approval must start a separate incentive route at its configured Project Manager step'
    );
    const generatedStatementId = generatedStatement.id;
    fixtures.entityIds.push(generatedStatementId);
    const reportQueueAfterApproval = await expectStatus(
      await api('GET', '/api/reports/daily/pending', generalManagerToken),
      200,
      'General Manager report queue after approval'
    );
    assert(!reportQueueAfterApproval.reports.some((report: any) => report.id === engineerReportId), 'Approved report must leave the report queue while its incentive has a separate approval instance');
    const statementApprovalStep = await expectStatus(
      await api('PATCH', `/api/incentives/${generatedStatementId}/approval`, managerToken, { action: 'APPROVE', performanceBreakdown: { productivity: 80, schedule: 80, quality: 80, hse: 80, equipmentCare: 80, attendance: 80 } }),
      200,
      'Project Manager incentive appraisal'
    );
    assert(statementApprovalStep.statement.status === 'UNDER_REVIEW', 'Incentive approval must advance independently of the completed report');
    const finalIncentiveApproval = await expectStatus(
      await api('PATCH', `/api/incentives/${generatedStatementId}/approval`, incentiveToken, { action: 'APPROVE' }),
      200,
      'Incentive Manager final approval'
    );
    assert(finalIncentiveApproval.statement.status === 'APPROVED', 'The incentive route must finish independently of the report route');
    pass('Same-report incentive tags wait for report approval, then follow their own Project Manager → Incentive Manager route');

    const taggedProductionLog = await prisma.dailyProductionLog.findFirst({
      where: { dailyReportId: engineerReportId },
      select: { id: true },
    });
    assert(taggedProductionLog, 'Approved tagged report must retain its production log for amendments');
    const amendmentResult = await expectStatus(
      await api('PUT', `/api/reports/${engineerReportId}/incentive-entries`, adminToken, {
        entries: [{
          productionLogId: taggedProductionLog.id,
          employees: [{ userId: foreman.id }],
        }],
      }),
      200,
      'Amendment entry on approved report'
    );
    assert(
      amendmentResult.amended === true &&
        amendmentResult.statements.length === 1 &&
        amendmentResult.statements[0].sourceReportId === engineerReportId &&
        amendmentResult.statements[0].isAmendment === true &&
        amendmentResult.statements[0].status === 'SUBMITTED' &&
        amendmentResult.statements[0].directAmount === 100,
      `Approved-report amendment must create a linked pending statement: ${JSON.stringify(amendmentResult)}`
    );
    const amendmentStatementId: string = amendmentResult.statements[0].id;
    fixtures.entityIds.push(amendmentStatementId);
    const amendmentEntry = await prisma.reportIncentiveEntry.findFirst({
      where: { reportId: engineerReportId, productionLogId: taggedProductionLog.id, isAmendment: true },
      select: { userId: true, splitShare: true, calculatedAmount: true },
    });
    assert(
      amendmentEntry?.userId === foreman.id &&
        amendmentEntry.splitShare === 1 &&
        amendmentEntry.calculatedAmount === 100,
      'Amendment entry must preserve the tagged employee, share, and calculated amount'
    );
    const amendmentSupervisorApproval = await expectStatus(
      await api('PATCH', `/api/incentives/${amendmentStatementId}/approval`, managerToken, {
        action: 'APPROVE',
        performanceBreakdown: { productivity: 80, schedule: 80, quality: 80, hse: 80, equipmentCare: 80, attendance: 80 },
      }),
      200,
      'Amendment supervisor approval'
    );
    assert(
      amendmentSupervisorApproval.statement.status === 'UNDER_REVIEW' &&
        amendmentSupervisorApproval.statement.totalPayable === 180,
      'Amendment must pass through the appraisal and first approval step'
    );
    const amendmentFinalApproval = await expectStatus(
      await api('PATCH', `/api/incentives/${amendmentStatementId}/approval`, incentiveToken, {
        action: 'APPROVE',
      }),
      200,
      'Amendment final approval'
    );
    assert(amendmentFinalApproval.statement.status === 'APPROVED', 'Approved-report amendment must be independently approved');
    pass('Approved report amendments create linked statements and complete a fresh incentive route');

    let foremanReportDate = new Date(overlapDate);
    foremanReportDate.setUTCDate(foremanReportDate.getUTCDate() + 1);
    for (let attempt = 0; attempt < 365; attempt += 1) {
      const exists = await prisma.dailyReport.findFirst({ where: { projectId, reportDate: foremanReportDate }, select: { id: true } });
      if (!exists) break;
      foremanReportDate.setUTCDate(foremanReportDate.getUTCDate() + 1);
    }
    const foremanReport = await ReportingService.submitDailyReport({
      projectId,
      reportDate: foremanReportDate.toISOString().slice(0, 10),
      weekday: 'MON',
      weekNumber: 1,
      weather: 'Clear',
      workingHours: 8,
      manpowerLogs: [],
      equipmentLogs: [],
      productionLogs: [],
      materialLogs: [],
    }, foreman.id);
    assert(foremanReport, 'Foreman report must be created to test Site Engineer approval access');
    fixtures.entityIds.push(foremanReport.id);
    const siteEngineerQueue = await expectStatus(
      await api('GET', '/api/reports/daily/pending', overlapToken),
      200,
      'Site Engineer report approval queue'
    );
    assert(siteEngineerQueue.reports.some((report: any) => report.id === foremanReport.id), 'Site Engineer must see another user’s report when assigned the active route step');
    await expectStatus(
      await api('PATCH', `/api/reports/${foremanReport.id}/status`, overlapToken, { action: 'APPROVE', remarks: 'Site Engineer review' }),
      200,
      'Site Engineer report approval'
    );
    const gmAfterEngineerStep = await expectStatus(
      await api('GET', '/api/reports/daily/pending', generalManagerToken),
      200,
      'General Manager queue after Site Engineer report approval'
    );
    assert(gmAfterEngineerStep.reports.some((report: any) => report.id === foremanReport.id), 'Report must advance to General Manager after Site Engineer approval');
    await expectStatus(
      await api('PATCH', `/api/reports/${foremanReport.id}/status`, generalManagerToken, { action: 'APPROVE', remarks: 'Final report approval' }),
      200,
      'General Manager final report approval'
    );
    const completedForemanReport = await prisma.dailyReport.findUnique({ where: { id: foremanReport.id }, select: { approvalStatus: true } });
    assert(completedForemanReport?.approvalStatus === 'APPROVED', 'Report route must complete Site Engineer → General Manager approvals');
    pass('Site Engineer can approve another user’s report, but not their own');
  } catch (error) {
    scenarioError = error;
  }

  const cleanupErrors = await cleanup(fixtures, httpServer);

  if (cleanupErrors.length) {
    console.error('\nCleanup failed:');
    for (const error of cleanupErrors) console.error(`  - ${error.message}`);
    process.exitCode = 1;
  }
  if (scenarioError) {
    console.error('\n[FAIL]', scenarioError instanceof Error ? scenarioError.message : scenarioError);
    process.exitCode = 1;
    return;
  }
  if (cleanupErrors.length) return;

  console.log(`\nAll ${checks} RBAC workflow checks passed.`);
}

main().catch((error) => {
  console.error('[FAIL]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
