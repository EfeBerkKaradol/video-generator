// Bağlantı anahtarları (Higgsfield, Instagram) depoya yalnızca şifreli yazılır.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { blobEnabled } from "./storage";

let cached: { secret: string; key: Buffer } | null = null;

function key(): Buffer {
  const secret = process.env.PANEL_SECRET || process.env.PANEL_PASSWORD || (blobEnabled() ? "" : "yerel-gelistirme");
  if (!secret) throw new Error("Hesap bağlamak için önce PANEL_PASSWORD ortam değişkenini ayarla.");
  if (cached?.secret !== secret) cached = { secret, key: scryptSync(secret, "reels-studyo", 32) };
  return cached.key;
}

export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}

export function open<T>(sealed: string): T | null {
  try {
    const b = Buffer.from(sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) as T;
  } catch {
    return null; // şifre değişmiş: hesapların yeniden bağlanması gerekir
  }
}
