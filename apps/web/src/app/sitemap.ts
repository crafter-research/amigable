import { getCierreDataset } from "@/lib/server/data";
import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://amigable.crafter.ing";
  const cierre = getCierreDataset();
  const lastModified = new Date(cierre.generated_at);

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: base, lastModified, changeFrequency: "daily", priority: 1 },
    {
      url: `${base}/cierre-2026`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${base}/conectar`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${base}/metodologia`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: `${base}/changelog`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.6,
    },
  ];

  const seenIds = new Set<string>();
  const entityRoutes: MetadataRoute.Sitemap = [];
  for (const row of [
    ...cierre.ministerios,
    ...cierre.gores,
    ...cierre.municipalidades,
  ]) {
    if (!row.id || seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    entityRoutes.push({
      url: `${base}/e/${encodeURIComponent(row.id)}`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.7,
    });
  }

  const cuiRoutes: MetadataRoute.Sitemap = cierre.top_brecha_obras.map((w) => ({
    url: `${base}/cui/${encodeURIComponent(w.cui)}`,
    lastModified,
    changeFrequency: "daily",
    priority: 0.65,
  }));

  return [...staticRoutes, ...entityRoutes, ...cuiRoutes];
}
