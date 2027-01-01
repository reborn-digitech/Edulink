import { guidedStudentsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { guidedStudents } from "@/lib/academics-tracks";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/tracks/guided — the students of honours with research whom the reader guides. */
export async function GET() {
  try {
    return ok(guidedStudentsSchema.parse(await guidedStudents(await requireApiRoles("FACULTY", "HOD"))));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/tracks/guided");
  }
}
