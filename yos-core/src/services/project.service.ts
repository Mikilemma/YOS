import prisma from '../prisma';
import { logAudit } from '../middleware/auth';

export interface CreateProjectDTO {
  category?: string;
  equipmentIds?: string[];
  projectCode: string;
  projectName: string;
  clientName: string;
  locationAddress: string;
  latitude?: number;
  longitude?: number;
  contractAmount: number;
  startDate: string | Date;
  endDate: string | Date;
}

export class ProjectService {
  // Register a new project
  static async createProject(data: CreateProjectDTO, createdByUserId: string) {
    const existing = await prisma.project.findUnique({
      where: { projectCode: data.projectCode },
    });
    if (existing) {
      throw new Error(`Project with code ${data.projectCode} already exists`);
    }

    const category = data.category ?? 'FOUNDATION';
    if (!['FOUNDATION','SHORING','SOIL_NAILING','MICRO_PILING','GENERAL'].includes(category)) throw new Error('Invalid project category.');
    const ids = data.equipmentIds ?? [];
    if (!Array.isArray(ids) || ids.some(id=>typeof id!=='string') || ids.length !== new Set(ids).size) throw new Error('Invalid equipment selection.');
    if ((data.latitude == null) !== (data.longitude == null) || (data.latitude != null && (!Number.isFinite(data.latitude) || Math.abs(data.latitude)>90 || !Number.isFinite(data.longitude) || Math.abs(data.longitude!)>180))) throw new Error('Enter a valid latitude and longitude together.');
    const project = await prisma.$transaction(async tx => {
      if (ids.length && await tx.equipmentAllocation.count({where:{equipmentId:{in:ids},status:{in:['SCHEDULED','ACTIVE']}}})) throw new Error('Selected equipment is already assigned. Use the transfer workflow.');
      const project = await tx.project.create({
      data: {
        category,
        projectCode: data.projectCode,
        projectName: data.projectName,
        clientName: data.clientName,
        locationAddress: data.locationAddress,
        latitude: data.latitude,
        longitude: data.longitude,
        contractAmount: data.contractAmount,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        status: 'ACTIVE',
      },
    });

      if (ids.length) await tx.equipmentAllocation.createMany({data:ids.map(equipmentId=>({projectId:project.id,equipmentId,startDate:project.startDate,status:project.startDate>new Date()?'SCHEDULED':'ACTIVE'}))});
      return project;
    });
    await logAudit(createdByUserId, 'CREATE', 'Project', project.id, null, project);
    return project;
  }

  // Get all projects with role-aware filtering
  static async listProjects(userId?: string, hierarchyLevel: number = 11) {
    // Senior management (>= Level 5) sees all projects
    if (hierarchyLevel >= 5 || !userId) {
      return prisma.project.findMany({
        include: {
          assignments: {
            include: { user: { select: { id: true, fullName: true, role: true } } },
          },
          budgets: true,
          _count: { select: { dailyReports: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    // Site personnel only see assigned projects
    return prisma.project.findMany({
      where: {
        assignments: {
          some: { userId, isActive: true },
        },
      },
      include: {
        assignments: {
          include: { user: { select: { id: true, fullName: true, role: true } } },
        },
        budgets: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Get single project overview with metrics
  static async getProjectDetails(projectId: string) {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        assignments: {
          include: { user: { select: { id: true, fullName: true, username: true, role: true } } },
        },
        budgets: true,
        rateOverrides: {
          include: { equipment: true },
        },
        dailyReports: {
          take: 7,
          orderBy: { reportDate: 'desc' },
          include: {
            preparedBy: { select: { fullName: true } },
            productionLogs: true,
          },
        },
      },
    });

    if (!project) throw new Error('Project not found');
    return project;
  }

  // Assign Team Member to Project
  static async assignTeamMember(
    projectId: string,
    userId: string,
    assignmentRole: string,
    assignedByUserId: string
  ) {
    const assignment = await prisma.projectAssignment.upsert({
      where: {
        userId_projectId: { userId, projectId },
      },
      update: { assignmentRole, isActive: true },
      create: { userId, projectId, assignmentRole, isActive: true },
    });

    await logAudit(assignedByUserId, 'ASSIGN_TEAM', 'ProjectAssignment', assignment.id, null, assignment);
    return assignment;
  }

  // Set Project Equipment Rate Override
  static async setEquipmentRateOverride(
    projectId: string,
    equipmentId: string,
    hourlyOpRate: number,
    hourlyIdleRate: number,
    authorizedByUserId: string
  ) {
    const rate = await prisma.projectEquipmentRate.upsert({
      where: {
        projectId_equipmentId: { projectId, equipmentId },
      },
      update: { hourlyOpRate, hourlyIdleRate },
      create: { projectId, equipmentId, hourlyOpRate, hourlyIdleRate },
    });

    await logAudit(authorizedByUserId, 'SET_EQUIPMENT_RATE', 'ProjectEquipmentRate', rate.id, null, rate);
    return rate;
  }

  // Establish or Update Baseline Budget (7 Categories)
  static async setBaselineBudget(
    projectId: string,
    category: string,
    approvedAmount: number,
    authorizedByUserId: string
  ) {
    const budget = await prisma.projectBudget.upsert({
      where: {
        projectId_category: { projectId, category },
      },
      update: { approvedAmount, status: 'REVISED' },
      create: { projectId, category, approvedAmount, status: 'APPROVED' },
    });

    await logAudit(authorizedByUserId, 'SET_BUDGET', 'ProjectBudget', budget.id, null, budget);
    return budget;
  }
}
