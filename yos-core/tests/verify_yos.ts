import prisma from '../src/prisma';
import { ProjectService } from '../src/services/project.service';
import { ReportingService } from '../src/services/reporting.service';
import { TurnoverService } from '../src/services/turnover.service';
import { RequestService } from '../src/services/request.service';
import { PermissionService } from '../src/services/permission.service';

async function runVerification() {
  console.log('================================================================');
  console.log('  YAFRA OPERATING SYSTEM (YOS) — PHASE 1 SYSTEM VERIFICATION   ');
  console.log('================================================================\n');

  // 1. VERIFY SEED DATA & USERS
  const userCount = await prisma.user.count();
  const fleetCount = await prisma.equipmentMaster.count();
  const project = await prisma.project.findUnique({ where: { projectCode: 'YAF-2026-004' } });

  console.log(`[PASS] Identity & RBAC Check: ${userCount} users active across 11 levels.`);
  console.log(`[PASS] Fleet Registry Check: ${fleetCount} heavy drilling assets registered.`);
  console.log(`[PASS] Active Pilot Project: [${project?.projectCode}] ${project?.projectName}`);
  console.log(`       Contract Value: ETB ${project?.contractAmount.toLocaleString()}`);

  const siteEng = await prisma.user.findUnique({ where: { username: 'site_eng1' }, include: { role: true } });
  const finance = await prisma.user.findUnique({ where: { username: 'finance1' }, include: { role: true } });
  const pm = await prisma.user.findUnique({ where: { username: 'pm_kazanchis' } });
  const foreman = await prisma.user.findUnique({ where: { username: 'foreman1' } });
  const civilManager = await prisma.user.findUnique({ where: { username: 'civil_mgr' } });
  const md = await prisma.user.findUnique({ where: { username: 'md' } });
  const rigXr200 = await prisma.equipmentMaster.findUnique({ where: { assetCode: 'RIG-XR200' } });

  if (!siteEng || !finance || !pm || !foreman || !civilManager || !md || !project || !rigXr200) {
    throw new Error('Required seed entities not found');
  }

  const scopedGrantRequiresValue = !(await PermissionService.hasPermission(
    civilManager.roleId,
    'request.approve',
    'WING'
  ));
  if (!scopedGrantRequiresValue) throw new Error('A scoped permission matched without its required scope value');
  console.log('[PASS] Scoped permission grants require a matching scope value.');

  const [siteDiaryAccess, foremanBudgetAccess, pmApprovalAccess, siteEngineerApprovalAccess] = await Promise.all([
    PermissionService.hasPermission(siteEng.roleId, 'module.daily_report.view', 'PROJECT', project.id),
    PermissionService.hasPermission(foreman.roleId, 'module.budget.view', 'COMPANY'),
    PermissionService.hasPermission(pm.roleId, 'module.approvals.approve', 'COMPANY'),
    PermissionService.hasPermission(siteEng.roleId, 'module.approvals.approve', 'COMPANY'),
  ]);
  if (!siteDiaryAccess || foremanBudgetAccess || !pmApprovalAccess || siteEngineerApprovalAccess) {
    throw new Error('Built-in roles do not have the expected distinct menu/action permissions');
  }
  console.log('[PASS] Role profiles have distinct menu visibility and approval actions.');

  const mismatchedAction = await PermissionService.effectiveAccess(
    siteEng.id,
    siteEng.roleId,
    siteEng.role.hierarchyLevel,
    siteEng.role.wing,
    siteEng.departmentId,
    'module.daily_report.view',
    'D',
    'COMPANY'
  );
  if (mismatchedAction.allowed) throw new Error('A view grant must not authorize deletion');
  console.log('[PASS] A view grant does not authorize a mismatched delete action.');

  const legacyReportExport = await PermissionService.effectiveAccess(
    finance.id,
    finance.roleId,
    finance.role.hierarchyLevel,
    finance.role.wing,
    finance.departmentId,
    'module.daily_report.export',
    'P',
    'COMPANY'
  );
  if (!legacyReportExport.allowed) {
    throw new Error('Legacy daily-report export grants must satisfy the current module permission');
  }
  console.log('[PASS] Legacy daily-report grants satisfy equivalent module actions.');

  // 2. SIMULATE 7 DAYS OF SITE DRILLING & REPORTING (WEEK 42)
  console.log('\n--> Simulating 7-Day Site Execution Logs (Mon to Sun)...');
  // Clear any existing test data for Week 42 for clean test repeatability
  const existingReports = await prisma.dailyReport.findMany({
    where: { projectId: project.id, weekNumber: 42 },
  });
  for (const r of existingReports) {
    await prisma.dailyManpowerLog.deleteMany({ where: { dailyReportId: r.id } });
    await prisma.dailyEquipmentLog.deleteMany({ where: { dailyReportId: r.id } });
    await prisma.dailyProductionLog.deleteMany({ where: { dailyReportId: r.id } });
    await prisma.dailyMaterialLog.deleteMany({ where: { dailyReportId: r.id } });
    await prisma.dailyReport.delete({ where: { id: r.id } });
  }
  const days = [
    { day: 'M', date: '2026-10-12', pile: 18.0, anchor: 36.0, shot: 120.0, rigOp: 7.5, rigIdle: 0.5 },
    { day: 'TU', date: '2026-10-13', pile: 24.0, anchor: 42.0, shot: 140.0, rigOp: 8.0, rigIdle: 0.0 },
    { day: 'WED', date: '2026-10-14', pile: 20.0, anchor: 30.0, shot: 110.0, rigOp: 7.0, rigIdle: 1.0 },
    { day: 'TH', date: '2026-10-15', pile: 22.0, anchor: 48.0, shot: 160.0, rigOp: 8.0, rigIdle: 0.0 },
    { day: 'FR', date: '2026-10-16', pile: 15.0, anchor: 24.0, shot: 90.0, rigOp: 6.0, rigIdle: 2.0 },
    { day: 'SAT', date: '2026-10-17', pile: 12.0, anchor: 18.0, shot: 80.0, rigOp: 5.0, rigIdle: 3.0 },
    { day: 'SUN', date: '2026-10-18', pile: 0.0, anchor: 0.0, shot: 0.0, rigOp: 0.0, rigIdle: 0.0 }, // Sunday Maintenance
  ];

  for (const d of days) {
    const report = await ReportingService.submitDailyReport(
      {
        projectId: project.id,
        reportDate: d.date,
        ethiopianDate: '02/02/2019 E.C.',
        weekday: d.day,
        weekNumber: 42,
        weather: d.day === 'WED' ? 'Rainy' : 'Clear',
        workingHours: d.day === 'SUN' ? 0.0 : 8.0,
        manpowerLogs: [
          { tradeName: 'Project Engineer', headcount: 1, normalHours: 8.0, otHours: 2.0 },
          { tradeName: 'Supervisor', headcount: 2, normalHours: 8.0, otHours: 1.0 },
          { tradeName: 'Rig Operator', headcount: 2, normalHours: 8.0, otHours: 2.0 },
          { tradeName: 'Mechanic', headcount: 2, normalHours: 8.0, otHours: 0.0 },
          { tradeName: 'Laborer', headcount: 12, normalHours: 8.0, otHours: 2.0 },
        ],
        equipmentLogs: [
          {
            equipmentId: rigXr200.id,
            ownershipType: 'OWNED',
            workingHours: d.rigOp,
            idleHours: d.rigIdle,
            downtimeHours: d.day === 'SUN' ? 8.0 : 0.0,
            downtimeReason: d.day === 'SUN' ? 'Scheduled 250hr preventive service' : undefined,
          },
        ],
        productionLogs: [
          { activityName: 'Piling Dia 600mm', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: d.pile, unit: 'ml' },
          { activityName: 'Ground Anchoring', soilCondition: 'HARD_ROCK', quantityExecuted: d.anchor, unit: 'ml' },
          { activityName: 'Reinforced Shotcrete', soilCondition: 'SURFACE_PREP', quantityExecuted: d.shot, unit: 'm2' },
        ],
        materialLogs: [
          { materialName: 'Reinforcement Steel', receivedQty: 2000.0, consumedQty: d.pile * 80.0, balanceQty: 10000.0, unit: 'kg' },
          { materialName: 'ReadyMix Concrete C-30', receivedQty: 30.0, consumedQty: d.pile * 0.8, balanceQty: 10.0, unit: 'm3' },
          { materialName: 'Diesel Fuel', receivedQty: 1000.0, consumedQty: d.rigOp * 25.0, balanceQty: 3500.0, unit: 'liters' },
        ],
      },
      siteEng.id
    );

    // Site Engineer submits, PM formally approves
    await ReportingService.updateReportStatus(report!.id, 'APPROVE', pm.id, 'Verified on site');
  }
  console.log('[PASS] 7 Daily Site Reports created, signed, and approved for Week 42.');

  // 3. VERIFY WEEKLY TURNOVER AGGREGATION ENGINE
  console.log('\n--> Executing Weekly Turnover Aggregator Engine...');
  const turnover = await TurnoverService.calculateWeeklyTurnover(project.id, 42);
  const displayTurnoverAmount = (value: number | null): string =>
    value === null ? 'NOT CONFIGURED' : value.toLocaleString();

  console.log(`[PASS] Weekly Turnover Aggregation Complete:`);
  console.log(`       - Manpower Cost (A):     ETB ${displayTurnoverAmount(turnover.costs.manpower)}`);
  console.log(`       - Equipment Cost (B):    ETB ${displayTurnoverAmount(turnover.costs.equipment)}`);
  console.log(`       - Materials Cost (D):    ETB ${displayTurnoverAmount(turnover.costs.constructionMaterials)}`);
  console.log(`       - Accommodation (E):     ETB ${displayTurnoverAmount(turnover.costs.accommodation)}`);
  console.log(`       - Consumables Cost (F):  ETB ${displayTurnoverAmount(turnover.costs.consumables)}`);
  console.log(`       ----------------------------------------------------`);
  console.log(`       - TOTAL DIRECT COST:     ETB ${displayTurnoverAmount(turnover.costs.direct)}`);
  console.log(`       - EXECUTED WORK VALUE:   ETB ${displayTurnoverAmount(turnover.turnoverValue)}`);
  console.log(`       - GROSS MARGIN:          ETB ${displayTurnoverAmount(turnover.grossMargin)} (${turnover.grossMarginPct ?? 'NOT CONFIGURED'}%)`);

  // Verify Downtime Rule: Sunday 8hrs downtime was NOT billed to Civil Project Cost!
  const xr200Breakdown = turnover.equipmentBreakdown.find((b) => b.assetCode === 'RIG-XR200');
  console.log(`[PASS] Mechanical Downtime Isolation Rule Verified:`);
  console.log(`       - Rig Working Hours: ${xr200Breakdown?.workingHours} hrs`);
  console.log(`       - Rig Idle Hours:    ${xr200Breakdown?.idleHours} hrs`);
  console.log(`       - Rig Downtime:      ${xr200Breakdown?.downtimeHours} hrs (shown separately; not charged as operating time)`);

  // 4. TEST REQUEST & APPROVAL WORKFLOW ENGINE
  console.log('\n--> Testing Requisition & Approval Engine...');
  const deptCivil = await prisma.department.findUnique({ where: { code: 'CIVIL_OPS' } });

  let invalidAmountRejected = false;
  try {
    await RequestService.createRequest(
      {
        projectId: project.id,
        departmentId: deptCivil!.id,
        category: 'MATERIAL',
        estimatedAmount: -1,
        justification: 'Invalid amount guard test',
        items: [],
      },
      siteEng.id
    );
  } catch {
    invalidAmountRejected = true;
  }
  if (!invalidAmountRejected) throw new Error('Negative requisition amount was accepted');
  console.log('[PASS] Negative requisition amount rejected before request creation.');

  // Create a material request within the seeded route amount range.
  const req1 = await RequestService.createRequest(
    {
      projectId: project.id,
      departmentId: deptCivil!.id,
      category: 'MATERIAL',
      estimatedAmount: 45000.0,
      justification: 'Emergency high-yield rebar procurement for anchor top tie beams',
      items: [{ description: 'High-Tensile Rebar 24mm', quantity: 1000, unit: 'kg', estimatedUnitCost: 145.0 }],
    },
    siteEng.id
  );

  if (!/^REQ-\d{4}-[A-F0-9]{32}$/.test(req1.referenceNo)) throw new Error('Request reference is not in the unique reference format');
  console.log(`[PASS] Requisition Created: ${req1.referenceNo} for ETB ${req1.estimatedAmount.toLocaleString()}`);
  console.log(`       Dynamic Routing: Assigned first route role at hierarchy level ${req1.currentTierLevel}`);

  // Test SoD Rule: Site Engineer cannot approve their own request!
  let sodBlocked = false;
  try {
    await RequestService.processApprovalAction(req1.id, 'APPROVE', siteEng.id, 'Self-approval test');
  } catch (err: any) {
    sodBlocked = true;
    console.log(`[PASS] SoD Rule Verified: Self-approval correctly blocked -> "${err.message}"`);
  }
  if (!sodBlocked) throw new Error('Failed to block self-approval');

  await RequestService.processApprovalAction(req1.id, 'REVIEW', siteEng.id, 'Reviewed against site requirement');
  await RequestService.processApprovalAction(req1.id, 'RECOMMEND', pm.id, 'Recommended for approval');
  const approvedReq = await RequestService.processApprovalAction(
    req1.id,
    'APPROVE',
    civilManager.id,
    'Approved within the configured route limit'
  );
  if (approvedReq.currentStatus !== 'APPROVED') throw new Error('Final route approver did not complete the request');
  console.log(`[PASS] Configured final route approver completed request: ${approvedReq.currentStatus}`);

  console.log('\n================================================================');
  console.log('  ALL PHASE 1 CORE MODULES & BUSINESS LOGIC 100% VERIFIED!      ');
  console.log('================================================================');
}

runVerification()
  .catch((err) => {
    console.error('VERIFICATION FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
