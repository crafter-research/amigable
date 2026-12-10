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
      "../../CHANGELOG.md",
      "../../package.json",
      "./src/assets/fonts/**",
    ],
  },
  async rewrites() {
    return [
      {
        source: "/.well-known/mcp/server-card.json",
        destination: "/api/server-card",
      },
    ];
  },
  webpack(config) {
    config.resolve.modules = [
      resolve(process.cwd(), "node_modules"),
      ...(config.resolve.modules ?? ["node_modules"]),
    ];
    return config;
  },
};

export default nextConfig;
