// Ekranların kullandığı işlemler. Aynı kaydı iki sekme birden ilerletmesin diye kilit kullanılır.
import Anthropic from "@anthropic-ai/sdk";
import { checkKey } from "./ai";
import { getModel } from "./catalog";
import { act, step, type Action } from "./engine";
import { mediaRoles, sanitizeParams } from "./fields";
import { addAccount, POSTS, refreshTokens, removeAccount, stepPost, canPostDirectly } from "./instagram";
import { getSettings, updateSettings } from "./settings";
import { ConflictError, deleteDoc, listDocs, readDoc, UserError, writeDoc } from "./storage";
import type { PanelState, Post, Run } from "./types";

const RUNS = "runs";

export function messageOf(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "Claude anahtarı hatalı ya da silinmiş. Bağlantılar sekmesinden yenile.";
  if (e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError) return "Bu anahtarın Claude Opus 5.6 kullanma izni yok.";
  if (e instanceof Anthropic.RateLimitError) return "Claude kullanım sınırına takıldı. Biraz bekleyip tekrar dene.";
  if (e instanceof Anthropic.APIConnectionError) return "Claude'a bağlanılamadı. İnternetini kontrol edip tekrar dene.";
  if (e instanceof Anthropic.APIError) {
    const text = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message;
    return /credit balance/i.test(text) ? "Claude Console bakiyen yetersiz. Bakiye yükleyip tekrar dene." : `Claude: ${text}`;
  }
  const msg = e instanceof Error ? e.message : String(e);
  return /failed to fetch|networkerror|load failed/i.test(msg) ? "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." : msg;
}

export async function loadState(): Promise<PanelState> {
  await refreshTokens();
  const { claudeKey, instagram } = await getSettings();
  const ai: PanelState["ai"] = { connected: Boolean(claudeKey) };
  if (claudeKey) await checkKey(claudeKey).catch((e) => (ai.error = messageOf(e)));
  return { ai, instagram: instagram.map(({ id, username, expiresAt }) => ({ id, username, expiresAt })) };
}

export async function saveClaudeKey(key: string) {
  await checkKey(key); // hatalı anahtar kaydedilmez
  await updateSettings((s) => ({ ...s, claudeKey: key }));
}
export const removeClaudeKey = () => updateSettings((s) => ({ ...s, claudeKey: undefined }));
export { addAccount, removeAccount };

// --- Çalışmalar ---

export const listRuns = () => listDocs<Run>(RUNS);
export const getRun = (id: string) => readDoc<Run>(RUNS, id);
export const deleteRun = (id: string) => deleteDoc(RUNS, id);

export async function createRun(input: Pick<Run, "kind" | "idea" | "modelId" | "params" | "medias" | "settings">): Promise<Run> {
  const model = getModel(input.kind, input.modelId);
  const roles = mediaRoles(model);
  const wrong = input.medias.find((m) => !roles.includes(m.role));
  if (wrong) throw new UserError(`${model.name} "${wrong.role}" referansını kabul etmiyor`);
  const now = new Date().toISOString();
  return writeDoc<Run>(RUNS, {
    ...input,
    idea: input.idea.trim(),
    params: sanitizeParams(model, input.params),
    id: crypto.randomUUID(),
    rev: 0,
    modelName: model.name,
    stage: "writing",
    stageAt: now,
    reviews: [],
    attempts: [],
    createdAt: now,
  });
}

/** İstemcinin gördüğü sürüm hâlâ güncelse işlemi yapar ve kaydeder; değilse ConflictError. */
async function change<T extends Run | Post>(coll: string, seen: T, fn: (doc: T) => Promise<T | null>): Promise<T> {
  return await navigator.locks.request(`${coll}/${seen.id}`, async () => {
    const doc = await readDoc<T>(coll, seen.id);
    if (!doc || doc.rev !== seen.rev) throw new ConflictError();
    const next = await fn(doc);
    return next ? writeDoc(coll, next) : doc;
  });
}

export const advanceRun = (run: Run) => change(RUNS, run, step);
export const actOnRun = (run: Run, action: Action) => change(RUNS, run, (r) => act(r, action));

// --- Instagram paylaşımları ---

export const listPosts = () => listDocs<Post>(POSTS);
export const advancePost = (post: Post) => change(POSTS, post, stepPost);

export async function createPost(input: Pick<Post, "accountId" | "type" | "caption" | "aiLabel" | "coverMs" | "items">): Promise<Post> {
  const account = (await getSettings()).instagram.find((a) => a.id === input.accountId);
  if (!account) throw new UserError("Instagram hesabı bağlı değil");
  if (!input.items.every(canPostDirectly)) throw new UserError("Bu dosya doğrudan paylaşılamaz; Instagram uygulamasıyla paylaş.");
  const now = new Date().toISOString();
  return writeDoc<Post>(POSTS, {
    ...input,
    id: crypto.randomUUID(),
    rev: 0,
    username: account.username,
    childIds: [],
    status: "preparing",
    statusAt: now,
    createdAt: now,
  });
}
