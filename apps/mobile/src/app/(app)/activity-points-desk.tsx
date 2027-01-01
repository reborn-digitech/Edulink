import { BackTo } from "@/components/back-to";
import { PointsDeskScreen } from "@/screens/academics/points";

/** Not a tab: "‹ Back" above the title. The claims for activity points sent to a teacher or a head (WELFARE-22, 29 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <PointsDeskScreen />
    </BackTo>
  );
}
