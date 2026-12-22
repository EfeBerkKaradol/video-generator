// Yerel modda (Blob yokken) kaydedilen dosyaları sunar; video oynatıcı için Range destekli.
import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { blobEnabled, LOCAL_MEDIA, localMediaPath, mimeFor } from "@/lib/storage";

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const missing = () => new Response("Bulunamadı", { status: 404 });
  if (blobEnabled() || !LOCAL_MEDIA.test(name)) return missing();
  const file = localMediaPath(name);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return missing();

  const m = req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  const start = m?.[1] ? Number(m[1]) : 0;
  const end = m?.[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: m ? 206 : 200,
    headers: {
      "Content-Type": mimeFor(name),
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      // Yüklenen SVG'lerin panelde betik çalıştırmasını önler
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      ...(m ? { "Content-Range": `bytes ${start}-${end}/${stat.size}` } : {}),
    },
  });
}
