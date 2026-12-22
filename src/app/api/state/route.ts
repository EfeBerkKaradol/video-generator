import { connection } from "next/server";
import { listModels } from "@/lib/higgsfield/catalog";
import { callTool } from "@/lib/higgsfield/client";
import { errorText, handle } from "@/lib/http";
import { refreshTokens } from "@/lib/instagram";
import { getSettings } from "@/lib/settings";
import { blobEnabled } from "@/lib/storage";
import type { PanelState } from "@/lib/types";

export const maxDuration = 60;

export async function GET() {
  await connection();
  return handle(async () => {
    await refreshTokens();
    const settings = await getSettings();
    const higgsfield: PanelState["higgsfield"] = { connected: Boolean(settings.higgsfield?.tokens) };
    if (higgsfield.connected) {
      try {
        const b = await callTool<{ credits: number; subscription_plan_type?: string }>("balance");
        Object.assign(higgsfield, { credits: b.credits, plan: b.subscription_plan_type });
      } catch (e) {
        higgsfield.error = errorText(e);
      }
    }
    const [video, image] = await Promise.all([listModels("video"), listModels("image")]);
    const state: PanelState = {
      higgsfield,
      autoUnlimited: video.autoUnlimited || image.autoUnlimited,
      instagram: settings.instagram.map(({ id, username, expiresAt }) => ({ id, username, expiresAt })),
      ai: Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL),
      storage: blobEnabled() ? "blob" : "local",
    };
    return { state, models: { video: video.models, image: image.models } };
  });
}
