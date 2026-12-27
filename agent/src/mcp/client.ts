import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type { ListToolsResult } from "@modelcontextprotocol/sdk/types.js";

export class McpClientWrapper {
  private client: Client;
  private transport: StreamableHTTPClientTransport;

  constructor(mcpUrl: string, bearerToken: string) {
    this.transport = new StreamableHTTPClientTransport(
      new URL(mcpUrl),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${bearerToken}`,
          },
        },
      }
    );

    this.client = new Client(
      {
        name: "twiggy-genie-agent-client",
        version: "1.0.0",
      },
      {
        capabilities: {},
      }
    );
  }

  async connect() {
    await this.client.connect(this.transport);
  }

  async listTools(): Promise<ListToolsResult> {
    return this.client.listTools();
  }

  async callTool(name: string, args: Record<string, unknown>) {
    return this.client.callTool({ name, arguments: args }, CallToolResultSchema);
  }

  async close() {
    await this.client.close();
  }
}

