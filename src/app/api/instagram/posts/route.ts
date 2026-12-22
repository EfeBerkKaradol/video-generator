import { connection } from "next/server";
import { z } from "zod";
import { RUNS } from "@/lib/engine";
import { handle, readBody, UserError } from "@/lib/http";
import { POSTS } from "@/lib/instagram";
import { getSettings } from "@/lib/settings";
import { listDocs, readDoc, writeDoc } from "@/lib/storage";
import type { Post, Run } from "@/lib/types";

const body = z.object({
  accountId: z.string(),
  type: z.enum(["reels", "reels_only", "image", "carousel", "story"]),
  caption: z.string().max(2200),
  aiLabel: z.boolean(),
  coverMs: z.number().int().min(0).optional(),
  items: z.array(z.object({ runId: z.string(), attempt: z.number().int() })).min(1).max(10),
});

export async function GET() {
  await connection();
  return handle(async () => ({ posts: await listDocs<Post>(POSTS, 40) }));
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody(req, body);
    const account = (await getSettings()).instagram.find((a) => a.id === b.accountId);
    if (!account) throw new UserError("Instagram hesabı bağlı değil");
    const items = await Promise.all(
      b.items.map(async ({ runId, attempt }) => {
        const a = (await readDoc<Run>(RUNS, runId))?.attempts.find((x) => x.n === attempt);
        if (!a?.mediaUrl || !a.mime) throw new UserError("Paylaşılacak dosya bulunamadı");
        return { runId, attempt, mime: a.mime, url: a.mediaUrl };
      }),
    );
    const video = items[0].mime.startsWith("video/");
    if (b.type === "carousel" ? items.length < 2 : items.length !== 1)
      throw new UserError(b.type === "carousel" ? "Kaydırmalı gönderi için en az 2 dosya seç" : "Tek dosya seç");
    if (b.type.startsWith("reels") && !video) throw new UserError("Reels için video seç");
    if (b.type === "image" && video) throw new UserError("Instagram tek videoyu yalnızca Reels olarak kabul ediyor");
    const now = new Date().toISOString();
    const post: Post = {
      ...b,
      items,
      id: crypto.randomUUID(),
      rev: 0,
      username: account.username,
      childIds: [],
      status: "preparing",
      statusAt: now,
      createdAt: now,
    };
    return { post: await writeDoc(POSTS, post) };
  });
}
