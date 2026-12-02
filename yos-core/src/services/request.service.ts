import prisma from '../prisma';
import { randomUUID } from 'crypto';
import { logAudit } from '../middleware/auth';
import { PermissionService } from './permission.service';

export interface CreateRequestDTO {
  projectId?: string;
  departmentId: string;
  category: 'MATERIAL' | 'MANPOWER' | 'EQUIPMENT' | 'FUEL' | 'SPARE_PARTS' | 'PAYMENT' | 'WORKSHOP';
  estimatedAmount: number;
  justification: string;
  isUrgent?: boolean;
  requiredDate?: string;
  items: Array<{
    description: string;
    quantity: number;
    unit: string;
    estimatedUnitCost?: number;
  }>;
}

export class RequestService {
  // Create a new requisition
  static async createRequest(data: CreateRequestDTO, requestedById: string) {
    if (!Number.isFinite(data.estimatedAmount) || data.estimatedAmount < 0) {
      throw new Error('Request amount must be a non-negative number');
    }

    const user = await prisma.user.findUnique({
      where: { id: requestedById },
      include: { department: true, role: true },
    });
    if (!user || !user.isActive) throw new Error('Active requesting user not found');

    const validUserId = user.id;
    const validDeptId = data.departmentId || user.departmentId;
    const department = await prisma.department.findUnique({ where: { id: validDeptId } });
    if (!department) throw new Error('Request department not found');

    const createScopes = [
      validDeptId === user.departmentId
        ? PermissionService.hasPermission(user.roleId, 'request.create', 'OWN', user.id)
        : Promise.resolve(false),
      data.projectId
        ? PermissionService.hasPermission(user.roleId, 'request.create', 'PROJECT', data.projectId)
        : Promise.resolve(false),
      PermissionService.hasPermission(user.roleId, 'request.create', 'DEPARTMENT', validDeptId),
      PermissionService.hasPermission(user.roleId, 'request.create', 'WING', department.wing),
      PermissionService.hasPermission(user.roleId, 'request.create', 'COMPANY'),
    ];
    if (!(await Promise.all(createScopes)).some(Boolean)) {
      throw new Error('Insufficient permission: role is not granted request.create for this request');
    }

    const itemsList = data.items && data.items.length > 0
      ? data.items
      : [{ description: data.justification || 'General Store Requisition', quantity: 1, unit: 'LS', estimatedUnitCost: data.estimatedAmount }];

    const referenceNo = `REQ-${new Date().getFullYear()}-${randomUUID().replace(/-/g, '').toUpperCase()}`;

    // ApprovalRoute is the canonical routing engine. Prefer higher configured
    // priority, then the most specific matching scope, then the newest version.
    const routeCandidates = await prisma.approvalRoute.findMany({
      where: {
        category: data.category,
        minAmount: { lte: data.estimatedAmount },
        maxAmount: { gte: data.estimatedAmount },
        active: true,
        AND: [
          { OR: data.projectId ? [{ projectId: data.projectId }, { projectId: null }] : [{ projectId: null }] },
          { OR: [{ departmentId: validDeptId }, { departmentId: null }] },
          { OR: [{ wing: department.wing }, { wing: null }] },
        ],
      },
      include: { steps: { include: { approverRole: { select: { hierarchyLevel: true, roleName: true } } }, orderBy: { stepNo: 'asc' } } },
      orderBy: [{ priority: 'desc' }, { version: 'desc' }],
    });
    const route = routeCandidates.sort((a, b) => {
      const priority = b.priority - a.priority;
      if (priority) return priority;
      const specificity = (Number(!!b.projectId) - Number(!!a.projectId))
        || (Number(!!b.departmentId) - Number(!!a.departmentId))
        || (Number(!!b.wing) - Number(!!a.wing));
      return specificity || b.version - a.version;
    })[0];
    if (!route || route.steps.length === 0) {
      throw new Error(`No active approval route with steps is configured for ${data.category} requests in this scope and amount range.`);
    }
    if (route.steps.some((step) => step.mode === 'PARALLEL')) {
      throw new Error(`Approval route ${route.code} has a parallel step, but the current route-step model supports one approver role per step. Configure this route sequentially before submitting.`);
    }
    const targetRoleLevel = route.steps[0].approverRole.hierarchyLevel;
    return prisma.$transaction(async (tx) => {
      const request = await tx.request.create({
        data: {
          referenceNo,
          projectId: data.projectId,
          departmentId: validDeptId,
          category: data.category,
          estimatedAmount: data.estimatedAmount,
          justification: data.justification,
          requestedById: validUserId,
          isUrgent: data.isUrgent || false,
          currentStatus: 'SUBMITTED',
          currentTierLevel: targetRoleLevel,
          requiredDate: data.requiredDate ? new Date(data.requiredDate) : undefined,
          items: {
            create: itemsList.map((item) => ({
              description: item.description,
              quantity: item.quantity,
              unit: item.unit,
              estimatedUnitCost: item.estimatedUnitCost,
              totalCost: item.estimatedUnitCost ? item.quantity * item.estimatedUnitCost : undefined,
            })),
          },
        },
        include: { items: true, requestedBy: true },
      });

      // Log initial submission in approval history (existing behavior)
      await tx.approvalHistory.create({
        data: {
          requestId: request.id,
          actionById: validUserId,
          actionType: 'SUBMIT',
          remarks: 'Initial requisition submission',
        },
      });

      // Additive: create ApprovalInstance linked to this request (§8)
      if (route) {
        const firstStep = route.steps[0];
        await tx.approvalInstance.create({
          data: {
            requestId: request.id,
            routeId: route.id,
            routeVersion: route.version,
            status: 'UNDER_REVIEW',
            currentStep: firstStep ? firstStep.stepNo : 1,
            startedAt: new Date(),
          },
        });
      }

      // Notify every active user whose role can review or approve this request
      // under the same scope rules used by processApprovalAction.
      const firstStep = route.steps[0];
      const recipients = await tx.user.findMany({
        where: { isActive: true, id: { not: validUserId }, roleId: firstStep.approverRoleId },
        select: { id: true },
      });
      if (recipients.length) {
        await tx.notification.createMany({
          data: recipients.map(({ id }) => ({
            userId: id,
            type: 'REQUEST_APPROVAL_NEEDED',
            message: `Request ${request.referenceNo} (${request.category}) is awaiting review.`,
            linkEntityType: 'Request',
            linkEntityId: request.id,
          })),
        });
      }

      await tx.auditLog.create({
        data: {
          userId: validUserId,
          action: 'SUBMIT_REQUEST',
          entityType: 'Request',
          entityId: request.id,
          postState: JSON.stringify(request),
          ipAddress: '127.0.0.1',
        },
      });
      return request;
    }, { maxWait: 15000, timeout: 30000 });
  }

  // Multi-tier approval action (Review, Recommend, Approve, Return, Reject)
  static async processApprovalAction(
    requestId: string,
    action: 'REVIEW' | 'RECOMMEND' | 'APPROVE' | 'REJECT' | 'RETURN',
    approverUserId: string,
    remarks?: string
  ) {
    const request = await prisma.request.findUnique({
      where: { id: requestId },
      include: { requestedBy: true, department: true },
    });
    if (!request) throw new Error('Requisition not found');

    const approver = await prisma.user.findUnique({
      where: { id: approverUserId },
      include: { role: true, department: true },
    });
    if (!approver || !approver.isActive) throw new Error('Active approver not found');
    if (action === 'APPROVE' && request.requestedById === approverUserId) {
      throw new Error('Violation of SoD Rule: You cannot approve your own requisition. It must be elevated.');
    }
    if ((action === 'REJECT' || action === 'RETURN') && !remarks?.trim()) {
      throw new Error(`A reason is required to ${action.toLowerCase()} a requisition.`);
    }

    const permissionKey = action === 'APPROVE' ? 'request.approve' : 'request.review';
    const permissionScopes = [
      request.projectId
        ? PermissionService.hasPermission(approver.roleId, permissionKey, 'PROJECT', request.projectId)
        : Promise.resolve(false),
      PermissionService.hasPermission(approver.roleId, permissionKey, 'DEPARTMENT', request.departmentId),
      PermissionService.hasPermission(approver.roleId, permissionKey, 'WING', request.department.wing),
      PermissionService.hasPermission(approver.roleId, permissionKey, 'COMPANY'),
    ];
    if (!(await Promise.all(permissionScopes)).some(Boolean)) {
      throw new Error(`Insufficient permission: role is not granted ${permissionKey} for this request`);
    }

    return prisma.$transaction(async (tx) => {
      const instance = await tx.approvalInstance.findFirst({
        where: { requestId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (!instance) throw new Error('Requisition has no active approval instance.');

      const route = await tx.approvalRoute.findUnique({
        where: { id: instance.routeId },
        include: { steps: { include: { approverRole: { select: { hierarchyLevel: true, roleName: true } } }, orderBy: { stepNo: 'asc' } } },
      });
      if (!route || route.version !== instance.routeVersion) {
        throw new Error('The approval route version for this requisition is unavailable.');
      }
      const step = route.steps.find((candidate) => candidate.stepNo === instance.currentStep);
      if (!step) throw new Error('The active approval step is not configured.');
      if (step.mode === 'PARALLEL') {
        throw new Error('This approval step is configured as parallel, which the current one-role-per-step model cannot process.');
      }
      if (step.approverRoleId !== approver.roleId) {
        throw new Error(`This requisition is awaiting action from ${step.approverRole.roleName}, not ${approver.role.roleName}.`);
      }

      const nextStep = route.steps.find((candidate) => candidate.stepNo > step.stepNo);
      if (action === 'APPROVE' && nextStep) {
        throw new Error('This is an intermediate route step. Review or recommend it; approval is reserved for the final configured step.');
      }
      if ((action === 'REVIEW' || action === 'RECOMMEND') && !nextStep) {
        throw new Error('This is the final route step. Approve, return, or reject the requisition.');
      }

      if (action === 'APPROVE') {
        if (!Number.isFinite(request.estimatedAmount) || request.estimatedAmount < 0) {
          throw new Error('Request amount is invalid and cannot be approved');
        }
        const roleLimit =
          (await PermissionService.getFinancialLimit(approver.roleId, request.category)) ??
          (await PermissionService.getFinancialLimit(approver.roleId, 'REQUEST'));
        const configuredLimits = [roleLimit, step.approvalLimit].filter((limit): limit is number => limit !== null);
        if (configuredLimits.length === 0) throw new Error(`No financial limit is configured for ${approver.role.roleName} or this route step`);
        const effectiveLimit = Math.min(...configuredLimits);
        if (request.estimatedAmount > effectiveLimit) {
          throw new Error(`Request amount ETB ${request.estimatedAmount.toLocaleString()} exceeds ${approver.role.roleName}'s configured approval limit of ETB ${effectiveLimit.toLocaleString()}`);
        }
      }

      const terminal = action === 'REJECT' || action === 'RETURN' || action === 'APPROVE';
      const nextStatus = action === 'REJECT' ? 'REJECTED'
        : action === 'RETURN' ? 'RETURNED'
          : action === 'APPROVE' ? 'APPROVED'
            : 'UNDER_REVIEW';

      const claimed = await tx.approvalInstance.updateMany({
        where: { id: instance.id, currentStep: instance.currentStep, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
        data: {
          currentStep: !terminal && nextStep ? nextStep.stepNo : instance.currentStep,
          status: nextStatus,
          completedAt: terminal ? new Date() : null,
        },
      });
      if (claimed.count !== 1) throw new Error('This approval step was already processed. Refresh the requisition and try again.');

      const updated = await tx.request.update({
        where: { id: requestId },
        data: {
          currentStatus: nextStatus,
          currentTierLevel: nextStep && !terminal ? nextStep.approverRole.hierarchyLevel : request.currentTierLevel,
        },
      });
      await tx.approvalHistory.create({
        data: { requestId, actionById: approverUserId, actionType: action, remarks },
      });
      if (!terminal && nextStep) {
        const nextRecipients = await tx.user.findMany({
          where: { isActive: true, id: { not: approverUserId }, roleId: nextStep.approverRoleId },
          select: { id: true },
        });
        if (nextRecipients.length) {
          await tx.notification.createMany({
            data: nextRecipients.map(({ id }) => ({
              userId: id,
              type: 'REQUEST_APPROVAL_NEEDED',
              message: `Request ${request.referenceNo} (${request.category}) is awaiting your review.`,
              linkEntityType: 'Request',
              linkEntityId: request.id,
            })),
          });
        }
      }      await tx.approvalStepAction.create({
        data: {
          instanceId: instance.id,
          stepNo: instance.currentStep,
          approverId: approverUserId,
          action,
          comment: remarks,
          actedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          userId: approverUserId,
          action: `REQUEST_${action}`,
          entityType: 'Request',
          entityId: requestId,
          preState: JSON.stringify({ id: request.id, status: request.currentStatus, currentStep: instance.currentStep }),
          postState: JSON.stringify({ status: nextStatus, currentStep: nextStep && !terminal ? nextStep.stepNo : instance.currentStep, remarks }),
          ipAddress: '127.0.0.1',
        },
      });
      return updated;
    }, { maxWait: 15000, timeout: 30000 });
  }
  // Get active requests with status & history
  static async listRequests(userId?: string, hierarchyLevel: number = 11) {
    if (hierarchyLevel >= 5 || !userId) {
      return prisma.request.findMany({
        include: {
          items: true,
          requestedBy: { select: { fullName: true, username: true } },
          project: { select: { projectCode: true, projectName: true } },
          approvalHistory: { include: { actionBy: { select: { fullName: true, role: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    return prisma.request.findMany({
      where: { requestedById: userId },
      include: {
        items: true,
        project: { select: { projectCode: true, projectName: true } },
        approvalHistory: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
