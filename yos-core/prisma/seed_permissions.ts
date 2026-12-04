import { PrismaClient } from '@prisma/client';
import { getDatabaseUrl } from '../src/database-url';

const prisma = new PrismaClient({ datasourceUrl: getDatabaseUrl() });

async function main() {
  console.log('Seeding YOS-DEL-001-26 permission & workflow data (additive)...');

  // ---- Role lookups ----
  const role = (name: string) =>
    prisma.role.findUnique({ where: { roleName: name }, select: { id: true } });
  const dept = (code: string) =>
    prisma.department.findUnique({ where: { code }, select: { id: true } });

  const [sysAdmin, civilOps, mechOps, projMgr, siteEng, foreman, officeEng, techDir, genMgr, md, finance] =
    await Promise.all([
      role('SYSTEM_ADMIN'),
      role('CIVIL_OPS_MANAGER'),
      role('MECH_OPS_MANAGER'),
      role('PROJECT_MANAGER'),
      role('SITE_ENGINEER'),
      role('FOREMAN'),
      role('OFFICE_ENGINEER'),
      role('TECHNICAL_DIRECTOR'),
      role('GENERAL_MANAGER'),
      role('MANAGING_DIRECTOR'),
      role('FINANCE_OFFICER'),
    ]);
  const [civilDept, mechDept, financeDept] = await Promise.all([
    dept('CIVIL_OPS'),
    dept('MECH_OPS'),
    dept('FINANCE'),
  ]);

  const rid = (r: any) => r?.id;

  // ---- Permission catalogue (§4.3) ----
  const moduleDefinitions = [
    { id: 'design', name: 'Design Engineering', actions: ['view'] },
    { id: 'estimation', name: 'Tender & Estimation', actions: ['view'] },
    { id: 'contracts', name: 'Contract Administration', actions: ['view'] },
    { id: 'office_engineering', name: 'Office Engineering', actions: ['view'] },
    { id: 'executive', name: 'Executive Dashboard', actions: ['view'] },
    { id: 'civil', name: 'Civil Operations', actions: ['view', 'create', 'update', 'delete'] },
    { id: 'planning', name: 'Planning & S-Curves', actions: ['view', 'create', 'update', 'delete', 'approve'] },
    { id: 'daily_report', name: 'Daily Site Diary', actions: ['view', 'create', 'update', 'delete', 'submit', 'review', 'approve', 'export'] },
    { id: 'geotechnical', name: 'Geotechnical & Anchors', actions: ['view', 'create', 'update', 'delete'] },
    { id: 'fleet', name: 'Mechanical Fleet & PM', actions: ['view', 'create', 'update', 'delete'] },
    { id: 'store', name: 'Store & Bin Cards', actions: ['view', 'create', 'update', 'delete'] },
    { id: 'budget', name: 'Budget & Cost Control', actions: ['view', 'create', 'update', 'delete', 'approve'] },
    { id: 'turnover', name: 'Turnover Reporting & Export', actions: ['view', 'export', 'update'] },
    { id: 'approvals', name: 'Requisitions & Approvals', actions: ['view', 'create', 'update', 'delete', 'review', 'approve', 'configure'] },
    { id: 'incentives', name: 'Incentive Calculator', actions: ['view', 'create', 'update', 'delete', 'approve', 'export'] },
    { id: 'audit', name: 'Audit & DB Backups', actions: ['view', 'create', 'export'] },
    { id: 'users', name: 'RBAC User Management', actions: ['view', 'create', 'update', 'delete', 'configure'] },
  ];

  const modulePermissions = moduleDefinitions.flatMap((module) =>
    module.actions.map((action) => ({
      key: `module.${module.id}.${action}`,
      module: module.name,
      description: `${action[0].toUpperCase()}${action.slice(1)} ${module.name}`,
    }))
  );

  const perms = [
    { key: 'report.daily.view', module: 'Daily Site Diary', description: 'View daily reports' },
    { key: 'report.daily.create', module: 'Daily Site Diary', description: 'Create daily reports' },
    { key: 'report.daily.submit', module: 'Daily Site Diary', description: 'Submit daily reports' },
    { key: 'report.daily.review', module: 'Daily Site Diary', description: 'Review daily reports' },
    { key: 'report.daily.approve', module: 'Daily Site Diary', description: 'Approve daily reports' },
    { key: 'report.daily.export', module: 'Daily Site Diary', description: 'Export daily reports' },
    { key: 'report.daily.chart.production.view', module: 'Daily Site Diary', description: 'View daily production charts' },
    { key: 'report.daily.chart.workforce.view', module: 'Daily Site Diary', description: 'View daily workforce charts' },
    { key: 'report.daily.chart.equipment.view', module: 'Daily Site Diary', description: 'View daily equipment charts' },
    { key: 'plan.activity.edit', module: 'Planning & S-Curves', description: 'Edit planning activities' },
    { key: 'plan.baseline.approve', module: 'Planning & S-Curves', description: 'Approve plan baseline' },
    { key: 'budget.project.approve', module: 'Budget & Cost Control', description: 'Approve project budget' },
    { key: 'request.create', module: 'Requisitions & Approvals', description: 'Create requests' },
    { key: 'request.review', module: 'Requisitions & Approvals', description: 'Review requests' },
    { key: 'request.approve', module: 'Requisitions & Approvals', description: 'Approve requests' },
    { key: 'incentive.run.calculate', module: 'Incentive Calculator', description: 'Calculate incentives' },
    { key: 'incentive.run.verify', module: 'Incentive Calculator', description: 'Verify incentives' },
    { key: 'incentive.run.approve', module: 'Incentive Calculator', description: 'Approve incentives' },
    { key: 'project.create', module: 'Civil Operations', description: 'Create project records' },
    { key: 'admin.user.manage', module: 'RBAC User Management', description: 'Manage users' },
    { key: 'admin.route.configure', module: 'Requisitions & Approvals', description: 'Configure approval routes' },
    { key: 'admin.audit.view', module: 'Audit & DB Backups', description: 'View audit log' },
    { key: 'financial.limit.configure', module: 'RBAC User Management', description: 'View and change approval limits' },
    ...modulePermissions,
  ];

  const permMap = new Map<string, string>();
  for (const p of perms) {
    const created = await prisma.permission.upsert({
      where: { key: p.key },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permMap.set(p.key, created.id);
  }
  console.log('Permissions seeded:', perms.length);

  const now = new Date();
  const far = new Date('2030-12-31');

  // ---- RolePermission grants (§4.4 matrix, representative) ----
  const grant = async (
    roleId: string,
    permKey: string,
    scopeType: 'OWN' | 'PROJECT' | 'DEPARTMENT' | 'WING' | 'COMPANY',
    scopeValue: string | null = null
  ) => {
    const permId = permMap.get(permKey)!;
    const existing = await prisma.rolePermission.findFirst({
      where: { roleId, permissionId: permId, scopeType, scopeValue: scopeValue ?? null },
    });
    if (existing) {
      await prisma.rolePermission.update({
        where: { id: existing.id },
        data: { scopeValue: scopeValue ?? null, granted: true, effectiveTo: far },
      });
    } else {
      await prisma.rolePermission.create({
        data: { roleId, permissionId: permId, scopeType, scopeValue, granted: true, effectiveFrom: now, effectiveTo: far },
      });
    }
  };

  const allKeys = perms.filter((permission) => !permission.key.startsWith('module.')).map((p) => p.key);

  // Administrators configure the system but do not approve business requests or incentives.
  for (const k of allKeys.filter((key) => ![
    'request.approve',
    'incentive.run.approve',
  ].includes(key))) await grant(rid(sysAdmin), k, 'COMPANY');

  // Civil Operations Manager
  for (const k of ['report.daily.view', 'report.daily.review', 'report.daily.approve', 'report.daily.export'])
    await grant(rid(civilOps), k, 'WING', 'CIVIL');
  for (const k of ['request.create', 'request.review', 'request.approve'])
    await grant(rid(civilOps), k, 'WING', 'CIVIL');
  await grant(rid(civilOps), 'project.create', 'COMPANY');
  await grant(rid(civilOps), 'incentive.run.calculate', 'COMPANY');
  await grant(rid(civilOps), 'financial.limit.configure', 'COMPANY');
  await grant(rid(civilOps), 'budget.project.approve', 'WING', 'CIVIL');

  // Mechanical Operations Manager
  for (const k of ['report.daily.view', 'report.daily.review', 'request.create', 'request.review', 'request.approve'])
    await grant(rid(mechOps), k, 'WING', 'MECH');
  await grant(rid(mechOps), 'incentive.run.calculate', 'COMPANY');

  // Project Manager (project scope)
  for (const k of ['report.daily.view', 'report.daily.create', 'report.daily.submit', 'request.create', 'request.review', 'request.approve'])
    await grant(rid(projMgr), k, 'PROJECT');

  // Site Engineer may review at the first configured requisition route step,
  // but receives no financial approval permission.
  for (const k of ['report.daily.view', 'report.daily.create', 'report.daily.submit', 'request.create', 'request.review'])
    await grant(rid(siteEng), k, 'PROJECT');

  // Department Officer (Office Engineer)
  for (const k of ['report.daily.view', 'report.daily.review', 'request.create', 'request.review', 'request.approve'])
    await grant(rid(officeEng), k, 'DEPARTMENT', rid(civilDept));

  // Foreman (own scope)
  for (const k of ['report.daily.create', 'report.daily.submit', 'request.create'])
    await grant(rid(foreman), k, 'OWN');

  // Technical Director
  for (const k of ['request.approve', 'plan.baseline.approve', 'budget.project.approve'])
    await grant(rid(techDir), k, 'COMPANY');
  await grant(rid(techDir), 'project.create', 'COMPANY');
  await grant(rid(techDir), 'incentive.run.calculate', 'COMPANY');
  await grant(rid(techDir), 'financial.limit.configure', 'COMPANY');

  // General Manager
  for (const k of allKeys) await grant(rid(genMgr), k, 'COMPANY');

  // Managing Director
  for (const k of allKeys) await grant(rid(md), k, 'COMPANY');
  await grant(rid(finance), 'financial.limit.configure', 'COMPANY');

  // Finance
  for (const k of ['report.daily.export', 'request.review', 'budget.project.approve', 'admin.audit.view'])
    await grant(rid(finance), k, 'COMPANY');

  const moduleGrantProfiles: Array<{ roleId: string; grants: Record<string, string[]> }> = [
    {
      roleId: rid(sysAdmin),
      grants: Object.fromEntries(moduleDefinitions.map(({ id, actions }) => [
        id,
        actions.filter((action) => !['approve'].includes(action) || !['approvals', 'incentives', 'daily_report', 'budget', 'planning'].includes(id)),
      ])),
    },
    {
      roleId: rid(foreman),
      grants: {
        executive: ['view'], civil: ['view'], daily_report: ['view', 'create', 'update', 'submit'],
        geotechnical: ['view'], fleet: ['view'], store: ['view'], approvals: ['view', 'create'],
      },
    },
    {
      roleId: rid(siteEng),
      grants: {
        executive: ['view'], civil: ['view'], planning: ['view'], daily_report: ['view', 'create', 'update', 'submit', 'review'],
        geotechnical: ['view', 'create', 'update'], fleet: ['view'], store: ['view'], budget: ['view'],
        approvals: ['view', 'create'], incentives: ['view', 'create', 'approve'],
      },
    },
    {
      roleId: rid(projMgr),
      grants: {
        executive: ['view'], civil: ['view', 'create', 'update'], planning: ['view', 'create', 'update'],
        daily_report: ['view', 'create', 'update', 'submit', 'review', 'approve', 'export'],
        geotechnical: ['view', 'create', 'update'], fleet: ['view'], store: ['view'], budget: ['view'],
        turnover: ['view', 'export', 'update'], approvals: ['view', 'create', 'review', 'approve'],
        incentives: ['view', 'approve'],
      },
    },
    {
      roleId: rid(officeEng),
      grants: {
        executive: ['view'], civil: ['view'], daily_report: ['view', 'review', 'export'],
        approvals: ['view', 'create', 'review', 'approve'], budget: ['view'], turnover: ['view'],
      },
    },
    {
      roleId: rid(civilOps),
      grants: {
        executive: ['view'], civil: ['view', 'create', 'update', 'delete'],
        planning: ['view', 'create', 'update', 'approve'], daily_report: ['view', 'create', 'update', 'submit', 'review', 'approve', 'export'],
        geotechnical: ['view', 'create', 'update', 'delete'], fleet: ['view'], store: ['view', 'create', 'update'],
        budget: ['view', 'create', 'update', 'approve'], turnover: ['view', 'export', 'update'],
        approvals: ['view', 'create', 'update', 'review', 'approve'], incentives: ['view', 'create', 'approve'],
      },
    },
    {
      roleId: rid(mechOps),
      grants: {
        executive: ['view'], daily_report: ['view'], geotechnical: ['view'],
        fleet: ['view', 'create', 'update', 'delete'], store: ['view', 'create', 'update', 'delete'],
        budget: ['view'], approvals: ['view', 'create', 'review', 'approve'], incentives: ['view'],
      },
    },
    {
      roleId: rid(techDir),
      grants: {
        executive: ['view'], civil: ['view', 'create'], planning: ['view', 'approve'],
        daily_report: ['view', 'review', 'approve', 'export'], geotechnical: ['view'], fleet: ['view'],
        store: ['view'], budget: ['view', 'approve'], turnover: ['view', 'export', 'update'],
        approvals: ['view', 'review', 'approve'], incentives: ['view', 'create', 'approve'],
        audit: ['view'], users: ['view'],
      },
    },
    {
      roleId: rid(genMgr),
      grants: Object.fromEntries(moduleDefinitions.map(({ id, actions }) => [
        id,
        id === 'users' ? ['view'] : actions.filter((action) => action !== 'delete' && action !== 'configure'),
      ])),
    },
    {
      roleId: rid(md),
      grants: Object.fromEntries(moduleDefinitions.map(({ id, actions }) => [
        id,
        id === 'users' ? ['view'] : actions.filter((action) => action !== 'configure'),
      ])),
    },
    {
      roleId: rid(finance),
      grants: {
        executive: ['view'], budget: ['view', 'approve'], turnover: ['view', 'export', 'update'],
        approvals: ['view', 'review'], incentives: ['view', 'update'], audit: ['view'],
      },
    },
  ];

  const reportScopesByRole = new Map<string, { scopeType: 'OWN' | 'PROJECT' | 'DEPARTMENT' | 'WING' | 'COMPANY'; scopeValue: string | null }>([
    [rid(sysAdmin), { scopeType: 'COMPANY', scopeValue: null }],
    [rid(foreman), { scopeType: 'OWN', scopeValue: null }],
    [rid(siteEng), { scopeType: 'PROJECT', scopeValue: null }],
    [rid(projMgr), { scopeType: 'PROJECT', scopeValue: null }],
    [rid(officeEng), { scopeType: 'DEPARTMENT', scopeValue: rid(civilDept) }],
    [rid(civilOps), { scopeType: 'WING', scopeValue: 'CIVIL' }],
    [rid(mechOps), { scopeType: 'WING', scopeValue: 'MECH' }],
    [rid(techDir), { scopeType: 'COMPANY', scopeValue: null }],
    [rid(genMgr), { scopeType: 'COMPANY', scopeValue: null }],
    [rid(md), { scopeType: 'COMPANY', scopeValue: null }],
  ]);
  const incentiveScopesByRole = new Map<string, { scopeType: 'PROJECT' | 'WING' | 'COMPANY'; scopeValue: string | null }>([
    [rid(siteEng), { scopeType: 'PROJECT', scopeValue: null }],
    [rid(projMgr), { scopeType: 'PROJECT', scopeValue: null }],
    [rid(civilOps), { scopeType: 'WING', scopeValue: 'CIVIL' }],
    [rid(mechOps), { scopeType: 'WING', scopeValue: 'MECH' }],
    [rid(techDir), { scopeType: 'COMPANY', scopeValue: null }],
  ]);
  const dailyReportPermissionIds = modulePermissions
    .filter((permission) => permission.key.startsWith('module.daily_report.'))
    .map((permission) => permMap.get(permission.key)!);
  const foremanProjectActionIds = ['module.daily_report.create', 'module.daily_report.submit']
    .map((key) => permMap.get(key)!);
  await prisma.rolePermission.updateMany({
    where: {
      roleId: rid(foreman),
      permissionId: { in: foremanProjectActionIds },
      scopeType: 'OWN',
      granted: true,
    },
    data: { granted: false, effectiveTo: now },
  });

  for (const profile of moduleGrantProfiles) {
    if (!profile.roleId) throw new Error('A built-in role is missing while seeding module permissions');
    for (const [moduleId, actions] of Object.entries(profile.grants)) {
      const reportScope = moduleId === 'daily_report'
        ? reportScopesByRole.get(profile.roleId)
        : undefined;
      const incentiveScope = moduleId === 'incentives'
        ? incentiveScopesByRole.get(profile.roleId)
        : undefined;
      if (reportScope && reportScope.scopeType !== 'COMPANY') {
        await prisma.rolePermission.updateMany({
          where: {
            roleId: profile.roleId,
            permissionId: { in: dailyReportPermissionIds },
            scopeType: 'COMPANY',
            granted: true,
          },
          data: { granted: false, effectiveTo: now },
        });
      }
      const fleetScope = moduleId === 'fleet' && profile.roleId === rid(siteEng)
        ? { scopeType: 'PROJECT' as const, scopeValue: null }
        : undefined;
      for (const action of actions) {
        const actionScope = moduleId === 'daily_report' &&
          profile.roleId === rid(foreman) &&
          ['create', 'submit'].includes(action)
          ? { scopeType: 'PROJECT' as const, scopeValue: null }
          : reportScope || incentiveScope || fleetScope;
        await grant(
          profile.roleId,
          `module.${moduleId}.${action}`,
          actionScope?.scopeType || 'COMPANY',
          actionScope?.scopeValue
        );
      }
    }
  }

  const reportChartKeys = [
    'report.daily.chart.production.view',
    'report.daily.chart.workforce.view',
    'report.daily.chart.equipment.view',
  ];
  const reportChartProfiles = [
    { roleId: rid(foreman), scopeType: 'OWN' as const, scopeValue: null },
    { roleId: rid(siteEng), scopeType: 'PROJECT' as const, scopeValue: null },
    { roleId: rid(projMgr), scopeType: 'PROJECT' as const, scopeValue: null },
    { roleId: rid(civilOps), scopeType: 'WING' as const, scopeValue: 'CIVIL' },
    { roleId: rid(mechOps), scopeType: 'WING' as const, scopeValue: 'MECH' },
    { roleId: rid(officeEng), scopeType: 'DEPARTMENT' as const, scopeValue: rid(civilDept) },
    { roleId: rid(techDir), scopeType: 'COMPANY' as const, scopeValue: null },
  ];
  for (const profile of reportChartProfiles) {
    if (!profile.roleId) continue;
    for (const key of reportChartKeys) {
      await grant(profile.roleId, key, profile.scopeType, profile.scopeValue);
    }
  }

  console.log('RolePermission grants seeded.');

  // ---- Financial limits (§4.6) ----
  const finLimits = [
    { role: 'FOREMAN', category: 'REQUEST', maxAmount: 0 },
    { role: 'SITE_ENGINEER', category: 'REQUEST', maxAmount: 0 },
    { role: 'PROJECT_MANAGER', category: 'REQUEST', maxAmount: 50000 },
    { role: 'OFFICE_ENGINEER', category: 'REQUEST', maxAmount: 25000 },
    { role: 'CIVIL_OPS_MANAGER', category: 'REQUEST', maxAmount: 300000 },
    { role: 'MECH_OPS_MANAGER', category: 'REQUEST', maxAmount: 300000 },
    { role: 'TECHNICAL_DIRECTOR', category: 'REQUEST', maxAmount: 750000 },
    { role: 'FINANCE_OFFICER', category: 'PAYMENT', maxAmount: 500000 },
    { role: 'FINANCE_OFFICER', category: 'REQUEST', maxAmount: 500000 },
    { role: 'GENERAL_MANAGER', category: 'REQUEST', maxAmount: 2000000 },
    { role: 'MANAGING_DIRECTOR', category: 'REQUEST', maxAmount: Number.MAX_SAFE_INTEGER },
  ];
  for (const fl of finLimits) {
    const r = await role(fl.role);
    const existing = await prisma.financialLimit.findFirst({
      where: { roleId: r!.id, category: fl.category },
    });
    if (existing) {
      await prisma.financialLimit.update({
        where: { id: existing.id },
        data: { maxAmount: fl.maxAmount, effectiveTo: far },
      });
    } else {
      await prisma.financialLimit.create({
        data: { roleId: r!.id, category: fl.category, maxAmount: fl.maxAmount, effectiveFrom: now, effectiveTo: far },
      });
    }
  }
  console.log('Financial limits seeded:', finLimits.length);

  // ---- Approval routes + steps (§8.2) ----
  const routeDefs = [
    {
      code: 'REQ-MATERIAL', category: 'MATERIAL', wing: 'CIVIL', deptCode: 'CIVIL_OPS',
      minAmount: 0, maxAmount: 100000, priority: 1,
      steps: [
        { stepNo: 1, role: 'SITE_ENGINEER', mode: 'SEQUENTIAL', slaHours: 8 },
        { stepNo: 2, role: 'PROJECT_MANAGER', mode: 'SEQUENTIAL', slaHours: 8 },
        { stepNo: 3, role: 'CIVIL_OPS_MANAGER', mode: 'SEQUENTIAL', slaHours: 24 },
      ],
    },
    {
      code: 'REQ-EQUIPMENT', category: 'EQUIPMENT', wing: 'CIVIL', deptCode: 'CIVIL_OPS',
      minAmount: 0, maxAmount: 300000, priority: 1,
      steps: [
        { stepNo: 1, role: 'SITE_ENGINEER', mode: 'SEQUENTIAL', slaHours: 8 },
        { stepNo: 2, role: 'PROJECT_MANAGER', mode: 'SEQUENTIAL', slaHours: 8 },
        { stepNo: 3, role: 'CIVIL_OPS_MANAGER', mode: 'SEQUENTIAL', slaHours: 8 },
        { stepNo: 4, role: 'MECH_OPS_MANAGER', mode: 'SEQUENTIAL', slaHours: 24 },
      ],
    },
    {
      code: 'REQ-FUEL', category: 'FUEL', wing: 'CIVIL', deptCode: 'CIVIL_OPS',
      minAmount: 0, maxAmount: 100000, priority: 1,
      steps: [
        { stepNo: 1, role: 'SITE_ENGINEER', mode: 'SEQUENTIAL', slaHours: 4 },
        { stepNo: 2, role: 'PROJECT_MANAGER', mode: 'SEQUENTIAL', slaHours: 4 },
        { stepNo: 3, role: 'CIVIL_OPS_MANAGER', mode: 'SEQUENTIAL', slaHours: 8 },
      ],
    },
  ];

  for (const rd of routeDefs) {
    const d = await dept(rd.deptCode);
    const route = await prisma.approvalRoute.upsert({
      where: { code: rd.code },
      update: { active: true },
      create: {
        code: rd.code,
        category: rd.category,
        departmentId: d!.id,
        wing: rd.wing,
        minAmount: rd.minAmount,
        maxAmount: rd.maxAmount,
        priority: rd.priority,
        active: true,
      },
    });
    for (const s of rd.steps) {
      const r = await role(s.role);
      const existing = await prisma.approvalRouteStep.findFirst({
        where: { routeId: route.id, stepNo: s.stepNo },
      });
      if (existing) {
        await prisma.approvalRouteStep.update({
          where: { id: existing.id },
          data: { mode: s.mode, approverRoleId: r!.id, slaHours: s.slaHours },
        });
      } else {
        await prisma.approvalRouteStep.create({
          data: {
            routeId: route.id,
            stepNo: s.stepNo,
            mode: s.mode,
            approverRoleId: r!.id,
            slaHours: s.slaHours,
            onTimeout: 'ESCALATE',
          },
        });
      }
    }
  }
  console.log('Approval routes seeded:', routeDefs.length);

  // ---- Budget categories (§7, seven ToR categories) ----
  const cats = [
    { code: 'EQUIPMENT', name: 'Equipment', kind: 'COST' },
    { code: 'MOBILIZATION', name: 'Mobilisation', kind: 'COST' },
    { code: 'MANPOWER', name: 'Manpower', kind: 'COST' },
    { code: 'MATERIALS', name: 'Materials', kind: 'COST' },
    { code: 'CONSUMABLES', name: 'Consumables', kind: 'COST' },
    { code: 'SUBCONTRACT', name: 'Subcontract', kind: 'COST' },
    { code: 'OTHER', name: 'Other', kind: 'COST' },
  ];
  for (const c of cats) {
    await prisma.budgetCategory.upsert({
      where: { code: c.code },
      update: {},
      create: c,
    });
  }
  console.log('Budget categories seeded:', cats.length);

  console.log('YOS-DEL-001-26 additive seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
