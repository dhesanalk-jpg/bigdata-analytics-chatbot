// Reads settings from the environment. Every OpenAI feature is optional and switchable.
const flag = (v, dflt = false) => (v === undefined || v === "" ? dflt : /^(1|true|yes|on)$/i.test(v));

export function getConfig() {
  const e = process.env;
  const hasKey = Boolean(e.OPENAI_API_KEY);
  return {
    hasKey,
    model: e.OPENAI_MODEL || "gpt-5.4-mini",
    embeddingModel: e.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    moderationModel: e.OPENAI_MODERATION_MODEL || "omni-moderation-latest",
    vectorStoreId: e.OPENAI_VECTOR_STORE_ID || "",
    features: {
      openai: hasKey,
      fileSearch: hasKey && Boolean(e.OPENAI_VECTOR_STORE_ID),
      embeddings: hasKey && flag(e.ENABLE_EMBEDDINGS, true),
      codeInterpreter: hasKey && flag(e.ENABLE_CODE_INTERPRETER),
      webSearch: hasKey && flag(e.ENABLE_WEB_SEARCH),
      moderation: hasKey && flag(e.ENABLE_MODERATION, true),
      vision: hasKey,
    },
  };
}
