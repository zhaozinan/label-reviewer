import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import path from "node:path";
import fs from "node:fs";

// Import the python-runner functions directly
import { runPythonScript, formatToolError, projectRoot } from "../core/python-runner.js";

/**
 * Workflow Tools Package
 * 
 * This extension provides tools for workflow automation including:
 * - Product label review and compliance checking against regulations
 */

export const reviewLabel = defineTool({
  name: "review_label",
  description: "Review a product label image against regulatory requirements (organic, natural, non-GMO). Extracts text from image, searches regulations database, and generates compliance report.",
  parameters: obj({
    image_path: str({ description: "Path to the label image" }),
    regulations: opt(str({ default: "organic,natural,non-gmo", description: "Comma-separated list of regulation domains (e.g., 'organic,natural,non-gmo')" }))
  }),

  execute: async (args, api, context) => {
    try {
      const scriptRelPath = path.join("src", "workflow.py");
      
      // Prepare output directory for results
      const outputDir = path.join(projectRoot, "data", "reviews");
      await fs.promises.mkdir(outputDir, { recursive: true });
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const outputFile = path.join(outputDir, `review_${timestamp}.json`);

      // Run workflow script with image path and regulations
      const result = await runPythonScript(scriptRelPath, [
        "--image", args.image_path,
        "--regulations", args.regulations ?? 'organic,natural,non-gmo',
        "--output", outputFile
      ]);

      return {
        output: [{ type: "text", text: result }]
      };
    } catch (error: any) {
      const message = formatToolError("Label review", error);
      return {
        output: [{ type: "text", text: message }],
        isError: true
      };
    }
  }
});

export const WorkflowExtension = defineExtension({
  name: "workflow_tools",
  tools: [reviewLabel]
});
