import { examActionResultSchema, examHallSaveSchema, examHallSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { hallView, saveHall } from "@/lib/exam-hall";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ examRoomId: string }> };

/** GET /api/v1/exam-cell/rooms/{examRoomId}/attendance — Who sat in a hall and with which answer book, seat by seat. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const p = await params;
    return ok(examHallSchema.parse(await hallView(ctx, p.examRoomId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/rooms/[examRoomId]/attendance");
  }
}

/** POST /api/v1/exam-cell/rooms/{examRoomId}/attendance — Mark the seats, close the hall, or open it again. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const p = await params;
    const parsed = examHallSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await saveHall(ctx, p.examRoomId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/rooms/[examRoomId]/attendance");
  }
}
