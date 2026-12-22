// Dosyalar tarayıcıdan doğrudan Blob'a gider (Vercel işlevlerinin 4,5 MB sınırına takılmaz).
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { handle, UserError } from "@/lib/http";

export async function POST(req: Request) {
  return handle(async () => {
    if (!process.env.BLOB_READ_WRITE_TOKEN)
      throw new UserError("Dosya yüklemek için Blob bağlantısında read-write token seçeneğini açıp yeniden deploy et.");
    return handleUpload({
      request: req,
      body: (await req.json()) as HandleUploadBody,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith("panel-media/")) throw new Error("Geçersiz yükleme yolu");
        return {
          allowedContentTypes: ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/quicktime", "video/webm", "audio/mpeg", "audio/wav"],
          maximumSizeInBytes: 300 * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
  });
}
