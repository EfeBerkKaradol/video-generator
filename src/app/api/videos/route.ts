import { connection } from "next/server";
import { listVideos } from "@/lib/storage";

export async function GET() {
  await connection(); // her istekte güncel liste
  try {
    return Response.json({ videos: await listVideos() });
  } catch (e) {
    return Response.json({ videos: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
