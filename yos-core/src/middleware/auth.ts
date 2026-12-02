import { Request, Response, NextFunction } from 'express';
import * as jwt from 'jsonwebtoken';
import prisma from '../prisma';

const DEV_JWT_SECRET = 'yafra-yos-super-secret-key-2026';

// A hardcoded fallback in production would let anyone mint valid tokens, so a
// production start without JWT_SECRET fails loudly instead of silently signing
// with a public string. Local development keeps working unchanged.
function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set when NODE_ENV=production');
  }
  return DEV_JWT_SECRET;
}

export const JWT_SECRET = resolveJwtSecret();

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roleName: string;
  hierarchyLevel: number;
  wing: string;
  departmentCode: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function generateToken(user: AuthUser): string {
  return jwt.sign(user, JWT_SECRET, { expiresIn: '8h' });
}

async function loadCurrentAuthUser(id: string): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({
    where: { id },
    include: { role: true, department: true },
  });
  if (!user || !user.isActive) return null;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    roleName: user.role.roleName,
    hierarchyLevel: user.role.hierarchyLevel,
    wing: user.role.wing,
    departmentCode: user.department.code,
  };
}

export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    res.status(401).json({ error: 'Authentication token required' });
    return;
  }

  let decoded: AuthUser;
  try {
    decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
  } catch (err) {
    res.status(403).json({ error: 'Invalid or expired token' });
    return;
  }

  try {
    const user = await loadCurrentAuthUser(decoded.id);
    if (!user) {
      res.status(401).json({ error: 'User account is inactive or no longer exists' });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    res.status(500).json({ error: 'Unable to verify current user access' });
  }
}

export async function optionalAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    let decoded: AuthUser;
    try {
      decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
    } catch (e) {
      res.status(403).json({ error: 'Invalid or expired token' });
      return;
    }

    try {
      const user = await loadCurrentAuthUser(decoded.id);
      if (!user) {
        res.status(401).json({ error: 'User account is inactive or no longer exists' });
        return;
      }
      req.user = user;
    } catch (err) {
      res.status(500).json({ error: 'Unable to verify current user access' });
      return;
    }
  }

  next();
}

// Enforce minimum organizational level (e.g., Level 5 for Civil Ops Manager, Level 7 for TD)
export function requireMinRoleLevel(minLevel: number) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'User not authenticated' });
      return;
    }

    if (req.user.hierarchyLevel < minLevel) {
      res.status(403).json({
        error: `Insufficient clearance: Requires level ${minLevel} or higher (current: Level ${req.user.hierarchyLevel} - ${req.user.roleName})`,
      });
      return;
    }
    next();
  };
}

// Verify Project Assignment (or senior management override >= Level 5)
export async function requireProjectAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'User not authenticated' });
    return;
  }

  // Senior leadership (Civil Mgr, Mech Mgr, TD, GM, MD, Finance, Admin) has company-wide visibility
  if (req.user.hierarchyLevel >= 5) {
    next();
    return;
  }

  const projectId = req.params.projectId || req.body.projectId || req.query.projectId;
  if (!projectId) {
    res.status(400).json({ error: 'Project ID required for access verification' });
    return;
  }

  const assignment = await prisma.projectAssignment.findUnique({
    where: {
      userId_projectId: {
        userId: req.user.id,
        projectId: String(projectId),
      },
    },
  });

  if (!assignment || !assignment.isActive) {
    res.status(403).json({ error: 'Access denied: You are not assigned to this project' });
    return;
  }

  next();
}

// Helper to log audit events
export async function logAudit(
  userId: string | undefined,
  action: string,
  entityType: string,
  entityId: string,
  preState?: any,
  postState?: any,
  ipAddress?: string
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        action,
        entityType,
        entityId,
        preState: preState ? JSON.stringify(preState) : null,
        postState: postState ? JSON.stringify(postState) : null,
        ipAddress: ipAddress || '127.0.0.1',
      },
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}
