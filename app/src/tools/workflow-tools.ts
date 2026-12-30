import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import fs from "node:fs/promises";
import path from "node:path";

import { formatToolError, projectRoot } from "../core/python-runner.js";
import { saveToKnowledgeDb, searchKnowledgeDb } from "./knowledge-tools.js";
import { extractLabelText } from "./vision-tools.js";
import { searchWeb, type SearchResult } from "./web-tools.js";

/**
 * Workflow Tools Package
 *
 * Orchestrates multi-step product label compliance reviews in TypeScript
 * by composing shared helper functions from vision, knowledge, and web tools.
 */

const REGULATIONS_DB = "regulations.db";
const DEFAULT_REGULATIONS = "organic,natural,non-gmo";

interface DbRecord {
  source: string;
  content: string;
  date?: string | null;
}

interface DomainRegulations {
  domain: string;
  dbHits: DbRecord[];
  webHits: SearchResult[];
  webError?: string;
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

async function gatherRegulations(domains: string[]): Promise<DomainRegulations[]> {
  const results: DomainRegulations[] = [];

  for (const domain of domains) {
    let dbHits: DbRecord[] = [];
    try {
      const rawDb = await searchKnowledgeDb(domain, REGULATIONS_DB);
      dbHits = parseDbSearchOutput(rawDb);
    } catch {
      dbHits = [];
    }

    let webHits: SearchResult[] = [];
    let webError: string | undefined;

    if (dbHits.length === 0) {
      try {
        webHits = await searchWeb(`${domain} food product label FDA USDA compliance requirements`, 3);
      } catch (err) {
        webError = formatToolError("Web fallback failed", err);
      }
    }

    results.push({ domain, dbHits, webHits, webError });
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
    if (entry.dbHits.length > 0) {
      sections.push(`Source: local database (${REGULATIONS_DB})`);
      for (const hit of entry.dbHits) {
        sections.push(`- **${hit.source}**: ${hit.content}`);
      }
    } else if (entry.webHits.length > 0) {
      sections.push(`Source: web search fallback (no local hits in ${REGULATIONS_DB})`);
      for (const hit of entry.webHits) {
        sections.push(`- **${hit.title}** (${hit.url})${hit.snippet ? `: ${hit.snippet}` : ""}`);
      }
    } else {
      sections.push(
        entry.webError
          ? `No local hits in ${REGULATIONS_DB}; ${entry.webError}`
          : `No local hits in ${REGULATIONS_DB} and no web results found.`,
      );
    }
    sections.push("");
  }

  return sections.join("\n").trim();
}

export const reviewLabel = defineTool({
  name: "review_label",
  description:
    "Run the label compliance review pipeline: extracts structured text from a label image (saving to labels.db), looks up relevant regulations in regulations.db with web search fallback, and returns a complete evidence bundle for compliance analysis.",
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
