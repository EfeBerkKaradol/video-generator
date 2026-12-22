import { ConflictError } from "./storage";

/** Kullanıcıya olduğu gibi gösterilebilecek hata. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/AI_GATEWAY|AI Gateway|GatewayAuth/i.test(msg) && /key|auth|401/i.test(msg))
    return "AI Gateway anahtarı eksik veya hatalı (AI_GATEWAY_API_KEY).";
  return msg;
}

/** Rota gövdesini çalıştırır, hataları panelin beklediği JSON'a çevirir. */
export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json((await fn()) ?? { ok: true });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof ConflictError) return Response.json({ error: e.message, conflict: true }, { status: 409 });
    console.error(e);
    return Response.json({ error: errorText(e) }, { status: 500 });
  }
}

export async function readBody<T>(req: Request, schema: { safeParse(v: unknown): { success: boolean; data?: T } }): Promise<T> {
  const r = schema.safeParse(await req.json().catch(() => null));
  if (!r.success) throw new UserError("Geçersiz istek");
  return r.data as T;
}
