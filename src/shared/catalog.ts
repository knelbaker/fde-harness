export const catalog = [
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", url: "https://api.anthropic.com/v1" },
  {
    id: "gemini",
    name: "Google Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta",
  },
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { id: "ollama", name: "Ollama", url: "http://127.0.0.1:11434/v1" },
  { id: "custom", name: "OpenAI compatible", url: "" },
];
export type Connection = {
  id: string;
  url: string;
  models: string[];
  hasKey: boolean;
};
export const roles = ["Orchestrator", "Workhorse"] as const;
export type Role = (typeof roles)[number];
export type Assignment = { provider: string; model: string };
export type Settings = {
  connections: Connection[];
  assignments: Partial<Record<Role, Assignment>>;
  revision: number;
};
export const editable = (id: string) => id === "ollama" || id === "custom";
