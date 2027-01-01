import { BackTo } from "@/components/back-to";
import { GrievanceBenchScreen } from "@/screens/iqac/bench";

/** Not a tab: "‹ Back" above the title. The students' complaints as the grievance committee works them (24 December 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <GrievanceBenchScreen />
    </BackTo>
  );
}
