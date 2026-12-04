export type PortalRole = 'super_admin' | 'admin' | 'course_rep' | 'student';

export type PortalRoleAssignment = {
  role: PortalRole;
  classAssigned: string | null;
};

type PortalRoleRow = {
  role: string;
  class_assigned?: string | null;
};

export function mapPortalRoleRows(rows: readonly PortalRoleRow[] | null): PortalRoleAssignment {
  if (rows?.some((row) => row.role === 'platform_admin')) {
    return { role: 'super_admin', classAssigned: null };
  }
  if (rows?.some((row) => row.role === 'attendance_admin')) {
    return { role: 'admin', classAssigned: null };
  }

  const courseRep = rows?.find((row) => row.role === 'course_rep');
  return courseRep
    ? { role: 'course_rep', classAssigned: courseRep.class_assigned ?? null }
    : { role: 'student', classAssigned: null };
}
