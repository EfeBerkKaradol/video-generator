// Panel ile sunucunun ortak tipleri (yalnızca tip; sunucu kodu içermez).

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
  url: string;
  /** Higgsfield'daki mevcut iş; yoksa url üretim sırasında Higgsfield'a yüklenir. */
  jobId?: string;
  mediaId?: string;
};

export type PayMode = "unlimited" | "credits";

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
  cost?: number;
  jobId?: string;
  sourceUrl?: string;
  mediaUrl?: string;
  mime?: string;
  bytes?: number;
  tech?: TechReport;
  qc?: Qc;
  failure?: string;
  /** Beğenilen taslağın 1080p son hali. */
  final?: boolean;
};

export type Stage =
  | "writing"
  | "checking"
  | "review"
  | "submit"
  | "submitting"
  | "manual"
  | "generating"
  | "fetching"
  | "qc"
  | "improving"
  | "done"
  | "paused"
  | "unknown"
  | "error"
  | "stopped";

export type Run = {
  id: string;
  rev: number;
  kind: Kind;
  idea: string;
  mode: PayMode;
  modelId: string;
  modelName: string;
  params: Params;
  medias: MediaRef[];
  settings: {
    /** Toplam üretim denemesi (ilk üretim dahil). */
    maxAttempts: number;
    minScore: number;
    /** Prompt hazır olunca onay beklemeden üretime geç. */
    autoStart: boolean;
    /** Kredi modunda bu çalışmanın harcayabileceği en fazla kredi. */
    creditCap: number;
  };
  spent: number;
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

/** İstemcinin kendi kendine ilerletebileceği aşamalar. */
export const ACTIVE_STAGES: Stage[] = [
  "writing",
  "checking",
  "submit",
  "submitting",
  "manual",
  "generating",
  "fetching",
  "qc",
  "improving",
];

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
  higgsfield: { connected: boolean; credits?: number; plan?: string; error?: string };
  /** Higgsfield bu bağlantıya otomatik unlimited hakkı veriyor mu? */
  autoUnlimited: boolean;
  instagram: { id: string; username: string; expiresAt: string }[];
  ai: boolean;
  storage: "blob" | "local";
};

export type HistoryItem = { id: string; model: string; prompt: string; url: string; createdAt: number };
