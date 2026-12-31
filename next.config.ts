import type { NextConfig } from "next";

// Every page in the HRMS is per-user (it reads the session cookie), so we render
// on request and keep Cache Components off. Revisit once read-heavy pages
// (holiday calendar, policies) are worth caching.
const nextConfig: NextConfig = {
  // Emit a minimal self-contained server bundle (.next/standalone) for Docker deployments.
  output: "standalone",
  // Policy PDFs and receipts are uploaded through server actions (4 MB cap in src/lib/files.ts).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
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
