import { z } from "zod";
import { handle, readBody } from "@/lib/http";
import { addAccount, removeAccount } from "@/lib/instagram";

export async function POST(req: Request) {
  return handle(async () => addAccount((await readBody(req, z.object({ token: z.string().trim().min(20).max(1000) }))).token));
}

export async function DELETE(req: Request) {
  return handle(async () => {
    await removeAccount((await readBody(req, z.object({ id: z.string() }))).id);
  });
}
