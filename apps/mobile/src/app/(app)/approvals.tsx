import { BackTo } from "@/components/back-to";
import { ApprovalsScreen } from "@/screens/college-office/approvals";

/** Not a tab: "‹ Back" above the title. A college's approvals register, read (December 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <ApprovalsScreen />
    </BackTo>
  );
}
