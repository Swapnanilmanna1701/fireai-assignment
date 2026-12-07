import type { NextConfig } from "next";
const config: NextConfig = {
  ...(process.env.BUILD_TARGET === "mobile"
    ? { output: "export" as const }
    : {}),
  images: { unoptimized: true },
  typescript: {
    tsconfigPath:
      process.env.BUILD_TARGET === "mobile"
        ? "tsconfig.mobile.json"
        : "tsconfig.json",
  },
  poweredByHeader: false,
  turbopack: { root: process.cwd() },
  serverExternalPackages: ["web-push", "nodemailer"],
};
export default config;
