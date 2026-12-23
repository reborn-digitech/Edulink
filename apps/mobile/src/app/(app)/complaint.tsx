import { BackTo } from "@/components/back-to";
import { StaffVoiceScreen } from "@/screens/cases/complain";

/** Not a tab: "‹ Back" above the title. A complaint of harassment or ragging by a member of a college's staff, and their own cases (24 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <StaffVoiceScreen />
    </BackTo>
  );
}
