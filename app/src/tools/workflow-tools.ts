import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import fs from "node:fs/promises";
import path from "node:path";

import { formatToolError, projectRoot } from "../core/python-runner.js";
import { saveToKnowledgeDb, searchKnowledgeDb } from "./knowledge-tools.js";
import { extractLabelText } from "./vision-tools.js";
import { fetchWebPage, searchWeb, type SearchResult } from "./web-tools.js";

/**
 * Workflow Tools Package
 *
 * Orchestrates multi-step product label compliance reviews in TypeScript
 * by composing shared helper functions from vision, knowledge, and web tools.
 */

const REGULATIONS_DB = "regulations.db";
const DEFAULT_REGULATIONS = "organic,natural,non-gmo";
const CONFIG_PATH = path.join(projectRoot, "config", "regulation-sources.json");

interface RegulationSourcesConfig {
  preferredHosts: string[];
  ecfr: {
    apiBaseUrl: string;
    defaultTitle: string;
    date: string;
    perPage: number;
    domainTitles?: Record<string, string>;
  }
}

const DEFAULT_SOURCES_CONFIG: RegulationSourcesConfig = {
  preferredHosts: ["ecfr.gov", "fda.gov", "ams.usda.gov"],
  ecfr: {
    apiBaseUrl: "https://www.ecfr.gov/api/versioner/v1",
    defaultTitle: "21",
    date: "current",
    perPage: 3,
    domainTitles: { organic: "7" },
  },
};

interface DbRecord {
  source: string;
  content: string;
  date?: string | null;
}

interface DomainRegulations {
  domain: string;
  sourceKind: "db" | "ecfr" | "web" | "none";
  records: DbRecord[];
  cachedCount: number;
  errorNote?: string;
}

async function loadRegulationSourcesConfig(): Promise<RegulationSourcesConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<RegulationSourcesConfig>;
    return {
      preferredHosts: parsed.preferredHosts ?? DEFAULT_SOURCES_CONFIG.preferredHosts,
      ecfr: {
        ...DEFAULT_SOURCES_CONFIG.ecfr,
        ...(parsed.ecfr ?? {}),
        domainTitles: {
          ...DEFAULT_SOURCES_CONFIG.ecfr.domainTitles,
          ...(parsed.ecfr?.domainTitles ?? {}), 
        },
      },
    };
  } catch {
    return DEFAULT_SOURCES_CONFIG;
  }
}

function parseDbSearchOutput(raw: string): DbRecord[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[")) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function stripInlineHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39:|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildEcfrUrl(hierarchy: Record<string, string | null | undefined>, fallbackTitle: string): string {
  const title = hierarchy.title || fallbackTitle;
  const part = hierarchy.part;
  const section = hierarchy.section;
  if (part && section) return `https://ecfr.gov{title}/part-${part}/section-${section}`;
  if (part) return `https://ecfr.gov{title}/part-${part}`;
  return `https://ecfr.gov{title}`;
}

async function fetchEcfrRegulations(domain: string, cfg: RegulationSourcesConfig): Promise<DbRecord[]> {
  const normalizedDomain = domain.toLowerCase().trim();
  const title = cfg.ecfr.domainTitles?.[normalizedDomain] ?? cfg.ecfr.defaultTitle;
  const params = new URLSearchParams({
    query: `${domain} food labeling`,
    date: cfg.ecfr.date,
    per_page: String(cfg.ecfr.perPage),
    "hierarchy[title]": title,
  });

  const page = await fetchWebPage(`${cfg.ecfr.apiBaseUrl}?${params.toString()}`, {
    maxLength: 50_000,
    includeLinks: false,
  });

  const payload = JSON.parse(page.text) as { results?: Array<Record<string, any>> };
  const results = payload.results ?? [];

  return results.map((entry) => {
    const hierarchy = (entry.hierarchy ?? {}) as Record<string, string | null | undefined>;
    const headings = (entry.headings ?? {}) as Record<string, string | null | undefined>;
    const hHeadings = (entry.hierarchy_headings ?? {}) as Record<string, string | null | undefined>;

    const sourceUrl = buildEcfrUrl(hierarchy, title);
    const sectionLabel = hHeadings.section || hHeadings.part || `Title ${title}`;
    const sectionTitle = headings.section || headings.part || headings.title || "";
    const partHeading = headings.part || "";
    const excerpt = stripInlineHtml(String(entry.full_text_excerpt ?? ""));

    const lines = [`CFR Title ${title} - ${sectionLabel}: ${sectionTitle}`.trim()];
    if (partHeading) lines.push(`Part: ${partHeading}`);
    lines.push(`Query topic: ${domain}`);
    if (excerpt) lines.push(`Excerpt: ${excerpt}`);
    lines.push(`Source URL: ${sourceUrl}`);

    return { source: sourceUrl, content: lines.join("\n") };
  });
}

async function searchPreferredWeb(domain: string, cfg: RegulationSourcesConfig): Promise<SearchResult[]> {
  if (cfg.preferredHosts.length > 0) {
    const siteFilter = cfg.preferredHosts.map((host) => `site:${host}`).join(" OR ");
    const scoped = await searchWeb(`(${siteFilter}) ${domain} food label compliance`, 3);
    if (scoped.length > 0) return scoped;
  }
  return searchWeb(`${domain} food product label FDA USDA compliance requirements`, 3);
}

async function cacheRegulationRecords(records: DbRecord[]): Promise<number> {
  let cached = 0;
  for (const record of records) {
    try {
      await saveToKnowledgeDb(record.source, record.content, REGULATIONS_DB);
      cached += 1;
    } catch {
      // Non-fatal: continue returning fetched evidence even if caching fails
    }
  }
  return cached;
}

async function gatherRegulations(domains: string[]): Promise<DomainRegulations[]> {
  const cfg = await loadRegulationSourcesConfig();
  const results: DomainRegulations[] = [];

  for (const domain of domains) {
    // 1. Search local regulations.db first
    let dbHits: DbRecord[] = [];
    try {
      const rawDb = await searchKnowledgeDb(domain, REGULATIONS_DB);
      dbHits = parseDbSearchOutput(rawDb);
    } catch {
      dbHits = [];
    }

    if (dbHits.length > 0) {
      results.push({ domain, sourceKind: "db", records: dbHits, cachedCount: 0 });
      continue;
    }

    // 2. Fallback to eCFR API (Title 21 / configured title) and cache into regulations.db
    let ecfrError: string | undefined;
    try {
      const ecfrHits = await fetchEcfrRegulations(domain, cfg);
      if (ecfrHits.length > 0) {
        const cachedCount = await cacheRegulationRecords(ecfrHits);
        results.push({ domain, sourceKind: "ecfr", records: ecfrHits, cachedCount });
        continue;
      }
    } catch (err) {
      ecfrError = formatToolError("eCFR lookup failed", err);
    }

    // 3. Fallback to preferred-host DuckDuckGo search and cache into regulations.db
    try {
      const webHits = await searchPreferredWeb(domain, cfg);
      if (webHits.length > 0) {
        const webRecords: DbRecord[] = webHits.map((hit) => ({
          source: hit.url,
          content: `${hit.title}\nQuery topic: ${domain}${hit.snippet ? `\nSnippet: ${hit.snippet}` : ""}\nSource URL: ${hit.url}`,
        }));
        const cachedCount = await cacheRegulationRecords(webRecords);
        results.push({ domain, sourceKind: "web", records: webRecords, cachedCount });
        continue;
      }
      results.push({ domain, sourceKind: "none", records: [], cachedCount: 0, errorNote: ecfrError });
    } catch (err) {
      const webError = formatToolError("Web fallback failed", err);
      const combined = [ecfrError, webError].filter(Boolean).join("; ");
      results.push({ domain, sourceKind: "none", records: [], cachedCount: 0, errorNote: combined });
    }
  }

  return results;
}

function formatEvidenceBundle(
  imagePath: string,
  extractedText: string,
  regulations: DomainRegulations[],
): string {
  const sections: string[] = [
    "# Label Review Evidence Bundle",
    `- **Image**: ${imagePath}`,
    `- **Saved to**: labels.db`,
    "",
    "## Extracted Label Content",
    extractedText || "(no text extracted)",
    "",
    "## Regulatory Context",
  ];

  for (const entry of regulations) {
    sections.push(`### Domain: ${entry.domain}`);
    if (entry.sourceKind === "db") {
      sections.push(`Source: local database (${REGULATIONS_DB})`);
    } else if (entry.sourceKind === "ecfr") {
      sections.push(`Source: eCFR API (cached ${entry.cachedCount} records to ${REGULATIONS_DB})`);
    } else if (entry.sourceKind === "web") {
      sections.push(`Source: web search fallback (cached ${entry.cachedCount} records to ${REGULATIONS_DB})`);
    } else {
      sections.push(
        entry.errorNote
          ? `No local hits in ${REGULATIONS_DB}; ${entry.errorNote}`
          : `No local hits in ${REGULATIONS_DB} and no eCFR/web results found.`,
      );
    }

    for (const record of entry.records) {
      sections.push(`- **${record.source}**\n  ${record.content.replace(/\n/g, "\n  ")}`);
    }
    sections.push("");
  }

  return sections.join("\n").trim();
}

export const reviewLabel = defineTool({
  name: "review_label",
  description:
    "Run the label compliance review pipeline: extracts structured text from a label image (saving to labels.db), looks up relevant regulations in regulations.db with eCFR Title 21 and preferred-site web search fallback (caching fetched results into regulations.db), and returns a complete evidence bundle for compliance analysis.",
  parameters: obj({
    image_path: str({ description: "Path to the label image" }),
    regulations: opt(
      str({
        default: DEFAULT_REGULATIONS,
        description: "Comma-separated list of regulation domains (e.g., 'organic,natural,non-gmo')",
      }),
    ),
  }),
  execute: async (args) => {
    try {
      const extractedText = await extractLabelText(args.image_path);
      await saveToKnowledgeDb(args.image_path, extractedText);

      const domains = (args.regulations ?? DEFAULT_REGULATIONS)
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);

      const regulations = await gatherRegulations(domains.length > 0 ? domains : ["organic", "natural", "non-gmo"]);
      const bundle = formatEvidenceBundle(args.image_path, extractedText, regulations);

      return {
        output: [{ type: "text", text: bundle }],
      };
    } catch (error: unknown) {
      return {
        output: [{ type: "text", text: formatToolError("Label review", error) }],
        isError: true,
      };
    }
  },
});

export const saveReviewReport = defineTool({
  name: "save_review_report",
  description: "Save a generated product label compliance review report to data/reviews/ as a markdown file.",
  parameters: obj({
    report_content: str({ description: "Full markdown content of the compliance review report" }),
    product_name: opt(str({ description: "Optional product name used in the output filename" })),
  }),
  execute: async (args) => {
    try {
      const outputDir = path.join(projectRoot, "data", "reviews");
      await fs.mkdir(outputDir, { recursive: true });

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const safeName = (args.product_name ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40);
      const filename = safeName ? `review_${safeName}_${timestamp}.md` : `review_${timestamp}.md`;
      const outputFile = path.join(outputDir, filename);

      await fs.writeFile(outputFile, args.report_content, "utf-8");

      return {
        output: [{ type: "text", text: `Compliance report saved to ${path.relative(projectRoot, outputFile)}` }],
      };
    } catch (error: unknown) {
      return {
        output: [{ type: "text", text: formatToolError("Save review report", error) }],
        isError: true,
      };
    }
  },
});

export const WorkflowExtension = defineExtension({
  name: "workflow_tools",
  tools: [reviewLabel, saveReviewReport],
});
