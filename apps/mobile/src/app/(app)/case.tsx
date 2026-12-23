import { useLocalSearchParams } from "expo-router";
import { BackTo } from "@/components/back-to";
import { CaseScreen } from "@/screens/cases/one";
import { CaseGate } from "@/screens/cases/shared";

/** Not a tab: "‹ Back" above the title. One case (24 Dec 2026), from the list or a notice; the tab stays mounted, so another case starts afresh. */
export default function Route() {
  const { caseId } = useLocalSearchParams<{ caseId?: string }>();
  return (
    <BackTo fallback="/(app)/cases">
      <CaseGate key={String(caseId ?? "")}>
        <CaseScreen />
      </CaseGate>
    </BackTo>
  );
}
