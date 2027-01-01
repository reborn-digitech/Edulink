import { COUNCIL_SEATS, type CouncilSeat } from "@edulink/contracts";
import type { Translate } from "./i18n/dictionary";

/** The short name of a council's seat, as a list says it of one person; the form's boxes have the long one (councilNotices.seat). */
export const seatName = (t: Translate, seat: string): string => ((COUNCIL_SEATS as readonly string[]).includes(seat) ? t(`councilNotices.seatShort.${seat as CouncilSeat}`) : seat);

/** The seat beside a role, for a list: left out where the role says it already, as "President" says that somebody is an office bearer. */
export function seatBeside(t: Translate, m: { seat?: string | null; role: string }): string {
  if (!m.seat) return "";
  const name = seatName(t, m.seat);
  const role = m.role.trim().toLowerCase();
  return role && (m.seat === "OFFICE_BEARER" || role === name.toLowerCase()) ? "" : name;
}
