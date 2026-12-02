import prisma from '../src/prisma';
import { MaintenanceService } from '../src/services/maintenance.service';
import { PermissionService } from '../src/services/permission.service';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  let cardId: string | null = null;
  let equipmentId: string | null = null;
  let previousHours: number | null = null;
  try {
    const [mechanic, equipment] = await Promise.all([
      prisma.user.findFirst({ where: { isActive: true, department: { wing: 'MECH' } }, select: { id: true, roleId: true } }),
      prisma.equipmentMaster.findFirst({ orderBy: { assetCode: 'asc' } }),
    ]);
    assert(mechanic, 'An active MECH department user is required');
    assert(equipment, 'A seeded equipment asset is required');
    assert(await PermissionService.hasPermission(mechanic.roleId, 'module.fleet.create', 'COMPANY'), 'Mechanical manager role should retain company fleet create access');
    const siteEngineer = await prisma.user.findUnique({ where: { username: 'site_eng1' }, select: { roleId: true } });
    if (siteEngineer) {
      assert(!(await PermissionService.hasPermission(siteEngineer.roleId, 'module.fleet.create', 'COMPANY')), 'A project-scoped Site Engineer grant must not authorize company job-card creation');
    }
    equipmentId = equipment.id;
    previousHours = equipment.currentHours;

    const mechanics = await MaintenanceService.listMechanics();
    assert(mechanics.some((item) => item.id === mechanic.id), 'The mechanic selector should include active MECH department users');
    const created = await MaintenanceService.createJobCard({
      equipmentCode: equipment.assetCode,
      assignedMechanicId: mechanic.id,
      serviceType: 'PREVENTIVE_250H',
      currentHours: 1200,
      reportedIssue: 'Test fixture service inspection',
      laborHours: 0,
      totalCost: 0,
    }, mechanic.id);
    cardId = created.id;
    assert(created.assignedMechanicId === mechanic.id, 'Job card should use the selected active mechanic');
    assert((await prisma.equipmentMaster.findUnique({ where: { id: equipment.id } }))?.currentHours === 1200, 'Job-card hour meter should update the asset meter');

    await MaintenanceService.updateJobCardStatus(cardId, 'IN_PROGRESS');
    await MaintenanceService.updateJobCardStatus(cardId, 'AWAITING_PARTS');
    await MaintenanceService.updateJobCardStatus(cardId, 'IN_PROGRESS');
    await MaintenanceService.updateJobCardStatus(cardId, 'COMPLETED', 'Completed isolated maintenance verification');
    const summary = (await MaintenanceService.getFleetMaintenanceOverview()).find((item) => item.assetCode === equipment.assetCode);
    assert(summary?.service250h.lastServiceHours === 1200 && summary.service250h.hoursRemaining === 250, 'Completed 250h service should set the next due point from its recorded hour meter');
    assert(summary?.service500h.status === 'UNKNOWN', 'No 500h service record should be reported as unknown');
    assert(summary?.kellyBarWearPct === null && summary.hydraulicFilterStatus === 'UNKNOWN', 'Unrecorded condition checks should not be fabricated');

    let invalidTransitionRejected = false;
    try { await MaintenanceService.updateJobCardStatus(cardId, 'IN_PROGRESS'); }
    catch (error) { invalidTransitionRejected = error instanceof Error && error.message.includes('Completed job cards'); }
    assert(invalidTransitionRejected, 'Completed job cards must be terminal');
    console.log('[PASS] MECH staff eligibility, asset meter, job-card transitions, and evidence-based PM status');
  } finally {
    if (cardId) {
      await prisma.auditLog.deleteMany({ where: { entityId: cardId } });
      await prisma.jobCard.deleteMany({ where: { id: cardId } });
    }
    if (equipmentId && previousHours !== null) {
      await prisma.equipmentMaster.update({ where: { id: equipmentId }, data: { currentHours: previousHours } });
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
