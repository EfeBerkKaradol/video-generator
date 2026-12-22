// Higgsfield bağlantısı: resmi MCP sunucusuna (mcp.higgsfield.ai) kullanıcının kendi hesabıyla OAuth.
import { auth, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { UserError } from "../http";
import { getSettings, updateSettings, type Settings } from "../settings";

const SERVER = new URL(process.env.HIGGSFIELD_MCP_URL || "https://mcp.higgsfield.ai/mcp");
type HfSettings = NonNullable<Settings["higgsfield"]>;

export const NOT_CONNECTED = "Higgsfield bağlı değil. Bağlantılar sekmesinden hesabını bağla.";

class Provider implements OAuthClientProvider {
  authorizationUrl?: URL;
  constructor(public data: HfSettings) {}

  get redirectUrl() {
    return this.data.redirectUrl;
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Reels Studyo",
      redirect_uris: [this.data.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  state() {
    return (this.data.state = crypto.randomUUID());
  }
  clientInformation() {
    return this.data.client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    this.data.client = client;
  }
  tokens() {
    return this.data.tokens;
  }
  async saveTokens(tokens: OAuthTokens) {
    this.data = { ...this.data, tokens, verifier: undefined, state: undefined };
    const data = this.data;
    await updateSettings((s) => ({ ...s, higgsfield: data }));
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.data.verifier = verifier;
  }
  codeVerifier() {
    return this.data.verifier ?? "";
  }
}

/** Kullanıcının onay vereceği Higgsfield adresini döner. */
export async function beginConnect(redirectUrl: string): Promise<string> {
  const { higgsfield } = await getSettings(true);
  const client = higgsfield?.redirectUrl === redirectUrl ? higgsfield.client : undefined;
  const provider = new Provider({ redirectUrl, client });
  await auth(provider, { serverUrl: SERVER });
  if (!provider.authorizationUrl) throw new Error("Higgsfield onay adresi vermedi");
  await updateSettings((s) => ({ ...s, higgsfield: { ...provider.data, tokens: s.higgsfield?.tokens } }));
  return provider.authorizationUrl.toString();
}

export async function finishConnect(code: string, state: string) {
  const { higgsfield } = await getSettings(true);
  if (!higgsfield?.verifier || !higgsfield.state || higgsfield.state !== state)
    throw new UserError("Bağlantı isteği geçersiz ya da süresi dolmuş, tekrar dene.");
  await auth(new Provider({ ...higgsfield, tokens: undefined }), { serverUrl: SERVER, authorizationCode: code });
}

/** Aracın reddettiği istek: Higgsfield iş başlatmadı. */
export class ToolError extends Error {}

function parse(result: { structuredContent?: unknown; content?: unknown }): unknown {
  if (result.structuredContent) return result.structuredContent;
  const texts = ((result.content ?? []) as { type: string; text?: string }[]).filter((c) => c.type === "text");
  for (const { text = "" } of texts) {
    // Bazı araçlar JSON'dan sonra açıklama satırları ekliyor
    for (const candidate of [text, text.slice(0, text.lastIndexOf("}") + 1), text.split("\n")[0]]) {
      try {
        return JSON.parse(candidate);
      } catch {}
    }
  }
  throw new Error(`Higgsfield beklenmeyen yanıt verdi: ${texts[0]?.text?.slice(0, 200) ?? "boş"}`);
}

async function callOnce(data: HfSettings, name: string, args: Record<string, unknown>) {
  const client = new Client({ name: "reels-studyo", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(SERVER, { authProvider: new Provider(data) }));
    return await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 });
  } finally {
    await client.close().catch(() => {});
  }
}

export async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const hf = (await getSettings()).higgsfield;
  if (!hf?.tokens) throw new UserError(NOT_CONNECTED);
  let result;
  try {
    result = await callOnce(hf, name, args);
  } catch (e) {
    if (!(e instanceof UnauthorizedError) && !/invalid_grant|invalid refresh/i.test(String(e))) throw e;
    // Başka bir istek anahtarı yenilemiş olabilir: en güncel anahtarla bir kez daha dene
    const fresh = (await getSettings(true)).higgsfield;
    if (!fresh?.tokens || fresh.tokens.access_token === hf.tokens.access_token)
      throw new UserError("Higgsfield oturumu sona ermiş. Bağlantılar sekmesinden yeniden bağla.");
    result = await callOnce(fresh, name, args);
  }
  if (result.isError) {
    const text = ((result.content ?? []) as { text?: string }[]).map((c) => c.text ?? "").join("\n");
    throw new ToolError(text.split("\nRecovery:")[0].replace(/\nRequest ID:.*/, "").trim() || "Higgsfield isteği reddetti");
  }
  return parse(result as Parameters<typeof parse>[0]) as T;
}
