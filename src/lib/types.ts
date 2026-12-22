// Panelin ortak tipleri.

export type Kind = "video" | "image";

export type ParamDef = {
  name: string;
  type: "string" | "number" | "bool" | "object" | "string_array" | "object_array";
  required?: string;
  description?: string;
  options?: (string | number)[];
  default?: unknown;
  min?: number;
  max?: number;
  nullable?: boolean;
};

export type ModelDef = {
  id: string;
  name: string;
  description?: string;
  purpose?: string;
  output_type: string;
  parameters: ParamDef[];
  medias?: { roles?: string[]; description?: string }[];
  aspect_ratios?: string[];
  durations?: number[] | null;
  duration_range?: { min: number; max: number } | null;
  supports_unlim?: boolean;
  tags?: string[];
};

/** Modelin hazır seçenek listeleri (Anime Studio stilleri, paletler…). */
export type CreativeControl = {
  key: string;
  options: { name: string; params: Record<string, unknown> }[];
};

export type Params = Record<string, unknown>;

export type MediaRef = {
  role: string;
  name: string;
  /** Bu tarayıcıdaki dosya ("media:<id>"). */
  url: string;
  mime?: string;
};

export type Review = {
  round: number;
  scores: { hook: number; clarity: number; action: number; consistency: number; ending: number };
  hookTr: string;
  weaknesses: { issueTr: string; fixTr: string }[];
};

export type Plan = {
  title: string;
  summaryTr: string;
  prompt: string;
  caption: string;
  hashtags: string[];
  suggestedSettings: { name: string; value: string; whyTr: string }[];
};

export type TechReport = {
  width: number;
  height: number;
  duration: number | null;
  fps: number | null;
  hasAudio: boolean;
  issues: string[];
};

export type QcIssue = {
  at: string;
  severity: "critical" | "major" | "minor";
  issueTr: string;
  promptFix: string;
};

export type Qc = {
  score: number;
  passed: boolean;
  scores: { hook: number; promptMatch: number; motion: number; consistency: number; technical: number };
  verdictTr: string;
  strengthsTr: string[];
  issues: QcIssue[];
};

export type Attempt = {
  n: number;
  prompt: string;
  changesTr?: string;
  params: Params;
  startedAt: string;
  /** Higgsfield'daki dosyanın adresi ya da bu tarayıcıya yüklenen dosya ("media:<id>"). */
  mediaUrl?: string;
  mime?: string;
  tech?: TechReport;
  qc?: Qc;
};

export type Stage =
  | "writing"
  | "checking"
  | "review"
  | "manual"
  | "qc"
  | "improving"
  | "done"
  | "stopped";

export type Run = {
  id: string;
  rev: number;
  kind: Kind;
  idea: string;
  modelId: string;
  modelName: string;
  params: Params;
  medias: MediaRef[];
  settings: {
    /** Toplam üretim denemesi (ilk üretim dahil). */
    maxAttempts: number;
    minScore: number;
    /** Prompt hazır olunca onay beklemeden üretim adımına geç. */
    autoStart: boolean;
  };
  stage: Stage;
  stageAt: string;
  message?: string;
  plan?: Plan;
  reviews: Review[];
  attempts: Attempt[];
  best?: number;
  liked?: boolean;
  /** Yeniden yazım için kullanıcının notu. */
  feedback?: string;
  /** Sıradaki denemede promptta ne değiştiği. */
  pendingChange?: string;
  createdAt: string;
};

/** Panelin kendi kendine ilerlettiği aşamalar. */
export const ACTIVE_STAGES: Stage[] = ["writing", "checking", "qc", "improving"];

export type PostType = "reels" | "reels_only" | "image" | "carousel" | "story";

export type PostStatus = "preparing" | "processing" | "publishing" | "published" | "error" | "unknown";

export type Post = {
  id: string;
  rev: number;
  accountId: string;
  username: string;
  type: PostType;
  caption: string;
  aiLabel: boolean;
  coverMs?: number;
  items: { runId: string; attempt: number; mime: string; url: string }[];
  childIds: string[];
  containerId?: string;
  mediaId?: string;
  permalink?: string;
  status: PostStatus;
  statusAt: string;
  message?: string;
  createdAt: string;
};

export type PanelState = {
  ai: { connected: boolean; balance?: number; error?: string };
  instagram: { id: string; username: string; expiresAt: string }[];
};
