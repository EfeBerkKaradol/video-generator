import { z } from "zod";
import { handle, readBody } from "@/lib/http";
import { advancePost } from "@/lib/instagram";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async () => {
    const { rev } = await readBody(req, z.object({ rev: z.number().int() }));
    return { post: await advancePost(id, rev) };
  });
}
