import { BackTo } from "@/components/back-to";
import { PrivacyScreen } from "@/screens/shared/privacy";

/** Not a tab: "‹ Back" above the title. The college's privacy notice, and what one asks it about one's own data (29 December 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <PrivacyScreen />
    </BackTo>
  );
}
