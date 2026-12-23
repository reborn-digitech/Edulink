import { BackTo } from "@/components/back-to";
import { MyPointsScreen } from "@/screens/shared/my-points";

/** Not a tab: "‹ Back" above the title. The points of a council, the university or a visiting team that name the reader (December 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <MyPointsScreen />
    </BackTo>
  );
}
