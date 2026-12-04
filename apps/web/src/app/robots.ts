import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/cierre-2026", "/e/", "/cui/", "/metodologia"],
        disallow: ["/api/", "/mcp"],
      },
    ],
    sitemap: "https://amigable.crafter.ing/sitemap.xml",
  };
}
