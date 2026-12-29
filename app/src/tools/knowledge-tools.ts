import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import path from "node:path";
import { runPythonScript, formatToolError } from "../core/python-runner.js";

/**
 * Knowledge Database Tools Package
 * 
 * This extension provides tools for managing the external knowledge database:
 * - Insert extracted content into the database (via helper function)
 * - Search for related regulations/domain knowledge (via helper function)
 */

// Default database name for label extraction operations
const DEFAULT_DB_NAME = "labels.db";

/**
 * Core business logic exported as standalone helper functions
 * Avoids TypeScript signature mismatches and replay log issues when used across tools
 * 
 * @param source Source of the text (e.g., image path, document ID)
 * @param content Text content to insert into the database
 * @param dbName Database name (default: labels.db)
 */
export async function saveToKnowledgeDb(source: string, content: string, dbName?: string): Promise<string> {
  try {
    // Use default or provided database name (avoid shadowing issue by using 'effectiveDbName')
    const effectiveDbName = dbName || DEFAULT_DB_NAME;
    const dbScriptPath = path.join("src", "knowledge_db.py");
    
    // Build command arguments - always use date tracking for labels.db
    await runPythonScript(dbScriptPath, [
      "insert",
      `--source=${source}`,
      `--content="${content.replace(/"/g, '\\"')}"`,
      `--db-name=${effectiveDbName}`
    ]);
    
    return `Successfully saved ${content.length} characters to the external database (${effectiveDbName}) from source: ${source}`;
  } catch (error: any) {
    const message = formatToolError("Database insert", error);
    throw new Error(message);
  }
}

/**
 * Search the knowledge database for related content using full-text search
 */
export async function searchKnowledgeDb(query: string, dbName?: string): Promise<string> {
  try {
    // Use default or provided database name
    const effectiveDbName = dbName || DEFAULT_DB_NAME;
    const dbScriptPath = path.join("src", "knowledge_db.py");
    const result = await runPythonScript(dbScriptPath, ["search", `--query=${query}`, `--db-name=${effectiveDbName}`]);
    return result;
  } catch (error: any) {
    const message = formatToolError("Knowledge search", error);
    throw new Error(message);
  }
}

/**
 * Initialize or validate a database schema
 */
export async function initDb(dbName?: string): Promise<string> {
  try {
    // Use default or provided database name
    const effectiveDbName = dbName || DEFAULT_DB_NAME;
    const dbScriptPath = path.join("src", "knowledge_db.py");
    await runPythonScript(dbScriptPath, ["init", `--db-name=${effectiveDbName}`]);
    return `Successfully initialized/validated database: ${effectiveDbName}`;
  } catch (error: any) {
    const message = formatToolError("Database init", error);
    throw new Error(message);
  }
}

// Define exposed tools that wrap the helper functions for API compatibility
export const saveExtractedContent = defineTool({
    name: "save_extracted_content",
    description: "Save extracted text content (e.g., from vision models, PDF parsing) to the external SQLite knowledge database with date tracking.",
    parameters: obj({
        source: str({ description: "Source of the text (e.g., image path, document ID)" }),
        content: str({ description: "Text content to insert into the database" })
    }),
    execute: async (args, api, context) => {
        const result = await saveToKnowledgeDb(args.source, args.content);
        return {
            output: [{ type: "text", text: result }]
        };
    }
});

export const searchKnowledge = defineTool({
    name: "search_knowledge",
    description: "Search the external knowledge database for related content using full-text search.",
    parameters: obj({
        query: str({ description: "Search query" })
    }),
    execute: async (args, api, context) => {
        const result = await searchKnowledgeDb(args.query);
        return {
            output: [{ type: "text", text: result }]
        };
    }
});

export const initDbTool = defineTool({
    name: "init_knowledge_database",
    description: "Initialize or validate the knowledge database schema.",
    parameters: obj({
        db_name: str({ description: "Database name (default: labels.db)" })
    }),
    execute: async (args, api, context) => {
        const result = await initDb(args.db_name);
        return {
            output: [{ type: "text", text: result }]
        };
    }
});

export const KnowledgeExtension = defineExtension({
  name: "knowledge_tools",
  tools: [saveExtractedContent, searchKnowledge, initDbTool]
});
