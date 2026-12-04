import prisma from '../prisma';
import bcrypt from 'bcryptjs';
import { logAudit } from '../middleware/auth';
import { PermissionService } from './permission.service';
import { INHERIT_USER_ROLE } from './project-assignment-role';

const RESERVED_ROLE_NAMES = ['SYSTEM_ADMIN'];
const ADMIN_PERMISSION_KEY = 'module.users.configure';
const DEFAULT_PASSWORD = 'Yafra2026!';

const normalizeRoleName = (roleName: string) => roleName.trim().toUpperCase().replace(/\s+/g, '_');

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface CreateUserInput {
  username: string;
  email: string;
  password?: string;
  fullName: string;
  phone?: string;
  roleId: string;
  departmentId: string;
}

export interface UpdateUserInput {
  isIncentiveEligible?: boolean;
  fullName?: string;
  profileImageUrl?: string | null;
  phone?: string;
  roleId?: string;
  departmentId?: string;
  isActive?: boolean;
  password?: string;
}

export class UserService {
  /**
   * List all users with Role, Department, and Active Assignments
   */
  static async listUsers() {
    return prisma.user.findMany({
      select: {
        id: true,
        username: true,
        email: true,
        employeeNo: true,
        fullName: true,
        fullNameAm: true,
        profileImageUrl: true,
        phone: true, isIncentiveEligible: true,
        roleId: true,
        departmentId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        role: true,
        department: true,
        assignments: {
          where: { isActive: true },
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                projectName: true,
              },
            },
          },
        },
      },
      orderBy: [
        { role: { hierarchyLevel: 'desc' } },
        { fullName: 'asc' },
      ],
    });
  }

  /**
   * List all roles in the hierarchy. The counts tell the administration UI which
   * roles cannot be deleted (assigned users or referenced by a workflow route).
   */
  static async listRoles() {
    return prisma.role.findMany({
      include: {
        _count: {
          select: { users: true, approvalRouteSteps: true, incentiveEntries: true },
        },
      },
      orderBy: { hierarchyLevel: 'asc' },
    });
  }

  /**
   * Create a new custom role
   */
  static async createRole(
    data: { roleName: string; hierarchyLevel: number; wing: string; description?: string },
    actorId?: string
  ) {
    if (!data.roleName?.trim()) throw new Error('Role name is required');
    if (!Number.isInteger(data.hierarchyLevel) || data.hierarchyLevel < 1 || data.hierarchyLevel > 11) {
      throw new Error('Hierarchy level must be an integer between 1 and 11');
    }
    if (!['CIVIL', 'MECH', 'CENTRAL'].includes(data.wing)) {
      throw new Error('Wing must be CIVIL, MECH, or CENTRAL');
    }
    // Normalize before the uniqueness check, otherwise "Maker" slips past an
    // existing "MAKER" and fails later on the unique constraint.
    const roleName = normalizeRoleName(data.roleName);
    const existing = await prisma.role.findUnique({ where: { roleName } });
    if (existing) {
      throw new Error(`Role name '${roleName}' already exists.`);
    }

    const role = await prisma.role.create({
      data: {
        roleName,
        hierarchyLevel: data.hierarchyLevel,
        wing: data.wing,
        description: data.description,
      },
    });
    await logAudit(actorId, 'CREATE_ROLE', 'Role', role.id, null, role);
    return role;
  }

  /**
   * Update an existing role
   */
  static async updateRole(
    id: string,
    data: { roleName?: string; hierarchyLevel?: number; wing?: string; description?: string },
    actorId?: string
  ) {
    if (data.hierarchyLevel !== undefined &&
      (!Number.isInteger(data.hierarchyLevel) || data.hierarchyLevel < 1 || data.hierarchyLevel > 11)) {
      throw new Error('Hierarchy level must be an integer between 1 and 11');
    }
    if (data.wing !== undefined && !['CIVIL', 'MECH', 'CENTRAL'].includes(data.wing)) {
      throw new Error('Wing must be CIVIL, MECH, or CENTRAL');
    }
    if (data.roleName !== undefined && !data.roleName.trim()) throw new Error('Role name cannot be empty');

    const role = await prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundError('Role not found');
    if (data.roleName !== undefined && RESERVED_ROLE_NAMES.includes(role.roleName) &&
      normalizeRoleName(data.roleName) !== role.roleName) {
      throw new Error(`The ${role.roleName} role is reserved and cannot be renamed.`);
    }

    const roleName = data.roleName ? normalizeRoleName(data.roleName) : undefined;
    if (roleName && roleName !== role.roleName) {
      const duplicate = await prisma.role.findUnique({ where: { roleName } });
      if (duplicate) throw new Error(`Role name '${roleName}' already exists.`);
    }

    const updated = await prisma.role.update({
      where: { id },
      data: {
        roleName,
        hierarchyLevel: data.hierarchyLevel,
        wing: data.wing,
        description: data.description,
      },
    });
    await logAudit(actorId, 'UPDATE_ROLE', 'Role', id, role, updated);
    return updated;
  }

  /**
   * Delete a custom role. A role can only be removed when nothing depends on it:
   * assigned users, approval-workflow steps, or the reserved administrator role.
   * Its permission grants and financial limits are deleted with it, so the delete
   * cannot fail on a foreign key after the checks pass.
   */
  static async deleteRole(id: string, actorId?: string) {
    const role = await prisma.$transaction(async (tx) => {
      const current = await tx.role.findUnique({
        where: { id },
        include: {
          _count: { select: { users: true, rolePermissions: true, financialLimits: true, approvalRouteSteps: true, incentiveEntries: true } },
        },
      });
      if (!current) throw new NotFoundError('Role not found');
      if (RESERVED_ROLE_NAMES.includes(current.roleName)) {
        throw new Error(`The ${current.roleName} role is reserved and cannot be deleted.`);
      }
      if (current._count.users > 0) {
        throw new Error(`Cannot delete ${current.roleName}: ${current._count.users} user account(s) still hold this role. Reassign them first.`);
      }
      if (current._count.approvalRouteSteps > 0) {
        throw new Error(`Cannot delete ${current.roleName}: it is used by ${current._count.approvalRouteSteps} approval workflow step(s). Reconfigure those workflows first.`);
      }
      if (current._count.incentiveEntries > 0) {
        throw new Error(`Cannot delete ${current.roleName}: it is referenced by ${current._count.incentiveEntries} report incentive entr${current._count.incentiveEntries === 1 ? 'y' : 'ies'}.`);
      }
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.financialLimit.deleteMany({ where: { roleId: id } });
      await tx.role.delete({ where: { id } });
      return current;
    });

    await logAudit(
      actorId,
      'DELETE_ROLE',
      'Role',
      id,
        { roleName: role.roleName, hierarchyLevel: role.hierarchyLevel, wing: role.wing },
      { removedPermissionGrants: role._count.rolePermissions, removedFinancialLimits: role._count.financialLimits }
    );
    return { id, roleName: role.roleName };
  }

  /**
   * List all departments (Civil Ops, Mech Ops, Central)
   */
  static async listDepartments() {
    return prisma.department.findMany({
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Create a new user with hashed password and role assignment
   */
  static async createUser(data: CreateUserInput, actorId?: string) {
    const username = typeof data.username === 'string' ? data.username.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const fullName = typeof data.fullName === 'string' ? data.fullName.trim() : '';
    if (!username || !email || !fullName || !data.roleId || !data.departmentId) {
      throw new Error('Username, email, full name, role, and department are required.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (data.password !== undefined && data.password !== '' && (typeof data.password !== 'string' || data.password.length < 8)) {
      throw new Error('Password must contain at least 8 characters.');
    }

    const [role, department] = await Promise.all([
      prisma.role.findUnique({ where: { id: data.roleId }, select: { id: true } }),
      prisma.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }),
    ]);
    if (!role) throw new Error('Selected role does not exist.');
    if (!department) throw new Error('Selected department does not exist.');

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ username }, { email }],
      },
    });

    if (existing) {
      throw new Error(`Username or email already exists in system.`);
    }

    const passwordHash = await bcrypt.hash(data.password || DEFAULT_PASSWORD, 10);
    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        fullName,
        phone: data.phone || null,
        roleId: data.roleId,
        departmentId: data.departmentId,
        isActive: true,
      },
      select: {
        id: true,
        username: true,
        email: true,
        fullName: true,
        profileImageUrl: true,
        phone: true, isIncentiveEligible: true,
        roleId: true,
        departmentId: true,
        isActive: true,
        createdAt: true,
        role: true,
        department: true,
      },
    });

    await logAudit(actorId, 'CREATE_USER', 'User', user.id, null, {
      username: user.username,
      fullName: user.fullName,
      roleId: user.roleId,
      departmentId: user.departmentId,
    });
    return user;
  }

  static async changeOwnPassword(userId: string, currentPassword: string, newPassword: string) {
    if (!currentPassword || !newPassword) throw new Error('Current password and new password are required.');
    if (newPassword.length < 8) throw new Error('New password must contain at least 8 characters.');
    if (currentPassword === newPassword) throw new Error('Choose a new password different from your current password.');

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new Error('Current password is incorrect.');
    }

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(newPassword, 10) },
    });
    await logAudit(userId, 'CHANGE_OWN_PASSWORD', 'User', userId, null, { passwordChanged: true });
    return { success: true };
  }

  /**
   * Update user details, role level, or status (Activate/Deactivate).
   * Only the fields below are writable, so a request body cannot set
   * passwordHash, id, createdAt or any other column directly.
   */
  static async updateUser(id: string, data: UpdateUserInput, actorId?: string) {
    const current = await prisma.user.findUnique({ where: { id }, include: { role: { select: { roleName: true } } } });
    if (!current) throw new NotFoundError('User not found');

    if (data.fullName !== undefined && (typeof data.fullName !== 'string' || !data.fullName.trim())) {
      throw new Error('Full name cannot be empty.');
    }
    if (data.roleId !== undefined && (typeof data.roleId !== 'string' || !data.roleId.trim())) {
      throw new Error('A user must always have one assigned role. Select a replacement role.');
    }
    if (data.departmentId !== undefined && (typeof data.departmentId !== 'string' || !data.departmentId.trim())) {
      throw new Error('A department is required.');
    }
    if (data.password !== undefined && data.password !== '' && (typeof data.password !== 'string' || data.password.length < 8)) {
      throw new Error('Password must contain at least 8 characters.');
    }

    if (data.isActive === false && actorId === id) {
      throw new Error('You cannot deactivate your own account.');
    }
    if (data.roleId && data.roleId !== current.roleId) {
      const role = await prisma.role.findUnique({ where: { id: data.roleId }, select: { id: true } });
      if (!role) throw new Error('Selected role does not exist.');
    }
    if (data.departmentId && data.departmentId !== current.departmentId) {
      const department = await prisma.department.findUnique({ where: { id: data.departmentId }, select: { id: true } });
      if (!department) throw new Error('Selected department does not exist.');
    }
    const leavesAdministration =
      data.isActive === false || (!!data.roleId && data.roleId !== current.roleId);
    if (leavesAdministration) await this.assertNotLastAdministrator(id);

    const updateData: {
      isIncentiveEligible?: boolean;
      fullName?: string;
      profileImageUrl?: string | null;
      phone?: string | null;
      roleId?: string;
      departmentId?: string;
      isActive?: boolean;
      passwordHash?: string;
    } = {};
    if (data.fullName !== undefined) updateData.fullName = data.fullName.trim();
    if (data.profileImageUrl !== undefined) {
      if (data.profileImageUrl && !/^\/media\/profiles\/[a-f0-9-]+\.(jpg|jpeg|png|webp|gif|bmp|tif|tiff|avif|heic|heif)$/i.test(data.profileImageUrl)) {
        throw new Error('Profile photos must use an uploaded YOS image path.');
      }
      updateData.profileImageUrl = data.profileImageUrl;
    }
    if (data.isIncentiveEligible !== undefined) {
      if (typeof data.isIncentiveEligible !== 'boolean') throw new Error('Invalid incentive eligibility');
      updateData.isIncentiveEligible = data.isIncentiveEligible;
    }
    if (data.phone !== undefined) updateData.phone = data.phone || null;
    if (data.roleId !== undefined) updateData.roleId = data.roleId;
    if (data.departmentId !== undefined) updateData.departmentId = data.departmentId;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.password) updateData.passwordHash = await bcrypt.hash(data.password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          username: true,
          email: true,
          fullName: true,
          profileImageUrl: true,
          phone: true, isIncentiveEligible: true,
          roleId: true,
          departmentId: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          role: true,
          department: true,
        },
      });
      if (data.roleId && data.roleId !== current.roleId) {
        // Existing assignments that merely copied the old user role inherit the new role.
        // Explicit site overrides remain untouched.
        await tx.projectAssignment.updateMany({
          where: { userId: id, assignmentRole: current.role.roleName },
          data: { assignmentRole: INHERIT_USER_ROLE },
        });
      }
      return updated;
    });

    await logAudit(
      actorId,
      'UPDATE_USER',
      'User',
      id,
      {
        fullName: current.fullName,
        profileImageUrl: current.profileImageUrl,
        phone: current.phone,
        roleId: current.roleId,
        departmentId: current.departmentId,
        isActive: current.isActive,
      },
      {
        fullName: user.fullName,
        profileImageUrl: user.profileImageUrl,
        phone: user.phone,
        roleId: user.roleId,
        departmentId: user.departmentId,
        isActive: user.isActive,
        passwordChanged: !!data.password,
      }
    );
    return user;
  }

  /**
   * Assign or transfer user to a project site
   */
  static async assignUserToProjects(userId: string, projectIds: string[], assignmentRole: string, actorId?: string) {
    const uniqueProjectIds = [...new Set(projectIds.filter((id) => typeof id === 'string' && id.trim()))];
    if (!uniqueProjectIds.length) throw new Error('Select at least one project site.');
    if (!assignmentRole?.trim()) throw new Error('A site assignment role is required.');

    return this.setUserProjectAssignments(
      userId,
      uniqueProjectIds.map((projectId) => ({ projectId, assignmentRole })),
      actorId
    );
  }

  static async setUserProjectAssignments(
    userId: string,
    requestedAssignments: Array<{ projectId: string; assignmentRole?: string | null }>,
    actorId?: string
  ) {
    const assignmentsByProject = new Map<string, string>();
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: { select: { roleName: true } } } });
    if (!user) throw new NotFoundError('User not found');
    for (const assignment of requestedAssignments) {
      const projectId = typeof assignment.projectId === 'string' ? assignment.projectId.trim() : '';
      const requestedRole = typeof assignment.assignmentRole === 'string' ? assignment.assignmentRole.trim() : '';
      if (!projectId) throw new Error('Each project assignment requires a project site.');
      // Blank means use the employee's role; a different value is an explicit site override.
      const assignmentRole = !requestedRole || requestedRole === user.role.roleName
        ? INHERIT_USER_ROLE
        : requestedRole;
      assignmentsByProject.set(projectId, assignmentRole);
    }
    const normalizedAssignments = [...assignmentsByProject].map(([projectId, assignmentRole]) => ({ projectId, assignmentRole }));
    const projectIds = normalizedAssignments.map((assignment) => assignment.projectId);

    const projects = projectIds.length
      ? await prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true } })
      : [];
    if (projects.length !== projectIds.length) throw new Error('One or more selected project sites do not exist.');

    const savedAssignments = await prisma.$transaction(async (tx) => {
      await tx.projectAssignment.updateMany({
        where: { userId, isActive: true, ...(projectIds.length ? { projectId: { notIn: projectIds } } : {}) },
        data: { isActive: false },
      });
      const saved = [];
      for (const assignment of normalizedAssignments) {
        saved.push(await tx.projectAssignment.upsert({
          where: { userId_projectId: { userId, projectId: assignment.projectId } },
          update: { assignmentRole: assignment.assignmentRole, isActive: true },
          create: { userId, projectId: assignment.projectId, assignmentRole: assignment.assignmentRole, isActive: true },
          include: { project: true },
        }));
      }
      return saved;
    });

    await logAudit(actorId, 'ASSIGN_USER_PROJECTS', 'ProjectAssignment', userId, null, {
      userId,
      assignments: normalizedAssignments,
    });
    return savedAssignments;
  }

  /**
   * Toggle user active status. Deactivation is preferred over deletion so that
   * audit history and approval records keep a valid author reference.
   */
  static async toggleUserStatus(id: string, actorId?: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundError('User not found');
    if (actorId === id) throw new Error('You cannot deactivate your own account.');
    if (user.isActive) await this.assertNotLastAdministrator(id);

    const updated = await prisma.user.update({
      where: { id },
      data: { isActive: !user.isActive },
      select: {
        id: true,
        username: true,
        email: true,
        fullName: true,
        profileImageUrl: true,
        phone: true, isIncentiveEligible: true,
        roleId: true,
        departmentId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        role: true,
        department: true,
      },
    });

    await logAudit(
      actorId,
      updated.isActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
      'User',
      id,
      { isActive: user.isActive },
      { isActive: updated.isActive }
    );
    return updated;
  }

  /**
   * Refuse to remove the only remaining active account that can administer
   * users and roles, which would lock everyone out of RBAC administration.
   */
  private static async assertNotLastAdministrator(userId: string) {
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { roleId: true, isActive: true },
    });
    if (!target?.isActive) return;

    const roles = await prisma.role.findMany({ select: { id: true } });
    const adminRoleIds: string[] = [];
    for (const role of roles) {
      if (await PermissionService.hasPermission(role.id, ADMIN_PERMISSION_KEY, 'COMPANY')) {
        adminRoleIds.push(role.id);
      }
    }
    if (!adminRoleIds.includes(target.roleId)) return;

    const remaining = await prisma.user.count({
      where: { isActive: true, roleId: { in: adminRoleIds }, id: { not: userId } },
    });
    if (remaining === 0) {
      throw new Error(
        'Cannot remove the last active administrator. Grant role administration to another user first.'
      );
    }
  }
}
