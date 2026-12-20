// Kullanıcının Türkçe açıklamasından video modeline uygun İngilizce prompt yazar (Claude).
import { generateText, Output } from "ai";
import { z } from "zod";
import type { ModelDef } from "./models";

export const PROMPT_MODEL = process.env.PROMPT_MODEL || "anthropic/claude-sonnet-5.5";

export const promptSchema = z.object({
  title: z.string().describe("Short Turkish title for the video, max 6 words"),
  summaryTr: z
    .string()
    .describe("1-2 Turkish sentences telling the user what the video will show, shot by shot"),
  prompt: z.string().describe("The final English video generation prompt"),
  negativePrompt: z.string().describe("Short English comma-separated list of things to avoid"),
});

export type GeneratedPrompt = z.infer<typeof promptSchema>;

const SYSTEM = `You are a senior creative director and prompt engineer for AI text-to-video models (Google Veo, Wan, Seedance, Grok Imagine, HeyGen).
The user writes a short idea, usually in Turkish. You turn it into ONE production-ready English prompt for a vertical Instagram Reel.

Fixed format, always:
- Vertical 9:16, full HD 1080x1920, cinematic quality, sharp detail, natural motion.
- Compose for a phone screen: main subject centred in the middle of the frame, important action kept out of the top 15% and bottom 25% (Instagram UI overlays).
- Grab attention in the first second (strong opening image or movement), keep one clear idea, end on a satisfying or loopable moment.

Write the prompt as flowing, concrete, visual English (not a list of tags), roughly 120-200 words, covering:
1. Subject and setting with specific visual details (materials, wardrobe, props, time of day, location).
2. Action and how it unfolds over the given duration. For 6 seconds or more, describe the beats in order with approximate timing (e.g. "0-2s: ..., 2-5s: ...").
3. Camera: shot size, lens feel, movement (slow push-in, handheld follow, orbit, top-down...), vertical framing.
4. Lighting, colour grade and mood; overall visual style (photoreal by default unless the user asks for animation/3D/anime etc.).
5. Sound (only if audio is on): ambience, sound effects and music mood. Dialogue or voice-over only if the user asks for it; keep spoken lines short, in quotes, in the language the user wants (Turkish if they write Turkish lines).

Rules:
- Stay faithful to the user's idea; fill gaps with tasteful, specific choices instead of asking questions.
- Do not ask for on-screen text, captions, subtitles, logos or watermarks unless the user explicitly asks (video models render text badly).
- Do not name real brands, real celebrities or copyrighted characters; describe generic equivalents.
- Respect the duration: do not pack more action than fits.
- negativePrompt: short English list such as "text, subtitles, watermark, logo, blurry, distorted hands, extra fingers, low quality, horizontal framing, letterboxing".
- title and summaryTr are in Turkish.`;

export async function writePrompt(opts: {
  description: string;
  model: ModelDef;
  duration: number;
  audio: boolean;
  previousPrompt?: string;
  feedback?: string;
}): Promise<GeneratedPrompt> {
  const parts = [
    `User idea:\n${opts.description.trim()}`,
    `Target model: ${opts.model.label} (${opts.model.id})`,
    `Duration: ${opts.duration} seconds`,
    `Audio: ${opts.audio ? "on (describe sound)" : "off (do not describe sound)"}`,
  ];
  if (opts.previousPrompt) parts.push(`Previous prompt:\n${opts.previousPrompt}`);
  if (opts.feedback) parts.push(`User feedback for the rewrite (apply it):\n${opts.feedback}`);

  const { output } = await generateText({
    model: PROMPT_MODEL,
    system: SYSTEM,
    prompt: parts.join("\n\n"),
    output: Output.object({ schema: promptSchema }),
  });
  if (opts.model.maxPromptChars && output.prompt.length > opts.model.maxPromptChars) {
    output.prompt = output.prompt.slice(0, opts.model.maxPromptChars);
  }
  return output;
}
