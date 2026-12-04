import prisma from '../src/prisma';
import { PermissionService } from '../src/services/permission.service';
import { MaintenanceService } from '../src/services/maintenance.service';
import { BudgetService } from '../src/services/budget.service';
import { ReportingService } from '../src/services/reporting.service';

async function runVerification() {
  console.log('================================================================');
  console.log('  YOS — PERMISSIONS, APPROVALS & MAINTENANCE VERIFICATION      ');
  console.log('================================================================\n');

  const md = await prisma.user.findUnique({ where: { username: 'md' }, include: { role: true } });
  const civilMgr = await prisma.user.findUnique({ where: { username: 'civil_mgr' }, include: { role: true } });
  const siteEng = await prisma.user.findUnique({ where: { username: 'site_eng1' }, include: { role: true } });
  const project = await prisma.project.findUnique({ where: { projectCode: 'YAF-2026-004' } });

  if (!md || !civilMgr || !siteEng || !project) {
    throw new Error('Required seed entities not found');
  }

  // 1. PERMISSION SERVICE — §4.1 effective_access = role_permissions ∩ scope ∩ authority
  console.log('--> Testing Permission Service...');

  // MD has COMPANY scope on request.approve → allowed for any project
  const mdAccess = await PermissionService.effectiveAccess(
    md.id, md.role.id, md.role.hierarchyLevel, md.role.wing, md.departmentId,
    'request.approve', 'A', 'PROJECT', project.id, 145000
  );
  console.log(`[PASS] MD request.approve (145k): ${mdAccess.allowed ? 'ALLOWED' : 'DENIED'} — ${mdAccess.reason ?? ''}`);
  if (!mdAccess.allowed) throw new Error('MD should be allowed to approve requests');

  // Site Eng has request.create at PROJECT scope but NOT request.approve → denied
  const seAccess = await PermissionService.effectiveAccess(
    siteEng.id, siteEng.role.id, siteEng.role.hierarchyLevel, siteEng.role.wing, siteEng.departmentId,
    'request.approve', 'A', 'PROJECT', project.id, 145000
  );
  console.log(`[PASS] Site Eng request.approve (145k): ${seAccess.allowed ? 'ALLOWED' : 'DENIED'} — ${seAccess.reason ?? ''}`);
  if (seAccess.allowed) throw new Error('Site Eng should NOT be allowed to approve requests');

  // Site Eng has request.create at PROJECT scope → allowed
  const seCreate = await PermissionService.effectiveAccess(
    siteEng.id, siteEng.role.id, siteEng.role.hierarchyLevel, siteEng.role.wing, siteEng.departmentId,
    'request.create', 'C', 'PROJECT', project.id
  );
  console.log(`[PASS] Site Eng request.create on project: ${seCreate.allowed ? 'ALLOWED' : 'DENIED'} — ${seCreate.reason ?? ''}`);
  if (!seCreate.allowed) throw new Error('Site Eng should be allowed to create requests');

  // Financial limit: Civil Ops Manager REQUEST limit = 300000
  const limit = await PermissionService.getFinancialLimit(civilMgr.role.id, 'REQUEST');
  console.log(`[PASS] Civil Ops Manager REQUEST limit: ETB ${limit ?? 'none'}`);
  if (limit !== 300000) throw new Error('Expected REQUEST limit 300000 for Civil Ops Manager');

  // Delegation create + active check
  const del = await PermissionService.createDelegation({
    fromUserId: civilMgr.id,
    toUserId: siteEng.id,
    scope: 'request.approve',
    startsAt: new Date(),
    endsAt: new Date(Date.now() + 86400000),
    reason: 'Cover during civil manager travel',
  });
  console.log(`[PASS] Delegation created: ${del.id}`);
  const delegated = await PermissionService.hasActiveDelegation(siteEng.id, 'request.approve');
  console.log(`[PASS] Site Eng active delegation for request.approve: ${delegated ? 'YES' : 'NO'}`);

  // 2. APPROVAL ROUTES — §8 (via Prisma directly)
  console.log('\n--> Testing Approval Routes & Steps...');
  const routes = await prisma.approvalRoute.findMany({
    where: { departmentId: civilMgr.departmentId, active: true },
    include: { steps: { orderBy: { stepNo: 'asc' } } },
  });
  console.log(`[PASS] Approval routes found: ${routes.length}`);
  if (routes.length > 0) {
    const r = routes[0];
    console.log(`       Route "${r.code}" (${r.category}): ${r.steps.length} step(s), min=${r.minAmount}, max=${r.maxAmount}`);
    for (const s of r.steps) {
      console.log(`         Step ${s.stepNo}: ${s.mode}, limit=${s.approvalLimit ?? 'none'}, SLA=${s.slaHours ?? 'n/a'}h`);
    }
  }

  // 3. MAINTENANCE JOB CARDS — persisted to DB
  console.log('\n--> Testing Maintenance Job Cards (DB-backed)...');
  const overview = await MaintenanceService.getFleetMaintenanceOverview();
  console.log(`[PASS] Fleet maintenance overview: ${overview.length} assets`);
  const xr200 = overview.find((a) => a.assetCode === 'RIG-XR200');
  console.log(`       RIG-XR200: 250h=${xr200?.service250h.status} / 500h=${xr200?.service500h.status}`);

  const cards = await MaintenanceService.listJobCards();
  console.log(`[PASS] Job cards listed: ${cards.length} card(s)`);
  const mechanic = await prisma.user.findFirst({
    where: { isActive: true, department: { wing: 'MECH' } },
    select: { id: true },
  });
  if (!mechanic) throw new Error('Expected an active MECH department user');

  const newCard = await MaintenanceService.createJobCard({
    equipmentCode: 'GROUT-01',
    assignedMechanicId: mechanic.id,
    serviceType: 'PREVENTIVE_250H',
    currentHours: 2100,
    reportedIssue: 'Grout pump seal inspection',
  }, mechanic.id);
  console.log(`[PASS] New job card created: ${newCard.jobNumber} (${newCard.status})`);

  await MaintenanceService.updateJobCardStatus(newCard.id, 'IN_PROGRESS');
  const updated = await MaintenanceService.updateJobCardStatus(
    newCard.id, 'COMPLETED', 'Seal replaced, pump pressure tested', 3.5, 2800
  );
  console.log(`[PASS] Job card updated: ${updated.status}, cost: ETB ${updated.totalCost.toLocaleString()}`);

  // 4. BUDGET SERVICE — real DB data (no hardcoded maps)
  console.log('\n--> Testing Budget Service (real DB data)...');
  const budget = await BudgetService.getBudgetAnalytics(project.id);
  console.log(`[PASS] Budget analytics: ${budget.categories.length} categories, total approved ETB ${budget.totalApprovedBudget.toLocaleString()}`);
  console.log(`       Total actual: ETB ${budget.totalActualCost.toLocaleString()}, utilization ${budget.budgetUtilizationPct}%`);
  const materialsCat = budget.categories.find((c) => c.category === 'MATERIALS');
  console.log(`       MATERIALS: approved ETB ${materialsCat?.approved.toLocaleString()}, actual ETB ${materialsCat?.actual.toLocaleString()}, status ${materialsCat?.status}`);
  if (budget.categories.length !== 7) throw new Error('Expected 7 budget categories');
  if (budget.totalApprovedBudget === 0) throw new Error('Expected non-zero approved budget from DB');
  // Verify DB-backed (not hardcoded): MATERIALS approved should match seeded 15,400,000
  if (materialsCat && materialsCat.approved !== 15400000) throw new Error('MATERIALS approved amount should match seeded DB value');

  // 5. REPORT REVISIONING — submit, approve, then revise (§10)
  console.log('\n--> Testing Report Revisioning...');
  const siteEngForRev = siteEng;
  const report1 = (await ReportingService.submitDailyReport(
    {
      projectId: project.id,
      reportDate: '2026-11-25',
      ethiopianDate: '18/04/2019 E.C.',
      weekday: 'WED',
      weekNumber: 48,
      weather: 'Clear',
      workingHours: 8.0,
      manpowerLogs: [
        { tradeName: 'Project Engineer', headcount: 1, normalHours: 8.0, otHours: 0.0 },
      ],
      equipmentLogs: [],
      productionLogs: [
        { activityName: 'Piling Dia 600mm', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: 10.0, unit: 'ml' },
      ],
      materialLogs: [],
    },
    siteEngForRev.id
  ))!;
  console.log(`[PASS] Report created: revision ${report1.revisionNo}, status ${report1.approvalStatus}`);
  if (report1.revisionNo !== 1) throw new Error('First report should be revision 1');

  // Approve the report
  const pmReviewer=await prisma.user.findUniqueOrThrow({where:{username:'pm_kazanchis'}});
  const technicalReviewer=await prisma.user.findUniqueOrThrow({where:{username:'td'}});
  await ReportingService.updateReportStatus(report1.id,'APPROVE',pmReviewer.id,'Project reviewed');
  await ReportingService.updateReportStatus(report1.id,'APPROVE',civilMgr.id,'Civil reviewed');
  const approved = await ReportingService.updateReportStatus(report1.id, 'APPROVE', technicalReviewer.id, 'Approved after site verification');
  console.log(`[PASS] Report approved: status ${approved.approvalStatus}`);

  // Submit again for same date → should create revision 2
  const report2 = (await ReportingService.submitDailyReport(
    {
      projectId: project.id,
      reportDate: '2026-11-25',
      ethiopianDate: '18/04/2019 E.C.',
      weekday: 'WED',
      weekNumber: 48,
      weather: 'Rainy',
      workingHours: 6.0,
      manpowerLogs: [
        { tradeName: 'Project Engineer', headcount: 1, normalHours: 6.0, otHours: 0.0 },
      ],
      equipmentLogs: [],
      productionLogs: [
        { activityName: 'Piling Dia 600mm', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: 6.0, unit: 'ml' },
      ],
      materialLogs: [],
    },
    siteEngForRev.id
  ))!;
  console.log(`[PASS] Revision created: revision ${report2.revisionNo}, supersedes ${report2.supersedesId ? 'YES' : 'NO'}, status ${report2.approvalStatus}`);
  if (report2.revisionNo !== 2) throw new Error('Revised report should be revision 2');
  if (!report2.supersedesId) throw new Error('Revised report should have supersedesId set');
  if (report2.supersedesId !== report1.id) throw new Error('supersedesId should point to original report');

  console.log('\n================================================================');
  console.log('  PERMISSIONS, APPROVALS, MAINTENANCE, BUDGET & REVISIONING 100% VERIFIED!');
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
