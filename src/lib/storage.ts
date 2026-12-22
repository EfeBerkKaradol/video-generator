// Kalıcı kayıt: her şey bu tarayıcının IndexedDB'sinde durur, sunucu yoktur.
// Belgeler sürümlüdür; eski sürümün üzerine yazmaya çalışan sekme ConflictError alır.

export class ConflictError extends Error {
  constructor() {
    super("Kayıt başka bir sekmede güncellendi");
  }
}

/** Kullanıcıya olduğu gibi gösterilebilecek hata. */
export class UserError extends Error {}

type Doc = { id: string; rev: number };
const DOCS = "docs";
const MEDIA = "media";

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("reels-studyo", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(DOCS);
      req.result.createObjectStore(MEDIA);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(new Error("Tarayıcı kayıt alanı açılamadı. Gizli pencerede olabilirsin."));
    };
  }));
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () =>
      reject(tx.error?.name === "QuotaExceededError" ? new UserError("Tarayıcıda yer kalmadı. Eski çalışmaları sil.") : tx.error);
  });

const store = async (name: string, mode: IDBTransactionMode = "readonly") => (await db()).transaction(name, mode).objectStore(name);

export async function readDoc<T extends Doc>(coll: string, id: string): Promise<T | null> {
  return ((await done((await store(DOCS)).get(`${coll}/${id}`))) as T | undefined) ?? null;
}

/** doc.rev bir artırılarak yazılır; kayıttaki sürüm doc.rev değilse ConflictError. */
export async function writeDoc<T extends Doc>(coll: string, doc: T): Promise<T> {
  const s = await store(DOCS, "readwrite");
  const end = finished(s.transaction);
  const key = `${coll}/${doc.id}`;
  const current = (await done(s.get(key))) as Doc | undefined;
  if ((current?.rev ?? 0) !== doc.rev) {
    await end;
    throw new ConflictError();
  }
  const next = { ...doc, rev: doc.rev + 1 };
  s.put(next, key);
  await end;
  return next;
}

export async function listDocs<T extends Doc & { createdAt: string }>(coll: string): Promise<T[]> {
  const docs = (await done((await store(DOCS)).getAll(IDBKeyRange.bound(`${coll}/`, `${coll}/\uffff`)))) as T[];
  return docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Belgeyi ve başka hiçbir kaydın kullanmadığı dosyalarını siler. */
export async function deleteDoc(coll: string, id: string) {
  const s = await store(DOCS, "readwrite");
  const end = finished(s.transaction);
  const refs = [...new Set(JSON.stringify((await done(s.get(`${coll}/${id}`))) ?? {}).match(/media:[a-z0-9-]+/g) ?? [])];
  s.delete(`${coll}/${id}`);
  const rest = JSON.stringify(await done(s.getAll()));
  await end;
  const media = await store(MEDIA, "readwrite");
  for (const ref of refs) if (!rest.includes(ref)) media.delete(ref);
  await finished(media.transaction);
}

// --- Medya: "media:<id>" bu tarayıcıdaki dosya, https adresi Higgsfield'daki dosya ---

export const isLocalMedia = (url: string) => url.startsWith("media:");

export async function saveMedia(file: Blob): Promise<string> {
  const ref = `media:${crypto.randomUUID()}`;
  const s = await store(MEDIA, "readwrite");
  s.put(file, ref);
  await finished(s.transaction);
  // Tarayıcı yer açmak için kayıtları silmesin
  void navigator.storage?.persist?.();
  return ref;
}

export async function openMedia(url: string): Promise<Blob> {
  if (isLocalMedia(url)) {
    const file = (await done((await store(MEDIA)).get(url))) as Blob | undefined;
    if (!file) throw new Error("Dosya bu tarayıcıda bulunamadı");
    return file;
  }
  const r = await fetch(url).catch(() => null);
  if (!r?.ok) throw new Error(`Dosya indirilemedi${r ? ` (${r.status})` : ""}`);
  return r.blob();
}

/** Higgsfield'dan kopyalanan metindeki dosya adresini doğrular. Adresler panelin bağlantı izinleriyle (layout) aynı olmalı. */
export async function checkLink(text: string): Promise<{ url: string; mime: string }> {
  const found = text.match(/https:\/\/[^\s"'<>]+/)?.[0];
  if (!found) throw new UserError("Kopyaladığın metinde bir bağlantı yok.");
  const url = new URL(found);
  if (!/(^|\.)(cloudfront\.net|higgsfield\.ai)$/.test(url.hostname))
    throw new UserError("Bu bağlantı Higgsfield'a ait değil. Dosyayı indirip yükleyebilirsin.");
  // Tek bayt istenir: adresin dosya olduğu ve tarayıcıdan okunabildiği anlaşılır
  const r = await fetch(url, { headers: { Range: "bytes=0-0" } }).catch(() => null);
  const mime = r?.ok ? (r.headers.get("content-type")?.split(";")[0] ?? "") : "";
  void r?.body?.cancel();
  if (!/^(video|image)\//.test(mime))
    throw new UserError("Bu bağlantı dosyanın kendisi değil. Higgsfield'da sonucun üzerine sağ tıklayıp video ya da görsel adresini kopyala, ya da dosyayı indirip yükle.");
  return { url: url.href, mime };
}
