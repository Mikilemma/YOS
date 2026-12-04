import prisma from '../prisma';
import { Prisma } from '@prisma/client';

export type ScopeType = 'OWN' | 'PROJECT' | 'DEPARTMENT' | 'WING' | 'COMPANY';
export type PermissionAction = 'V' | 'C' | 'E' | 'U' | 'D' | 'S' | 'R' | 'A' | 'X' | 'P' | '-';

export interface PermissionGrant {
  key: string;
  module: string;
  scopeType: ScopeType;
  scopeValue: string | null;
  granted: boolean;
}

export interface EffectiveAccess {
  allowed: boolean;
  reason?: string;
  scope: ScopeType;
  scopeValue: string | null;
  matchedGrant: PermissionGrant | null;
}

export interface RoleGrantInput {
  permissionKey: string;
  scopeType: ScopeType;
  scopeValue?: string | null;
}

export class PermissionService {
  private static readonly LEGACY_PERMISSION_ALIASES: Record<string, string> = {
    'module.daily_report.view': 'report.daily.view',
    'module.daily_report.create': 'report.daily.create',
    'module.daily_report.submit': 'report.daily.submit',
    'module.daily_report.review': 'report.daily.review',
    'module.daily_report.approve': 'report.daily.approve',
    'module.daily_report.export': 'report.daily.export',
  };

  private static readonly ACTION_KEY_MAP: Record<PermissionAction, string> = {
    V: 'view',
    C: 'create',
    E: 'edit',
    U: 'update',
    D: 'delete',
    S: 'submit',
    R: 'review',
    A: 'approve',
    X: 'configure',
    P: 'export',
    '-': 'none',
  };

  // ------------------------------------------------------------------
  // §4.1 Access model: effective_access = role_permissions ∩ scope ∩ authority
  // ------------------------------------------------------------------
  static async resolveGrants(roleId: string): Promise<PermissionGrant[]> {
    const now = new Date();
    const rows = await prisma.rolePermission.findMany({
      where: {
        roleId,
        granted: true,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
      },
      include: { permission: true },
    });

    return rows.map((rp) => ({
      key: rp.permission.key,
      module: rp.permission.module,
      scopeType: rp.scopeType as ScopeType,
      scopeValue: rp.scopeValue,
      granted: rp.granted,
    }));
  }

  static effectivePermissionKeys(grants: PermissionGrant[]): string[] {
    const keys = new Set(grants.map((grant) => grant.key));
    for (const [moduleKey, legacyKey] of Object.entries(this.LEGACY_PERMISSION_ALIASES)) {
      if (keys.has(legacyKey)) keys.add(moduleKey);
    }
    return Array.from(keys);
  }

  private static equivalentPermissionKeys(permissionKey: string): string[] {
    const legacyKey = this.LEGACY_PERMISSION_ALIASES[permissionKey];
    if (legacyKey) return [permissionKey, legacyKey];

    const moduleKey = Object.keys(this.LEGACY_PERMISSION_ALIASES).find(
      (key) => this.LEGACY_PERMISSION_ALIASES[key] === permissionKey
    );
    return moduleKey ? [permissionKey, moduleKey] : [permissionKey];
  }

  // Check whether a role holds a permission key within an optional scope.
  // scopeType/scopeValue narrow the grant: COMPANY matches any scope; narrower
  // scopes only match grants at that level or COMPANY.
  static async hasPermission(
    roleId: string,
    permissionKey: string,
    scopeType?: ScopeType,
    scopeValue?: string
  ): Promise<boolean> {
    const grants = await this.resolveGrants(roleId);
    const equivalentKeys = this.equivalentPermissionKeys(permissionKey);

    const match = grants.find((g) => {
      if (!equivalentKeys.includes(g.key) || !g.granted) return false;
      return this.grantCoversScope(g, scopeType, scopeValue);
    });

    return !!match;
  }

  static async dailyReportScopeFilter(
    userId: string,
    roleId: string,
    permissionKey = 'module.daily_report.view'
  ): Promise<Prisma.DailyReportWhereInput | null> {
    const grants = await this.resolveGrants(roleId);
    const equivalentKeys = this.equivalentPermissionKeys(permissionKey);
    const matchingGrants = grants.filter((grant) => equivalentKeys.includes(grant.key) && grant.granted);
    if (!matchingGrants.length) return null;
    if (matchingGrants.some((grant) => grant.scopeType === 'COMPANY')) return {};

    const assignedProjectIds = new Set(
      (await prisma.projectAssignment.findMany({
        where: { userId, isActive: true },
        select: { projectId: true },
      })).map((assignment) => assignment.projectId)
    );
    const filters: Prisma.DailyReportWhereInput[] = matchingGrants.map((grant) => {
      switch (grant.scopeType) {
        case 'OWN':
          return { preparedById: userId };
        case 'PROJECT':
          return {
            projectId: {
              in: Array.from(assignedProjectIds).filter(
                (projectId) => !grant.scopeValue || grant.scopeValue === projectId
              ),
            },
          };
        case 'DEPARTMENT':
          return grant.scopeValue
            ? { preparedBy: { is: { departmentId: grant.scopeValue } } }
            : {};
        case 'WING':
          return grant.scopeValue
            ? { preparedBy: { is: { department: { is: { wing: grant.scopeValue } } } } }
            : {};
        case 'COMPANY':
          return {};
      }
    });

    return filters.some((filter) => Object.keys(filter).length === 0)
      ? {}
      : { OR: filters };
  }

  // Advisory only: roles whose approval grants cannot currently be satisfied
  // for this project. Route configuration is never blocked by this.
  static async approverWarnings(
    projectId: string,
    permissionKey: string,
    category: 'DAILY_REPORT' | 'INCENTIVE'
  ): Promise<Array<{ roleId: string; warning: string }>> {
    const [roles, assignments] = await Promise.all([
      prisma.role.findMany({
        orderBy: { hierarchyLevel: 'asc' },
        select: {
          id: true,
          users: {
            where: { isActive: true },
            select: { id: true, departmentId: true, department: { select: { wing: true } } },
          },
        },
      }),
      prisma.projectAssignment.findMany({
        where: { projectId, isActive: true, user: { isActive: true } },
        select: {
          userId: true,
          user: { select: { departmentId: true, department: { select: { wing: true } } } },
        },
      }),
    ]);
    const assignedUserIds = new Set(assignments.map((assignment) => assignment.userId));
    // Daily-report scope is matched against the report author, incentive scope
    // against the acting approver, so the candidates for narrow scopes differ.
    const narrowScopeCandidates = category === 'DAILY_REPORT'
      ? assignments.map((assignment) => assignment.user)
      : null;
    const keys = this.equivalentPermissionKeys(permissionKey);
    const warnings: Array<{ roleId: string; warning: string }> = [];

    for (const role of roles) {
      const grants = (await this.resolveGrants(role.id)).filter(
        (grant) => grant.granted && keys.includes(grant.key)
      );
      if (!grants.length) continue;
      if (!role.users.length) {
        warnings.push({ roleId: role.id, warning: 'No active user holds this role.' });
        continue;
      }

      const candidates = narrowScopeCandidates ?? role.users;
      const canAct = grants.some((grant) => {
        switch (grant.scopeType) {
          case 'COMPANY':
            return true;
          case 'PROJECT':
            return (
              (!grant.scopeValue || grant.scopeValue === projectId) &&
              role.users.some((user) => assignedUserIds.has(user.id))
            );
          case 'DEPARTMENT':
            return candidates.some((user) => !grant.scopeValue || user.departmentId === grant.scopeValue);
          case 'WING':
            return candidates.some((user) => !grant.scopeValue || user.department?.wing === grant.scopeValue);
          default:
            return false;
        }
      });

      if (!canAct) {
        warnings.push({ roleId: role.id, warning: 'No active user with this role can approve for this project.' });
      }
    }

    return warnings;
  }

  private static grantCoversScope(
    grant: Pick<PermissionGrant, 'scopeType' | 'scopeValue'>,
    scopeType?: ScopeType,
    scopeValue?: string | null
  ): boolean {
    if (!scopeType) return true;
    if (grant.scopeType === 'COMPANY') return true;
    if (grant.scopeType !== scopeType) return false;
    if (!grant.scopeValue) return true;
    return !!scopeValue && grant.scopeValue === scopeValue;
  }

  // Full effective-access evaluation for an action on a record.
  static async effectiveAccess(
    userId: string,
    roleId: string,
    hierarchyLevel: number,
    wing: string,
    departmentId: string,
    permissionKey: string,
    action: PermissionAction,
    scopeType: ScopeType = 'PROJECT',
    scopeValue: string | null = null,
    amount?: number
  ): Promise<EffectiveAccess> {
    const grants = await this.resolveGrants(roleId);
    const equivalentKeys = this.equivalentPermissionKeys(permissionKey);
    let grant = grants.find(
      (g) =>
        equivalentKeys.includes(g.key) &&
        g.granted &&
        this.grantCoversScope(g, scopeType, scopeValue)
    );

    // §4.8 Delegation: if the user holds an active delegation for this key, allow
    // even without a role grant. Checked first so delegated users aren't blocked
    // by a missing grant.
    if (!grant) {
      const now=new Date();
      const delegations=await prisma.delegation.findMany({where:{toUserId:userId,fromUser:{isActive:true},scope:{in:[...equivalentKeys,'ALL']},startsAt:{lte:now},endsAt:{gte:now}},include:{fromUser:{include:{department:true,assignments:{where:{isActive:true}}}}}});
      for(const delegation of delegations){
        const principal=delegation.fromUser;
        const principalGrants=await this.resolveGrants(principal.roleId);
        grant=principalGrants.find(g=>{
          if(!equivalentKeys.includes(g.key) || !this.grantCoversScope(g,scopeType,scopeValue))return false;
          if(g.scopeType==='COMPANY')return true;
          if(g.scopeType==='OWN')return scopeValue===principal.id;
          if(g.scopeType==='DEPARTMENT')return scopeValue===(g.scopeValue || principal.departmentId);
          if(g.scopeType==='WING')return scopeValue===(g.scopeValue || principal.department.wing);
          return principal.assignments.some(a=>a.projectId===scopeValue);
        });
        if(grant) break;
      }
    }
    if (!grant) {
      return {
        allowed: false,
        reason: `No permission grant for key "${permissionKey}" on role ${roleId}`,
        scope: 'COMPANY',
        scopeValue: null,
        matchedGrant: null,
      };
    }

    const keyAction = permissionKey.split('.').pop();
    const knownActions = Object.values(this.ACTION_KEY_MAP);
    if (knownActions.includes(keyAction || '') && keyAction !== this.ACTION_KEY_MAP[action]) {
      return {
        allowed: false,
        reason: `Permission "${permissionKey}" does not authorize action "${action}"`,
        scope: grant.scopeType,
        scopeValue: grant.scopeValue,
        matchedGrant: grant,
      };
    }

    // §4.1 Authority intersection: financial limit for approval-type actions.
    if ((action === 'A' || action === 'S') && amount !== undefined && amount > 0) {
      const limit = await this.getFinancialLimit(roleId, 'REQUEST');
      if (limit === null || amount > limit) {
        return {
          allowed: false,
          reason: limit === null
            ? `No financial limit is configured for role ${roleId}`
            : `Amount ${amount} exceeds financial limit ${limit} for role ${roleId}`,
          scope: grant.scopeType,
          scopeValue: grant.scopeValue,
          matchedGrant: grant,
        };
      }
    }

    return {
      allowed: true,
      scope: grant.scopeType,
      scopeValue: grant.scopeValue,
      matchedGrant: grant,
    };
  }

  static async replaceRoleGrants(roleId: string, grants: RoleGrantInput[], actorId?: string, ipAddress = '127.0.0.1') {
    const role = await prisma.role.findUnique({ where: { id: roleId }, select: { id: true } });
    if (!role) throw new Error('Role not found');
    if (!Array.isArray(grants)) throw new Error('Grants must be an array');

    const allowedScopes: ScopeType[] = ['OWN', 'PROJECT', 'DEPARTMENT', 'WING', 'COMPANY'];
    const seen = new Set<string>();
    for (const grant of grants) {
      if (!grant.permissionKey || !allowedScopes.includes(grant.scopeType)) {
        throw new Error('Each grant needs a permission key and a valid scope type');
      }
      if (grant.scopeType === 'COMPANY' && grant.scopeValue) {
        throw new Error('Company-wide grants cannot have a scope value');
      }
      if (grant.scopeType !== 'COMPANY' && grant.scopeValue?.trim() === '') {
        throw new Error('Scope value cannot be empty');
      }
      const signature = `${grant.permissionKey}|${grant.scopeType}|${grant.scopeValue || ''}`;
      if (seen.has(signature)) throw new Error(`Duplicate permission grant: ${grant.permissionKey}`);
      seen.add(signature);
    }

    const permissions = await prisma.permission.findMany({
      where: { key: { in: grants.map((grant) => grant.permissionKey) } },
      select: { id: true, key: true, module: true },
    });
    const permissionIds = new Map(permissions.map((permission) => [permission.key, permission.id]));
    const missing = grants.find((grant) => !permissionIds.has(grant.permissionKey));
    if (missing) throw new Error(`Unknown permission key: ${missing.permissionKey}`);

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const previousRows = await tx.rolePermission.findMany({
        where: {
          roleId,
          granted: true,
          effectiveFrom: { lte: now },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
        },
        include: { permission: true },
      });
      const previousGrants = previousRows.map((row) => ({
        key: row.permission.key,
        module: row.permission.module,
        scopeType: row.scopeType,
        scopeValue: row.scopeValue,
        granted: row.granted,
      }));

      await tx.rolePermission.updateMany({
        where: { roleId, granted: true },
        data: { granted: false, effectiveTo: now },
      });

      for (const grant of grants) {
        const permissionId = permissionIds.get(grant.permissionKey)!;
        const existing = await tx.rolePermission.findFirst({
          where: {
            roleId,
            permissionId,
            scopeType: grant.scopeType,
            scopeValue: grant.scopeValue ?? null,
          },
        });

        if (existing) {
          await tx.rolePermission.update({
            where: { id: existing.id },
            data: {
              granted: true,
              effectiveFrom: now,
              effectiveTo: null,
            },
          });
        } else {
          await tx.rolePermission.create({
            data: {
              roleId,
              permissionId,
              scopeType: grant.scopeType,
              scopeValue: grant.scopeValue ?? null,
              granted: true,
              effectiveFrom: now,
            },
          });
        }
      }

      if (actorId) {
        await tx.auditLog.create({
          data: {
            userId: actorId,
            action: 'UPDATE_ROLE_PERMISSIONS',
            entityType: 'Role',
            entityId: roleId,
            preState: JSON.stringify(previousGrants),
            postState: JSON.stringify(grants.map((grant) => ({
              key: grant.permissionKey,
              module: permissions.find((permission) => permission.key === grant.permissionKey)?.module,
              scopeType: grant.scopeType,
              scopeValue: grant.scopeValue ?? null,
              granted: true,
            }))),
            ipAddress,
          },
        });
      }
    });

    return this.resolveGrants(roleId);
  }

  static async setFinancialLimit(
    roleId: string,
    category: string,
    maxAmount: number,
    currency = 'ETB',
    changedAt = new Date()
  ) {
    if (!Number.isFinite(maxAmount) || maxAmount < 0) {
      throw new Error('Financial limit must be a non-negative number');
    }

    const role = await prisma.role.findUnique({ where: { id: roleId }, select: { id: true } });
    if (!role) throw new Error('Role not found');

    return prisma.$transaction(async (tx) => {
      await tx.financialLimit.updateMany({
        where: {
          roleId,
          category,
          effectiveFrom: { lte: changedAt },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: changedAt } }],
        },
        data: { effectiveTo: new Date(changedAt.getTime() - 1) },
      });

      return tx.financialLimit.create({
        data: {
          roleId,
          category,
          maxAmount,
          currency,
          effectiveFrom: changedAt,
        },
      });
    });
  }

  // ------------------------------------------------------------------
  // §4.6 Financial authorization limits (data, not code)
  // ------------------------------------------------------------------
  static async getFinancialLimit(roleId: string, category: string): Promise<number | null> {
    const now = new Date();
    const row = await prisma.financialLimit.findFirst({
      where: {
        roleId,
        category,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    return row ? row.maxAmount : null;
  }

  // ------------------------------------------------------------------
  // §4.8 Delegation (time-boxed, scoped)
  // ------------------------------------------------------------------
  static async hasActiveDelegation(userId: string, permissionKey: string): Promise<boolean> {
    const now = new Date();
    const row = await prisma.delegation.findFirst({
      where: {
        toUserId: userId,
        scope: { in: [...this.equivalentPermissionKeys(permissionKey),'ALL'] },
        fromUser:{isActive:true},
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
    });
    return !!row;
  }

  static async createDelegation(data: {
    fromUserId: string;
    toUserId: string;
    scope: string;
    startsAt: Date | string;
    endsAt: Date | string;
    reason?: string;
    approvedById?: string;
  }) {
    const startsAt=new Date(data.startsAt),endsAt=new Date(data.endsAt);
    if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || startsAt>=endsAt) throw new Error('Choose an end date after the start date.');
    if (data.fromUserId===data.toUserId) throw new Error('Choose two different employees.');
    const users=await prisma.user.findMany({where:{id:{in:[data.fromUserId,data.toUserId]},isActive:true}});
    const principal=users.find(u=>u.id===data.fromUserId);
    if(users.length!==2 || !principal) throw new Error('Select two active employees.');
    if(data.scope!=='ALL' && !await this.hasPermission(principal.roleId,data.scope))throw new Error('The delegating employee does not hold this permission.');
    return prisma.delegation.create({
      data: {
        fromUserId: data.fromUserId,
        toUserId: data.toUserId,
        scope: data.scope,
        startsAt: new Date(data.startsAt),
        endsAt: new Date(data.endsAt),
        reason: data.reason,
        approvedById: data.approvedById,
      },
    });
  }
}
