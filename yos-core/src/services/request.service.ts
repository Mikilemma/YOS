import { Prisma } from '@prisma/client';
import prisma from '../prisma';
import { randomUUID } from 'crypto';
import { logAudit } from '../middleware/auth';
import { PermissionService } from './permission.service';

export interface CreateRequestDTO {
  projectId?: string;
  departmentId: string;
  category: 'MATERIAL' | 'MANPOWER' | 'EQUIPMENT' | 'FUEL' | 'SPARE_PARTS' | 'PAYMENT' | 'WORKSHOP' | 'ADMINISTRATIVE' | 'EQUIPMENT_MOBILIZATION' | 'EQUIPMENT_PROCUREMENT' | 'WORKSHOP_MATERIAL' | 'BUDGET_REVISION';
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

function reviewRoles(steps:{stepNo:number;mode:string;approverRoleId:string}[], stepNo:number) {
  const index=steps.findIndex(s=>s.stepNo===stepNo);
  const roles=[steps[index].approverRoleId];
  if(steps[index].mode==='PARALLEL') for(const step of steps.slice(index+1)){if(step.mode!=='PARALLEL')break;roles.push(step.approverRoleId);}
  return roles;
}

export class RequestService {
  static async scope(userId:string, permission:string, includeOwn=false):Promise<Prisma.RequestWhereInput> {
    const user=await prisma.user.findFirstOrThrow({where:{id:userId,isActive:true},include:{department:true,assignments:{where:{isActive:true},select:{projectId:true}}}});
    const grants=await PermissionService.resolveGrants(user.roleId);
    const legacy=permission.replace('module.approvals.','request.');
    const filters:Prisma.RequestWhereInput[]=includeOwn?[{requestedById:userId}]:[];
    for(const g of grants.filter(g=>g.key===permission || g.key===legacy)){
      if(g.scopeType==='COMPANY')return {};
      if(g.scopeType==='OWN') filters.push({requestedById:userId});
      if(g.scopeType==='PROJECT') filters.push({projectId:{in:user.assignments.map(a=>a.projectId).filter(id=>!g.scopeValue || id===g.scopeValue)}});
      if(g.scopeType==='DEPARTMENT') filters.push({departmentId:g.scopeValue || user.departmentId});
      if(g.scopeType==='WING') filters.push({department:{wing:g.scopeValue || user.department.wing}});
    }
    return {OR:filters};
  }
  // Create a new requisition
  static async createRequest(data: CreateRequestDTO, requestedById: string, revisionBudgetId?: string) {
    if ((data.category === 'BUDGET_REVISION') !== Boolean(revisionBudgetId)) throw new Error('Use the project budget revision form.');
    if (!data.justification?.trim()) throw new Error('Enter a justification.');
    if (!Number.isFinite(data.estimatedAmount) || data.estimatedAmount < 0) {
      throw new Error('Request amount must be a non-negative number');
    }

    const user = await prisma.user.findUnique({
      where: { id: requestedById },
      include: { department: true, role: true, assignments:{where:{isActive:true},select:{projectId:true}} },
    });
    if (!user || !user.isActive) throw new Error('Active requesting user not found');

    const validUserId = user.id;
    const validDeptId = data.departmentId || user.departmentId;
    const department = await prisma.department.findUnique({ where: { id: validDeptId } });
    if (!department) throw new Error('Request department not found');

    const grants=(await PermissionService.resolveGrants(user.roleId)).filter(g=>['request.create','module.approvals.create'].includes(g.key));
    const assigned=data.projectId && user.assignments.some(a=>a.projectId===data.projectId);
    const allowed=grants.some(g=>{
      if(g.scopeType==='COMPANY') return true;
      if(g.scopeType==='PROJECT') return assigned && (!g.scopeValue || g.scopeValue===data.projectId);
      if(g.scopeType==='OWN') return validDeptId===user.departmentId && (!data.projectId || assigned);
      if(g.scopeType==='DEPARTMENT') return validDeptId===(g.scopeValue || user.departmentId);
      return g.scopeType==='WING' && department.wing===(g.scopeValue || user.department.wing);
    });
    if(!allowed) throw new Error('Insufficient permission to create a requisition in this scope.');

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
    if (route.steps[route.steps.length-1].mode === 'PARALLEL') throw new Error('Configure a sequential final approver after parallel reviews.');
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
        include: { items: true, requestedBy: { select: { id: true, fullName: true, username: true } } },
      });

      if (revisionBudgetId) {
        const budget=await tx.projectBudget.findFirstOrThrow({where:{id:revisionBudgetId,projectId:data.projectId}});
        const fromVersion=await tx.budgetRevision.count({where:{budgetId:budget.id,approvedById:{not:null}}});
        await tx.budgetRevision.create({data:{budgetId:budget.id,requestId:request.id,fromVersion,toVersion:fromVersion+1,previousAmount:budget.revisedAmount ?? budget.approvedAmount,newAmount:data.estimatedAmount,reason:data.justification,requestedById}});
      }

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
        where: { isActive: true, id: { not: validUserId }, roleId: {in: reviewRoles(route.steps,firstStep.stepNo)} },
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
    if (!['REVIEW','RECOMMEND','APPROVE','RETURN','REJECT'].includes(action)) throw new Error('Unsupported requisition action');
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

    const permissionKey=action==='APPROVE'?'module.approvals.approve':'module.approvals.review';
    const record=await prisma.request.findFirst({where:{id:requestId,AND:[await this.scope(approverUserId,permissionKey)]},select:{id:true}});
    if(!record) throw new Error('Insufficient permission for this requisition.');

    return prisma.$transaction(async (tx) => {
      const instance = await tx.approvalInstance.findFirst({
        where: { requestId, status: { in: ['SUBMITTED', 'UNDER_REVIEW','ESCALATED'] } },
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
      const index=route.steps.findIndex(s=>s.stepNo===instance.currentStep);
      if(index<0) throw new Error('Active approval step is unavailable.');
      const group=[route.steps[index]];
      if(group[0].mode==='PARALLEL') {
        for(const s of route.steps.slice(index+1)){if(s.mode!=='PARALLEL') break;group.push(s);}
      }
      const actions=await tx.approvalStepAction.findMany({where:{instanceId:instance.id,action:{in:['REVIEW','RECOMMEND']}},select:{stepNo:true}});
      const outstanding=group.filter(s=>!actions.some(a=>a.stepNo===s.stepNo));
      const step=outstanding.find(s=>s.approverRoleId===approver.roleId);
      if(!step) throw new Error('Your role has no outstanding review at this step.');
      const nextStep=route.steps[index+group.length];
      const groupComplete=outstanding.length===1;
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
        where: { id: instance.id, currentStep: instance.currentStep, actionVersion:instance.actionVersion, status: { in: ['SUBMITTED', 'UNDER_REVIEW','ESCALATED'] } },
        data: {
          actionVersion:{increment:1},
          ...(groupComplete ? {stepStartedAt:new Date(),escalatedAt:null} : {}),
          currentStep: !terminal && groupComplete && nextStep ? nextStep.stepNo : instance.currentStep,
          status: nextStatus,
          completedAt: terminal ? new Date() : null,
        },
      });
      if (claimed.count !== 1) throw new Error('This approval step was already processed. Refresh the requisition and try again.');

      if (request.category==='BUDGET_REVISION' && action==='APPROVE') {
        const revision=await tx.budgetRevision.findFirstOrThrow({where:{requestId},include:{budget:true}});
        const currentVersion=await tx.budgetRevision.count({where:{budgetId:revision.budgetId,approvedById:{not:null}}});
        if (currentVersion!==revision.fromVersion || (revision.budget.revisedAmount ?? revision.budget.approvedAmount)!==revision.previousAmount) throw new Error('The approved budget changed. Return this revision and submit an updated proposal.');
        if(revision.newAmount===null) throw new Error('Revision amount missing.');
        await tx.projectBudget.update({where:{id:revision.budgetId},data:{revisedAmount:revision.newAmount,status:'REVISED'}});
        await tx.budgetRevision.update({where:{id:revision.id},data:{approvedById:approverUserId}});
      }
      const updated = await tx.request.update({
        where: { id: requestId },
        data: {
          currentStatus: nextStatus,
          currentTierLevel: nextStep && groupComplete && !terminal ? nextStep.approverRole.hierarchyLevel : request.currentTierLevel,
        },
      });
      await tx.approvalHistory.create({
        data: { requestId, actionById: approverUserId, actionType: action, remarks },
      });
      if (!terminal && groupComplete && nextStep) {
        const nextRecipients = await tx.user.findMany({
          where: { isActive: true, id: { not: approverUserId }, roleId: {in: reviewRoles(route.steps,nextStep.stepNo)} },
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
      }
      await tx.approvalStepAction.create({
        data: {
          instanceId: instance.id,
          stepNo: step.stepNo,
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
  static async listRequests(userId:string) {
    return prisma.request.findMany({
      where: await this.scope(userId,'module.approvals.view',true),
      include:{items:true,attachments:{select:{id:true,fileName:true}},requestedBy:{select:{id:true,fullName:true}},
        project:{select:{projectCode:true,projectName:true}}, approvalHistory:{include:{actionBy:{select:{fullName:true}}}},
        approvalInstances:{orderBy:{createdAt:'desc'},take:1,include:{route:{include:{steps:{orderBy:{stepNo:'asc'},include:{approverRole:{select:{roleName:true}}}}}},actions:{select:{stepNo:true,action:true}}}},
      },orderBy:{createdAt:'desc'},
    });
  }
}
