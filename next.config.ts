import type { NextConfig } from "next";
import { assertPublicKey } from "./src/lib/public-key";
assertPublicKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
assertPublicKey(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const config: NextConfig = {
  devIndicators: false,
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
