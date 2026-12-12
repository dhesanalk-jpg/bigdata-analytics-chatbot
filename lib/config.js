// Reads settings from the environment. Two AI providers are supported:
//   - OpenAI (Responses API, File Search, Moderation, Code Interpreter, web search) — paid, pay-as-you-go
//   - Google Gemini (generateContent, function calling, code execution, Google Search) — has a free tier
// AI_PROVIDER=openai|gemini picks one when both keys are set; otherwise whichever key exists is used.
const flag = (v, dflt = false) => (v === undefined || v === "" ? dflt : /^(1|true|yes|on)$/i.test(v));

export function getConfig() {
  const e = process.env;
  const openaiKey = e.OPENAI_API_KEY || "";
  const geminiKey = e.GEMINI_API_KEY || e.GOOGLE_API_KEY || "";
  const wanted = (e.AI_PROVIDER || "").toLowerCase();
  const provider =
    wanted === "openai" && openaiKey ? "openai" :
    wanted === "gemini" && geminiKey ? "gemini" :
    openaiKey ? "openai" : geminiKey ? "gemini" : null;
  const isOpenAI = provider === "openai";
  const isGemini = provider === "gemini";

  const model = isGemini ? e.GEMINI_MODEL || "gemini-flash-latest" : e.OPENAI_MODEL || "gpt-5.4-mini";
  return {
    provider,
    providerLabel: isGemini ? "Google Gemini" : isOpenAI ? "OpenAI" : null,
    hasKey: Boolean(provider),
    model,
    openaiKey,
    geminiKey,
    geminiBaseUrl: (e.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, ""),
    embeddingModel: isGemini ? e.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001" : e.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    moderationModel: e.OPENAI_MODERATION_MODEL || "omni-moderation-latest",
    vectorStoreId: e.OPENAI_VECTOR_STORE_ID || "",
    features: {
      openai: isOpenAI,
      gemini: isGemini,
      fileSearch: isOpenAI && Boolean(e.OPENAI_VECTOR_STORE_ID),
      embeddings: Boolean(provider) && flag(e.ENABLE_EMBEDDINGS, true),
      codeInterpreter: Boolean(provider) && flag(e.ENABLE_CODE_INTERPRETER),
      webSearch: Boolean(provider) && flag(e.ENABLE_WEB_SEARCH),
      // OpenAI: Moderation API. Gemini: its built-in safety filters (always on).
      moderation: isGemini || (isOpenAI && flag(e.ENABLE_MODERATION, true)),
      vision: Boolean(provider),
    },
  };
}
