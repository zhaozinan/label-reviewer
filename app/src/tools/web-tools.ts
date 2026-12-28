import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import { bool, num, obj, opt, str } from "@earendil-works/pi-schema";
import { formatToolError, projectRoot } from "../core/python-runner.js";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_FETCH_TIMEOUT_MS = 20_000;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_EXTRACTED_LINKS = 80;

function assertHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Only http and https are allowed.`);
  }
  return parsed;
}

function resolveProjectPath(outputPath: string): string {
  const resolved = path.isAbsolute(outputPath)
    ? path.resolve(outputPath)
    : path.resolve(projectRoot, outputPath);
  const rel = path.relative(projectRoot, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Output path must stay inside project root (${projectRoot}).`);
  }
  return resolved;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractLinks(html: string, baseUrl: URL): Array<{ text: string; href: string }> {
  const seen = new Set<string>();
  const links: Array<{ text: string; href: string }> = [];
  const regex = /<a\b[^>]*\bhref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(regex)) {
    if (links.length >= MAX_EXTRACTED_LINKS) break;
    const rawHref = decodeHtmlEntities(match[1].trim());
    let absUrl: string;
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      absUrl = resolved.toString();
    } catch {
      continue;
    }
    if (seen.has(absUrl)) continue;
    seen.add(absUrl);

    const text = stripHtmlToText(match[2]).replace(/\s+/g, " ").trim().slice(0, 140);
    links.push({ text: text || absUrl, href: absUrl });
  }
  return links;
}

function unwrapDuckDuckGoUrl(rawHref: string): string {
  const decoded = decodeHtmlEntities(rawHref.trim());
  try {
    const parsed = new URL(decoded, "https://duckduckgo.com");
    const uddg = parsed.searchParams.get("uddg");
    if (uddg) return uddg;
    return parsed.toString();
  } catch {
    return decoded;
  }
}

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

function parseDuckDuckGoHtml(html: string, maxResults: number): SearchResult[] {
  const results: SearchResult[] = [];
  const anchorRegex = /<a\b[^>]*\bclass=["'][^"']*\bresult__a\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<(?:a|div)\b[^>]*\bclass=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/gi;

  const anchors = [...html.matchAll(anchorRegex)];
  const snippets = [...html.matchAll(snippetRegex)];

  for (let i = 0; i < anchors.length && results.length < maxResults; i++) {
    const url = unwrapDuckDuckGoUrl(anchors[i][1]);
    const title = stripHtmlToText(anchors[i][2]).replace(/\s+/g, " ").trim();
    const snippet = snippets[i] ? stripHtmlToText(snippets[i][1]).replace(/\s+/g, " ").trim() : "";
    if (!url || !title) continue;
    results.push({ title, url, snippet });
  }
  return results;
}

export const webSearch = defineTool({
  name: "web_search",
  description:
    "Search the web using DuckDuckGo HTML and return titles, URLs, and snippets. Do not include sensitive or confidential data in queries.",
  parameters: obj({
    query: str({ description: "Search query string" }),
    max_results: opt(num({ description: "Max results to return (default: 5, range: 1-15)" })),
  }),
  execute: async (args) => {
    try {
      const limit = Math.min(15, Math.max(1, Math.trunc(args.max_results ?? 5)));
      const body = new URLSearchParams({ q: args.query });
      const response = await fetch("https://duckduckgo.com", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
        body,
        signal: AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          output: [{ type: "text", text: `DuckDuckGo search failed with HTTP ${response.status}.` }],
          isError: true,
        };
      }

      const html = await response.text();
      const results = parseDuckDuckGoHtml(html, limit);

      if (results.length === 0) {
        return {
          output: [{ type: "text", text: `No search results found for "${args.query}".` }],
        };
      }

      const formatted = results
        .map((r, idx) => `${idx + 1}. ${r.title}\n   URL: ${r.url}${r.snippet ? `\n   ${r.snippet}` : ""}`)
        .join("\n\n");

      return { output: [{ type: "text", text: formatted }] };
    } catch (error) {
      return {
        output: [{ type: "text", text: formatToolError("Web search failed", error) }],
        isError: true,
      };
    }
  },
});

export const fetchUrl = defineTool({
  name: "fetch_url",
  description:
    "Fetch a web page or JSON endpoint and return readable text plus extracted links (useful for inspecting conference pages, arXiv/OpenReview pages, or APIs).",
  parameters: obj({
    url: str({ description: "HTTP or HTTPS URL to fetch" }),
    max_length: opt(num({ description: "Maximum text characters to return (default: 12000)" })),
    include_links: opt(bool({ description: "Include extracted page links (default: true)" })),
  }),
  execute: async (args) => {
    try {
      const target = assertHttpUrl(args.url);
      const maxLength = Math.min(50_000, Math.max(500, Math.trunc(args.max_length ?? 12_000)));
      const includeLinks = args.include_links ?? true;

      const response = await fetch(target, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/json,text/plain,*/*" },
        redirect: "follow",
        signal: AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          output: [{ type: "text", text: `Failed to fetch ${target.toString()}: HTTP ${response.status}` }],
          isError: true,
        };
      }

      const contentType = response.headers.get("content-type") ?? "";
      const finalUrl = new URL(response.url || target.toString());
      const raw = await response.text();

      if (contentType.includes("application/json")) {
        const text = raw.length > maxLength ? `${raw.slice(0, maxLength)}\n...[truncated]` : raw;
        return { output: [{ type: "text", text: `URL: ${finalUrl.toString()}\nContent-Type: ${contentType}\n\n${text}` }] };
      }

      const bodyText = stripHtmlToText(raw);
      const truncatedBody =
        bodyText.length > maxLength ? `${bodyText.slice(0, maxLength)}\n...[truncated]` : bodyText;

      const parts = [`URL: ${finalUrl.toString()}`, "", truncatedBody];

      if (includeLinks && contentType.includes("text/html")) {
        const links = extractLinks(raw, finalUrl);
        if (links.length > 0) {
          parts.push("", `--- Extracted Links (${links.length}) ---`);
          parts.push(...links.map((l) => `- [${l.text}](${l.href})`));
        }
      }

      return { output: [{ type: "text", text: parts.join("\n") }] };
    } catch (error) {
      return {
        output: [{ type: "text", text: formatToolError("Failed to fetch URL", error) }],
        isError: true,
      };
    }
  },
});

export const downloadFile = defineTool({
  name: "download_file",
  description:
    "Download a file (such as a PDF paper) from an HTTP/HTTPS URL and save it inside the project directory.",
  parameters: obj({
    url: str({ description: "Direct HTTP/HTTPS URL to download" }),
    output_path: str({ description: "Destination path relative to project root (e.g. papers/my_paper.pdf)" }),
  }),
  execute: async (args) => {
    try {
      const target = assertHttpUrl(args.url);
      const destPath = resolveProjectPath(args.output_path);

      const response = await fetch(target, {
        headers: { "User-Agent": USER_AGENT },
        redirect: "follow",
        signal: AbortSignal.timeout(DEFAULT_DOWNLOAD_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          output: [{ type: "text", text: `Download failed (${target.toString()}): HTTP ${response.status}` }],
          isError: true,
        };
      }

      const contentLength = Number(response.headers.get("content-length") ?? "0");
      if (contentLength > MAX_DOWNLOAD_BYTES) {
        return {
          output: [{ type: "text", text: `File exceeds ${MAX_DOWNLOAD_BYTES / (1024 * 1024)} MB limit.` }],
          isError: true,
        };
      }
      
      if (!response.body) {
        return {
          output: [{ type: "text", text: `Empty response body from ${target.toString()}.` }],
          isError: true,
        };
      }

      await fs.mkdir(path.dirname(destPath), { recursive: true });

      let downloadedBytes = 0;
      const bodyStream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
      bodyStream.on("data", (chunk: Buffer) => {
        downloadedBytes += chunk.length;
        if (downloadedBytes > MAX_DOWNLOAD_BYTES) {
          bodyStream.destroy(new Error(`Download exceeded ${MAX_DOWNLOAD_BYTES / (1024 * 1024)} MB limit.`));
        }
      });

      try {
        await pipeline(bodyStream, createWriteStream(destPath));
      } catch (err) {
        await fs.unlink(destPath).catch(() => {});
        throw err;
      }

      const contentType = response.headers.get("content-type") ?? "unknown";
      return {
        output: [
          {
            type: "text",
            text: `Downloaded ${downloadedBytes} bytes (${contentType}) to ${destPath}`,
          },
        ],
      };
    } catch (error) {
      return {
        output: [{ type: "text", text: formatToolError("Failed to download file", error) }],
        isError: true,
      };
    }
  },
});

export const WebExtension = defineExtension({
  name: "web_tools",
  tools: [webSearch, fetchUrl, downloadFile],
});
