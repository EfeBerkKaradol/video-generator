import { z } from "zod";
import { advance, loadRun } from "@/lib/engine";
import { handle, readBody } from "@/lib/http";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async () => {
    const { rev } = await readBody(req, z.object({ rev: z.number().int() }));
    return { run: await advance(await loadRun(id, rev)) };
  });
}
