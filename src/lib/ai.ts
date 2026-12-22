// Panelin yapay zekâsı: Claude promptu yazar, eleştirir, düzeltir ve sonuçtan alınan kareleri inceler.
// İstekler tarayıcıdan, kullanıcının kendi Claude Console anahtarıyla doğrudan Claude API'ye gider.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { fieldsFor, labelFor, sanitizeParams } from "./fields";
import type { Frame } from "./media";
import { getSettings } from "./settings";
import { UserError } from "./storage";
import type { Attempt, CreativeControl, ModelDef, Plan, Qc, Review, Run, TechReport } from "./types";

const MODEL = "claude-opus-5-6";

/** Anahtar yalnızca kullanıcının kendi tarayıcısında durduğu için tarayıcıdan kullanım açılır. */
const clientFor = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

/** Anahtarı ücretsiz bir istekle doğrular. */
export async function checkKey(apiKey: string) {
  await clientFor(apiKey).models.retrieve(MODEL);
}

type Content = Anthropic.Beta.BetaContentBlockParam[];

async function generate<T>(system: string, content: string | Content, schema: z.ZodType<T>): Promise<T> {
  const { claudeKey } = await getSettings();
  if (!claudeKey) throw new UserError("Claude anahtarı eksik. Bağlantılar sekmesinden ekle.");
  const message = await clientFor(claudeKey)
    .beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      system,
      messages: [{ role: "user", content }],
      output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
      // Güvenlik süzgeci yanlışlıkla reddederse istek uygun başka bir Claude modelinde sürer
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    })
    .finalMessage();
  if (message.stop_reason === "refusal") throw new UserError("Claude bu fikri güvenlik nedeniyle reddetti. Fikri değiştirip yeniden dene.");
  if (message.stop_reason !== "end_turn" || !message.parsed_output) throw new Error("Claude yanıtı yarım kaldı. Tekrar dene.");
  return message.parsed_output;
}

const RULES = `HOUSE RULES (what has worked on this account)
1. Hook in the first 0-2 seconds: the strongest image, or a huge readable counter / score / clock at a tie. Never a slow opening, never an establishing shot first.
2. Story clock: when the idea has a contest, the score / clock / countdown keeps returning. Numbers change only through an event shown on screen and never go backwards.
3. Each main character owns ONE signature-colour power. In dark locations only those colours are saturated.
4. The location takes damage as the stakes rise (cracking floor, breaking structures, shockwaves).
5. Face close-ups and short, hard lines of dialogue. Rivals are not friends.
6. End on a collision of the two forces, an open question or a clean loop; series entries end unresolved.
7. Real-time speed, continuous fast action, no slow motion, unless the user asks for it.
Use the rules that fit the idea. A calm product or mood idea still needs rule 1 and a strong ending, not a fight.

ORIGINALITY
Every character, costume, place, power and line is original. No existing characters, franchises, studios, artists, brands, logos or songs, and no recognisable real people. When the user names one, design an original counterpart with its own name, silhouette, colours and powers that keeps the energy of the idea.

FORMAT
- English prompt, concrete and visual, every character fully described inside this one prompt (the video model remembers nothing).
- State the look, the location, the characters, then the action, then camera, light and sound.
- Vertical framing: subject centred, nothing important in the top 15% or bottom 25% (Instagram interface).
- No subtitles, captions, watermarks or logos. An on-screen counter is allowed only when the story needs it.
- Fit the action to the duration. Do not repeat technical settings that are already set as parameters.`;

function limits(model: ModelDef, run: Run): { maxChars: number; notes: string } {
  const notes: string[] = [];
  const rapid = model.id === "animation_studio_video" && run.params.tempo === "rapid";
  if (rapid)
    notes.push(
      'Tempo is RAPID: do NOT write timestamps or numbered timed shots. Write one ordered list headed "ACTION, IN ORDER" and a "VOICES" line describing original voices.',
    );
  else if (run.kind === "video") notes.push("Give approximate timing for each beat (0-2s, 2-5s, ...).");
  if (model.id === "animation_studio_video")
    notes.push("The model draws hand-drawn anime; a style is already chosen as a setting, so describe content, not a competing art style.");
  if (run.medias.length)
    notes.push(
      `Attached references: ${run.medias.map((m) => `${m.role} "${m.name}"`).join(", ")}. The prompt must agree with them and say what to keep from them.`,
    );
  return { maxChars: 5000, notes: notes.join("\n") };
}

function brief(run: Run, model: ModelDef): string {
  const { maxChars, notes } = limits(model, run);
  return [
    `USER IDEA (usually Turkish):\n${run.idea}`,
    `OUTPUT: ${run.kind === "video" ? "a video for Instagram Reels" : "a still image"}`,
    `TARGET MODEL: ${model.name} — ${model.description ?? ""}`,
    `SETTINGS: ${JSON.stringify(run.params)}`,
    notes,
    `The prompt must stay under ${maxChars} characters.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const system = (role: string) => `${role}\n\n${RULES}\n\nAll fields ending in "Tr", titles and summaries are in Turkish.`;

const ask = <T>(role: string, prompt: string, schema: z.ZodType<T>) => generate(system(role), prompt, schema);

const tooLong = (p: string, max: number) => p.length > max;

/** Uzunluk sınırını aşan promptu cümle ortasından kesmek yerine kısalttırır. */
async function fit(prompt: string, max: number): Promise<string> {
  if (!tooLong(prompt, max)) return prompt;
  const { short } = await ask(
    "You shorten video prompts without losing the hook, the character descriptions or the ending.",
    `Shorten this prompt to under ${max - 300} characters:\n\n${prompt}`,
    z.object({ short: z.string() }),
  );
  if (tooLong(short, max)) throw new Error(`Prompt ${max} karaktere sığmadı. Fikri sadeleştirip tekrar dene.`);
  return short;
}

const planSchema = z.object({
  title: z.string().describe("Turkish title, max 6 words"),
  summaryTr: z.string().describe("2-3 Turkish sentences: what happens, beat by beat"),
  prompt: z.string(),
  caption: z.string().describe("Instagram caption that opens with a hook line, no hashtags"),
  hashtags: z.array(z.string()).describe("exactly 5 hashtags"),
  suggestedSettings: z
    .array(z.object({ name: z.string(), value: z.string(), whyTr: z.string() }))
    .describe("only settings worth changing from the current ones; empty when they already fit"),
});

function cleanTags(tags: string[]) {
  return tags
    .map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, "")}`)
    .filter((t) => t.length > 1)
    .slice(0, 5);
}

/** Yalnızca modelin gerçekten kabul ettiği öneriler kalır. */
function validSuggestions(model: ModelDef, run: Run, list: Plan["suggestedSettings"]) {
  const fields = fieldsFor(model);
  return list.filter(({ name, value }) => {
    const f = fields.find((x) => x.name === name);
    if (!f || (f.type !== "string" && f.type !== "number") || !(f.options || f.type === "number")) return false;
    if (String(run.params[name] ?? "") === value) return false;
    try {
      sanitizeParams({ ...model, parameters: [f], aspect_ratios: [], durations: null, duration_range: null }, { [name]: value });
      return true;
    } catch {
      return false;
    }
  });
}

export async function writePlan(run: Run, model: ModelDef, controls: CreativeControl[]): Promise<Plan> {
  const choices = fieldsFor(model)
    .filter((f) => f.options || f.type === "number")
    .map((f) => `${f.name} (${labelFor(f.name)}): ${f.options?.join(" | ") ?? `${f.min ?? ""}..${f.max ?? ""}`}`)
    .join("\n");
  const plan = await ask(
    "You are the head writer and prompt engineer of a short-form anime and video studio. Turn the idea into one production-ready generation prompt.",
    [
      brief(run, model),
      `SETTINGS YOU MAY SUGGEST CHANGING:\n${choices}`,
      controls.length ? `Style and palette lists exist for: ${controls.map((c) => c.key).join(", ")} (the user picks those).` : "",
      run.feedback ? `USER NOTE, apply it:\n${run.feedback}` : "",
      run.plan ? `PREVIOUS PROMPT:\n${run.plan.prompt}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    planSchema,
  );
  return {
    ...plan,
    prompt: await fit(plan.prompt, limits(model, run).maxChars),
    hashtags: cleanTags(plan.hashtags),
    suggestedSettings: validSuggestions(model, run, plan.suggestedSettings),
  };
}

const score = z.number().describe("0 to 10");
const reviewSchema = z.object({
  scores: z.object({ hook: score, clarity: score, action: score, consistency: score, ending: score }),
  hookTr: z.string().describe("What the viewer sees in the first 2 seconds and whether it stops the scroll"),
  weaknesses: z.array(z.object({ issueTr: z.string(), fixTr: z.string() })).describe("real weaknesses of the prompt you were given"),
  prompt: z.string().describe("the full improved prompt with every fix applied"),
});

export async function reviewPlan(run: Run, model: ModelDef): Promise<{ review: Review; prompt: string }> {
  const r = await ask(
    `You are a ruthless script editor. Score the prompt AS GIVEN, then fix it.
Check: does the first second stop the scroll; is any beat vague, idle, repeated or impossible to draw; can the action fit the duration; do score, clock, positions and injuries stay consistent; are characters described well enough to stay the same in every shot; does the ending make people comment or rewatch; is anything not original.
A 10 is rare. Keep what already works and never water the idea down.`,
    `${brief(run, model)}\n\nPROMPT TO EDIT:\n${run.plan!.prompt}`,
    reviewSchema,
  );
  const { prompt, ...rest } = r;
  return {
    review: { round: run.reviews.length + 1, ...rest },
    prompt: await fit(prompt, limits(model, run).maxChars),
  };
}

const qcSchema = z.object({
  scores: z.object({ hook: score, promptMatch: score, motion: score, consistency: score, technical: score }),
  verdictTr: z.string().describe("2 Turkish sentences: publishable or not, and why"),
  strengthsTr: z.array(z.string()),
  issues: z.array(
    z.object({
      at: z.string().describe("time range such as 3-5s, or the area of an image"),
      severity: z.enum(["critical", "major", "minor"]),
      issueTr: z.string(),
      promptFix: z.string().describe("English: the wording that would prevent this in the next generation"),
    }),
  ),
});

const base64 = async (file: Blob) => {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return url.slice(url.indexOf(",") + 1);
};

export async function qualityCheck(run: Run, attempt: Attempt, tech: TechReport, frames: Frame[]): Promise<Qc> {
  const isVideo = run.kind === "video";
  const pictures: Content = [];
  for (const f of frames) {
    if (isVideo) pictures.push({ type: "text", text: `t=${f.at.toFixed(2)}s` });
    pictures.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: await base64(f.image) } });
  }
  const output = await generate(
    `You are the quality controller of a short-form ${isVideo ? "video" : "image"} studio. ${
      isVideo
        ? "You get still frames from the video in order, each with its time; the first 2 seconds are sampled more densely. Compare neighbouring frames to judge motion, continuity and cuts. You cannot hear the sound: never comment on voices, music or lip sync beyond the measured issues, and do not call something missing when it could have happened between two frames."
        : "Study the whole image."
    } Report only what is really there${isVideo ? ", with times" : ""}. Be strict: this goes public.
critical = unpublishable (melted faces or bodies, a character changing identity, broken story order, garbled large text, a missing key beat, a wrong score or clock, a recognisable real person, brand or existing character).
major = clearly hurts the result (weak first 2 seconds, idle stretch, unreadable action, limb errors, wrong setting). minor = small flaw.
${isVideo ? "" : 'For an image, "hook" is stopping power and "motion" is the energy of the pose and composition.'}
Fields ending in Tr are in Turkish.`,
    [
      ...pictures,
      {
        type: "text",
        text: `ORIGINAL IDEA:\n${run.idea}\n\nPROMPT USED:\n${attempt.prompt}\n\nSETTINGS: ${JSON.stringify(attempt.params)}\n\nMEASURED ISSUES: ${
          tech.issues.join("; ") || "none"
        }\n(The pictures are reduced in size; do not judge sharpness.)`,
      },
    ],
    qcSchema,
  );
  const s = output.scores;
  const total = Math.round((s.hook * 0.3 + s.promptMatch * 0.2 + s.motion * 0.2 + s.consistency * 0.2 + s.technical * 0.1) * 10) / 10;
  return {
    ...output,
    score: total,
    passed: total >= run.settings.minScore && !output.issues.some((i) => i.severity === "critical"),
  };
}

export async function improvePrompt(run: Run, model: ModelDef): Promise<{ prompt: string; changesTr: string }> {
  // Kullanıcı bir sonucu seçip not yazdıysa o sonuçtan, yoksa son denemeden devam edilir
  const last = run.attempts.find((a) => a.n === run.best) ?? run.attempts.at(-1)!;
  const report = `QUALITY REPORT\n${JSON.stringify({ scores: last.qc?.scores, issues: last.qc?.issues, strengths: last.qc?.strengthsTr, measured: last.tech?.issues })}`;
  const history = run.attempts
    .filter((a) => a !== last)
    .map((a) => `Attempt ${a.n}: score ${a.qc?.score ?? "not checked"}; ${a.changesTr ?? "first version"}`)
    .join("\n");
  const r = await ask(
    `You repair generation prompts from evidence. Change what caused each reported problem, keep everything that worked word for word where possible. If a beat failed because it was too complex to generate, simplify it instead of describing it at greater length.`,
    [
      brief(run, model),
      `PROMPT THAT WAS USED:\n${last.prompt}`,
      report,
      history && `EARLIER ATTEMPTS:\n${history}`,
      run.feedback && `USER NOTE, highest priority:\n${run.feedback}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    z.object({ prompt: z.string(), changesTr: z.string().describe("1-3 short Turkish sentences: what changed and why") }),
  );
  return { ...r, prompt: await fit(r.prompt, limits(model, run).maxChars) };
}
