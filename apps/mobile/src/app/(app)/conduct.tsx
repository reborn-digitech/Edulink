import { BackTo } from "@/components/back-to";
import { ConductScreen } from "@/screens/cases/conduct";

/** Not a tab: "‹ Back" above the title. The code of conduct a student signs, and a notice about themselves (24 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)">
      <ConductScreen />
    </BackTo>
  );
}
