// Kalıcı kayıt. Blob deposu bağlıysa Vercel Blob (Vercel'de gerekli), yoksa yerel ./data.
//
// Belgeler (çalışmalar, paylaşımlar, ayarlar) değişmez sürümler halinde yazılır:
//   panel/<koleksiyon>/<id>/<sürüm>.json
// Aynı sürüm iki kez yazılamaz. Bu hem Blob'un CDN önbelleğinin eski veri döndürmesini önler
// hem de iki sekmenin aynı üretimi iki kez başlatmasını (iki kez kredi harcamasını) engeller.
import { BlobNotFoundError, del, head, list, put } from "@vercel/blob";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export function blobEnabled(): boolean {
  // Vercel yeni bağlantılarda yalnızca BLOB_STORE_ID ekler (kimlik OIDC ile gelir)
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return true;
  if (process.env.VERCEL) throw new Error("Blob deposu bağlı değil. Vercel projesinde Storage bölümünden public bir Blob deposu bağla.");
  return false;
}
const DATA = path.join(process.cwd(), "data");
const MEDIA_DIR = path.join(DATA, "media");
const KEEP_REVS = 3;

export class ConflictError extends Error {
  constructor() {
    super("Kayıt başka bir sekmede güncellendi");
  }
}

export const isSafeId = (id: string) => /^[a-zA-Z0-9-]{4,64}$/.test(id);

type Doc = { id: string; rev: number };
const revName = (rev: number) => `${String(rev).padStart(6, "0")}.json`;
const dirOf = (coll: string, id: string) => `panel/${coll}/${id}/`;
const parseRev = (p: string) => Number(p.match(/(\d{6})\.json$/)?.[1] ?? 0);

async function fetchJson<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { cache: "no-store" });
  return r.ok ? ((await r.json()) as T) : null;
}

export async function readDoc<T extends Doc>(coll: string, id: string): Promise<T | null> {
  if (!isSafeId(id)) return null;
  if (blobEnabled()) {
    const { blobs } = await list({ prefix: dirOf(coll, id), limit: 100 });
    const last = blobs.sort((a, b) => parseRev(b.pathname) - parseRev(a.pathname))[0];
    return last ? fetchJson<T>(last.url) : null;
  }
  const dir = path.join(DATA, dirOf(coll, id));
  const last = (await fs.readdir(dir).catch(() => [] as string[])).sort().at(-1);
  return last ? (JSON.parse(await fs.readFile(path.join(dir, last), "utf8")) as T) : null;
}

/**
 * Bilinen bir sürümü okur (listelemeden, ucuz işlemle). Yalnızca son birkaç sürüm saklandığı için
 * çok geride kalmış bir sekme null alır.
 */
export async function readDocRev<T extends Doc>(coll: string, id: string, rev: number): Promise<T | null> {
  if (!isSafeId(id) || !Number.isInteger(rev) || rev < 1) return null;
  const name = dirOf(coll, id) + revName(rev);
  if (blobEnabled()) {
    try {
      return await fetchJson<T>((await head(name)).url);
    } catch (e) {
      if (e instanceof BlobNotFoundError) return null;
      throw e;
    }
  }
  try {
    return JSON.parse(await fs.readFile(path.join(DATA, name), "utf8")) as T;
  } catch {
    return null;
  }
}

/** doc.rev bir artırılarak yazılır; o sürüm zaten varsa ConflictError. */
export async function writeDoc<T extends Doc>(coll: string, doc: T): Promise<T> {
  const next = { ...doc, rev: doc.rev + 1 };
  const json = JSON.stringify(next);
  const dir = dirOf(coll, doc.id);
  if (blobEnabled()) {
    try {
      const saved = await put(dir + revName(next.rev), json, {
        access: "public",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: false,
      });
      if (next.rev > KEEP_REVS) {
        const old = new URL(saved.url);
        old.pathname = `/${dir}${revName(next.rev - KEEP_REVS)}`;
        await del(old.toString()).catch(() => {});
      }
    } catch (e) {
      if (/already exists/i.test(String(e))) throw new ConflictError();
      throw e;
    }
    return next;
  }
  const local = path.join(DATA, dir);
  await fs.mkdir(local, { recursive: true });
  try {
    await fs.writeFile(path.join(local, revName(next.rev)), json, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new ConflictError();
    throw e;
  }
  if (next.rev > KEEP_REVS) await fs.rm(path.join(local, revName(next.rev - KEEP_REVS)), { force: true });
  return next;
}

export async function listDocs<T extends Doc & { createdAt: string }>(coll: string, max = 60): Promise<T[]> {
  let docs: (T | null)[];
  if (blobEnabled()) {
    const latest = new Map<string, { url: string; rev: number; at: number }>();
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: `panel/${coll}/`, limit: 1000, cursor });
      for (const b of page.blobs) {
        const id = b.pathname.split("/")[2];
        const rev = parseRev(b.pathname);
        if (rev > (latest.get(id)?.rev ?? 0)) latest.set(id, { url: b.url, rev, at: b.uploadedAt.getTime() });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    const recent = [...latest.values()].sort((a, b) => b.at - a.at).slice(0, max);
    docs = await Promise.all(recent.map((d) => fetchJson<T>(d.url)));
  } else {
    const ids = await fs.readdir(path.join(DATA, "panel", coll)).catch(() => [] as string[]);
    docs = await Promise.all(ids.map((id) => readDoc<T>(coll, id)));
  }
  return docs
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, max);
}

export async function deleteDoc(coll: string, id: string) {
  if (!isSafeId(id)) return;
  if (blobEnabled()) {
    const { blobs } = await list({ prefix: dirOf(coll, id), limit: 100 });
    if (blobs.length) await del(blobs.map((b) => b.url));
    return;
  }
  await fs.rm(path.join(DATA, dirOf(coll, id)), { recursive: true, force: true });
}

// --- Medya dosyaları ---

const EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

export const extFor = (mime: string) => EXT[mime.split(";")[0]] ?? "bin";
export const mimeFor = (name: string) =>
  Object.entries(EXT).find(([, e]) => e === name.split(".").pop()?.toLowerCase())?.[0] ?? "application/octet-stream";

export const LOCAL_MEDIA = /^[a-zA-Z0-9-]{4,80}\.[a-z0-9]{2,4}$/;
export const localMediaPath = (name: string) => path.join(MEDIA_DIR, path.basename(name));

export async function saveMedia(file: string, mime: string): Promise<string> {
  const name = `${crypto.randomUUID()}.${extFor(mime)}`;
  if (blobEnabled()) {
    const blob = await put(`panel-media/${name}`, createReadStream(file), {
      access: "public",
      contentType: mime,
      addRandomSuffix: true,
      multipart: true,
    });
    return blob.url;
  }
  await fs.mkdir(MEDIA_DIR, { recursive: true });
  await fs.copyFile(file, localMediaPath(name));
  return `/api/media/${name}`;
}

/** Panelin kendi deposundaki bir adres mi? Başka adreslerden dosya çekilmez. */
export function isOwnMedia(url: string): boolean {
  if (url.startsWith("/api/media/")) return !blobEnabled() && LOCAL_MEDIA.test(url.slice("/api/media/".length));
  try {
    const u = new URL(url);
    return (
      blobEnabled() &&
      u.protocol === "https:" &&
      u.hostname.endsWith(".public.blob.vercel-storage.com") &&
      u.pathname.startsWith("/panel-media/")
    );
  } catch {
    return false;
  }
}

/** Panel medyasını ya da Higgsfield çıktısını geçici dosyaya indirir; mime döner. */
export async function downloadTo(url: string, dest: string): Promise<{ mime: string; bytes: number }> {
  if (url.startsWith("/api/media/")) {
    const name = url.slice("/api/media/".length);
    await fs.copyFile(localMediaPath(name), dest);
    return { mime: mimeFor(name), bytes: (await fs.stat(dest)).size };
  }
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Dosya indirilemedi (${r.status})`);
  await pipeline(Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(dest));
  const header = r.headers.get("content-type")?.split(";")[0];
  const mime = header && EXT[header] ? header : mimeFor(new URL(url).pathname);
  return { mime, bytes: (await fs.stat(dest)).size };
}
