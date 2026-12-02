/** Stored on a project assignment when the employee's current system role is the job-role source. */
export const INHERIT_USER_ROLE = '__INHERIT_USER_ROLE__';

export function resolveProjectAssignmentRole(assignmentRole: string | null | undefined, userRoleName: string) {
  return !assignmentRole || assignmentRole === INHERIT_USER_ROLE ? userRoleName : assignmentRole;
}

export function usesUserRole(assignmentRole: string | null | undefined, userRoleName: string) {
  return !assignmentRole || assignmentRole === INHERIT_USER_ROLE || assignmentRole === userRoleName;
}
