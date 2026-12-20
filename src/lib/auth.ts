// Basit şifre koruması: PANEL_PASSWORD ortam değişkeni ayarlıysa panel şifre ister.
export const AUTH_COOKIE = "reels_auth";

export async function expectedToken(): Promise<string | null> {
  const pw = process.env.PANEL_PASSWORD;
  if (!pw) return null;
  const data = new TextEncoder().encode(`reels-panel:${pw}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
