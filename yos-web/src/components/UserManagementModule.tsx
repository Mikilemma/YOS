'use client';
import { useRegister } from './RegisterControls';
import ModalOverlay from './ModalOverlay';

import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Shield,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Building2,
  Lock,
  Phone,
  Mail,
  Edit2,
  Power,
  Search,
  Filter,
  Check,
  X,
  BadgeCheck,
  ShieldAlert,
  Trash2,
  PlusCircle,
  Sliders,
  KeyRound,
  DollarSign,
  Save,
  Camera,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { canonicalPermissionKey, isLegacyPermissionKey } from '../lib/permissions';
import {
  fetchUsers,
  fetchRoles,
  fetchDepartments,
  createNewUser,
  updateUser,
  toggleUserStatus,
  saveUserProjectAssignments,
  createRole,
  updateRole,
  deleteRole,
  fetchPermissionCatalog,
  fetchRolePermissions,
  saveRolePermissions,
  fetchFinancialLimits,
  setFinancialLimit,
  uploadUserProfileImage,
  mediaUrl,
} from '../lib/api';
import DailyReportWorkflowModule from './DailyReportWorkflowModule';
import WorkflowAdmin from './WorkflowAdmin';
import IncentiveWorkflowModule from './IncentiveWorkflowModule';

const INHERIT_USER_ROLE = '__INHERIT_USER_ROLE__';

const JED_ROLE_PROFILES = [
  {
    roleName: 'CONSTRUCTION_PROJECT_COORDINATOR',
    title: 'Construction Project Coordinator',
    wing: 'CENTRAL',
    reportsTo: 'Technical Director',
    duties: 'Coordinates project stakeholders, WBS and delivery schedules; tracks KPIs, progress, changes, budgets and client communication; keeps project records current.',
  },
  {
    roleName: 'CONSTRUCTION_FOREMAN',
    title: 'Construction Foreman',
    wing: 'CIVIL',
    reportsTo: 'Site Engineer',
    duties: 'Coordinates and inspects daily site work, supervises construction crews, records progress, checks incoming material quality and escalates site issues.',
  },
  {
    roleName: 'JUNIOR_SITE_ENGINEER',
    title: 'Junior Site Engineer',
    wing: 'CIVIL',
    reportsTo: 'Construction Project Coordinator / Site Engineer',
    duties: 'Checks drawings, quantities, specifications and materials; supports quantity surveying, payment preparation, weekly/monthly reporting and site coordination.',
  },
  {
    roleName: 'MAINTENANCE_TEAM_SUPERVISOR',
    title: 'Maintenance Team Supervisor',
    wing: 'MECH',
    reportsTo: 'Equipment Maintenance & Administration Manager',
    duties: 'Assigns maintenance work, coordinates preventive maintenance and repairs, tracks equipment/work-order history and parts, and enforces maintenance safety procedures.',
  },
  {
    roleName: 'OPERATOR_II',
    title: 'Operator II',
    wing: 'MECH',
    reportsTo: 'Equipment Maintenance & Administration Manager',
    duties: 'Performs pre-start checks, operates and cares for assigned equipment, monitors fuel and service intervals, and promptly reports faults or unsafe conditions.',
  },
  {
    roleName: 'SENIOR_SITE_ENGINEER',
    title: 'Senior Site Engineer',
    wing: 'CIVIL',
    reportsTo: 'Construction Project Coordinator',
    duties: 'Plans and coordinates site delivery, resources, scope, schedule and cost; monitors performance and manages client, vendor and support-team coordination.',
  },
  {
    roleName: 'SENIOR_SUPERVISOR',
    title: 'Senior Supervisor',
    wing: 'CIVIL',
    reportsTo: 'Construction Project Coordinator',
    duties: 'Plans drilling shifts, supervises crews and machine condition, records production/downtime and enforces site HSE, reporting faults and incidents promptly.',
  },
];

type RoleGrant = {
  permissionKey: string;
  scopeType: 'OWN' | 'PROJECT' | 'DEPARTMENT' | 'WING' | 'COMPANY';
  scopeValue?: string | null;
};

export type UserManagementSubTab = 'users' | 'roles' | 'limits' | 'workflow' | 'incentiveWorkflow' | 'routes' | 'delegations';

// Every administration endpoint requires COMPANY scope, so each panel maps to the
// single permission its data calls need.
const SUB_TAB_PERMISSION: Record<UserManagementSubTab, string> = {
  users: 'module.users.view',
  roles: 'module.users.view',
  limits: 'module.users.view',
  workflow: 'module.approvals.configure',
  incentiveWorkflow: 'module.approvals.configure',
  routes:'module.approvals.configure',delegations:'module.users.configure',
};
const SUB_TAB_ORDER: UserManagementSubTab[] = ['users', 'roles', 'limits', 'workflow', 'incentiveWorkflow','routes','delegations'];

interface UserManagementModuleProps {
  activeRole: any;
  projects: any[];
  activeSubTab?: UserManagementSubTab;
  onActiveSubTabChange?: (subTab: UserManagementSubTab) => void;
}

export default function UserManagementModule({
  activeRole,
  projects,
  activeSubTab: controlledSubTab,
  onActiveSubTabChange,
}: UserManagementModuleProps) {
  const { can, role: currentRole, refreshPermissions } = useAuth();
  const [internalSubTab, setInternalSubTab] = useState<UserManagementSubTab>('users');
  const canUseSubTab = (subTab: UserManagementSubTab) => can(SUB_TAB_PERMISSION[subTab], 'COMPANY');
  const requestedSubTab = controlledSubTab ?? internalSubTab;
  // Never render a panel the role cannot load (or the uncontrolled /admin mount
  // would default to Users even for an approval-configuration role).
  const activeSubTab: UserManagementSubTab = canUseSubTab(requestedSubTab)
    ? requestedSubTab
    : SUB_TAB_ORDER.find((subTab) => canUseSubTab(subTab)) ?? 'users';
  const setActiveSubTab = (subTab: UserManagementSubTab) => {
    if (onActiveSubTabChange) {
      onActiveSubTabChange(subTab);
    } else {
      setInternalSubTab(subTab);
    }
  };
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [financialLimits, setFinancialLimits] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterWing, setFilterWing] = useState('ALL');

  // User Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showProjectDutiesModal, setShowProjectDutiesModal] = useState(false);

  // Role Modals
  const [showCreateRoleModal, setShowCreateRoleModal] = useState(false);
  const [showEditRoleModal, setShowEditRoleModal] = useState(false);
  const [showRolePermissionsModal, setShowRolePermissionsModal] = useState(false);
  const [selectedRole, setSelectedRole] = useState<any | null>(null);
  const [roleGrants, setRoleGrants] = useState<RoleGrant[]>([]);
  const [isSavingGrants, setIsSavingGrants] = useState(false);
  const [permissionSearch, setPermissionSearch] = useState('');
  const [selectedProfile, setSelectedProfile] = useState('');
  const [limitForm, setLimitForm] = useState({ roleId: '', category: 'REQUEST', maxAmount: '' });
  const [isSavingLimit, setIsSavingLimit] = useState(false);

  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [savedEmployeeId, setSavedEmployeeId] = useState('');
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<{ kind: 'status' | 'role'; item: any } | null>(null);
  const [confirmingAction, setConfirmingAction] = useState(false);
  const [savingCreateUser, setSavingCreateUser] = useState(false);
  const [savingUserChanges, setSavingUserChanges] = useState(false);
  const [showAccessConfirmation, setShowAccessConfirmation] = useState(false);
  const [confirmAssignmentRemoval, setConfirmAssignmentRemoval] = useState(false);
  const [uploadingProfileImage, setUploadingProfileImage] = useState(false);
  const [profileUploadPercent, setProfileUploadPercent] = useState<number | null>(null);
  const [createProfileImage, setCreateProfileImage] = useState<File | null>(null);
  const [expandedAssignedRoleId, setExpandedAssignedRoleId] = useState<string | null>(null);

  // Forms
  const [createForm, setCreateForm] = useState({
    username: '',
    email: '',
    fullName: '',
    phone: '',
    roleId: '',
    departmentId: '',
    password: '',
  });

  const [editForm, setEditForm] = useState({
    isIncentiveEligible: true,
    fullName: '',
    phone: '',
    roleId: '',
    departmentId: '',
    password: '',
  });

  const [assignForm, setAssignForm] = useState<Array<{ projectId: string; assignmentRole: string }>>([]);
  const [savingAssignments, setSavingAssignments] = useState(false);

  const [roleForm, setRoleForm] = useState({
    roleName: '',
    hierarchyLevel: 1,
    wing: 'CIVIL',
    description: '',
  });

  useEffect(() => {
    loadRBACData();
  }, []);

  const loadRBACData = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [uRes, rRes, dRes, pRes, lRes] = await Promise.all([
        fetchUsers(),
        fetchRoles(),
        fetchDepartments(),
        fetchPermissionCatalog(),
        fetchFinancialLimits(),
      ]);
      setUsers(uRes.users || []);
      setRoles(rRes.roles || []);
      setDepartments(dRes.departments || []);
      setPermissions(pRes.permissions || []);
      setFinancialLimits(lRes.limits || []);

      if (rRes.roles?.length > 0 && dRes.departments?.length > 0) {
        setCreateForm((prev) => ({
          ...prev,
          departmentId: dRes.departments[0].id,
        }));
        setLimitForm((prev) => ({
          ...prev,
          roleId: prev.roleId || rRes.roles[0].id,
        }));
      }
    } catch (e) {
      console.error('Failed to load RBAC data:', e);
      setLoadError(e instanceof Error ? e.message : 'Unable to load role administration data.');
    } finally {
      setLoading(false);
    }
  };

  // --- USER ACTIONS ---
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreateUser) return;
    setSavingCreateUser(true);
    try {
      const result = await createNewUser(createForm);
      let photoError: string | null = null;
      if (createProfileImage && result.user?.id) {
        try {
          await uploadUserProfileImage(result.user.id, createProfileImage);
        } catch (err: any) {
          photoError = err.message || 'Photo upload failed';
        }
      }
      setFeedbackMessage(photoError
        ? `Warning: User @${createForm.username} was created, but the photo could not be uploaded: ${photoError}`
        : `User @${createForm.username} created successfully${createProfileImage ? ' with employee photo' : ''}.`);
      setShowCreateModal(false);
      setCreateProfileImage(null);
      setCreateForm({
        username: '',
        email: '',
        fullName: '',
        phone: '',
        roleId: '',
        departmentId: departments[0]?.id || '',
        password: '',
      });
      loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    } finally {
      setSavingCreateUser(false);
    }
  };

  const saveUserProfileChanges = async () => {
    if (!selectedUser) return;
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedbackMessage(null);
    setSavingUserChanges(true);
    try {
      const payload: any = {
        fullName: editForm.fullName,
        phone: editForm.phone.trim(),
        isIncentiveEligible: editForm.isIncentiveEligible,
        roleId: editForm.roleId,
        departmentId: editForm.departmentId,
      };
      if (editForm.password) payload.password = editForm.password;

      const updateResult = await updateUser(selectedUser.id, payload);
      const updatedUser = updateResult.user || updateResult;
      setShowEditModal(false);
      setShowAccessConfirmation(false);
      setSavedEmployeeId(updatedUser.id);
      requestAnimationFrame(() => document.getElementById(`edit-user-${updatedUser.id}`)?.focus());
      setSelectedUser({ ...updatedUser, assignments: selectedUser.assignments || [] });
      setUsers((current) => current.map((user) => user.id === updatedUser.id ? { ...user, ...updatedUser, assignments: user.assignments } : user));
      if (selectedUser.id === currentRole?.id && editForm.roleId !== selectedUser.roleId) {
        await refreshPermissions().catch(() => window.location.reload());
      }
      loadRBACData();
      feedbackTimer.current = setTimeout(() => setFeedbackMessage(null), 6000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      feedbackTimer.current = setTimeout(() => setFeedbackMessage(null), 7000);
    } finally {
      setSavingUserChanges(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (editForm.roleId !== selectedUser.roleId || editForm.departmentId !== selectedUser.departmentId) {
      setShowAccessConfirmation(true);
      return;
    }
    await saveUserProfileChanges();
  };

  const handleProfileImageChange = async (file?: File) => {
    if (!selectedUser || !file) return;
    setUploadingProfileImage(true);
    setProfileUploadPercent(0);
    try {
      const result = await uploadUserProfileImage(selectedUser.id, file, {
        onProgress: setProfileUploadPercent,
      });
      setSelectedUser(result.user);
      setUsers((current) => current.map((user) => user.id === result.user.id ? result.user : user));
      setFeedbackMessage(`Photo updated for ${result.user.fullName}.`);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
    } finally {
      setUploadingProfileImage(false);
      setProfileUploadPercent(null);
    }
  };

  const handleToggleStatus = async (user: any) => {
    setPendingConfirmation({ kind: 'status', item: user });
  };

  const confirmToggleStatus = async (user: any) => {
    if (confirmingAction) return;
    setConfirmingAction(true);
    try {
      const result = await toggleUserStatus(user.id);
      const updated = result.user;
      if (updated) setUsers((current) => current.map((entry) => entry.id === user.id ? { ...entry, ...updated } : entry));
      setPendingConfirmation(null);
      setFeedbackMessage(`@${user.username} ${updated?.isActive ? 'activated' : 'deactivated'} successfully.`);
      void loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    } finally {
      setConfirmingAction(false);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    const existingAssignments = (selectedUser.assignments || []).filter((assignment: any) => assignment.isActive !== false).length;
    if (assignForm.length === 0 && existingAssignments > 0 && !confirmAssignmentRemoval) {
      setFeedbackMessage('Confirm removal of all active project duties before saving.');
      return;
    }
    setSavingAssignments(true);
    try {
      const result = await saveUserProjectAssignments(selectedUser.id, assignForm);
      setSelectedUser((current: any) => current ? { ...current, assignments: result.assignments || [] } : current);
      setFeedbackMessage(assignForm.length
        ? `Updated project assignments for @${selectedUser.username} (${assignForm.length} site${assignForm.length === 1 ? '' : 's'}).`
        : `Removed @${selectedUser.username} from all active project sites.`);
      setShowProjectDutiesModal(false);
      loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    } finally {
      setSavingAssignments(false);
    }
  };

  // --- ROLE ACTIONS (CREATE, EDIT, DELETE) ---
  const handleCreateRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createRole(roleForm);
      setFeedbackMessage(`Role '${roleForm.roleName}' created with Level ${roleForm.hierarchyLevel}.`);
      setShowCreateRoleModal(false);
      setRoleForm({ roleName: '', hierarchyLevel: 1, wing: 'CIVIL', description: '' });
      loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    }
  };

  const handleEditRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRole) return;
    try {
      await updateRole(selectedRole.id, roleForm);
      setFeedbackMessage(`Role '${roleForm.roleName}' updated successfully.`);
      setShowEditRoleModal(false);
      loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    }
  };

  // The API refuses these same cases; show the reason instead of failing the request.
  const roleDeleteBlocker = (role: any): string | null => {
    if (role.roleName === 'SYSTEM_ADMIN') return 'Reserved system role';
    const assignedUsers = role._count?.users ?? 0;
    if (assignedUsers > 0) return `Assigned to ${assignedUsers} user(s) — reassign them first`;
    const approvalSteps = role._count?.approvalRouteSteps ?? 0;
    if (approvalSteps > 0) return `Used by ${approvalSteps} approval workflow step(s)`;
    const incentiveEntries = role._count?.incentiveEntries ?? 0;
    if (incentiveEntries > 0) return `Referenced by ${incentiveEntries} report incentive entr${incentiveEntries === 1 ? 'y' : 'ies'}`;
    return null;
  };

  const handleDeleteRole = async (role: any) => {
    setPendingConfirmation({ kind: 'role', item: role });
  };

  const confirmDeleteRole = async (role: any) => {
    if (confirmingAction) return;
    setConfirmingAction(true);
    try {
      await deleteRole(role.id);
      setPendingConfirmation(null);
      setFeedbackMessage(`Role '${role.roleName}' removed successfully.`);
      loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setFeedbackMessage(`Error: ${err.message}`);
      setTimeout(() => setFeedbackMessage(null), 5000);
    } finally {
      setConfirmingAction(false);
    }
  };

  const openRolePermissions = async (role: any) => {
    setSelectedRole(role);
    setRoleGrants([]);
    setPermissionSearch('');
    setShowRolePermissionsModal(true);
    try {
      const result = await fetchRolePermissions(role.id);
      const seenGrants = new Set<string>();
      setRoleGrants((result.grants || [])
        .map((grant: any): RoleGrant => ({
          permissionKey: canonicalPermissionKey(grant.key),
          scopeType: grant.scopeType,
          scopeValue: grant.scopeValue ?? null,
        }))
        .filter((grant: RoleGrant) => {
          const signature = `${grant.permissionKey}|${grant.scopeType}|${grant.scopeValue || ''}`;
          if (seenGrants.has(signature)) return false;
          seenGrants.add(signature);
          return true;
        }));
    } catch (err) {
      setShowRolePermissionsModal(false);
      setFeedbackMessage(`Error: ${err instanceof Error ? err.message : 'Unable to load role permissions.'}`);
    }
  };

  const toggleRoleGrant = (permissionKey: string) => {
    setRoleGrants((current) => current.some((grant) => grant.permissionKey === permissionKey)
      ? current.filter((grant) => grant.permissionKey !== permissionKey)
      : [...current, { permissionKey, scopeType: 'PROJECT', scopeValue: null }]);
  };

  const addRoleGrant = (permissionKey: string) => {
    setRoleGrants((current) => {
      const currentScopes = new Set(
        current.filter((grant) => grant.permissionKey === permissionKey).map((grant) => grant.scopeType)
      );
      const scopeType = (['PROJECT', 'DEPARTMENT', 'WING', 'OWN', 'COMPANY'] as const)
        .find((scope) => !currentScopes.has(scope)) || 'PROJECT';
      return [...current, { permissionKey, scopeType, scopeValue: null }];
    });
  };

  const updateGrant = (grantIndex: number, updates: Partial<RoleGrant>) => {
    setRoleGrants((current) => current.map((grant, index) =>
      index === grantIndex ? { ...grant, ...updates } : grant
    ));
  };

  const removeGrant = (grantIndex: number) => {
    setRoleGrants((current) => current.filter((_, index) => index !== grantIndex));
  };

  const handleSaveRolePermissions = async () => {
    if (!selectedRole) return;
    setIsSavingGrants(true);
    try {
      await saveRolePermissions(selectedRole.id, roleGrants);
      setFeedbackMessage(`Access for ${selectedRole.roleName} saved.`);
      setShowRolePermissionsModal(false);
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err) {
      setFeedbackMessage(`Error: ${err instanceof Error ? err.message : 'Unable to save role permissions.'}`);
    } finally {
      setIsSavingGrants(false);
    }
  };

  const handleSaveFinancialLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(limitForm.maxAmount);
    if (!limitForm.roleId || !Number.isFinite(amount) || amount < 0) {
      setFeedbackMessage('Choose a role and enter a non-negative limit amount.');
      return;
    }
    setIsSavingLimit(true);
    try {
      await setFinancialLimit({
        roleId: limitForm.roleId,
        category: limitForm.category,
        maxAmount: amount,
        currency: 'ETB',
      });
      setFeedbackMessage('New approval limit saved. Previous values remain in the audit history.');
      await loadRBACData();
      setTimeout(() => setFeedbackMessage(null), 5000);
    } catch (err) {
      setFeedbackMessage(`Error: ${err instanceof Error ? err.message : 'Unable to save approval limit.'}`);
    } finally {
      setIsSavingLimit(false);
    }
  };

  const openEditModal = (user: any) => {
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedbackMessage(null);
    setSavedEmployeeId('');
    setShowAccessConfirmation(false);
    setSelectedUser(user);
    setEditForm({
      fullName: user.fullName,
      isIncentiveEligible: user.isIncentiveEligible !== false,
      phone: user.phone || '',
      roleId: user.roleId,
      departmentId: user.departmentId,
      password: '',
    });
    setShowEditModal(true);
  };

  const openProjectDutiesModal = (user: any) => {
    setFeedbackMessage(null);
    setConfirmAssignmentRemoval(false);
    setSelectedUser(user);
    setAssignForm((user.assignments || [])
      .filter((assignment: any) => assignment.isActive !== false)
      .map((assignment: any) => ({
        projectId: assignment.projectId || assignment.project?.id,
        assignmentRole: !assignment.assignmentRole || assignment.assignmentRole === INHERIT_USER_ROLE || assignment.assignmentRole === user.role?.roleName ? '' : assignment.assignmentRole,
      }))
      .filter((assignment: any) => assignment.projectId));
    setShowProjectDutiesModal(true);
  };

  const openEditRoleModal = (role: any) => {
    setSelectedRole(role);
    setRoleForm({
      roleName: role.roleName,
      hierarchyLevel: role.hierarchyLevel,
      wing: role.wing,
      description: role.description || '',
    });
    setShowEditRoleModal(true);
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.role?.roleName || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesWing = filterWing === 'ALL' || u.role?.wing === filterWing;
    return matchesSearch && matchesWing;
  });
  const register = useRegister(filteredUsers, searchQuery + filterWing, "Employee", row => row.fullName);
  const LEGACY_KEY_PREFIXES = ['report.daily.', 'plan.', 'budget.project.', 'request.', 'incentive.run.', 'admin.', 'financial.limit.'];
  const LEGACY_KEY_EXACT = new Set(['project.create']);
  const filteredPermissions = permissions.filter((permission) => {
    if (isLegacyPermissionKey(permission.key)) return false;
    if (LEGACY_KEY_EXACT.has(permission.key)) return false;
    if (LEGACY_KEY_PREFIXES.some((prefix) => permission.key.startsWith(prefix))) return false;
    const query = permissionSearch.trim().toLowerCase();
    return !query || `${permission.module} ${permission.description || ''} ${permission.key}`.toLowerCase().includes(query);
  });
  // Sort modules so the most operationally relevant appear first.
  const MODULE_ORDER = [
    'Daily Site Diary', 'Civil Operations', 'Planning & S-Curves', 'Budget & Cost Control',
    'Requisitions & Approvals', 'Incentive Calculator', 'Mechanical Fleet & PM', 'Store & Bin Cards',
    'Turnover Reporting & Export', 'Geotechnical & Anchors', 'Executive Dashboard',
    'Audit & DB Backups', 'RBAC User Management',
  ];
  const filteredPermissionModules = Array.from(new Set(filteredPermissions.map((p) => p.module)))
    .sort((a, b) => {
      const ai = MODULE_ORDER.indexOf(a);
      const bi = MODULE_ORDER.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-brand border border-border-strong rounded-2xl p-6 text-on-brand flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <span className="bg-on-brand-tint text-on-brand text-xs font-semibold px-2 py-0.5 rounded-md border border-on-brand-muted flex items-center gap-1">
              <Shield className="w-3 h-3" />
              <span>RBAC Governance System</span>
            </span>
            <span className="text-xs text-on-brand-muted">Role profiles · scoped permissions · approval limits</span>
          </div>
          <h2 className="text-xl font-semibold text-on-brand mt-1">Role & User Management Administration</h2>
          <p className="text-xs text-on-brand-muted mt-1 max-w-2xl">
            Build roles from YAFRA job profiles, then explicitly assign scoped access and ETB approval limits.
            Approval authority is checked by the API; a job title or rank alone does not grant it.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeSubTab === 'users' && can('module.users.create', 'COMPANY') ? (
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-brand text-on-brand font-semibold rounded-xl hover:bg-brand-hover transition-colors shadow-lg text-xs whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add User</span>
            </button>
          ) : activeSubTab === 'roles' && can('module.users.create', 'COMPANY') ? (
            <button
              onClick={() => {
                setSelectedProfile('');
                setRoleForm({ roleName: '', hierarchyLevel: 1, wing: 'CIVIL', description: '' });
                setShowCreateRoleModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 bg-brand text-on-brand font-semibold rounded-xl hover:bg-brand-hover transition-colors shadow-lg text-xs whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>New Role</span>
            </button>
          ) : null}
        </div>
      </div>

      {feedbackMessage && (
        <div
          role={feedbackMessage.startsWith('Error:') ? 'alert' : 'status'}
          className={`p-3 border rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm ${
            feedbackMessage.startsWith('Error:')
              ? 'bg-surface-2 border-border-strong text-danger'
              : feedbackMessage.startsWith('Confirm ') || feedbackMessage.startsWith('Warning:')
              ? 'bg-surface-2 border-border-strong text-warning'
              : 'bg-surface-2 border-border-strong text-brand'
          }`}
        >
          {feedbackMessage.startsWith('Error:')
            ? <AlertCircle className="w-4 h-4 shrink-0" />
            : feedbackMessage.startsWith('Confirm ') || feedbackMessage.startsWith('Warning:')
            ? <AlertCircle className="w-4 h-4 shrink-0" />
            : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{feedbackMessage.startsWith('Error:') ? feedbackMessage.slice(7) : feedbackMessage.startsWith('Warning:') ? feedbackMessage.slice(9) : feedbackMessage}</span>
        </div>
      )}

      <div className={onActiveSubTabChange ? 'space-y-4' : 'grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)]'}>
        {!onActiveSubTabChange && (
          <nav aria-label="Administration sections" className="flex gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-bg p-2 lg:sticky lg:top-4 lg:flex-col">
            {[
              { id: 'users', label: 'Users Directory', icon: Users },
              { id: 'roles', label: 'Roles & Permissions', icon: Shield },
              { id: 'limits', label: 'Approval Limits', icon: DollarSign },
              ...(canUseSubTab('workflow')
                ? [
                    { id: 'workflow', label: 'Report Workflow', icon: Sliders },
                    {id:'delegations',label:'Delegations',icon:Sliders},{id:'routes',label:'Request routes',icon:CheckCircle2},
                    { id: 'incentiveWorkflow', label: 'Incentive Workflow', icon: CheckCircle2 },
                  ]
                : []),
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSubTab(id as UserManagementSubTab)}
                aria-current={activeSubTab === id ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors lg:w-full ${
                  activeSubTab === id
                    ? 'bg-brand text-on-brand shadow-sm'
                    : 'text-text-2 hover:bg-surface-1 hover:text-brand'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="min-w-0 space-y-4">
      {activeSubTab === 'workflow' && canUseSubTab('workflow') && (
        <DailyReportWorkflowModule projects={projects} />
      )}

      {(activeSubTab==='routes' || activeSubTab==='delegations') && <WorkflowAdmin key={activeSubTab} kind={activeSubTab} users={users} roles={roles} projects={projects} permissions={permissions}/>}
      {activeSubTab === 'incentiveWorkflow' && canUseSubTab('incentiveWorkflow') && (
        <IncentiveWorkflowModule projects={projects} />
      )}

      {activeSubTab === 'limits' && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)] gap-4">
          <section className="bg-surface-1 rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
            <div className="p-4 border-b border-border-subtle bg-bg">
              <h3 className="font-semibold text-brand text-sm">Current approval limits</h3>
              <p className="mt-1 text-xs text-text-2">Active per-role limits. Previous values are retained when a limit changes.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[560px]">
                <thead className="bg-surface-2 text-text-1  text-[10px]">
                  <tr>
                    <th className="p-3">Role</th>
                    <th className="p-3">Scope</th>
                    <th className="p-3 text-right">Maximum (ETB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {financialLimits.map((limit) => (
                    <tr key={limit.id}>
                      <td className="p-3 font-semibold text-text-1">{limit.role?.roleName || 'Unassigned'}</td>
                      <td className="p-3 text-text-2">{limit.category}</td>
                      <td className="p-3 text-right font-mono font-semibold">
                        {limit.maxAmount >= Number.MAX_SAFE_INTEGER ? 'Unlimited' : Number(limit.maxAmount).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {financialLimits.length === 0 && (
                    <tr><td className="p-4 text-text-2" colSpan={3}>No active limits found. Seed the baseline policy or add a limit.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-surface-1 rounded-2xl border border-border-subtle shadow-sm p-5 h-fit">
            <div className="flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-brand" />
              <h3 className="font-semibold text-brand">Set a new limit</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-text-2">
              This takes effect immediately and preserves the prior value for audit. Use the documented role limits as a starting point.
            </p>
            {can('module.users.configure', 'COMPANY') ? <form onSubmit={handleSaveFinancialLimit} className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-text-1">
                Role
                <select
                  required
                  value={limitForm.roleId}
                  onChange={(e) => setLimitForm({ ...limitForm, roleId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm"
                >
                  <option value="">Select role</option>
                  {roles.map((role) => <option key={role.id} value={role.id}>{role.roleName}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-text-1">
                Limit type
                <select
                  value={limitForm.category}
                  onChange={(e) => setLimitForm({ ...limitForm, category: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm"
                >
                  <option value="REQUEST">General request</option>
                  <option value="PAYMENT">Payment</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-text-1">
                Maximum amount (ETB)
                <input
                  required
                  min="0"
                  step="0.01"
                  type="number"
                  value={limitForm.maxAmount}
                  onChange={(e) => setLimitForm({ ...limitForm, maxAmount: e.target.value })}
                  placeholder="For example: 300000"
                  className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm"
                />
              </label>
              <p className="text-[11px] text-text-2">For unlimited authority, enter {Number.MAX_SAFE_INTEGER.toLocaleString()}.</p>
              <button
                type="submit"
                disabled={isSavingLimit || !limitForm.roleId}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {isSavingLimit ? 'Saving…' : 'Save new limit'}
              </button>
            </form> : (
              <p className="mt-4 rounded-lg bg-bg p-3 text-xs text-text-2">
                You have view access only. Configuring financial limits requires the users.configure permission.
              </p>
            )}
          </section>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Total Authorized Users</div>
          <div className="text-2xl font-semibold text-brand mt-1">{users.length} Operators</div>
          <div className="text-[11px] text-brand font-semibold mt-1">
            {users.filter((u) => u.isActive).length} Active Accounts
          </div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Custom Job Roles</div>
          <div className="text-2xl font-semibold text-text-1 mt-1">{roles.length} Defined Roles</div>
          <div className="text-[11px] text-text-3 mt-1">Access is set through explicit permissions</div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Operational Wings</div>
          <div className="text-2xl font-semibold text-text-1 mt-1">3 Wings</div>
          <div className="text-[11px] text-text-3 mt-1">Civil, Mechanical & Central Management</div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Governance Rule</div>
          <div className="text-sm font-semibold text-warning mt-1 flex items-center gap-1">
            <Lock className="w-4 h-4" />
            <span>Strict SoD Active</span>
          </div>
          <div className="text-[11px] text-text-2 mt-1">No Self-Approval enforced on requisitions</div>
        </div>
      </div>

      {/* --- SUBTAB 1: USERS DIRECTORY --- */}
      {activeSubTab === 'users' && (
        <div className="space-y-3">
          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-text-3 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search name, username, email or role…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-border-subtle rounded-lg text-xs text-text-1 focus:outline-none focus:border-brand"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {['ALL', 'CIVIL', 'MECH', 'CENTRAL'].map((wing) => (
                <button
                  key={wing}
                  onClick={() => setFilterWing(wing)}
                  className={`px-3 py-2 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    filterWing === wing
                      ? 'bg-brand text-on-brand'
                      : 'bg-surface-1 border border-border-subtle text-text-2 hover:border-brand hover:text-brand'
                  }`}
                >
                  {wing === 'ALL' ? 'All' : wing}
                </button>
              ))}
            </div>
          </div>

          {/* Header row */}
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-text-2">{filteredUsers.length} operator{filteredUsers.length !== 1 ? 's' : ''}</span>
          </div>

          {register.controls}
          {/* User cards */}
          <div className="space-y-2">
            {register.rows.map((u) => {
              const wingColor = u.role?.wing === 'CIVIL'
                ? 'bg-surface-2 text-warning'
                : u.role?.wing === 'MECH'
                ? 'bg-surface-2 text-text-1'
                : 'bg-surface-2 text-brand';
              const initials = u.fullName.split(' ').map((n: string) => n[0]).slice(0, 2).join('');
              const isSelf = u.username === currentRole?.username;
              return (
                <div
                  key={u.id}
                  className={`rounded-xl border bg-surface-1 p-4 transition-colors ${
                    u.isActive ? 'border-border-subtle' : 'border-border-subtle opacity-60'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Avatar */}
                    {u.profileImageUrl ? (
                      <img src={mediaUrl(u.profileImageUrl)} alt={`${u.fullName} profile`} className="h-10 w-10 shrink-0 rounded-md object-cover" />
                    ) : (
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-sm font-semibold text-on-brand ${u.isActive ? 'bg-brand' : 'bg-text-3'}`}>
                        {initials}
                      </div>
                    )}

                    {/* Main info */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-text-1 text-sm">{u.fullName}</span>
                        <span className="font-mono text-[11px] text-text-3">@{u.username}</span>
                        {!u.isActive && (
                          <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-danger">Disabled</span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-2">
                        <span>{u.email}</span>
                        {u.phone && <span>{u.phone}</span>}
                      </div>

                      {/* Role + wing + dept row */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-surface-2 border border-border-strong px-2 py-0.5 text-[11px] font-semibold text-brand font-mono">
                          L{u.role?.hierarchyLevel} · {u.role?.roleName}
                        </span>
                        <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${wingColor}`}>
                          {u.role?.wing}
                        </span>
                        {u.department?.name && (
                          <span className="text-[11px] text-text-2">{u.department.name}</span>
                        )}
                      </div>

                      {savedEmployeeId === u.id && <p role="status" className="mt-2 font-semibold text-brand">Changes saved for @{u.username}.</p>}
                      {/* Project assignments — only show site role when it is a genuine override */}
                      {u.assignments?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {u.assignments.map((a: any) => {
                            const isOverride = a.assignmentRole && a.assignmentRole !== INHERIT_USER_ROLE && a.assignmentRole !== u.role?.roleName;
                            return (
                              <span key={a.id} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${
                                isOverride ? 'bg-surface-2 border border-border-strong text-text-1' : 'bg-surface-2 text-text-2'
                              }`}>
                                <Building2 className="h-3 w-3 text-text-3 shrink-0" />
                                <span className="font-semibold">{a.project?.projectCode}</span>
                                {isOverride && (
                                  <>
                                    <span className="text-text-3">·</span>
                                    <span className="font-mono text-[10px] text-warning">{a.assignmentRole}</span>
                                  </>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    {can('module.users.update', 'COMPANY') && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          id={`edit-user-${u.id}`}
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-1.5 text-xs font-semibold text-text-2 transition-colors hover:border-brand hover:text-brand"
                          title="Manage profile and system permissions"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          Manage access
                        </button>
                        <button
                          onClick={() => openProjectDutiesModal(u)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-1.5 text-xs font-semibold text-text-2 transition-colors hover:border-brand hover:text-brand"
                          title="Manage project membership and optional site role overrides"
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          Project assignment
                        </button>
                        <button
                          onClick={() => handleToggleStatus(u)}
                          disabled={isSelf}
                          title={isSelf ? 'Cannot deactivate your own account' : u.isActive ? 'Deactivate' : 'Activate'}
                          className={`rounded-lg border p-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            u.isActive
                              ? 'border-border-strong bg-surface-2 text-brand hover:border-border-strong hover:bg-surface-2 hover:text-danger'
                              : 'border-border-strong bg-surface-2 text-danger hover:border-border-strong hover:bg-surface-2 hover:text-brand'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredUsers.length === 0 && (
              <div className="rounded-xl border border-border-subtle bg-surface-1 p-8 text-center text-sm text-text-3">
                No operators match this search.
              </div>
            )}
          </div>
        </div>
      )}

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Unable to load administration data</p>
            <p>{loadError}</p>
            <button onClick={loadRBACData} className="mt-1 font-semibold underline">Retry</button>
          </div>
        </div>
      )}

      {/* --- SUBTAB 2: ROLES & CLEARANCE CRUD --- */}
      {activeSubTab === 'roles' && (
        <div className="space-y-4">
          <div className="bg-surface-1 rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
            <div className="p-4 border-b border-border-subtle flex justify-between items-center bg-bg">
              <div>
                <h3 className="font-semibold text-brand text-sm">Job roles and permission profiles</h3>
                <p className="text-xs text-text-2">
                  Use JED duties as role templates; configure access and financial authority separately
                </p>
              </div>
              <span className="text-xs font-semibold text-brand bg-surface-2 px-2.5 py-1 rounded-lg border border-border-strong">
                {roles.length} Defined Roles
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[750px]">
                <thead className="bg-surface-2 text-text-1  font-semibold text-[10px]">
                  <tr>
                    <th className="p-3 whitespace-nowrap min-w-[70px]">Rank</th>
                    <th className="p-3 whitespace-nowrap min-w-[150px]">Role Code</th>
                    <th className="p-3 whitespace-nowrap min-w-[130px]">Operational Wing</th>
                    <th className="p-3 whitespace-nowrap min-w-[200px]">Description & Clearance Scope</th>
                    <th className="p-3 text-center whitespace-nowrap min-w-[100px]">Assigned Users</th>
                    <th className="p-3 text-center whitespace-nowrap min-w-[150px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle font-medium">
                  {roles.map((r) => (
                    <tr key={r.id} className="hover:bg-bg transition-colors">
                      <td className="p-3 font-mono">
                        <span className="bg-brand text-on-brand px-2.5 py-1 rounded-md text-xs font-semibold shadow-sm">
                          L{r.hierarchyLevel}
                        </span>
                      </td>

                      <td className="p-3 font-semibold text-brand font-mono">
                        {r.roleName}
                      </td>

                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                            r.wing === 'CIVIL'
                              ? 'bg-surface-2 text-warning'
                              : r.wing === 'MECH'
                              ? 'bg-surface-2 text-text-1'
                              : 'bg-surface-2 text-brand'
                          }`}
                        >
                          {r.wing}
                        </span>
                      </td>

                      <td className="p-3 text-text-1 max-w-md leading-relaxed">
                        {r.description || '—'}
                      </td>

                      <td className="p-3 text-center">
                        {(() => {
                          const assigned = users.filter((user) => user.roleId === r.id);
                          const expanded = expandedAssignedRoleId === r.id;
                          return (
                            <div className="min-w-36">
                              <button type="button" onClick={() => setExpandedAssignedRoleId(expanded ? null : r.id)} aria-expanded={expanded} className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-semibold text-text-1 hover:bg-bg">
                                {assigned.length} {assigned.length === 1 ? 'user' : 'users'} {expanded ? '▲' : '▼'}
                              </button>
                              {expanded && <ul className="mt-2 space-y-1 text-left text-[11px] text-text-2">
                                {assigned.map((user) => <li key={user.id} className="rounded bg-bg px-2 py-1">{user.fullName} <span className="text-text-3">@{user.username}</span></li>)}
                                {assigned.length === 0 && <li className="text-center text-text-3">No users assigned</li>}
                              </ul>}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {can('module.users.configure', 'COMPANY') && <button
                            onClick={() => openRolePermissions(r)}
                            className="p-1.5 text-text-2 hover:text-text-1 rounded-lg hover:bg-bg transition-colors"
                            title="Configure role permissions"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>}
                          {can('module.users.update', 'COMPANY') && <button
                            onClick={() => openEditRoleModal(r)}
                            className="p-1.5 text-text-2 hover:text-brand rounded-lg hover:bg-surface-2 transition-colors"
                            title="Edit job profile and organizational rank"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>}
                          {can('module.users.delete', 'COMPANY') && (() => {
                            const blocked = roleDeleteBlocker(r);
                            return (
                              <div className="relative group">
                                <button
                                  onClick={() => !blocked && handleDeleteRole(r)}
                                  disabled={!!blocked}
                                  className={`p-1.5 rounded-lg transition-colors ${
                                    blocked
                                      ? 'text-text-2 cursor-not-allowed'
                                      : 'text-text-2 hover:text-danger hover:bg-surface-2'
                                  }`}
                                  aria-label={blocked ?? 'Delete role'}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                                {blocked && (
                                  <div className="pointer-events-none absolute right-0 top-full z-10 mt-1 hidden w-52 rounded-lg border border-border-subtle bg-surface-1 p-2 text-[11px] text-text-2 shadow-lg group-hover:block">
                                    {blocked}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
        </div>
      </div>

      {/* MODAL 1: CREATE USER */}
      {showCreateModal && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Provision New Operator Account</h3>
              </div>
              <button aria-label="Close dialog" onClick={() => setShowCreateModal(false)} className="text-text-3 hover:text-text-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-1" className="font-semibold text-text-1 block mb-1">Username:</label>
                  <input id="UserManagementModule-field-1"
                    type="text"
                    placeholder="e.g. j.doe"
                    value={createForm.username}
                    onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-2" className="font-semibold text-text-1 block mb-1">Email Address:</label>
                  <input id="UserManagementModule-field-2"
                    type="email"
                    placeholder="e.g. j.doe@yafra.com"
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-3" className="font-semibold text-text-1 block mb-1">Full Name:</label>
                  <input id="UserManagementModule-field-3"
                    type="text"
                    placeholder="e.g. Yohannes Haile"
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1 font-semibold"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-4" className="font-semibold text-text-1 block mb-1">Phone Number:</label>
                  <input id="UserManagementModule-field-4"
                    type="text"
                    placeholder="+251 911 000000"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-5" className="font-semibold text-text-1 block mb-1">Role & Clearance Level:</label>
                  <select id="UserManagementModule-field-5"
                    value={createForm.roleId}
                    onChange={(e) => setCreateForm({ ...createForm, roleId: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  >
                    <option value="">Select a role</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.roleName} (L{r.hierarchyLevel} · {r.wing})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-6" className="font-semibold text-text-1 block mb-1">Department Wing:</label>
                  <select id="UserManagementModule-field-6"
                    value={createForm.departmentId}
                    onChange={(e) => setCreateForm({ ...createForm, departmentId: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="UserManagementModule-field-7" className="font-semibold text-text-1 block mb-1">Initial Password (Default: Yafra2026!):</label>
                <input id="UserManagementModule-field-7"
                  type="password"
                  placeholder="Leave blank for default Yafra2026!"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                />
              </div>

              <div>
                <label htmlFor="UserManagementModule-field-8" className="font-semibold text-text-1 block mb-1">Employee Photo (Optional):</label>
                <input id="UserManagementModule-field-8" type="file" accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.avif,.heic,.heif,image/*" onChange={(e) => setCreateProfileImage(e.target.files?.[0] || null)} className="block w-full rounded-lg border border-border-strong p-2 text-text-2" />
                {createProfileImage && <p className="mt-1 text-[10px] text-text-3">Selected: {createProfileImage.name}</p>}
              </div>

              <button
                type="submit"
                disabled={savingCreateUser}
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                {savingCreateUser ? <span className="animate-pulse">Saving account…</span> : <><Check className="w-4 h-4" /><span>Save & Provision Account</span></>}
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}

      {/* MODAL 2: EDIT USER */}
      {showEditModal && selectedUser && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-h-[90dvh] max-w-2xl w-full overflow-y-auto p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Edit2 className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">
                  Manage access and profile: @{selectedUser.username}
                </h3>
              </div>
              <button aria-label="Close dialog" onClick={() => setShowEditModal(false)} className="text-text-3 hover:text-text-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="mt-3 text-xs text-text-2">System role controls permissions and approval authority. Department identifies the organizational unit. Project duties are managed separately below.</p>
            {feedbackMessage && <p role={feedbackMessage.startsWith('Error:') ? 'alert' : 'status'} aria-live="polite" className={`mt-3 rounded-lg border p-3 text-xs ${feedbackMessage.startsWith('Error:') ? 'border-danger/30 bg-danger/5 text-danger' : 'border-border-subtle bg-surface-2 text-text-1'}`}>{feedbackMessage.startsWith('Error:') ? feedbackMessage.slice(7) : feedbackMessage}</p>}
            <form onSubmit={handleEditSubmit} className="mt-4 space-y-3 text-xs">
              <div className="flex items-center gap-3 rounded-xl bg-bg p-3">
                {selectedUser.profileImageUrl ? (
                  <img src={mediaUrl(selectedUser.profileImageUrl)} alt={`${selectedUser.fullName} profile`} className="h-14 w-14 rounded-full object-cover" />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand text-sm font-semibold text-on-brand">
                    {selectedUser.fullName.split(' ').map((part: string) => part[0]).slice(0, 2).join('')}
                  </div>
                )}
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border-strong bg-surface-1 px-3 py-2 font-semibold text-text-1">
                  <Camera className="h-4 w-4" />
                  {uploadingProfileImage
                    ? `Uploading… ${profileUploadPercent ?? 0}%`
                    : 'Upload employee photo'}
                  <input type="file" accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.avif,.heic,.heif,image/*" disabled={uploadingProfileImage} onChange={(e) => { void handleProfileImageChange(e.target.files?.[0]); e.currentTarget.value = ''; }} className="sr-only" />
                </label>
                <span className="text-[10px] text-text-3">JPG, PNG, WebP, GIF, TIFF, AVIF, HEIC</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-9" className="font-semibold text-text-1 block mb-1">Full Name:</label>
                  <input id="UserManagementModule-field-9"
                    type="text"
                    value={editForm.fullName}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-text-1"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-10" className="font-semibold text-text-1 block mb-1">Phone Number:</label>
                  <input id="UserManagementModule-field-10"
                    type="text"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-11" className="font-semibold text-text-1 block mb-1">System role and clearance:</label>
                  <select id="UserManagementModule-field-11"
                    value={editForm.roleId}
                    onChange={(e) => setEditForm({ ...editForm, roleId: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.roleName} (L{r.hierarchyLevel} · {r.wing})
                      </option>
                    ))}
                  </select>
                  {roles.find((role) => role.id === editForm.roleId)?.description && (
                    <p className="mt-1 text-[10px] text-text-2">{roles.find((role) => role.id === editForm.roleId)?.description}</p>
                  )}
                  <p className="mt-1 text-[10px] text-text-3">{roles.find((role) => role.id === editForm.roleId)?.wing} wing · Level {roles.find((role) => role.id === editForm.roleId)?.hierarchyLevel}</p>
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-12" className="font-semibold text-text-1 block mb-1">Department:</label>
                  <select id="UserManagementModule-field-12"
                    value={editForm.departmentId}
                    onChange={(e) => setEditForm({ ...editForm, departmentId: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-text-3">Departments are kept separate from access roles; choose the user’s organizational unit.</p>
                </div>
              </div>

              <label className="flex gap-2"><input type="checkbox" checked={editForm.isIncentiveEligible} onChange={e=>setEditForm({...editForm,isIncentiveEligible:e.target.checked})}/> Eligible for incentives</label>
              <div>
                <label htmlFor="UserManagementModule-field-13" className="font-semibold text-text-1 block mb-1">Reset Password (Optional):</label>
                <input id="UserManagementModule-field-13"
                  type="password"
                  placeholder="Enter new password if changing"
                  value={editForm.password}
                  onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                />
              </div>

              <button
                type="submit"
                disabled={savingUserChanges}
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{savingUserChanges ? 'Saving profile and access…' : 'Save profile and system access'}</span>
              </button>
            </form>

          </div>
        </ModalOverlay>
      )}

      {showAccessConfirmation && selectedUser && (
        <ModalOverlay className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="access-confirmation-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h3 id="access-confirmation-title" className="text-base font-semibold text-brand">Confirm profile and access changes</h3>
            <p className="mt-3 text-xs text-text-2">
              You are changing {editForm.roleId !== selectedUser.roleId ? 'the system role, which controls permissions and approval authority' : ''}
              {editForm.roleId !== selectedUser.roleId && editForm.departmentId !== selectedUser.departmentId ? ' and ' : ''}
              {editForm.departmentId !== selectedUser.departmentId ? 'the department' : ''} for <strong>{selectedUser.fullName}</strong>.
            </p>
            <div className="mt-3 space-y-2 rounded-lg bg-bg p-3 text-xs">
              <p><span className="font-semibold text-text-2">Current:</span> {selectedUser.role?.roleName} · Level {selectedUser.role?.hierarchyLevel} · {selectedUser.department?.name}</p>
              <p><span className="font-semibold text-text-2">New:</span> {roles.find((role) => role.id === editForm.roleId)?.roleName} · Level {roles.find((role) => role.id === editForm.roleId)?.hierarchyLevel} · {departments.find((department) => department.id === editForm.departmentId)?.name}</p>
            </div>
            <p className="mt-3 text-xs text-text-2">Project membership and explicit site role overrides will remain. Sites using the account role as their default classification will follow the new role.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAccessConfirmation(false)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1">Go back</button>
              <button type="button" disabled={savingUserChanges} onClick={() => { setShowAccessConfirmation(false); void saveUserProfileChanges(); }} className="rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50">{savingUserChanges ? 'Saving…' : 'Confirm change'}</button>
            </div>
          </section>
        </ModalOverlay>
      )}

      {showProjectDutiesModal && selectedUser && (
        <ModalOverlay className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="project-duties-title" className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-border-subtle pb-3">
              <div>
                <h3 id="project-duties-title" className="text-base font-semibold text-brand">Project assignment</h3>
                <p className="mt-1 text-xs text-text-2">{selectedUser.fullName} · duties are set separately for each project.</p>
              </div>
              <button type="button" onClick={() => setShowProjectDutiesModal(false)} aria-label="Close project duties" className="rounded-md p-1 text-text-2 hover:bg-surface-2"><X className="h-5 w-5" /></button>
            </div>
            <p className="mt-3 text-xs text-text-2">Project membership is separate from access permissions. The employee&apos;s existing system role is used for daily reports and incentive matching by default. Choose a site role only when their job on that project differs.</p>
            {feedbackMessage && <p role={feedbackMessage.startsWith('Error:') ? 'alert' : 'status'} aria-live="polite" className={`mt-3 rounded-lg border p-3 text-xs ${feedbackMessage.startsWith('Error:') ? 'border-danger/30 bg-danger/5 text-danger' : 'border-border-subtle bg-surface-2 text-text-1'}`}>{feedbackMessage.startsWith('Error:') ? feedbackMessage.slice(7) : feedbackMessage}</p>}
            <form onSubmit={handleAssignSubmit} className="mt-4 space-y-3 text-xs">
              {projects.length === 0 ? (
                <p className="rounded-lg border border-border-subtle bg-bg p-4 text-text-2">No project sites are available to assign.</p>
              ) : (
                <>
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setAssignForm((current) => projects.map((project) => current.find((item) => item.projectId === project.id) || { projectId: project.id, assignmentRole: '' }))} className="text-xs font-semibold text-brand underline">Select all listed sites</button>
                  </div>
                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {projects.map((project) => {
                      const assignment = assignForm.find((item) => item.projectId === project.id);
                      return (
                        <div key={project.id} className="grid grid-cols-1 gap-2 rounded-lg border border-border-subtle p-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.8fr)] sm:items-center">
                          <label className="flex min-w-0 cursor-pointer items-center gap-2 text-text-1">
                            <input type="checkbox" checked={!!assignment} onChange={(event) => setAssignForm((current) => event.target.checked ? [...current, { projectId: project.id, assignmentRole: '' }] : current.filter((item) => item.projectId !== project.id))} />
                            <span className="min-w-0"><strong>{project.projectCode}</strong><span className="ml-2 text-text-2">{project.projectName}</span></span>
                          </label>
                          {assignment && (
                            <select aria-label={`Optional site role override for ${project.projectCode}`} value={assignment.assignmentRole} onChange={(event) => setAssignForm((current) => current.map((item) => item.projectId === project.id ? { ...item, assignmentRole: event.target.value } : item))} className="w-full rounded border border-border-strong bg-surface-1 p-2 text-text-1">
                              <option value="">Use account role · {selectedUser.role?.roleName || 'Current role'}</option>
                              <option value="PROJECT_MANAGER">Project Manager</option>
                              <option value="SITE_ENGINEER">Site Engineer</option>
                              <option value="FOREMAN">Site Supervisor / Foreman</option>
                              <option value="RIG_OPERATOR">Lead Rig Operator</option>
                              <option value="QA_ENGINEER">Geotechnical QA Engineer</option>
                              <option value="RIG_ASSISTANT_CREW">Rig Assistant Crew</option>
                              <option value="SENIOR_MECHANIC">Senior Mechanic</option>
                              <option value="MECHANIC">Mechanic</option>
                              <option value="WELDER">Welder</option>
                              <option value="SHOTCRETE_CREW">Shotcrete Crew</option>
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {assignForm.length === 0 && (selectedUser.assignments || []).some((assignment: any) => assignment.isActive !== false) && (
                <label className="flex items-start gap-2 rounded-lg border border-border-strong bg-bg p-3 text-xs text-text-1">
                  <input type="checkbox" checked={confirmAssignmentRemoval} onChange={(event) => setConfirmAssignmentRemoval(event.target.checked)} />
                  <span>I understand this will remove the employee from all active project sites.</span>
                </label>
              )}
              <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
                <button type="button" onClick={() => setShowProjectDutiesModal(false)} className="rounded-lg border border-border-strong px-3 py-2 font-semibold text-text-1">Cancel</button>
                <button type="submit" disabled={savingAssignments || projects.length === 0 || (assignForm.length === 0 && (selectedUser.assignments || []).some((assignment: any) => assignment.isActive !== false) && !confirmAssignmentRemoval)} className="rounded-lg bg-brand px-3 py-2 font-semibold text-on-brand disabled:cursor-not-allowed disabled:opacity-50">{savingAssignments ? 'Saving assignments…' : 'Save project assignment'}</button>
              </div>
            </form>
          </section>
        </ModalOverlay>
      )}

      {pendingConfirmation && (
        <ModalOverlay className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="action-confirmation-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h3 id="action-confirmation-title" className="text-base font-semibold text-brand">
              {pendingConfirmation.kind === 'status'
                ? `${pendingConfirmation.item.isActive ? 'Deactivate' : 'Activate'} account?`
                : 'Delete role?'}
            </h3>
            <p className="mt-3 text-sm text-text-2">
              {pendingConfirmation.kind === 'status'
                ? pendingConfirmation.item.isActive
                  ? `@${pendingConfirmation.item.username} will lose access until the account is activated again.`
                  : `@${pendingConfirmation.item.username} will be able to sign in again.`
                : `Delete “${pendingConfirmation.item.roleName}”? This action cannot be undone.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={confirmingAction} onClick={() => setPendingConfirmation(null)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={confirmingAction} onClick={() => pendingConfirmation.kind === 'status' ? void confirmToggleStatus(pendingConfirmation.item) : void confirmDeleteRole(pendingConfirmation.item)} className={`rounded-lg px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50 ${pendingConfirmation.kind === 'role' || pendingConfirmation.item.isActive ? 'bg-danger' : 'bg-brand'}`}>
                {confirmingAction ? 'Working…' : pendingConfirmation.kind === 'status' ? (pendingConfirmation.item.isActive ? 'Deactivate account' : 'Activate account') : 'Delete role'}
              </button>
            </div>
          </section>
        </ModalOverlay>
      )}

      {/* MODAL 4: CREATE ROLE */}
      {showCreateRoleModal && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Define New Clearance Role</h3>
              </div>
              <button aria-label="Close dialog" onClick={() => setShowCreateRoleModal(false)} className="text-text-3 hover:text-text-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRoleSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="UserManagementModule-field-14" className="font-semibold text-text-1 block mb-1">Start from a JED job profile (optional):</label>
                <select id="UserManagementModule-field-14"
                  value={selectedProfile}
                  onChange={(e) => {
                    const profile = JED_ROLE_PROFILES.find((item) => item.roleName === e.target.value);
                    setSelectedProfile(e.target.value);
                    if (profile) {
                      setRoleForm((current) => ({
                        ...current,
                        roleName: profile.roleName,
                        wing: profile.wing,
                        hierarchyLevel: 1,
                        description: `${profile.duties} Reports to ${profile.reportsTo}.`,
                      }));
                    }
                  }}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                >
                  <option value="">Create a custom role</option>
                  {JED_ROLE_PROFILES
                    .filter((profile) => !roles.some((role) => role.roleName === profile.roleName))
                    .map((profile) => <option key={profile.roleName} value={profile.roleName}>{profile.title}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-text-2">
                  Job profiles describe duties only; access and approval rights are assigned separately.
                </p>
              </div>
              <div>
                <label htmlFor="UserManagementModule-field-15" className="font-semibold text-text-1 block mb-1">Role Identifier / Code:</label>
                <input id="UserManagementModule-field-15"
                  type="text"
                  placeholder="e.g. SENIOR_GEOTECH_CONSULTANT"
                  value={roleForm.roleName}
                  onChange={(e) => setRoleForm({ ...roleForm, roleName: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 font-mono font-semibold text-brand "
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-16" className="font-semibold text-text-1 block mb-1">Hierarchy Clearance Level:</label>
                  <input id="UserManagementModule-field-16"
                    type="number"
                    min="1"
                    max="11"
                    value={roleForm.hierarchyLevel}
                    onChange={(e) => setRoleForm({ ...roleForm, hierarchyLevel: parseInt(e.target.value, 10) || 1 })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                  <span className="text-[10px] text-text-3">Hierarchy also affects senior-level visibility. Permissions control module and action access; Level 5+ roles have broad project visibility.</span>
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-17" className="font-semibold text-text-1 block mb-1">Operational Wing:</label>
                  <select id="UserManagementModule-field-17"
                    value={roleForm.wing}
                    onChange={(e) => setRoleForm({ ...roleForm, wing: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    <option value="CIVIL">CIVIL</option>
                    <option value="MECH">MECH</option>
                    <option value="CENTRAL">CENTRAL</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="UserManagementModule-field-18" className="font-semibold text-text-1 block mb-1">Clearance Scope & Job Flow Responsibilities:</label>
                <textarea id="UserManagementModule-field-18"
                  rows={3}
                  placeholder="Describe approval authority, sign-off thresholds, and specific permissions..."
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Save & Register Role</span>
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}

      {/* MODAL 5: EDIT ROLE */}
      {showEditRoleModal && selectedRole && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Edit2 className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Edit Role: {selectedRole.roleName}</h3>
              </div>
              <button aria-label="Close dialog" onClick={() => setShowEditRoleModal(false)} className="text-text-3 hover:text-text-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditRoleSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="UserManagementModule-field-19" className="font-semibold text-text-1 block mb-1">Role Identifier / Code:</label>
                <input id="UserManagementModule-field-19"
                  type="text"
                  value={roleForm.roleName}
                  onChange={(e) => setRoleForm({ ...roleForm, roleName: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 font-mono font-semibold text-brand "
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="UserManagementModule-field-20" className="font-semibold text-text-1 block mb-1">Hierarchy Clearance Level:</label>
                  <input id="UserManagementModule-field-20"
                    type="number"
                    min="1"
                    max="11"
                    value={roleForm.hierarchyLevel}
                    onChange={(e) => setRoleForm({ ...roleForm, hierarchyLevel: parseInt(e.target.value, 10) || 1 })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="UserManagementModule-field-21" className="font-semibold text-text-1 block mb-1">Operational Wing:</label>
                  <select id="UserManagementModule-field-21"
                    value={roleForm.wing}
                    onChange={(e) => setRoleForm({ ...roleForm, wing: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    <option value="CIVIL">CIVIL</option>
                    <option value="MECH">MECH</option>
                    <option value="CENTRAL">CENTRAL</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="UserManagementModule-field-22" className="font-semibold text-text-1 block mb-1">Clearance Scope & Responsibilities:</label>
                <textarea id="UserManagementModule-field-22"
                  rows={3}
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Save Role Modifications</span>
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}

      {showRolePermissionsModal && selectedRole && (
        <ModalOverlay className="fixed inset-0 z-50 flex items-center justify-center bg-surface-2 p-3 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-permissions-title"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-1 shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-border-subtle p-5">
              <div>
                <h3 id="role-permissions-title" className="flex items-center gap-2 font-semibold text-brand">
                  <KeyRound className="h-5 w-5" />
                  Access for {selectedRole.roleName}
                </h3>
                <p className="mt-1 text-xs text-text-2">
                  Grant only the actions this role needs. A blank scope value means all records of that scope type.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRolePermissionsModal(false)}
                aria-label="Close role permissions"
                className="rounded-lg p-1 text-text-2 hover:bg-surface-2"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <label className="relative min-w-0 flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
                  <input
                    type="search"
                    value={permissionSearch}
                    onChange={(event) => setPermissionSearch(event.target.value)}
                    placeholder="Search permissions by module, action, or key"
                    className="w-full rounded-lg border border-border-strong py-2 pl-9 pr-3 text-xs"
                  />
                </label>
                <span className="text-[11px] font-semibold text-text-2">
                  {roleGrants.length} active scope grants
                </span>
              </div>
              {filteredPermissionModules.map((module) => {
                const modulePermissions = filteredPermissions.filter((permission) => permission.module === module);
                const grantedCount = modulePermissions.filter((permission) =>
                  roleGrants.some((grant) => grant.permissionKey === permission.key)
                ).length;
                return (
                <details
                  key={module}
                  open={permissionSearch.trim().length > 0}
                  className="overflow-hidden rounded-xl border border-border-subtle"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-bg px-4 py-3 text-xs font-semibold   text-text-1">
                    <span>{module}</span>
                    <span className="text-[10px] font-semibold normal-case tracking-normal text-text-2">
                      {grantedCount} of {modulePermissions.length} permissions granted
                    </span>
                  </summary>
                  <div className="divide-y divide-border-subtle">
                    {modulePermissions.map((permission) => {
                      const grants = roleGrants
                        .map((grant, index) => ({ grant, index }))
                        .filter(({ grant }) => grant.permissionKey === permission.key);
                      return (
                        <div key={permission.id} className="space-y-2 p-3">
                          <label className="flex min-w-0 items-start gap-2 text-sm text-text-1">
                            <input
                              type="checkbox"
                              checked={grants.length > 0}
                              onChange={() => toggleRoleGrant(permission.key)}
                              className="mt-1 h-4 w-4 accent-emerald-700"
                            />
                            <span className="min-w-0">
                              <span className="block font-semibold">{permission.description || permission.key}</span>
                              <span className="block break-all font-mono text-[10px] text-text-2">{permission.key}</span>
                            </span>
                          </label>

                          {grants.length === 0 ? (
                            <p className="pl-6 text-xs text-text-3">Not granted</p>
                          ) : (
                            <div className="space-y-2 pl-6">
                              {grants.map(({ grant, index }) => (
                                <div key={`${permission.id}-${index}`} className="grid grid-cols-1 items-center gap-2 rounded-lg bg-bg p-2 md:grid-cols-[150px_minmax(180px,1fr)_auto]">
                                  <select
                                    aria-label={`${permission.key} scope`}
                                    value={grant.scopeType}
                                    onChange={(e) => updateGrant(index, {
                                      scopeType: e.target.value as RoleGrant['scopeType'],
                                      scopeValue: null,
                                    })}
                                    className="w-full rounded-lg border border-border-strong p-2 text-xs"
                                  >
                                    <option value="OWN">Own records</option>
                                    <option value="PROJECT">Project</option>
                                    <option value="DEPARTMENT">Department</option>
                                    <option value="WING">Wing</option>
                                    <option value="COMPANY">Company-wide</option>
                                  </select>

                                  {grant.scopeType === 'PROJECT' && (
                                    <select
                                      aria-label={`${permission.key} project scope value`}
                                      value={grant.scopeValue || ''}
                                      onChange={(e) => updateGrant(index, { scopeValue: e.target.value || null })}
                                      className="w-full rounded-lg border border-border-strong p-2 text-xs"
                                    >
                                      <option value="">All projects</option>
                                      {projects.map((project) => (
                                        <option key={project.id} value={project.id}>{project.projectCode} — {project.projectName}</option>
                                      ))}
                                    </select>
                                  )}
                                  {grant.scopeType === 'DEPARTMENT' && (
                                    <select
                                      aria-label={`${permission.key} department scope value`}
                                      value={grant.scopeValue || ''}
                                      onChange={(e) => updateGrant(index, { scopeValue: e.target.value || null })}
                                      className="w-full rounded-lg border border-border-strong p-2 text-xs"
                                    >
                                      <option value="">All departments</option>
                                      {departments.map((department) => (
                                        <option key={department.id} value={department.id}>{department.name}</option>
                                      ))}
                                    </select>
                                  )}
                                  {grant.scopeType === 'WING' && (
                                    <select
                                      aria-label={`${permission.key} wing scope value`}
                                      value={grant.scopeValue || ''}
                                      onChange={(e) => updateGrant(index, { scopeValue: e.target.value || null })}
                                      className="w-full rounded-lg border border-border-strong p-2 text-xs"
                                    >
                                      <option value="">All wings</option>
                                      <option value="CIVIL">CIVIL</option>
                                      <option value="MECH">MECH</option>
                                      <option value="CENTRAL">CENTRAL</option>
                                    </select>
                                  )}
                                  {!['PROJECT', 'DEPARTMENT', 'WING'].includes(grant.scopeType) && (
                                    <span className="text-xs text-text-2">
                                      {grant.scopeType === 'COMPANY' ? 'Any company record' : 'Records created by this user'}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => removeGrant(index)}
                                    className="justify-self-start rounded-md border border-border-strong px-2 py-1 text-xs font-semibold text-text-2 hover:bg-surface-1"
                                    aria-label={`Remove ${permission.key} scope`}
                                  >
                                    Remove
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() => addRoleGrant(permission.key)}
                                className="text-xs font-semibold text-brand underline"
                              >
                                Add another scope
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </details>
              );
              })}
              {permissions.length === 0 && (
                <p className="rounded-lg bg-surface-2 p-3 text-sm text-warning">
                  Permission catalogue is empty. Run the core and permission database seeds first.
                </p>
              )}
              {permissions.length > 0 && filteredPermissions.length === 0 && (
                <p className="rounded-lg bg-bg p-3 text-sm text-text-2">No permissions match this search.</p>
              )}
            </div>

            <footer className="flex flex-col-reverse justify-between gap-3 border-t border-border-subtle p-4 sm:flex-row sm:items-center">
              <p className="text-xs text-warning">Rank does not substitute for an explicit permission grant.</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRolePermissionsModal(false)}
                  className="rounded-lg border border-border-strong px-4 py-2 text-sm font-semibold text-text-1"
                >
                  Cancel
                </button>
                {can('module.users.configure', 'COMPANY') && <button
                  type="button"
                  onClick={handleSaveRolePermissions}
                  disabled={isSavingGrants}
                  className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {isSavingGrants ? 'Saving…' : 'Save permissions'}
                </button>}
              </div>
            </footer>
          </section>
        </ModalOverlay>
      )}
    </div>
  );
}
