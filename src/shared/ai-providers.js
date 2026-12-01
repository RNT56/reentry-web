export const aiProviders = {
  gemini: {
    label: "Gemini",
    keyURL: "https://aistudio.google.com/api-keys",
    icon: "gemini",
  },
  anthropic: {
    label: "Claude",
    keyURL: "https://platform.claude.com/settings/keys",
    icon: "anthropic",
  },
  openai: {
    label: "OpenAI",
    keyURL: "https://platform.openai.com/api-keys",
    icon: "sparkles",
  },
};

export const providerLabel = (provider) => aiProviders[provider]?.label || "";
