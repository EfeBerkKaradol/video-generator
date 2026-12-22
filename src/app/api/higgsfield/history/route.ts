import { history } from "@/lib/higgsfield/jobs";
import { handle } from "@/lib/http";
import type { HistoryItem } from "@/lib/types";

export async function GET(req: Request) {
  const kind = new URL(req.url).searchParams.get("kind") === "image" ? "image" : "video";
  return handle(async () => {
    const items: HistoryItem[] = (await history(kind)).map(({ id, model, prompt, url, createdAt }) => ({
      id,
      model,
      prompt: prompt.slice(0, 200),
      url,
      createdAt,
    }));
    return { items };
  });
}
