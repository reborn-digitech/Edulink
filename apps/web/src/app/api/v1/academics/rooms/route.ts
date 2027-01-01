import { academicsIdResultSchema, collegeRoomsQuerySchema, collegeRoomsSchema, roomSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveRoom } from "@/lib/academics";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { collegeRooms } from "@/lib/room-norms";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/rooms — The college's rooms with their areas, beside what AICTE asks for a session. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "IQAC");
    const query = collegeRoomsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    return ok(collegeRoomsSchema.parse(await collegeRooms(ctx, query.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/rooms");
  }
}

/** POST /api/v1/academics/rooms — A room made or changed, with its area, place and photograph. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = roomSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const q = parsed.data;
    return ok(academicsIdResultSchema.parse(await saveRoom(ctx, q)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/rooms");
  }
}
