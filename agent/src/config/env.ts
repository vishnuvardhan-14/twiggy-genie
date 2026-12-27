import { z } from "zod";
import dotenv from "dotenv";

dotenv.config({ path: "../.env.local" });
dotenv.config();

const configSchema = z.object({
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_API_KEY: z.string().min(1),
  LLM_MODEL: z.string().min(1).default("gpt-4o"),
  MCP_SERVER_URL: z.string().url().default("http://localhost:4100/mcp"),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(): Config {
  return configSchema.parse({
    LLM_BASE_URL: process.env.LLM_BASE_URL,
    LLM_API_KEY: process.env.LLM_API_KEY,
    LLM_MODEL: process.env.LLM_MODEL,
    MCP_SERVER_URL: process.env.MCP_SERVER_URL || process.env.MCP_URL,
  });
}
