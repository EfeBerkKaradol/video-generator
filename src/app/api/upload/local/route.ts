// Blob yokken (bilgisayarda çalışırken) yükleme.
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { handle, UserError } from "@/lib/http";
import { withTemp } from "@/lib/media";
import { blobEnabled, extFor, saveMedia } from "@/lib/storage";

export async function PUT(req: Request) {
  return handle(async () => {
    const mime = req.headers.get("content-type") ?? "";
    if (blobEnabled() || !req.body || extFor(mime) === "bin") throw new UserError("Bu dosya yüklenemiyor");
    return withTemp(async (dir) => {
      await pipeline(Readable.fromWeb(req.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(`${dir}/up`));
      return { url: await saveMedia(`${dir}/up`, mime) };
    });
  });
}
