import type { HostelMedical } from "@edulink/contracts";
import type { Translate } from "@edulink/i18n";

/** The doctor or hospital a college hostel calls, in one line, as the web's components/hostel/parts.tsx says it. */
export function doctorLine(m: HostelMedical, t: Translate): string {
  const far = m.distanceKm === null ? null : m.distanceKm === 0 ? t("hostel.doctorHere") : t("hostel.doctorKm", { km: m.distanceKm });
  return t("hostel.doctorIs", { line: [m.provider, far, m.hours, m.phone].filter(Boolean).join(" · ") });
}
