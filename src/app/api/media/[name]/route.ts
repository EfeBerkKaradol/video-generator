// Yerel modda (Blob yokken) kaydedilen videoları sunar; video oynatıcı için Range destekli.
import { promises as fs } from "node:fs";
import { localVideoPath } from "@/lib/storage";

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!/^[a-zA-Z0-9-]{8,64}\.mp4$/.test(name)) return new Response("Bulunamadı", { status: 404 });
  let buf: Buffer;
  try {
    buf = await fs.readFile(localVideoPath(name));
  } catch {
    return new Response("Bulunamadı", { status: 404 });
  }
  const size = buf.byteLength;
  const range = req.headers.get("range");
  const m = range?.match(/bytes=(\d*)-(\d*)/);
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    return new Response(new Uint8Array(buf.subarray(start, end + 1)), {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
      },
    });
  }
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size), "Accept-Ranges": "bytes" },
  });
}
