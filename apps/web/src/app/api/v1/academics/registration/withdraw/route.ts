import { registrationWithdrawSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { withdrawCourse } from "@/lib/academics-registration";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { registrationForPhones } from "../for-phones";

/** POST /api/v1/academics/registration/withdraw — a course given up after registration has closed; the answer is the registration as it then stands. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT", "ADMIN");
    const parsed = registrationWithdrawSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(registrationForPhones(await withdrawCourse(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/registration/withdraw");
  }
}
