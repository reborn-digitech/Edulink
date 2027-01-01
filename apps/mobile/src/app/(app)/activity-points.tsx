import { BackTo } from "@/components/back-to";
import { StudentPointsScreen } from "@/screens/academics/points";

/** Not a tab: "‹ Back" above the title. A student's activity points of the technical council (WELFARE-22, 29 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <StudentPointsScreen />
    </BackTo>
  );
}
