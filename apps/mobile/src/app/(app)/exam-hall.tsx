import { BackTo } from "@/components/back-to";
import { ExamHallScreen } from "@/screens/exams/hall";

/** Not a tab: "‹ Back" above the title. One hall of an exam duty: who sat, and with which answer book (24 Dec 2026). */
export default function Route() {
  return (
    <BackTo fallback="/(app)/exam-duties">
      <ExamHallScreen />
    </BackTo>
  );
}
