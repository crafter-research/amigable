import {
  DEFAULT_YEAR,
  type CatalogSnapshot,
  type EntityCandidate,
  type ResolvedEntity,
  loadCatalog,
  searchEntities,
} from "@amigable/core";

let memoCatalog: CatalogSnapshot | null = null;

export function getWebCatalog(): CatalogSnapshot {
  if (!memoCatalog) {
    memoCatalog = loadCatalog(DEFAULT_YEAR);
  }
  return memoCatalog;
}

export type EntityParamResolution =
  | { kind: "ok"; entity: ResolvedEntity }
  | { kind: "redirect"; id: string }
  | { kind: "ambiguous"; query: string; candidates: EntityCandidate[] }
  | { kind: "not_found" };

export function resolveEntityParam(rawParam: string): EntityParamResolution {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawParam).trim();
  } catch {
    return { kind: "not_found" };
  }
  // Reject control chars, path separators, or oversized slugs
  if (
    !decoded ||
    decoded.length > 80 ||
    /[\x00-\x1f\x7f/\\]/.test(decoded)
  ) {
    return { kind: "not_found" };
  }

  const catalog = getWebCatalog();

  // Direct exact ID match first
  const exactById = catalog.entities.find((e) => e.id === decoded);
  if (exactById) {
    const res = searchEntities(catalog, { query: exactById.id, limit: 1 });
    if (res.exact_match) {
      return { kind: "ok", entity: res.exact_match };
    }
  }

  // Try alias / RUC / human slug (replace hyphens with spaces for slugs like /e/gore-cusco)
  const searchQuery = decoded.includes(".") ? decoded : decoded.replace(/-/g, " ");
  try {
    const res = searchEntities(catalog, { query: searchQuery, limit: 8 });
    if (res.exact_match) {
      if (res.exact_match.id === decoded) {
        return { kind: "ok", entity: res.exact_match };
      }
      return { kind: "redirect", id: res.exact_match.id };
    }
    if (res.candidates.length > 0 && !res.fuzzy_match) {
      return {
        kind: "ambiguous",
        query: searchQuery,
        candidates: res.candidates,
      };
    }
  } catch {
    return { kind: "not_found" };
  }

  return { kind: "not_found" };
}
