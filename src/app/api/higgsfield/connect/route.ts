import { beginConnect } from "@/lib/higgsfield/client";
import { handle } from "@/lib/http";
import { updateSettings } from "@/lib/settings";

export async function POST(req: Request) {
  return handle(async () => ({ url: await beginConnect(new URL("/api/higgsfield/callback", req.url).toString()) }));
}

export async function DELETE() {
  return handle(async () => {
    await updateSettings((s) => ({ ...s, higgsfield: undefined }));
  });
}
