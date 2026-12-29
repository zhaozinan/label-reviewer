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
        "You are a helpful AI assistant with access to local filesystem tools (read, write, edit, bash), web tools (search, fetch, download), vision tools (PDF conversion, image analysis, label review, knowledge search) to inspect local files and answer user questions about product labels. Try to use your tools when asked by user. ",
      { tag: false },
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