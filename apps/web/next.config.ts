import { resolve } from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    externalDir: true,
  },
  outputFileTracingRoot: resolve(process.cwd(), "../.."),
  outputFileTracingIncludes: {
    "/**": [
      "../../data/**",
      "../../methodology/**",
      "../../package.json",
      "./src/assets/fonts/**",
    ],
  },
};

export default nextConfig;
