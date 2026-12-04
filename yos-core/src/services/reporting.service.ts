import prisma from '../prisma';
import { resolveProjectAssignmentRole } from './project-assignment-role';
import { logAudit } from '../middleware/auth';
import { PermissionService } from './permission.service';
import { DailyReportWorkflowService } from './daily-report-workflow.service';
import { ReportIncentiveService } from './report-incentive.service';

export interface DailyReportSubmissionDTO {
  clientSubmissionId?: string;
  projectId: string;
  reportDate: string; // YYYY-MM-DD
  ethiopianDate?: string;
  weekday: string; // M, TU, WED, TH, FR, SAT, SUN
  weekNumber: number;
  weather?: string;
  workingHours?: number;
  manpowerLogs: Array<{
    tradeName: string;
    headcount: number;
    normalHours: number;
    otHours: number;
  }>;
  employeeLogs?: Array<{
    userId: string;
    attendanceStatus: 'PRESENT' | 'ABSENT' | 'LEAVE' | 'HALF_DAY';
    tradeName: string;
    normalHours: number;
    otHours: number;
    workDescription: string;
  }>;
  equipmentLogs: Array<{
    equipmentId: string;
    ownershipType: 'OWNED' | 'RENTED';
    workingHours: number;
    idleHours: number;
    downtimeHours: number;
    downtimeReason?: string;
  }>;
  productionLogs: Array<{
    activityName: string;
    soilCondition: string;
    plannedQuantity?: number;
    quantityExecuted: number;
    unit: string;
    remarks?: string;
  }>;
  materialLogs: Array<{
    materialName: string;
    receivedQty: number;
    consumedQty: number;
    balanceQty: number;
    wastageQty?: number;
    unit: string;
  }>;
  constraints?: Array<{
    issueDescription: string;
    actionTaken?: string;
    status?: string;
  }>;
  hseLogs?: Array<{
    safetyObservations?: string;
    incidentsAccidents?: string;
    qualityChecks?: string;
    nonConformities?: string;
    correctiveActions?: string;
  }>;
  // Incentive tagging by production log index (0-based)
  incentiveEntries?: Array<{
    productionLogIndex: number;
    employees: Array<{ userId: string }>;
  }>;
}

export class ReportingService {
  // Submit or update a daily site report
  static async submitDailyReport(data: DailyReportSubmissionDTO, authorUserId: string) {
    const reportDateObj = new Date(data.reportDate);
    const employeeLogs = data.employeeLogs || [];
    const quantities = [...(data.productionLogs || []).flatMap(row => [row.plannedQuantity ?? 0, row.quantityExecuted]), ...(data.materialLogs || []).map(row => row.wastageQty ?? 0)];
    if (quantities.some(value => !Number.isFinite(value) || value < 0)) throw new Error('Production and wastage quantities must be non-negative numbers.');
    const attendanceStatuses = new Set(['PRESENT', 'ABSENT', 'LEAVE', 'HALF_DAY']);
    const employeeIds = employeeLogs.map((row) => row.userId);
    if (new Set(employeeIds).size !== employeeIds.length) {
      throw new Error('An employee can only be listed once in a daily report');
    }
    for (const row of employeeLogs) {
      if (!row.userId || !attendanceStatuses.has(row.attendanceStatus)) {
        throw new Error('Each employee entry needs a user and valid attendance status');
      }
      if (!row.tradeName?.trim() || !Number.isFinite(row.normalHours) || row.normalHours < 0 || row.normalHours > 24 ||
          !Number.isFinite(row.otHours) || row.otHours < 0 || row.otHours > 24) {
        throw new Error('Employee trade and valid work hours are required');
      }
      if ((row.attendanceStatus === 'ABSENT' || row.attendanceStatus === 'LEAVE') && (row.normalHours > 0 || row.otHours > 0)) {
        throw new Error('Absent or on-leave employees cannot have work hours');
      }
      if (row.workDescription?.length > 1000) throw new Error('Employee work details must be 1,000 characters or fewer');
    }
    const assignment = await prisma.projectAssignment.findUnique({
      where: { userId_projectId: { userId: authorUserId, projectId: data.projectId } },
      select: { isActive: true },
    });
    if (!assignment?.isActive) {
      throw new Error('You must be actively assigned to this project to submit a daily report');
    }
    const assignedEmployees = employeeIds.length
      ? await prisma.projectAssignment.findMany({
          where: {
            projectId: data.projectId,
            isActive: true,
            user: { isActive: true },
            userId: { in: employeeIds },
          },
          select: { userId: true, assignmentRole: true, user: { select: { role: { select: { roleName: true } } } } },
        })
      : [];
    if (assignedEmployees.length !== employeeIds.length) {
      throw new Error('Every selected employee must be active and assigned to this project');
    }
    const assignmentRoleByUserId = new Map(assignedEmployees.map((item) => [
      item.userId,
      resolveProjectAssignmentRole(item.assignmentRole, item.user.role.roleName),
    ]));
    const employeeLogData = employeeLogs.map((row) => ({
      employeeId: row.userId,
      assignmentRole: assignmentRoleByUserId.get(row.userId)!,
      attendanceStatus: row.attendanceStatus,
      tradeName: row.tradeName.trim(),
      normalHours: row.normalHours,
      otHours: row.otHours,
      workDescription: row.workDescription?.trim() || '',
    }));
    const route = await DailyReportWorkflowService.ensureDefaultRoute(data.projectId);
    
    // Check late submission (if submitting > 24 hours after target report date)
    const now = new Date();
    const diffHours = (now.getTime() - reportDateObj.getTime()) / (1000 * 60 * 60);
    const isLate = diffHours > 30; // Flag if submitted > 30 hours past date

    // Check if report already exists for this project and date (latest revision)
    const existing = await prisma.dailyReport.findFirst({
      where: {
        projectId: data.projectId,
        reportDate: reportDateObj,
      },
      orderBy: { revisionNo: 'desc' },
    });

    if (existing && existing.approvalStatus === 'APPROVED') {
      // Formal revision: create a new revision superseding the approved report
      const revisedReport = await prisma.$transaction(
        async (tx) => {
          const newReport = await tx.dailyReport.create({
            data: {
              projectId: data.projectId,
              reportDate: reportDateObj,
              ethiopianDate: data.ethiopianDate,
              weekday: data.weekday,
              weekNumber: data.weekNumber,

            weather: data.weather || 'Clear',
              workingHours: data.workingHours || 8.0,
              preparedById: authorUserId,
              approvalStatus: 'SUBMITTED',
              lateSubmissionFlag: isLate,
              submittedAt: now,
              revisionNo: existing.revisionNo + 1,
              supersedesId: existing.id,
            },
          });
          const instance = await DailyReportWorkflowService.createInstance(tx, newReport.id, route, authorUserId);
          if (!instance) {
            await tx.dailyReport.update({
              where: { id: newReport.id },
              data: { approvalStatus: 'APPROVED', approvedAt: now },
            });
          }

          // 1. Insert Manpower Logs
          if (data.manpowerLogs?.length) {
            await tx.dailyManpowerLog.createMany({
              data: data.manpowerLogs.map((m) => ({
                dailyReportId: newReport.id,
                tradeName: m.tradeName,
                headcount: m.headcount,
                normalHours: m.normalHours,
                otHours: m.otHours,
                totalManHours: m.headcount * (m.normalHours + m.otHours),
              })),
            });
          }

          if (employeeLogData.length) {
            await tx.dailyEmployeeLog.createMany({
              data: employeeLogData.map((row) => ({ ...row, dailyReportId: newReport.id })),
            });
          }

          // 2. Insert Equipment Logs
          if (data.equipmentLogs?.length) {
            await tx.dailyEquipmentLog.createMany({
              data: data.equipmentLogs.map((e) => ({
                dailyReportId: newReport.id,
                equipmentId: e.equipmentId,
                ownershipType: e.ownershipType,
                workingHours: e.workingHours,
                idleHours: e.idleHours,
                downtimeHours: e.downtimeHours,
                downtimeReason: e.downtimeReason,
              })),
            });
          }

          // 3. Insert Production Logs
          // Tagged employees are addressed by log index, so create the logs in order
          // and keep their generated IDs instead of relying on database ordering.
          const revisionProductionLogIds: string[] = [];
          if (data.productionLogs?.length) {
            const logData = data.productionLogs.map((p) => ({
              dailyReportId: newReport.id,
              activityName: p.activityName,
              soilCondition: p.soilCondition,
              plannedQuantity: p.plannedQuantity ?? 0,
              quantityExecuted: p.quantityExecuted,
              unit: p.unit,
              remarks: p.remarks,
            }));
            if (data.incentiveEntries?.length) {
              for (const log of logData) {
                const created = await tx.dailyProductionLog.create({ data: log });
                revisionProductionLogIds.push(created.id);
              }
            } else {
              await tx.dailyProductionLog.createMany({ data: logData });
            }
          }

          // 4. Insert Material Logs
          if (data.materialLogs?.length) {
            await tx.dailyMaterialLog.createMany({
              data: data.materialLogs.map((mat) => ({
                dailyReportId: newReport.id,
                materialName: mat.materialName,
                receivedQty: mat.receivedQty,
                consumedQty: mat.consumedQty,
                balanceQty: mat.balanceQty,
                wastageQty: mat.wastageQty ?? 0,
                unit: mat.unit,
              })),
            });
          }

          // 5. Insert Constraints
          if (data.constraints?.length) {
            await tx.dailySiteConstraint.createMany({
              data: data.constraints.map((c) => ({
                dailyReportId: newReport.id,
                issueDescription: c.issueDescription,
                actionTaken: c.actionTaken,
                status: c.status || 'PENDING',
              })),
            });
          }

          // 6. Insert HSE
          if (data.hseLogs?.length) {
            await tx.dailyHseLog.createMany({
              data: data.hseLogs.map((h) => ({
                dailyReportId: newReport.id,
                safetyObservations: h.safetyObservations,
                incidentsAccidents: h.incidentsAccidents,
                qualityChecks: h.qualityChecks,
                nonConformities: h.nonConformities,
                correctiveActions: h.correctiveActions,
              })),
            });
          }

          // 7. Equipment cost transfer automation
          if (data.equipmentLogs?.length) {
            const equipmentIds = data.equipmentLogs.map((e) => e.equipmentId);
            const [equipmentMasters, rateOverrides] = await Promise.all([
              tx.equipmentMaster.findMany({ where: { id: { in: equipmentIds } } }),
              tx.projectEquipmentRate.findMany({ where: { projectId: data.projectId, equipmentId: { in: equipmentIds } } }),
            ]);
            const overrideMap = new Map(rateOverrides.map((r) => [r.equipmentId, r]));
            const masterMap = new Map(equipmentMasters.map((e) => [e.id, e]));
            for (const eLog of data.equipmentLogs) {
              const master = masterMap.get(eLog.equipmentId);
              if (!master) continue;
              const override = overrideMap.get(eLog.equipmentId);
              const opRate = override?.hourlyOpRate ?? master.defaultHourlyOpRate;
              const idleRate = override?.hourlyIdleRate ?? master.defaultHourlyIdleRate;
              const billableCostCivil = eLog.workingHours * opRate + eLog.idleHours * idleRate;
              const mechanicalIncome = eLog.workingHours * opRate;
              const downtimeCostMech = eLog.downtimeHours * opRate;
              await tx.equipmentCostTransfer.create({
                data: {
                sourceReportId: newReport.id,
                  projectId: data.projectId,
                  equipmentId: eLog.equipmentId,
                  weekNumber: data.weekNumber,
                  year: reportDateObj.getFullYear(),
                  operatingHours: eLog.workingHours,
                  idleHours: eLog.idleHours,
                  downtimeHours: eLog.downtimeHours,
                  billableCostCivil,
                  mechanicalIncome,
                  downtimeCostMech,
                },
              });
            }
          }

          await tx.auditLog.create({
            data: {
              userId: authorUserId,
              action: 'REVISE_REPORT',
              entityType: 'DailyReport',
              entityId: newReport.id,
              preState: JSON.stringify({ id: existing.id, revisionNo: existing.revisionNo, status: existing.approvalStatus }),
              postState: JSON.stringify({ id: newReport.id, revisionNo: newReport.revisionNo, supersedesId: existing.id }),
              ipAddress: '127.0.0.1',
            },
          });

          if (data.incentiveEntries?.length && revisionProductionLogIds.length) {
            const resolvedEntries = data.incentiveEntries
              .filter((e) => e.productionLogIndex < revisionProductionLogIds.length)
              .map((e) => ({
                productionLogId: revisionProductionLogIds[e.productionLogIndex],
                employees: e.employees,
              }));
            if (resolvedEntries.length) {
              await ReportIncentiveService.saveEntries(newReport.id, resolvedEntries, authorUserId, tx);
            }
          }

          if (data.clientSubmissionId) await tx.reportSubmissionReceipt.create({data:{clientSubmissionId:data.clientSubmissionId,reportId:newReport.id!,authorId:authorUserId,projectId:data.projectId}});
        return tx.dailyReport.findUnique({
            where: { id: newReport.id },
            include: {
              manpowerLogs: true,
              employeeLogs: { include: { employee: { select: { id: true, fullName: true, employeeNo: true, profileImageUrl: true } } } },
              equipmentLogs: { include: { equipment: true } },
              productionLogs: true,
              materialLogs: true,
              constraints: true,
              hseLogs: true,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 }
      );

      if (revisedReport?.approvalStatus === 'APPROVED') {
        await ReportIncentiveService.triggerIncentiveWorkflow(
          revisedReport.id,
          authorUserId
        ).catch((err) =>
          console.error('[IncentiveWorkflow] Failed to trigger for report', revisedReport.id, err)
        );
      }
      return revisedReport;
    }

    const savedReport = await prisma.$transaction(
      async (tx) => {
        let reportId = existing?.id;

      if (existing) {
        const activeInstance = await tx.approvalInstance.findFirst({
          where: {
            dailyReportId: existing.id,
            status: { in: ['SUBMITTED', 'UNDER_REVIEW'] },
          },
          select: { id: true },
        });
        if (activeInstance) {
          throw new Error('This report is already in the approval workflow');
        }

        // Update existing report header (not yet approved — editable)
        await tx.dailyReport.update({
          where: { id: existing.id },
          data: {

            weather: data.weather || 'Clear',
            workingHours: data.workingHours || 8.0,
            ethiopianDate: data.ethiopianDate,
            approvalStatus: 'SUBMITTED',
            lateSubmissionFlag: isLate,
            submittedAt: now,
          },
        });

        await tx.equipmentCostTransfer.deleteMany({ where: { sourceReportId: existing.id } });
        // Clear children for fresh reload
        await tx.dailyManpowerLog.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailyEmployeeLog.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailyEquipmentLog.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailyProductionLog.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailyMaterialLog.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailySiteConstraint.deleteMany({ where: { dailyReportId: existing.id } });
        await tx.dailyHseLog.deleteMany({ where: { dailyReportId: existing.id } });
      } else {
        // Create new daily report (revision 1)
        const newReport = await tx.dailyReport.create({
          data: {
            projectId: data.projectId,
            reportDate: reportDateObj,
            ethiopianDate: data.ethiopianDate,
            weekday: data.weekday,
            weekNumber: data.weekNumber,

            weather: data.weather || 'Clear',
            workingHours: data.workingHours || 8.0,
            preparedById: authorUserId,
            approvalStatus: 'SUBMITTED',
            lateSubmissionFlag: isLate,
            submittedAt: now,
          },
        });
        reportId = newReport.id;
      }

      const instance = await DailyReportWorkflowService.createInstance(tx, reportId!, route, authorUserId);
      if (!instance) {
        await tx.dailyReport.update({
          where: { id: reportId! },
          data: { approvalStatus: 'APPROVED', approvedAt: now },
        });
      }

      // 1. Insert Manpower Logs
      if (data.manpowerLogs?.length) {
        await tx.dailyManpowerLog.createMany({
          data: data.manpowerLogs.map((m) => ({
            dailyReportId: reportId!,
            tradeName: m.tradeName,
            headcount: m.headcount,
            normalHours: m.normalHours,
            otHours: m.otHours,
            totalManHours: m.headcount * (m.normalHours + m.otHours),
          })),
        });
      }

      if (employeeLogData.length) {
        await tx.dailyEmployeeLog.createMany({
          data: employeeLogData.map((row) => ({ ...row, dailyReportId: reportId! })),
        });
      }

      // 2. Insert Equipment Logs
      if (data.equipmentLogs?.length) {
        await tx.dailyEquipmentLog.createMany({
          data: data.equipmentLogs.map((e) => ({
            dailyReportId: reportId!,
            equipmentId: e.equipmentId,
            ownershipType: e.ownershipType,
            workingHours: e.workingHours,
            idleHours: e.idleHours,
            downtimeHours: e.downtimeHours,
            downtimeReason: e.downtimeReason,
          })),
        });
      }

      // 3. Insert Production Logs
      // Tagged employees are addressed by log index, so create the logs in order
      // and keep their generated IDs instead of relying on database ordering.
      const productionLogIds: string[] = [];
      if (data.productionLogs?.length) {
        const logData = data.productionLogs.map((p) => ({
          dailyReportId: reportId!,
          activityName: p.activityName,
          soilCondition: p.soilCondition,
          plannedQuantity: p.plannedQuantity ?? 0,
          quantityExecuted: p.quantityExecuted,
          unit: p.unit,
          remarks: p.remarks,
        }));
        if (data.incentiveEntries?.length) {
          for (const log of logData) {
            const created = await tx.dailyProductionLog.create({ data: log });
            productionLogIds.push(created.id);
          }
        } else {
          await tx.dailyProductionLog.createMany({ data: logData });
        }
      }

      // 4. Insert Material Logs
      if (data.materialLogs?.length) {
        await tx.dailyMaterialLog.createMany({
          data: data.materialLogs.map((mat) => ({
            dailyReportId: reportId!,
            materialName: mat.materialName,
            receivedQty: mat.receivedQty,
            consumedQty: mat.consumedQty,
            balanceQty: mat.balanceQty,
            wastageQty: mat.wastageQty ?? 0,
            unit: mat.unit,
          })),
        });
      }

      // 5. Insert Constraints
      if (data.constraints?.length) {
        await tx.dailySiteConstraint.createMany({
          data: data.constraints.map((c) => ({
            dailyReportId: reportId!,
            issueDescription: c.issueDescription,
            actionTaken: c.actionTaken,
            status: c.status || 'PENDING',
          })),
        });
      }

      // 6. Insert HSE
      if (data.hseLogs?.length) {
        await tx.dailyHseLog.createMany({
          data: data.hseLogs.map((h) => ({
            dailyReportId: reportId!,
            safetyObservations: h.safetyObservations,
            incidentsAccidents: h.incidentsAccidents,
            qualityChecks: h.qualityChecks,
            nonConformities: h.nonConformities,
            correctiveActions: h.correctiveActions,
          })),
        });
      }

      // 7. Equipment cost transfer automation
      if (data.equipmentLogs?.length) {
        const equipmentIds = data.equipmentLogs.map((e) => e.equipmentId);
        const [equipmentMasters, rateOverrides] = await Promise.all([
          tx.equipmentMaster.findMany({ where: { id: { in: equipmentIds } } }),
          tx.projectEquipmentRate.findMany({ where: { projectId: data.projectId, equipmentId: { in: equipmentIds } } }),
        ]);
        const overrideMap = new Map(rateOverrides.map((r) => [r.equipmentId, r]));
        const masterMap = new Map(equipmentMasters.map((e) => [e.id, e]));
        for (const eLog of data.equipmentLogs) {
          const master = masterMap.get(eLog.equipmentId);
          if (!master) continue;
          const override = overrideMap.get(eLog.equipmentId);
          const opRate = override?.hourlyOpRate ?? master.defaultHourlyOpRate;
          const idleRate = override?.hourlyIdleRate ?? master.defaultHourlyIdleRate;
          const billableCostCivil = eLog.workingHours * opRate + eLog.idleHours * idleRate;
          const mechanicalIncome = eLog.workingHours * opRate;
          const downtimeCostMech = eLog.downtimeHours * opRate;
          await tx.equipmentCostTransfer.create({
            data: {
                sourceReportId: reportId!,
              projectId: data.projectId,
              equipmentId: eLog.equipmentId,
              weekNumber: data.weekNumber,
              year: reportDateObj.getFullYear(),
              operatingHours: eLog.workingHours,
              idleHours: eLog.idleHours,
              downtimeHours: eLog.downtimeHours,
              billableCostCivil,
              mechanicalIncome,
              downtimeCostMech,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          userId: authorUserId,
          action: existing ? 'UPDATE_REPORT' : 'SUBMIT_REPORT',
          entityType: 'DailyReport',
          entityId: reportId!,
          preState: existing ? JSON.stringify({ id: existing.id, status: existing.approvalStatus }) : null,
          postState: JSON.stringify({ projectId: data.projectId, date: data.reportDate, isLate }),
          ipAddress: '127.0.0.1',
        },
      });

      if (data.incentiveEntries?.length && productionLogIds.length) {
        const resolvedEntries = data.incentiveEntries
          .filter((e) => e.productionLogIndex < productionLogIds.length)
          .map((e) => ({
            productionLogId: productionLogIds[e.productionLogIndex],
            employees: e.employees,
          }));
        if (resolvedEntries.length) {
          await ReportIncentiveService.saveEntries(reportId!, resolvedEntries, authorUserId, tx);
        }
      }

        if (data.clientSubmissionId) await tx.reportSubmissionReceipt.create({data:{clientSubmissionId:data.clientSubmissionId,reportId:reportId!,authorId:authorUserId,projectId:data.projectId}});
        return tx.dailyReport.findUnique({
          where: { id: reportId },
          include: {
            manpowerLogs: true,
            employeeLogs: { include: { employee: { select: { id: true, fullName: true, employeeNo: true, profileImageUrl: true } } } },
            equipmentLogs: { include: { equipment: true } },
            productionLogs: true,
            materialLogs: true,
            constraints: true,
            hseLogs: true,
          },
        });
      },
      { maxWait: 15000, timeout: 30000 }
    );

    if (savedReport?.approvalStatus === 'APPROVED') {
      await ReportIncentiveService.triggerIncentiveWorkflow(
        savedReport.id,
        authorUserId
      ).catch((err) =>
        console.error('[IncentiveWorkflow] Failed to trigger for report', savedReport.id, err)
      );
    }
    return savedReport;
  }

  // Multi-tier Approval for Daily Site Report
  static async updateReportStatus(
    reportId: string,
    action: 'REVIEW' | 'APPROVE' | 'REJECT',
    approverUserId: string,
    remarks?: string
  ) {
    if (!['REVIEW', 'APPROVE', 'REJECT'].includes(action)) {
      throw new Error('Unsupported daily-report approval action');
    }
    if (action === 'REVIEW') {
      throw new Error('Approve or reject this route step; review alone does not advance the report');
    }
    if (action === 'REJECT' && (typeof remarks !== 'string' || !remarks.trim())) {
      throw new Error('A reason is required to reject a daily report');
    }

    const reportBeforeAction = await prisma.dailyReport.findUnique({
      where: { id: reportId },
      select: { id: true, projectId: true, approvalStatus: true },
    });
    if (!reportBeforeAction) throw new Error('Daily report not found');
    const defaultRoute = await DailyReportWorkflowService.ensureDefaultRoute(reportBeforeAction.projectId);

    return prisma.$transaction(async (tx) => {
      const report = await tx.dailyReport.findUnique({
        where: { id: reportId },
        include: { preparedBy: { select: { roleId: true } } },
      });
      if (!report) throw new Error('Daily report not found');
      if (!['SUBMITTED', 'REVIEWED'].includes(report.approvalStatus)) {
        throw new Error(`Report cannot be acted on while it is ${report.approvalStatus}`);
      }

      if (report.preparedById === approverUserId) {
        throw new Error('Violation of SoD Rule: You cannot review or approve your own report.');
      }

      let instance = await tx.approvalInstance.findFirst({
        where: {
          dailyReportId: reportId,
          status: { in: ['SUBMITTED', 'UNDER_REVIEW'] },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!instance) {
        instance = await DailyReportWorkflowService.createInstance(
          tx,
          reportId,
          defaultRoute,
          report.preparedById
        );
      }
      if (!instance) {
        // No route step follows the author: the report closes without further approval.
        const autoApproved = await tx.dailyReport.update({
          where: { id: reportId },
          data: { approvalStatus: 'APPROVED', approvedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            userId: approverUserId,
            action: 'REPORT_AUTO_APPROVED',
            entityType: 'DailyReport',
            entityId: reportId,
            preState: JSON.stringify({ approvalStatus: report.approvalStatus }),
            postState: JSON.stringify({
              approvalStatus: 'APPROVED',
              reason: 'Route has no step after the report author',
            }),
            ipAddress: '127.0.0.1',
          },
        });
        setImmediate(() => {
          ReportIncentiveService.triggerIncentiveWorkflow(reportId, report.preparedById).catch(
            (err) => console.error('[IncentiveWorkflow] Failed to trigger for report', reportId, err)
          );
        });
        return autoApproved;
      }

      const route = await tx.approvalRoute.findUnique({
        where: { id: instance.routeId },
        include: { steps: { include: { approverRole: true }, orderBy: { stepNo: 'asc' } } },
      });
      if (!route) throw new Error('The report approval route no longer exists');
      const steps = route.steps.filter((step) => step.approverRoleId !== report.preparedBy.roleId);
      const currentIndex = steps.findIndex((step) => step.stepNo === instance!.currentStep);
      const currentStep = steps[currentIndex];
      if (!currentStep) throw new Error('The report approval route has an invalid current step');

      const approver = await tx.user.findUnique({
        where: { id: approverUserId },
        select: { roleId: true },
      });
      if (!approver || approver.roleId !== currentStep.approverRoleId) {
        throw new Error('This approval step is assigned to a different role');
      }

      const isFinalStep = currentIndex === steps.length - 1;
      const permissionKey = 'module.daily_report.approve';
      const reportScope = await PermissionService.dailyReportScopeFilter(
        approverUserId,
        approver.roleId,
        permissionKey
      );
      if (!reportScope) {
        throw new Error('You do not have permission to act on daily reports at this route step');
      }
      const inScope = await tx.dailyReport.findFirst({
        where: { id: reportId, AND: [reportScope] },
        select: { id: true },
      });
      if (!inScope) {
        throw new Error('You do not have permission to act on this report');
      }

      const now = new Date();
      await tx.approvalStepAction.create({
        data: {
          instanceId: instance.id,
          stepNo: currentStep.stepNo,
          approverId: approverUserId,
          action,
          comment: remarks,
          actedAt: now,
        },
      });

      const advancesToNextApprover = action === 'APPROVE' && !isFinalStep;
      const nextStatus = action === 'APPROVE'
        ? isFinalStep ? 'APPROVED' : 'REVIEWED'
        : 'REJECTED';
      const nextStep = advancesToNextApprover ? steps[currentIndex + 1] : undefined;
      await tx.approvalInstance.update({
        where: { id: instance.id },
        data: {
          status: advancesToNextApprover ? 'UNDER_REVIEW' : nextStatus,
          currentStep: nextStep?.stepNo ?? instance.currentStep,
          completedAt: advancesToNextApprover ? null : now,
        },
      });
      const updated = await tx.dailyReport.update({
        where: { id: reportId },
        data: {
          approvalStatus: nextStatus,
          approvedAt: action === 'APPROVE' && isFinalStep ? now : null,
        },
      });

      // Trigger incentive workflow when report is fully approved
      if (action === 'APPROVE' && isFinalStep) {
        // Run outside transaction to avoid timeout on large incentive processing
        setImmediate(() => {
          ReportIncentiveService.triggerIncentiveWorkflow(reportId, report.preparedById).catch(
            (err) => console.error('[IncentiveWorkflow] Failed to trigger for report', reportId, err)
          );
        });
      }

      await tx.auditLog.create({
        data: {
          userId: approverUserId,
          action: `REPORT_${action}`,
          entityType: 'DailyReport',
          entityId: reportId,
          preState: JSON.stringify({ approvalStatus: report.approvalStatus }),
          postState: JSON.stringify({ approvalStatus: nextStatus, remarks }),
          ipAddress: '127.0.0.1',
        },
      });
      return updated;
    });
  }

  static async getDailyReportAnalytics(projectId: string, userId: string, roleId: string) {
    const scopeFilter = await PermissionService.dailyReportScopeFilter(userId, roleId);
    if (!scopeFilter) throw new Error('You do not have permission to view daily reports');

    const chartKeys = {
      production: 'report.daily.chart.production.view',
      workforce: 'report.daily.chart.workforce.view',
      equipment: 'report.daily.chart.equipment.view',
    } as const;
    const [productionScope, workforceScope, equipmentScope] = await Promise.all([
      PermissionService.dailyReportScopeFilter(userId, roleId, chartKeys.production),
      PermissionService.dailyReportScopeFilter(userId, roleId, chartKeys.workforce),
      PermissionService.dailyReportScopeFilter(userId, roleId, chartKeys.equipment),
    ]);
    const periodStart = new Date();
    periodStart.setDate(periodStart.getDate() - 30);
    periodStart.setHours(0, 0, 0, 0);

    if (!productionScope && !workforceScope && !equipmentScope) {
      return { periodStart, charts: { production: null, workforce: null, equipment: null } };
    }

    const [productionReports, workforceReports, equipmentReports] = await Promise.all([
      productionScope
        ? prisma.dailyReport.findMany({
            where: { projectId, reportDate: { gte: periodStart }, AND: [scopeFilter, productionScope] },
            select: { productionLogs: { select: { activityName: true, quantityExecuted: true, unit: true } } },
          })
        : Promise.resolve(null),
      workforceScope
        ? prisma.dailyReport.findMany({
            where: { projectId, reportDate: { gte: periodStart }, AND: [scopeFilter, workforceScope] },
            select: { manpowerLogs: { select: { tradeName: true, totalManHours: true } } },
          })
        : Promise.resolve(null),
      equipmentScope
        ? prisma.dailyReport.findMany({
            where: { projectId, reportDate: { gte: periodStart }, AND: [scopeFilter, equipmentScope] },
            select: {
              equipmentLogs: {
                include: { equipment: { select: { assetCode: true, modelName: true } } },
              },
            },
          })
        : Promise.resolve(null),
    ]);

    const aggregate = <T extends { label: string; value: number; unit?: string }>(
      values: T[]
    ) => {
      const totals = new Map<string, T>();
      for (const value of values) {
        const key = `${value.label}|${value.unit || ''}`;
        const current = totals.get(key);
        totals.set(key, current
          ? { ...current, value: current.value + value.value }
          : value);
      }
      return Array.from(totals.values()).sort((a, b) => b.value - a.value).slice(0, 6);
    };

    return {
      periodStart,
      charts: {
        production: productionReports
          ? aggregate(productionReports.flatMap((report) => report.productionLogs.map((log) => ({
              label: log.activityName,
              value: log.quantityExecuted,
              unit: log.unit,
            }))))
          : null,
        workforce: workforceReports
          ? aggregate(workforceReports.flatMap((report) => report.manpowerLogs.map((log) => ({
              label: log.tradeName,
              value: log.totalManHours,
              unit: 'man-hours',
            }))))
          : null,
        equipment: equipmentReports
          ? aggregate(equipmentReports.flatMap((report) => report.equipmentLogs.map((log) => ({
              label: `${log.equipment.assetCode} - ${log.equipment.modelName}`,
              value: log.workingHours,
              unit: 'working hours',
            }))))
          : null,
      },
    };
  }

  // Offline Delta Sync Endpoint (Processes a queue of offline reports)
  static async processOfflineSyncQueue(
    reports: DailyReportSubmissionDTO[],
    userId: string
  ) {
    const results = [];
    for (const reportData of reports) {
      try {
        const synced = await this.submitDailyReport(reportData, userId);
        results.push({
          date: reportData.reportDate,
          status: 'SYNCED',
          reportId: synced?.id,
        });
      } catch (err: any) {
        results.push({
          date: reportData.reportDate,
          status: 'ERROR',
          error: err.message,
        });
      }
    }
    return results;
  }
}
