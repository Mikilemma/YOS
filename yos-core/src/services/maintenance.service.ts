import prisma from '../prisma';

export interface MaintenanceStatusSummary {
  assetCode: string;
  modelName: string;
  category: string;
  currentHours: number;
  operationalStatus: string;
  service250h: {
    lastServiceHours: number | null;
    nextServiceHours: number | null;
    hoursRemaining: number | null;
    status: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'UNKNOWN';
  };
  service500h: {
    lastServiceHours: number | null;
    nextServiceHours: number | null;
    hoursRemaining: number | null;
    status: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'UNKNOWN';
  };
  kellyBarWearPct: number | null; // null until an inspection records wear
  hydraulicFilterStatus: 'CLEAN' | 'SERVICE_REQUIRED' | 'CRITICAL' | 'UNKNOWN';
}

export interface JobCardDTO {
  id: string;
  jobNumber: string;
  equipmentCode: string;
  equipmentModel: string;
  serviceType: 'PREVENTIVE_250H' | 'PREVENTIVE_500H' | 'EMERGENCY_REPAIR' | 'OVERHAUL';
  currentHours: number;
  reportedIssue: string;
  assignedMechanic: string;
  assignedMechanicId?: string;
  partsUsed: Array<{ partName: string; partNumber: string; qty: number; unitCost: number }>;
  laborHours: number;
  totalCost: number;
  status: 'OPEN' | 'IN_PROGRESS' | 'AWAITING_PARTS' | 'COMPLETED';
  openedDate: string;
  completedDate?: string;
  workDone?: string;
}

export class MaintenanceService {
  static async getFleetMaintenanceOverview(): Promise<MaintenanceStatusSummary[]> {
    const fleet = await prisma.equipmentMaster.findMany({
      orderBy: { assetCode: 'asc' },
      include: {
        jobCards: {
          where: { status: 'COMPLETED', serviceType: { in: ['PREVENTIVE_250H', 'PREVENTIVE_500H'] } },
          orderBy: { currentHours: 'desc' },
        },
      },
    });

    return fleet.map((eq) => {
      const currentHours = eq.currentHours;
      const last250 = eq.jobCards.find((card) => card.serviceType === 'PREVENTIVE_250H')?.currentHours ?? null;
      const last500 = eq.jobCards.find((card) => card.serviceType === 'PREVENTIVE_500H')?.currentHours ?? null;
      const interval = (lastServiceHours: number | null, serviceInterval: number, dueSoon: number) => {
        if (lastServiceHours === null || currentHours <= 0) {
          return { lastServiceHours, nextServiceHours: null, hoursRemaining: null, status: 'UNKNOWN' as const };
        }
        const hoursRemaining = lastServiceHours + serviceInterval - currentHours;
        return {
          lastServiceHours,
          nextServiceHours: lastServiceHours + serviceInterval,
          hoursRemaining,
          status: hoursRemaining <= 0 ? 'OVERDUE' as const : hoursRemaining <= dueSoon ? 'DUE_SOON' as const : 'OK' as const,
        };
      };
      const service250 = interval(last250, 250, 25);
      const service500 = interval(last500, 500, 50);

      return {
        assetCode: eq.assetCode,
        modelName: eq.modelName,
        category: eq.category,
        currentHours,
        operationalStatus: eq.operationalStatus,
        service250h: service250,
        service500h: service500,
        kellyBarWearPct: null,
        hydraulicFilterStatus: 'UNKNOWN' as const,
      };
    });
  }

  static async listMechanics() {
    return prisma.user.findMany({
      where: { isActive: true, department: { wing: 'MECH' } },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, employeeNo: true },
    });
  }

  static async listJobCards(): Promise<JobCardDTO[]> {
    const cards = await prisma.jobCard.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        equipment: { select: { assetCode: true, modelName: true } },
        assignedMechanic: { select: { fullName: true } },
      },
    });

    return cards.map((c) => ({
      id: c.id,
      jobNumber: c.jobNumber,
      equipmentCode: c.equipment.assetCode,
      equipmentModel: c.equipment.modelName,
      serviceType: c.serviceType as JobCardDTO['serviceType'],
      currentHours: c.currentHours,
      reportedIssue: c.reportedIssue,
      assignedMechanic: c.assignedMechanic.fullName,
      partsUsed: c.partsUsed ? JSON.parse(c.partsUsed) : [],
      laborHours: c.laborHours,
      totalCost: c.totalCost,
      status: c.status as JobCardDTO['status'],
      openedDate: c.openedDate.toISOString().split('T')[0],
      completedDate: c.completedDate?.toISOString().split('T')[0],
      workDone: c.workDone ?? undefined,
    }));
  }

  static async createJobCard(data: Partial<JobCardDTO>, actorId: string): Promise<JobCardDTO> {
    const validServiceTypes = ['PREVENTIVE_250H', 'PREVENTIVE_500H', 'EMERGENCY_REPAIR', 'OVERHAUL'];
    if (!data.equipmentCode || !data.assignedMechanicId) throw new Error('Equipment and an assigned mechanic are required');
    if (!data.serviceType || !validServiceTypes.includes(data.serviceType)) throw new Error('Unsupported job-card service type');
    if (!Number.isFinite(data.currentHours) || data.currentHours! < 0) throw new Error('Hour-meter reading must be a non-negative number');
    if (!Number.isFinite(data.laborHours ?? 0) || (data.laborHours ?? 0) < 0) throw new Error('Labor hours must be a non-negative number');
    if (!Number.isFinite(data.totalCost ?? 0) || (data.totalCost ?? 0) < 0) throw new Error('Job-card cost must be a non-negative number');
    if (!data.reportedIssue?.trim()) throw new Error('A reported issue or work description is required');

    const [equipment, mechanic] = await Promise.all([
      prisma.equipmentMaster.findUnique({ where: { assetCode: data.equipmentCode } }),
      prisma.user.findFirst({
        where: { id: data.assignedMechanicId, isActive: true, department: { wing: 'MECH' } },
        select: { id: true },
      }),
    ]);
    if (!equipment) throw new Error('Equipment not found');
    if (!mechanic) throw new Error('Assigned mechanic must be an active user in the MECH department');

    const card = await prisma.$transaction(async (tx) => {
      const yearPrefix = `JC-${new Date().getUTCFullYear()}-`;
      const latest = await tx.jobCard.findFirst({
        where: { jobNumber: { startsWith: yearPrefix } },
        orderBy: { jobNumber: 'desc' },
        select: { jobNumber: true },
      });
      const lastSequence = latest ? Number(latest.jobNumber.slice(yearPrefix.length)) : 0;
      const jobNumber = `${yearPrefix}${String(lastSequence + 1).padStart(4, '0')}`;
      await tx.equipmentMaster.update({
        where: { id: equipment.id },
        data: { currentHours: data.currentHours! },
      });
      const created = await tx.jobCard.create({
        data: {
          jobNumber,
          equipmentId: equipment.id,
          assignedMechanicId: mechanic.id,
          serviceType: data.serviceType!,
          currentHours: data.currentHours!,
          reportedIssue: data.reportedIssue!.trim(),
          status: 'OPEN',
          partsUsed: data.partsUsed ? JSON.stringify(data.partsUsed) : null,
          laborHours: data.laborHours ?? 0,
          totalCost: data.totalCost ?? 0,
        },
        include: {
          equipment: { select: { assetCode: true, modelName: true } },
          assignedMechanic: { select: { fullName: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'CREATE_FLEET_JOB_CARD',
          entityType: 'JobCard',
          entityId: created.id,
          postState: JSON.stringify({ jobNumber, equipmentId: equipment.id, assignedMechanicId: mechanic.id, currentHours: data.currentHours }),
        },
      });
      return created;
    });

    return this.mapCard(card);
  }

  static async updateJobCardStatus(
    id: string,
    status: 'IN_PROGRESS' | 'AWAITING_PARTS' | 'COMPLETED',
    workDone?: string,
    laborHours?: number,
    additionalCost?: number,
    actorId?: string
  ): Promise<JobCardDTO> {
    const card = await prisma.jobCard.findUnique({ where: { id } });
    if (!card) throw new Error('Job Card not found');
    if (card.status === 'COMPLETED') throw new Error('Completed job cards cannot be changed');
    const allowedTransitions: Record<string, string[]> = {
      OPEN: ['IN_PROGRESS'],
      IN_PROGRESS: ['AWAITING_PARTS', 'COMPLETED'],
      AWAITING_PARTS: ['IN_PROGRESS', 'COMPLETED'],
    };
    if (!allowedTransitions[card.status]?.includes(status)) throw new Error(`Cannot move a ${card.status} job card to ${status}`);
    if (!Number.isFinite(laborHours ?? 0) || (laborHours ?? 0) < 0) throw new Error('Labor hours must be a non-negative number');
    if (!Number.isFinite(additionalCost ?? 0) || (additionalCost ?? 0) < 0) throw new Error('Additional cost must be a non-negative number');
    if (status === 'COMPLETED' && !workDone?.trim()) throw new Error('Work completed details are required before sign-off');

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.jobCard.update({
        where: { id },
        data: {
          status,
          laborHours: card.laborHours + (laborHours ?? 0),
          totalCost: card.totalCost + (additionalCost ?? 0),
          workDone: workDone ?? card.workDone,
          completedDate: status === 'COMPLETED' ? new Date() : card.completedDate,
        },
        include: {
          equipment: { select: { assetCode: true, modelName: true } },
          assignedMechanic: { select: { fullName: true } },
        },
      });
      if (actorId) {
        await tx.auditLog.create({
          data: {
            userId: actorId,
            action: `UPDATE_FLEET_JOB_CARD_${status}`,
            entityType: 'JobCard',
            entityId: id,
            postState: JSON.stringify({ status, workDone, laborHours, additionalCost }),
          },
        });
      }
      return result;
    });

    return this.mapCard(updated);
  }

  private static mapCard(card: any): JobCardDTO {
    return {
      id: card.id,
      jobNumber: card.jobNumber,
      equipmentCode: card.equipment.assetCode,
      equipmentModel: card.equipment.modelName,
      serviceType: card.serviceType as JobCardDTO['serviceType'],
      currentHours: card.currentHours,
      reportedIssue: card.reportedIssue,
      assignedMechanic: card.assignedMechanic.fullName,
      assignedMechanicId: card.assignedMechanicId,
      partsUsed: card.partsUsed ? JSON.parse(card.partsUsed) : [],
      laborHours: card.laborHours,
      totalCost: card.totalCost,
      status: card.status as JobCardDTO['status'],
      openedDate: card.openedDate.toISOString().split('T')[0],
      completedDate: card.completedDate?.toISOString().split('T')[0],
      workDone: card.workDone ?? undefined,
    };
  }
}
