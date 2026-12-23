import { BackTo } from "@/components/back-to";
import { CasesScreen } from "@/screens/cases/list";
import { CaseGate } from "@/screens/cases/shared";

/** Not a tab: "‹ Back" above the title. The cases of harassment and ragging its reader may open (24 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <CaseGate>
        <CasesScreen />
      </CaseGate>
    </BackTo>
  );
}
