import { BackTo } from "@/components/back-to";
import { CourseFeedbackScreen } from "@/screens/iqac/feedback";

/** Not a tab: "‹ Back" above the title. A lecturer's course feedback, and for a head the department's (29 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/more">
      <CourseFeedbackScreen />
    </BackTo>
  );
}
