import { RUNS } from "@/lib/engine";
import { handle, UserError } from "@/lib/http";
import { deleteDoc, readDoc } from "@/lib/storage";
import type { Run } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async () => {
    const run = await readDoc<Run>(RUNS, id);
    if (!run) throw new UserError("Çalışma bulunamadı", 404);
    return { run };
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(() => deleteDoc(RUNS, id));
}
