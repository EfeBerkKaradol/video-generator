// ffmpeg ile teknik kontrol, kalite kontrol kopyası ve Instagram'a uygun dosya.
import ffmpegPath from "ffmpeg-static";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TechReport } from "./types";

export async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reels-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** ffmpeg çalıştırır, stderr çıktısını döner. */
function ffmpeg(args: string[], allowFail = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(/*turbopackIgnore: true*/ process.env.FFMPEG_PATH || ffmpegPath || "ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args]);
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 || allowFail ? resolve(err) : reject(new Error(`ffmpeg hatası: ${err.trim().split("\n").at(-1)}`)),
    );
  });
}

type Probe = {
  width: number;
  height: number;
  duration: number | null;
  fps: number | null;
  vcodec: string;
  pixFmt: string;
  acodec: string | null;
};

export function parseProbe(log: string): Probe {
  const v = log.match(/Stream #.*Video: (\w+).*?, (\w+)[(,].*?(\d{2,5})x(\d{2,5})/);
  if (!v) throw new Error("Dosya okunamadı: görüntü akışı yok");
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return {
    vcodec: v[1],
    pixFmt: v[2],
    width: Number(v[3]),
    height: Number(v[4]),
    duration: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null,
    fps: Number(log.match(/([\d.]+) fps/)?.[1]) || null,
    acodec: log.match(/Stream #.*Audio: (\w+)/)?.[1] ?? null,
  };
}

export const probe = async (file: string) => parseProbe(await ffmpeg(["-i", file], true));

function ranges(log: string, start: RegExp, dur: RegExp) {
  const starts = [...log.matchAll(start)].map((m) => Number(m[1]));
  const durs = [...log.matchAll(dur)].map((m) => Number(m[1]));
  return starts.map((s, i) => ({ start: s, dur: durs[i] as number | undefined }));
}

const at = (s: number) => `${s.toFixed(1)} sn`;

/** Ölçülebilir hataları bulur ve modele gönderilecek küçük, sesli bir kopya üretir. */
export async function inspectVideo(
  file: string,
  proxy: string,
  expected: { duration?: number; aspect?: string; audio?: boolean },
): Promise<TechReport> {
  const p = await probe(file);
  const log = await ffmpeg([
    "-i", file,
    "-vf", "blackdetect=d=0.4:pix_th=0.08,freezedetect=n=0.001:d=1,scale='if(gt(iw,ih),-2,480)':'if(gt(iw,ih),480,-2)'",
    ...(p.acodec ? ["-af", "silencedetect=n=-50dB:d=3,volumedetect", "-c:a", "aac", "-b:a", "64k", "-ac", "1"] : []),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    proxy,
  ]); // prettier-ignore
  const issues: string[] = [];
  if (expected.duration && p.duration && Math.abs(p.duration - expected.duration) > 1.5)
    issues.push(`Süre ${p.duration.toFixed(1)} sn, istenen ${expected.duration} sn`);
  const [aw, ah] = (expected.aspect ?? "").split(":").map(Number);
  if (aw && ah && Math.abs(p.width / p.height / (aw / ah) - 1) > 0.04)
    issues.push(`Kadraj ${p.width}×${p.height}, istenen ${expected.aspect}`);
  if (expected.audio && !p.acodec) issues.push("Ses kanalı yok");
  const peak = Number(log.match(/max_volume: (-?[\d.]+) dB/)?.[1]);
  if (p.acodec && peak < -40) issues.push("Ses neredeyse duyulmuyor");
  for (const b of ranges(log, /black_start:([\d.]+)/g, /black_duration:([\d.]+)/g))
    issues.push(`${at(b.start)}: ${b.dur?.toFixed(1) ?? "?"} sn siyah ekran`);
  for (const f of ranges(log, /freeze_start: ([\d.]+)/g, /freeze_duration: ([\d.]+)/g))
    issues.push(`${at(f.start)}: görüntü ${f.dur ? `${f.dur.toFixed(1)} sn` : "sona kadar"} donuyor`);
  for (const s of ranges(log, /silence_start: ([\d.]+)/g, /silence_duration: ([\d.]+)/g))
    issues.push(`${at(s.start)}: ${s.dur?.toFixed(1) ?? "?"} sn sessizlik`);
  return { width: p.width, height: p.height, duration: p.duration, fps: p.fps, hasAudio: Boolean(p.acodec), issues };
}

export async function inspectImage(file: string, preview: string, aspect?: string): Promise<TechReport> {
  const p = await probe(file);
  await ffmpeg(["-i", file, "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", preview]);
  const [aw, ah] = (aspect ?? "").split(":").map(Number);
  const issues =
    aw && ah && Math.abs(p.width / p.height / (aw / ah) - 1) > 0.04
      ? [`Kadraj ${p.width}×${p.height}, istenen ${aspect}`]
      : [];
  return { width: p.width, height: p.height, duration: null, fps: null, hasAudio: false, issues };
}

/** Instagram: H.264/AAC MP4, başta moov, en fazla 1920 satır ve 60 fps. */
export async function toInstagramVideo(file: string, out: string) {
  const p = await probe(file);
  const ready =
    p.vcodec === "h264" && p.pixFmt === "yuv420p" && (!p.acodec || p.acodec === "aac") &&
    Math.max(p.width, p.height) <= 1920 && (p.fps ?? 0) >= 23 && (p.fps ?? 0) <= 60; // prettier-ignore
  await ffmpeg([
    "-i", file, "-map", "0:v:0", "-map", "0:a:0?",
    ...(ready
      ? ["-c", "copy"]
      : [
          "-vf", "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'",
          "-r", String(p.fps && p.fps >= 23 && p.fps <= 60 ? p.fps : 30),
          "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-maxrate", "20M", "-bufsize", "40M", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
        ]),
    "-movflags", "+faststart", out,
  ]); // prettier-ignore
}

/** Instagram JPEG'i. Akışta 4:5–1.91:1 dışındaki görseller bulanık zeminle tamamlanır, kırpılmaz. */
export async function toInstagramImage(file: string, out: string, story: boolean) {
  const { width, height } = await probe(file);
  const ratio = width / height;
  const [w, h] = story ? [1080, 1920] : ratio < 0.8 ? [1080, 1350] : ratio > 1.91 ? [1080, 566] : [0, 0];
  const args = w
    ? ["-filter_complex",
       `[0:v]split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=40[bg];` +
       `[b]scale=${w}:${h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`]
    : ["-vf", "scale='max(320,min(1440,iw))':-2"]; // prettier-ignore
  await ffmpeg(["-i", file, "-frames:v", "1", ...args, "-pix_fmt", "yuvj420p", "-q:v", "2", out]);
}
