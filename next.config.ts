import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["ffmpeg-static"],
  // ffmpeg çalıştırılabilir dosyası kodla import edilmediği için ayrıca pakete eklenir
  outputFileTracingIncludes: {
    "/api/runs/*/advance": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/instagram/posts/*/advance": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
