import { BackTo } from "@/components/back-to";
import { useRole } from "@/lib/session";
import { Account } from "@/screens/shared/account";
import { TeacherProfile } from "@/screens/teacher/profile";
import { StudentProfile } from "@/screens/family/student-profile";
import { ExpertProfile } from "@/screens/expert/profile";

/** "Me": the web's /teacher/profile, /student/profile and /expert/profile; anyone else's is their account, where a notice sent before 22 December 2026 about a lecturer's own record still leads. */
function RouteInner() {
  const role = useRole();
  if (role === "TEACHER") return <TeacherProfile />;
  if (role === "STUDENT") return <StudentProfile />;
  if (role === "EXPERT") return <ExpertProfile />;
  return <Account />;
}

/** Not a tab: "‹ Back" above the title. */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <RouteInner />
    </BackTo>
  );
}
