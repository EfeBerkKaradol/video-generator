// ffmpeg ile teknik kontrol, kalite kontrol kopyası ve Instagram'a uygun dosya. ffmpeg tarayıcıda, ayrı bir iş parçacığında çalışır.
import type { TechReport } from "./types";

type Reply = { id: number; result?: unknown; error?: string };

class Ffmpeg {
  private worker = new Worker(`${process.env.NEXT_PUBLIC_BASE_PATH}/ffmpeg/worker.js`);
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private n = 0;

  constructor() {
    const failAll = () => {
      for (const w of this.waiting.values()) w.reject(new Error("Video aracı çalışmadı; sayfayı yenileyip tekrar dene."));
      this.waiting.clear();
    };
    this.worker.onerror = failAll;
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const w = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.error !== undefined) w?.reject(new Error(`ffmpeg hatası: ${data.error}`));
      else w?.resolve(data.result);
    };
  }

  private call<T>(op: string, args: Record<string, unknown>): Promise<T> {
    const id = this.n++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, op, ...args });
    });
  }

  write = async (name: string, file: Blob) => this.call<void>("write", { name, data: await file.arrayBuffer() });
  read = async (name: string, type: string) => new Blob([await this.call<Uint8Array<ArrayBuffer>>("read", { name })], { type });

  /** Komutu çalıştırır, ffmpeg'in yazdığı kaydı döner. */
  async exec(args: string[], allowFail = false): Promise<string> {
    const { code, log } = await this.call<{ code: number; log: string }>("exec", { args });
    if (code !== 0 && !allowFail) throw new Error(`ffmpeg hatası: ${log.trim().split("\n").at(-1)}`);
    return log;
  }

  close() {
    this.worker.terminate();
  }
}

/** Her iş temiz bir ffmpeg ile başlar; bitince belleği boşalır. */
async function withFfmpeg<T>(file: Blob, fn: (ff: Ffmpeg) => Promise<T>): Promise<T> {
  const ff = new Ffmpeg();
  try {
    await ff.write("in", file);
    return await fn(ff);
  } finally {
    ff.close();
  }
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

function parseProbe(log: string): Probe {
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

const probe = async (ff: Ffmpeg) => parseProbe(await ff.exec(["-i", "in"], true));

function ranges(log: string, start: RegExp, dur: RegExp) {
  const starts = [...log.matchAll(start)].map((m) => Number(m[1]));
  const durs = [...log.matchAll(dur)].map((m) => Number(m[1]));
  return starts.map((s, i) => ({ start: s, dur: durs[i] as number | undefined }));
}

const at = (s: number) => `${s.toFixed(1)} sn`;

/** Ölçülebilir hataları bulur ve modele gönderilecek küçük, sesli bir kopya üretir. */
export const inspectVideo = (file: Blob, expected: { duration?: number; aspect?: string; audio?: boolean }) =>
  withFfmpeg(file, async (ff): Promise<{ tech: TechReport; copy: Blob }> => {
    const p = await probe(ff);
    const log = await ff.exec([
    "-i", "in",
    "-vf", "blackdetect=d=0.4:pix_th=0.08,freezedetect=n=0.001:d=1,scale='if(gt(iw,ih),-2,480)':'if(gt(iw,ih),480,-2)'",
    ...(p.acodec ? ["-af", "silencedetect=n=-50dB:d=3,volumedetect", "-c:a", "aac", "-b:a", "64k", "-ac", "1"] : []),
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-maxrate", "700k", "-bufsize", "1400k", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "copy.mp4",
  ]); // prettier-ignore
    const issues: string[] = [];
    if (expected.duration && p.duration && Math.abs(p.duration - expected.duration) > 1.5)
      issues.push(`Süre ${p.duration.toFixed(1)} sn, istenen ${expected.duration} sn`);
    const [aw, ah] = (expected.aspect ?? "").split(":").map(Number);
    if (aw && ah && Math.abs(p.width / p.height / (aw / ah) - 1) > 0.04) issues.push(`Kadraj ${p.width}×${p.height}, istenen ${expected.aspect}`);
    if (expected.audio && !p.acodec) issues.push("Ses kanalı yok");
    const peak = Number(log.match(/max_volume: (-?[\d.]+) dB/)?.[1]);
    if (p.acodec && peak < -40) issues.push("Ses neredeyse duyulmuyor");
    for (const b of ranges(log, /black_start:([\d.]+)/g, /black_duration:([\d.]+)/g))
      issues.push(`${at(b.start)}: ${b.dur?.toFixed(1) ?? "?"} sn siyah ekran`);
    for (const f of ranges(log, /freeze_start: ([\d.]+)/g, /freeze_duration: ([\d.]+)/g))
      issues.push(`${at(f.start)}: görüntü ${f.dur ? `${f.dur.toFixed(1)} sn` : "sona kadar"} donuyor`);
    for (const s of ranges(log, /silence_start: ([\d.]+)/g, /silence_duration: ([\d.]+)/g))
      issues.push(`${at(s.start)}: ${s.dur?.toFixed(1) ?? "?"} sn sessizlik`);
    return {
      tech: { width: p.width, height: p.height, duration: p.duration, fps: p.fps, hasAudio: Boolean(p.acodec), issues },
      copy: await ff.read("copy.mp4", "video/mp4"),
    };
  });

export const inspectImage = (file: Blob, aspect?: string) =>
  withFfmpeg(file, async (ff): Promise<{ tech: TechReport; copy: Blob }> => {
    const p = await probe(ff);
    await ff.exec(["-i", "in", "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "copy.jpg"]);
    const [aw, ah] = (aspect ?? "").split(":").map(Number);
    const issues = aw && ah && Math.abs(p.width / p.height / (aw / ah) - 1) > 0.04 ? [`Kadraj ${p.width}×${p.height}, istenen ${aspect}`] : [];
    return {
      tech: { width: p.width, height: p.height, duration: null, fps: null, hasAudio: false, issues },
      copy: await ff.read("copy.jpg", "image/jpeg"),
    };
  });

/** Instagram: H.264/AAC MP4, başta moov, en fazla 1920 satır ve 60 fps. */
export const toInstagramVideo = (file: Blob) =>
  withFfmpeg(file, async (ff) => {
    const p = await probe(ff);
    const ready =
    p.vcodec === "h264" && p.pixFmt === "yuv420p" && (!p.acodec || p.acodec === "aac") &&
    Math.max(p.width, p.height) <= 1920 && (p.fps ?? 0) >= 23 && (p.fps ?? 0) <= 60; // prettier-ignore
    await ff.exec([
    "-i", "in", "-map", "0:v:0", "-map", "0:a:0?",
    ...(ready
      ? ["-c", "copy"]
      : [
          "-vf", "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'",
          "-r", String(p.fps && p.fps >= 23 && p.fps <= 60 ? p.fps : 30),
          "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-maxrate", "20M", "-bufsize", "40M", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
        ]),
    "-movflags", "+faststart", "out.mp4",
  ]); // prettier-ignore
    return ff.read("out.mp4", "video/mp4");
  });

/** Instagram JPEG'i. Akışta 4:5–1.91:1 dışındaki görseller bulanık zeminle tamamlanır, kırpılmaz. */
export const toInstagramImage = (file: Blob, story: boolean) =>
  withFfmpeg(file, async (ff) => {
    const { width, height } = await probe(ff);
    const ratio = width / height;
    const [w, h] = story ? [1080, 1920] : ratio < 0.8 ? [1080, 1350] : ratio > 1.91 ? [1080, 566] : [0, 0];
    const args = w
    ? ["-filter_complex",
       `[0:v]split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=40[bg];` +
       `[b]scale=${w}:${h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`]
    : ["-vf", "scale='max(320,min(1440,iw))':-2"]; // prettier-ignore
    await ff.exec(["-i", "in", "-frames:v", "1", ...args, "-pix_fmt", "yuvj420p", "-q:v", "2", "out.jpg"]);
    return ff.read("out.jpg", "image/jpeg");
  });
