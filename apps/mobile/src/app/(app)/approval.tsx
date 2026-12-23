import { BackTo } from "@/components/back-to";
import { LetterScreen } from "@/screens/college-office/approvals";

/** Not a tab: "‹ Back" above the title. One letter of the approvals register, with its open points (December 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/approvals">
      <LetterScreen />
    </BackTo>
  );
}
