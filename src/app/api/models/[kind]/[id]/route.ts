import { getControls } from "@/lib/higgsfield/catalog";
import { handle, UserError } from "@/lib/http";

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await ctx.params;
  return handle(async () => {
    if (kind !== "video" && kind !== "image") throw new UserError("Geçersiz istek");
    return { controls: await getControls(kind, id) };
  });
}
