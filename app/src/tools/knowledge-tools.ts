import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import path from "node:path";

// Import the python-runner functions directly
import { runPythonScript, formatToolError } from "../core/python-runner.js";

/**
 * Knowledge Tools Package
 * 
 * This extension provides tools for knowledge database operations:
 * - Search the external knowledge database for product information
 */

export const searchKnowledge = defineTool({
  name: "search_knowledge",
  description: "Search the external knowledge database for specific keywords related to product labels, ingredients, or nutritional information.",
  parameters: obj({
    query: str({ description: "Keyword or phrase to search for in the database" })
  }),
  execute: async (args, api, context) => {
    try {
      const scriptRelPath = path.join("src", "knowledge_db.py");
      const result = await runPythonScript(scriptRelPath, ["search", `--query=${args.query}`]);

      // Handle JSON output from Python script
      let hits: any[];
      try {
        hits = JSON.parse(result.trim());
      } catch (parseError) {
        return {
          output: [{ type: "text", text: `Failed to parse search results: ${result}` }],
          isError: true
        };
      }

      if (hits.length === 0) {
        return { output: [{ type: "text", text: `No matches found in the database for "${args.query}".` }] };
      }

      // Return the matching entries
      const resultText = hits.map((h: any) => `--- Source: ${h.source} ---\n${h.content}`).join("\n\n");
      return { output: [{ type: "text", text: `Found ${hits.length} matching pages in the database:\n\n${resultText}` }] };
    } catch (error: any) {
      const message = formatToolError("Database search", error);
      return {
        output: [{ type: "text", text: message }],
        isError: true
      };
    }
  }
});

export const KnowledgeExtension = defineExtension({
  name: "knowledge_tools",
  tools: [searchKnowledge]
});
