/**
 * Where a notice about a person's own leave or own record leads. /teacher/... is the school teacher's and closed to
 * everyone else, so a notice sent there by habit lands a lecturer on the page for changing roles.
 */
export function ownLeavePage(role: string): string {
  return role === "TEACHER" || role === "PRINCIPAL" ? "/teacher/leave" : "/account/leave";
}

export function ownRecordPage(role: string): string {
  return role === "STUDENT" ? "/student/profile" : role === "TEACHER" ? "/teacher/profile" : "/account";
}
