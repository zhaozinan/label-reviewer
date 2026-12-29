import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import type { ModelRef } from "@earendil-works/pi-durable";
import { llamaProvider } from "./llama-provider.js";
import { googleVertexProvider } from "@earendil-works/pi-ai/providers/google-vertex";

export function configureModels(): { models: ReturnType<typeof createModels>; model: ModelRef } {
  const models = createModels();

  if (process.env.VERTEX_MODEL) {
    if (!process.env.GOOGLE_CLOUD_PROJECT || !process.env.GOOGLE_CLOUD_LOCATION) {
      throw new Error("Set GOOGLE_CLOUD_PROJECT and GOOGLE_CLOUD_LOCATION to use VERTEX_MODEL.");
    }
    models.setProvider(googleVertexProvider());
    return {
      models,
      model: { provider: "google-vertex", modelId: process.env.VERTEX_MODEL},
    };
  }

  if (process.env.LLAMA_BASE_URL) {
    const local = llamaProvider({
      baseUrl: process.env.LLAMA_BASE_URL,
      apiKey: process.env.LLAMA_API_KEY,
      modelId: process.env.LLAMA_MODEL,
    });
    models.setProvider(local);
    return {
      models,
      model: { provider: local.id, modelId: local.getModels()[0].id },
    };
  }

  if (process.env.OPENAI_MODEL) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("Set OPENAI_API_KEY to use OPENAI_MODEL.");
    }
    models.setProvider(openaiProvider());
    return {
      models,
      model: { provider: "openai", modelId: process.env.OPENAI_MODEL },
    };
  }

  // Default: local Ollama
  const local = llamaProvider({
    id: "ollama",
    name: "Ollama",
    baseUrl: process.env.OLLAMA_BASE_URL,
    apiKey: process.env.OLLAMA_API_KEY,
    modelId: process.env.OLLAMA_MODEL,
    modelName: process.env.OLLAMA_MODEL_NAME,
  });

  models.setProvider(local);
  return {
    models,
    model: { provider: local.id, modelId: local.getModels()[0].id },
  };
}
