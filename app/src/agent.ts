import path from "node:path";
import {
  type Conversation,
  createRegistry,
  defineExtension,
  Harness,
  type ModelRef,
  section,
  type Storage,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { CodingTools } from "@earendil-works/pi-durable/tools";
import { type ChatSupport, ctx } from "./core/chat-support.js";
import { configureModels } from "./core/model-config.js";
import { WebExtension } from "./tools/web-tools.js";
import { VisionExtension } from "./tools/vision-tools.js";
import { KnowledgeExtension } from "./tools/knowledge-tools.js";
import { WorkflowExtension } from "./tools/workflow-tools.js";

const SystemPromptExtension = defineExtension({
  name: "system_prompt",
  sections: [
    section(
      "preamble",
      () =>
        "You are a product label compliance and analysis assistant. " +
      "Always use the provided domain tools to complete tasks:\n" +
      "Use `convert_pdf_to_images` to convert PDFs to images.\n" +
      "Use `analyze_image` to extract structured text from label image files.\n" +
      "Use `search_knowledge` to query the label knowledge base.\n" +
      "Use `save_extracted_content` to save extracted content to the knowledge base.\n" +
      "Use `review_label` to run a full regulatory compliance review pipeline on a label image, then synthesize a compliance report and save it with `save_review_report`.\n" +
      "Use web tools only when external regulatory or product information is needed.\n" +
      "Rules:\n" +
      "Never invent or guess label content; always inspect images with `analyze_image` or `review_label` first.\n" +
      "If a tool fails, report the exact error to the user instead of working around it.\n" +
      "If the user provides a folder path instead of specific image file paths, use listing tool if available to find image file paths.",
      { tag: false},
    ),
  ],
});

export interface AgentSession {
  storage: Storage;
  harness: Harness;
  root: Conversation;
  model: ModelRef;
  context: typeof ctx;
}

export async function setupAgent(ui: ChatSupport): Promise<AgentSession> {
  const { models, model } = configureModels();
  const registry = createRegistry();
  registry.install(CodingTools);
  registry.install(VisionExtension);
  registry.install(KnowledgeExtension);
  registry.install(WorkflowExtension);
  registry.install(WebExtension);
  registry.install(SystemPromptExtension);

  const storage = await openNodeSqliteStorage(ui.databasePath);
  try {
    const harness = await Harness.open(
      storage,
      {
        models,
        registry,
        env: ({ cwd }) => ui.environmentFor(cwd),
        onReport: (report) => ui.reportError(report),
      },
      ctx,
    );
    ui.attach(harness, { model });

    const projectRoot = path.resolve(process.cwd(), "..");
    const root = await harness.root(ctx, {
      agent: { model, cwd: projectRoot },
    });

    return { storage, harness, root, model, context: ctx };
  } catch (error) {
    await storage.close(ctx);
    throw error;
  }
}