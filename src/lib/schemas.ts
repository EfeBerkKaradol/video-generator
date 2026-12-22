import { z } from "zod";

export const kind = z.enum(["video", "image"]);
export const params = z.record(z.string(), z.unknown());
export const medias = z
  .array(
    z.object({
      role: z.string().max(60),
      name: z.string().max(200),
      url: z.string().max(1000),
      jobId: z.uuid().optional(),
    }),
  )
  .max(30);
export const credits = z.number().min(0).max(100_000);
