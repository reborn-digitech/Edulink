import { hostelAllotSchema, hostelBoarderSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { allotBed } from "@/lib/hostel";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/hostel/allotments — A pupil to a bed from a day. At a college, a bed the student's record does not settle is 409 until `confirmed` (EXTRA-P09). */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("WARDEN", "ADMIN");
    const parsed = hostelAllotSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(hostelBoarderSchema.parse(await allotBed(ctx, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/hostel/allotments");
  }
}
