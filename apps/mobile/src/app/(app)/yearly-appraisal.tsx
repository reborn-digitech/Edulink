import { BackTo } from "@/components/back-to";
import { YearlyAppraisalScreen } from "@/screens/shared/yearly-appraisal";

/** Not a tab: "‹ Back" above the title. My own yearly appraisal at a college. */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <YearlyAppraisalScreen />
    </BackTo>
  );
}
