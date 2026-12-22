// ffmpeg'in tarayıcı sürümünü siteyle birlikte yayınlanacak klasöre kopyalar.
import { copyFile, mkdir } from "node:fs/promises";

await mkdir("public/ffmpeg", { recursive: true });
for (const f of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) await copyFile(`node_modules/@ffmpeg/core/dist/umd/${f}`, `public/ffmpeg/${f}`);
