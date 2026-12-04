import { createHash } from "node:crypto";
import {
  AMIGABLE_VERSION,
  METHODOLOGY_DOCS,
  getBundledSkill,
  getMethodologyDoc,
} from "../../core/src/index.ts";
import { ProtocolError } from "./mcp-session.ts";

export interface SkillResourceManifestItem {
  uri: string;
  digest: string;
  size: number;
}

export interface SkillEntry {
  uri: string;
  frontmatter: {
    name: string;
    description: string;
    license: string;
    metadata: {
      version: string;
      source: string;
    };
  };
  resources: SkillResourceManifestItem[];
}

export interface SkillDirectoryChild {
  uri: string;
  name: string;
  mimeType: string;
  description?: string;
}

interface StoredFile {
  uri: string;
  name: string;
  mimeType: string;
  description?: string;
  text: string;
  digest: string;
  size: number;
}

interface SkillBundle {
  entry: SkillEntry;
  rootDirUri: string;
  files: Map<string, StoredFile>;
  directories: Map<string, SkillDirectoryChild[]>;
}

function sha256Digest(text: string): { digest: string; size: number } {
  const buf = Buffer.from(text, "utf8");
  const hex = createHash("sha256").update(buf).digest("hex");
  return { digest: `sha256:${hex}`, size: buf.byteLength };
}

function stripLeadingFrontmatter(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "").trim();
}

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

function renderSkillMd(
  frontmatter: SkillEntry["frontmatter"],
  bodyMarkdown: string,
  refIds: readonly string[],
): string {
  const refList = refIds.map((id) => `- \`references/${id}.md\``).join("\n");
  const lines = [
    "---",
    `name: ${frontmatter.name}`,
    `description: ${yamlQuote(frontmatter.description)}`,
    `license: ${frontmatter.license}`,
    "metadata:",
    `  version: ${yamlQuote(frontmatter.metadata.version)}`,
    `  source: ${yamlQuote(frontmatter.metadata.source)}`,
    "---",
    "",
    bodyMarkdown,
    "",
    "## Referencias de apoyo (archivos hermanos)",
    "",
    refList,
    "",
  ];
  return lines.join("\n");
}

function buildBundle(spec: {
  skillName: string;
  bundledKey: "core" | "operario" | "auditoria";
  description: string;
  refs: readonly string[];
}): SkillBundle {
  const rootDirUri = `skill://${spec.skillName}`;
  const skillMdUri = `${rootDirUri}/SKILL.md`;
  const refsDirUri = `${rootDirUri}/references`;

  const frontmatter: SkillEntry["frontmatter"] = {
    name: spec.skillName,
    description: spec.description,
    license: "Apache-2.0",
    metadata: {
      version: AMIGABLE_VERSION,
      source: "https://amigable.crafter.ing",
    },
  };

  const bundled = getBundledSkill(spec.bundledKey);
  const body = stripLeadingFrontmatter(bundled.markdown);
  const skillMdText = renderSkillMd(frontmatter, body, spec.refs);
  const skillMdHash = sha256Digest(skillMdText);

  const files = new Map<string, StoredFile>();
  const manifest: SkillResourceManifestItem[] = [];

  const skillFile: StoredFile = {
    uri: skillMdUri,
    name: spec.skillName,
    mimeType: "text/markdown",
    description: spec.description,
    text: skillMdText,
    ...skillMdHash,
  };
  files.set(skillMdUri, skillFile);
  manifest.push({
    uri: skillMdUri,
    digest: skillFile.digest,
    size: skillFile.size,
  });

  const refChildren: SkillDirectoryChild[] = [];
  for (const refId of spec.refs) {
    const doc = getMethodologyDoc(refId);
    const uri = `${refsDirUri}/${refId}.md`;
    const hash = sha256Digest(doc.markdown);
    files.set(uri, {
      uri,
      name: `${refId}.md`,
      mimeType: "text/markdown",
      description: `Playbook metodológico SIAF (${refId})`,
      text: doc.markdown,
      ...hash,
    });
    manifest.push({ uri, digest: hash.digest, size: hash.size });
    refChildren.push({
      uri,
      name: `${refId}.md`,
      mimeType: "text/markdown",
    });
  }

  const directories = new Map<string, SkillDirectoryChild[]>();
  directories.set(rootDirUri, [
    {
      uri: skillMdUri,
      name: "SKILL.md",
      mimeType: "text/markdown",
      description: spec.description,
    },
    {
      uri: refsDirUri,
      name: "references",
      mimeType: "inode/directory",
    },
  ]);
  directories.set(refsDirUri, refChildren);

  return {
    entry: {
      uri: skillMdUri,
      frontmatter,
      resources: manifest,
    },
    rootDirUri,
    files,
    directories,
  };
}

let cachedBundles: SkillBundle[] | null = null;

function loadBundles(): SkillBundle[] {
  if (cachedBundles) return cachedBundles;
  cachedBundles = [
    buildBundle({
      skillName: "amigable",
      bundledKey: "core",
      description:
        "Guía operativa versionada para consultar el presupuesto público del Perú (MEF Consulta Amigable / SIAF, 2016-2026) con centavos exactos e integridad fail-closed.",
      refs: METHODOLOGY_DOCS,
    }),
    buildBundle({
      skillName: "operario",
      bundledKey: "operario",
      description:
        "Flujos diarios para analistas de OPP, municipalidades, gobiernos regionales y gestores de inversión pública.",
      refs: ["ejecucion", "reglas"],
    }),
    buildBundle({
      skillName: "auditoria",
      bundledKey: "auditoria",
      description:
        "Protocolo OCI de recibos verificables (--evidence-dir, SHA-256, exit 5 y errores silenciosos del portal MEF).",
      refs: ["trampas", "reglas"],
    }),
  ];
  return cachedBundles;
}

export function listMcpSkills(): SkillEntry[] {
  return loadBundles().map((b) => b.entry);
}

export function getMcpSkill(uri: string): SkillEntry {
  const found = loadBundles().find((b) => b.entry.uri === uri);
  if (!found) {
    throw new ProtocolError(-32602, `Unknown skill URI: ${uri}`, { uri });
  }
  return found.entry;
}

export function listAllSkillResources(): SkillDirectoryChild[] {
  const out: SkillDirectoryChild[] = [];
  for (const b of loadBundles()) {
    for (const f of b.files.values()) {
      out.push({
        uri: f.uri,
        name: f.name,
        mimeType: f.mimeType,
        ...(f.description ? { description: f.description } : {}),
      });
    }
  }
  return out;
}

export function readSkillResource(uri: string): StoredFile | null {
  for (const b of loadBundles()) {
    const f = b.files.get(uri);
    if (f) return f;
  }
  return null;
}

export function readSkillDirectory(uri: string): SkillDirectoryChild[] {
  // Per SEP-2640, directory URIs have no trailing slash; unknown or non-directory URIs MUST error with -32602.
  if (uri.endsWith("/")) {
    throw new ProtocolError(
      -32602,
      `Directory URI must not have a trailing slash: ${uri}`,
      { uri },
    );
  }
  for (const b of loadBundles()) {
    const children = b.directories.get(uri);
    if (children) return children;
  }
  throw new ProtocolError(-32602, `Unknown directory resource URI: ${uri}`, {
    uri,
  });
}
