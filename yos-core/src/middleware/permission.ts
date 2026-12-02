import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { AuthenticatedRequest } from './auth';
import { PermissionService, ScopeType, PermissionAction } from '../services/permission.service';

// Cache roleId on the request so chained requirePermission calls only hit the DB once.
async function resolveRoleId(req: AuthenticatedRequest, res: Response): Promise<string | null> {
  const cached = (req as any).__resolvedRoleId as string | undefined;
  if (cached) return cached;
  const role = await prisma.role.findUnique({
    where: { roleName: req.user!.roleName },
    select: { id: true },
  });
  if (!role) {
    res.status(403).json({ error: `Role "${req.user!.roleName}" not found` });
    return null;
  }
  (req as any).__resolvedRoleId = role.id;
  return role.id;
}

export type PermissionOptions = {
  scopeType?: ScopeType;
  scopeValueFrom?: 'params' | 'body' | 'query' | 'reportProject';
  scopeValueParam?: string;
  action?: PermissionAction;
  category?: string;
  amountFrom?: 'body' | 'query';
  amountField?: string;
};

// Additive permission middleware. It does NOT replace requireMinRoleLevel or
// requireProjectAccess; it layers the §4 permission/scope model on top.
// Usage: app.patch('/x', optionalAuth, requireMinRoleLevel(3), requirePermission('request.approve'));
export function requirePermission(
  permissionKey: string,
  options: PermissionOptions = {}
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'User not authenticated' });
      return;
    }

    let amount: number | undefined;
    if (options.amountFrom && options.amountField) {
      const source =
        options.amountFrom === 'body' ? req.body : req.query;
      const v = (source as any)[options.amountField];
      amount = v !== undefined ? Number(v) : undefined;
    }

    try {
      const scopeType = options.scopeType || 'PROJECT';
      let scopeValue: string | null = null;
      if (options.scopeValueFrom === 'reportProject' && options.scopeValueParam) {
        const report = await prisma.dailyReport.findUnique({
          where: { id: req.params[options.scopeValueParam] },
          select: { projectId: true },
        });
        if (!report) {
          res.status(404).json({ error: 'Daily report not found' });
          return;
        }
        scopeValue = report.projectId;
      } else if (options.scopeValueFrom && options.scopeValueParam) {
        const source =
          options.scopeValueFrom === 'params'
            ? req.params
            : options.scopeValueFrom === 'body'
              ? req.body
              : req.query;
        scopeValue = (source as any)[options.scopeValueParam] ?? null;
      }

      const roleId = await resolveRoleId(req, res);
      if (!roleId) return;

      const access = await PermissionService.effectiveAccess(
        req.user.id,
        roleId,
        req.user.hierarchyLevel,
        req.user.wing,
        req.user.departmentCode,
        permissionKey,
        options.action || 'V',
        scopeType,
        scopeValue,
        amount
      );

      if (!access.allowed) {
        res.status(403).json({
          error: 'Insufficient permission',
          permission: permissionKey,
          reason: access.reason,
          scope: access.scope,
          scopeValue: access.scopeValue,
        });
        return;
      }

      // A project-scoped grant authorizes the feature; it does not itself assign
      // the user to every project. Keep record access inside the user's active
      // site assignments unless their role carries the established senior-level
      // company-wide override.
      if (scopeType === 'PROJECT' && scopeValue && access.scope === 'PROJECT' && req.user.hierarchyLevel < 5) {
        const assignment = await prisma.projectAssignment.findUnique({
          where: { userId_projectId: { userId: req.user.id, projectId: String(scopeValue) } },
          select: { isActive: true },
        });
        if (!assignment?.isActive) {
          res.status(403).json({
            error: 'Access denied: You are not actively assigned to this project.',
            permission: permissionKey,
          });
          return;
        }
      }

      next();
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Permission check failed' });
    }
  };
}

export function requireAnyScopePermission(...permissionKeys: string[]) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'User not authenticated' });
      return;
    }

    try {
      const roleId = await resolveRoleId(req, res);
      if (!roleId) return;
      const permitted = await Promise.all(permissionKeys.map((permissionKey) => PermissionService.hasPermission(roleId, permissionKey)));
      if (!permitted.some(Boolean)) {
        res.status(403).json({
          error: 'Insufficient permission',
          ...(permissionKeys.length === 1
            ? { permission: permissionKeys[0] }
            : { permissions: permissionKeys }),
        });
        return;
      }
      next();
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Permission check failed' });
    }
  };
}

export function requirePermissionForRequest(
  resolve: (req: AuthenticatedRequest) => { permissionKey: string; options?: PermissionOptions }
) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    const resolved = resolve(req);
    requirePermission(resolved.permissionKey, resolved.options)(req, res, next);
  };
}
