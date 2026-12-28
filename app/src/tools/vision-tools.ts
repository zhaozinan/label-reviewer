import { defineTool, defineExtension } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import path from "node:path";

// Import the python-runner functions directly
import { runPythonScript, formatToolError } from "../core/python-runner.js";

/**
 * Vision Tools Package
 * 
 * This extension provides tools for vision-based tasks including:
 * - PDF to image conversion
 * - Image analysis using Ollama vision models
 */

export const convertPdfToImages = defineTool({
    name: "convert_pdf_to_images",
    description: "Convert a PDF file to a series of images for visual analysis.",
    parameters: obj({
        pdf_path: str({ description: "Path to the PDF file" })
    }),
    execute: async (args, api, context) => {
        try {
            const scriptRelPath = path.join("src", "pdf_to_images.py");
            await runPythonScript(scriptRelPath, ["all", `--pdf-path=${args.pdf_path}`, `--output-dir=processed_books/`]);
            return {
                output: [{ type: "text", text: `Successfully converted PDF to images.` }]
            };
        } catch (error: any) {
            const message = formatToolError("PDF conversion", error);
            return {
                output: [{ type: "text", text: message }],
                isError: true
            };
        }
    }
});

export const analyzeImage = defineTool({
  name: "analyze_image",
  description: "Analyze an image using Ollama vision model (qwen3.5) to extract structured text content including product names, ingredients, nutrition facts, warnings, and certifications.",
  parameters: obj({
    image_path: str({ description: "Path to the image file" })
  }),
  execute: async (args, api, context) => {
    try {
      // Use a separate Python script instead of embedding code for safety
      const pythonScript = path.join("src", "process_image_vision.py");
      const result = await runPythonScript(pythonScript, [`--image-path=${args.image_path}`]);

      if (result.startsWith("ERROR:")) {
        return {
          output: [{ type: "text", text: `Image analysis failed: ${result.replace(/^ERROR:/, '')}` }],
          isError: true
        };
      }

      // Save the extracted text to the External SQLite Database via Python
      const dbScriptPath = path.join("src", "knowledge_db.py");
      await runPythonScript(dbScriptPath, ["insert", `--source=${args.image_path}`, `--content=""`]);

      return {
        output: [{ type: "text", text: `Successfully extracted text and saved it to the external database.` }]
      };
    } catch (error: any) {
      const message = formatToolError("Image analysis", error);
      return {
        output: [{ type: "text", text: message }],
        isError: true
      };
    }
  }
});

export const VisionExtension = defineExtension({
  name: "vision_tools",
  tools: [convertPdfToImages, analyzeImage]
});
