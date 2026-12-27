import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export class BrowserMcpClient {
  private client: Client;
  private transport: StreamableHTTPClientTransport;

  constructor(token: string) {
    this.transport = new StreamableHTTPClientTransport(
      new URL("http://localhost:4100/mcp"),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      }
    );

    this.client = new Client(
      {
        name: "twiggy-genie-frontend",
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

  async listTools() {
    return this.client.listTools();
  }

  async callTool(name: string, args: Record<string, unknown>) {
    return this.client.callTool({
      name,
      arguments: args,
    });
  }

  async close() {
    await this.client.close();
  }
}
