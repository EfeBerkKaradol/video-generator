// Instagram API (Instagram Login) ile paylaşım. Yalnızca kullanıcının Paylaş düğmesiyle başlar.
import { UserError } from "./http";
import { toInstagramImage, toInstagramVideo, withTemp } from "./media";
import { getSettings, updateSettings, type InstagramAccount } from "./settings";
import { ConflictError, downloadTo, readDocRev, saveMedia, writeDoc } from "./storage";
import type { Post, PostStatus } from "./types";

export const POSTS = "posts";
const HOST = "https://graph.instagram.com";
const VERSION = process.env.IG_API_VERSION || "v26.0";
const DAY = 86_400_000;

class InstagramError extends Error {}

async function graph<T>(path: string, token: string, opts: { method?: "POST"; params?: Record<string, string> } = {}): Promise<T> {
  const url = new URL(`${HOST}/${path}`);
  const params = new URLSearchParams({ ...opts.params, access_token: token });
  const post = opts.method === "POST";
  if (!post) url.search = params.toString();
  const r = await fetch(url, { method: opts.method ?? "GET", body: post ? params : undefined, cache: "no-store" });
  const d = (await r.json().catch(() => null)) as { error?: { message?: string; error_user_msg?: string } } | null;
  if (d?.error) throw new InstagramError(`Instagram: ${d.error.error_user_msg || d.error.message || r.status}`);
  if (!r.ok || !d) throw new Error(`Instagram yanıt vermedi (${r.status})`);
  return d as T;
}

export async function addAccount(token: string) {
  const me = await graph<{ user_id: string; username: string; account_type?: string }>(`${VERSION}/me`, token, {
    params: { fields: "user_id,username,account_type" },
  }).catch((e) => {
    throw new UserError(e instanceof InstagramError ? e.message : "Instagram'a ulaşılamadı, tekrar dene.");
  });
  const now = Date.now();
  const account: InstagramAccount = {
    id: String(me.user_id),
    username: me.username,
    token,
    // Meta panelinden alınan anahtar 60 gün geçerli; aşağıda düzenli yenilenir
    expiresAt: new Date(now + 60 * DAY).toISOString(),
    refreshedAt: new Date(now).toISOString(),
  };
  await updateSettings((s) => ({ ...s, instagram: [...s.instagram.filter((a) => a.id !== account.id), account] }));
}

export const removeAccount = (id: string) =>
  updateSettings((s) => ({ ...s, instagram: s.instagram.filter((a) => a.id !== id) }));

/** Bir haftadan eski anahtarları yeniler (Instagram 24 saatten yeni anahtarı yenilemez). */
export async function refreshTokens() {
  const { instagram } = await getSettings();
  for (const a of instagram.filter((x) => Date.now() - Date.parse(x.refreshedAt) > 7 * DAY)) {
    try {
      const r = await graph<{ access_token: string; expires_in: number }>("refresh_access_token", a.token, {
        params: { grant_type: "ig_refresh_token" },
      });
      const now = Date.now();
      await updateSettings((s) => ({
        ...s,
        instagram: s.instagram.map((x) =>
          x.id === a.id
            ? {
                ...x,
                token: r.access_token,
                refreshedAt: new Date(now).toISOString(),
                expiresAt: new Date(now + r.expires_in * 1000).toISOString(),
              }
            : x,
        ),
      }));
    } catch (e) {
      console.warn(`@${a.username} anahtarı yenilenemedi:`, e);
    }
  }
}

const go = (post: Post, status: PostStatus, extra: Partial<Post> = {}): Post => ({
  ...post,
  message: undefined,
  ...extra,
  status,
  statusAt: new Date().toISOString(),
});

async function prepareItem(post: Post, item: Post["items"][number]): Promise<string> {
  return withTemp(async (dir) => {
    await downloadTo(item.url, `${dir}/in`);
    const video = item.mime.startsWith("video/");
    const out = `${dir}/out.${video ? "mp4" : "jpg"}`;
    if (video) await toInstagramVideo(`${dir}/in`, out);
    else await toInstagramImage(`${dir}/in`, out, post.type === "story");
    const url = await saveMedia(out, video ? "video/mp4" : "image/jpeg");
    if (!url.startsWith("https://")) throw new UserError("Instagram paylaşımı için panelin Vercel'de, Blob deposuyla çalışması gerekir.");
    return url;
  });
}

function containerParams(post: Post, item: Post["items"][number], url: string): Record<string, string> {
  const video = item.mime.startsWith("video/");
  const file: Record<string, string> = video ? { video_url: url } : { image_url: url };
  const ai: Record<string, string> = post.aiLabel ? { is_ai_generated: "true" } : {};
  switch (post.type) {
    case "carousel":
      return { ...file, is_carousel_item: "true", ...(video ? { media_type: "VIDEO" } : {}) };
    case "story":
      return { ...file, ...ai, media_type: "STORIES" };
    case "image":
      return { ...file, ...ai, caption: post.caption };
    default:
      return {
        ...file,
        ...ai,
        media_type: "REELS",
        caption: post.caption,
        share_to_feed: String(post.type === "reels"),
        ...(post.coverMs ? { thumb_offset: String(post.coverMs) } : {}),
      };
  }
}

const accountOf = async (post: Post) => {
  const a = (await getSettings()).instagram.find((x) => x.id === post.accountId);
  if (!a) throw new UserError("Bu Instagram hesabı artık bağlı değil");
  return a;
};

const createContainer = async (a: InstagramAccount, params: Record<string, string>) =>
  (await graph<{ id: string }>(`${VERSION}/${a.id}/media`, a.token, { method: "POST", params })).id;

async function containerStatus(a: InstagramAccount, id: string) {
  const r = await graph<{ status_code: string; status?: string }>(`${VERSION}/${id}`, a.token, {
    params: { fields: "status_code,status" },
  });
  if (r.status_code === "ERROR" || r.status_code === "EXPIRED")
    throw new InstagramError(`Instagram dosyayı işleyemedi: ${r.status ?? r.status_code}`);
  return r.status_code;
}

async function published(post: Post, a: InstagramAccount, mediaId?: string): Promise<Post> {
  const permalink = mediaId
    ? await graph<{ permalink?: string }>(`${VERSION}/${mediaId}`, a.token, { params: { fields: "permalink" } })
        .then((r) => r.permalink)
        .catch(() => undefined)
    : undefined;
  return go(post, "published", { mediaId, permalink });
}

async function step(post: Post): Promise<Post | null> {
  const a = await accountOf(post);
  if (post.status === "preparing") {
    const ids: string[] = [];
    for (const item of post.items) ids.push(await createContainer(a, containerParams(post, item, await prepareItem(post, item))));
    return go(post, "processing", post.type === "carousel" ? { childIds: ids } : { containerId: ids[0] });
  }
  if (post.status === "processing") {
    if (!post.containerId) {
      const states = await Promise.all(post.childIds.map((id) => containerStatus(a, id)));
      if (states.some((s) => s !== "FINISHED")) return null;
      const containerId = await createContainer(a, {
        media_type: "CAROUSEL",
        children: post.childIds.join(","),
        caption: post.caption,
        ...(post.aiLabel ? { is_ai_generated: "true" } : {}),
      });
      return go(post, "processing", { containerId });
    }
    if ((await containerStatus(a, post.containerId)) !== "FINISHED") return null;
    // Önce kaydet: aynı gönderi iki sekmeden iki kez yayınlanamaz
    const claimed = await writeDoc(POSTS, go(post, "publishing"));
    try {
      const { id } = await graph<{ id: string }>(`${VERSION}/${a.id}/media_publish`, a.token, {
        method: "POST",
        params: { creation_id: post.containerId },
      });
      return published(claimed, a, id);
    } catch (e) {
      if (e instanceof InstagramError) return go(claimed, "error", { message: e.message });
      return go(claimed, "unknown", { message: "Instagram'dan yanıt alınamadı. Yayınlanıp yayınlanmadığı kontrol ediliyor." });
    }
  }
  if (post.status === "publishing" || post.status === "unknown") {
    // Yarım kalmış yayın: tekrar göndermek yerine Instagram'a sorulur
    if (post.status === "publishing" && Date.now() - Date.parse(post.statusAt) < 60_000) return null;
    const state = await containerStatus(a, post.containerId!);
    if (state === "PUBLISHED") return published(post, a);
    return go(post, "error", { message: "Instagram gönderiyi yayınlamadı. Yeniden paylaşabilirsin." });
  }
  return null;
}

export async function advancePost(id: string, rev: number): Promise<Post> {
  const post = await readDocRev<Post>(POSTS, id, rev);
  if (!post) throw new ConflictError();
  let next: Post | null;
  try {
    next = await step(post);
  } catch (e) {
    if (e instanceof ConflictError) throw e;
    // Yayın öncesi ağ hataları tekrar denenir; Instagram'ın reddi kalıcıdır
    if (!(e instanceof InstagramError || e instanceof UserError) && post.status !== "preparing") throw e;
    next = go(post, "error", { message: e instanceof Error ? e.message : String(e) });
  }
  return next ? writeDoc(POSTS, next) : post;
}
