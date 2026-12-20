// Üretilen videoların kalıcı olarak saklanması.
// BLOB_READ_WRITE_TOKEN varsa Vercel Blob kullanılır (Vercel'de gerekli),
// yoksa videolar yerel ./data klasörüne yazılır (bilgisayarda çalıştırırken).
import { head, list, put } from "@vercel/blob";
import { promises as fs } from "node:fs";
import path from "node:path";

export type VideoMeta = {
  id: string;
  title: string;
  description: string;
  prompt: string;
  negativePrompt: string;
  modelId: string;
  duration: number;
  audio: boolean;
  createdAt: string;
  completedAt: string;
  videoUrl: string;
  sizeBytes: number;
};

const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const LOCAL_DIR = path.join(process.cwd(), "data");
const PREFIX = "reels/";

export function isSafeId(id: string) {
  return /^[a-zA-Z0-9-]{8,64}$/.test(id);
}

export async function findVideo(id: string): Promise<VideoMeta | null> {
  if (blobEnabled()) {
    try {
      const h = await head(`${PREFIX}${id}.json`);
      const r = await fetch(h.url, { cache: "no-store" });
      return r.ok ? ((await r.json()) as VideoMeta) : null;
    } catch {
      return null;
    }
  }
  try {
    return JSON.parse(await fs.readFile(path.join(LOCAL_DIR, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}

export async function saveVideo(
  data: Uint8Array,
  contentType: string,
  meta: Omit<VideoMeta, "videoUrl" | "sizeBytes" | "completedAt">,
): Promise<VideoMeta> {
  let videoUrl: string;
  if (blobEnabled()) {
    const blob = await put(`${PREFIX}${meta.id}.mp4`, Buffer.from(data), {
      access: "public",
      contentType,
      addRandomSuffix: true,
    });
    videoUrl = blob.url;
  } else {
    await fs.mkdir(LOCAL_DIR, { recursive: true });
    await fs.writeFile(path.join(LOCAL_DIR, `${meta.id}.mp4`), data);
    videoUrl = `/api/media/${meta.id}.mp4`;
  }
  const full: VideoMeta = {
    ...meta,
    videoUrl,
    sizeBytes: data.byteLength,
    completedAt: new Date().toISOString(),
  };
  const json = JSON.stringify(full, null, 2);
  if (blobEnabled()) {
    await put(`${PREFIX}${meta.id}.json`, json, {
      access: "public",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  } else {
    await fs.writeFile(path.join(LOCAL_DIR, `${meta.id}.json`), json);
  }
  return full;
}

export async function listVideos(): Promise<VideoMeta[]> {
  let metas: VideoMeta[] = [];
  if (blobEnabled()) {
    const { blobs } = await list({ prefix: PREFIX, limit: 1000 });
    const jsons = blobs.filter((b) => b.pathname.endsWith(".json"));
    metas = (
      await Promise.all(
        jsons.map(async (b) => {
          try {
            const r = await fetch(b.url, { cache: "no-store" });
            return r.ok ? ((await r.json()) as VideoMeta) : null;
          } catch {
            return null;
          }
        }),
      )
    ).filter((m): m is VideoMeta => m !== null);
  } else {
    try {
      const files = (await fs.readdir(LOCAL_DIR)).filter((f) => f.endsWith(".json"));
      metas = await Promise.all(
        files.map(async (f) => JSON.parse(await fs.readFile(path.join(LOCAL_DIR, f), "utf8"))),
      );
    } catch {
      metas = [];
    }
  }
  return metas.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Yerel moddaki video dosyasının yolu. */
export function localVideoPath(name: string) {
  return path.join(LOCAL_DIR, name);
}
