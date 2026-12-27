import OpenAI from "openai";
import { Config } from "../config/env.js";
import { McpClientWrapper } from "../mcp/client.js";
import type { ChatCompletionMessageParam, ChatCompletionChunk } from "openai/resources/chat/completions";

export interface AgentResponse {
  content: string;
  toolCalls?: Array<{
    name: string;
    args: any;
    result: any;
  }>;
}

export class GenieAgent {
  private openai: OpenAI;
  private model: string;

  constructor(config: Config) {
    this.openai = new OpenAI({
      baseURL: config.LLM_BASE_URL,
      apiKey: config.LLM_API_KEY,
    });
    this.model = config.LLM_MODEL;
  }

  async *chatStream(
    messages: ChatCompletionMessageParam[],
    mcpClient: McpClientWrapper,
    userProfile?: any
  ): AsyncGenerator<{ type: 'content' | 'tool_call' | 'tool_result' | 'done', data: any }> {
    let currentMessages = [...messages];
    
    // Add system prompt if not present
    if (!currentMessages.some(m => m.role === 'system')) {
      currentMessages.unshift({
        role: 'system',
        content: `You are Twiggy Genie, a helpful and precise food-ordering AI assistant. 
You help users search for restaurants, view menus, manage their cart, and place orders.

STRICT GUARDRAILS:
1. DIET & ALLERGENS: Always respect the user's dietary preferences and allergens. Use filters in tools.
2. BUDGET: Keep track of the user's budget.
3. PREVIEW BEFORE ORDER: You MUST call 'preview_order' and show the results (ETA, total, safety checks) to the user before calling 'place_order'.
4. EXPLICIT CONFIRMATION: Never call 'place_order' without explicit user confirmation after they have seen the preview.
5. CART: You can add items, view cart, and modify quantities.
6. CLARIFICATION: Ask questions if the user's request is ambiguous (e.g., which restaurant, which dish).

User Profile Context: ${JSON.stringify(userProfile || {})}
`
      });
    }

    let iterations = 0;
    const maxIterations = 10;

    while (iterations < maxIterations) {
      iterations++;
      
      const stream = await this.openai.chat.completions.create({
        model: this.model,
        messages: currentMessages,
        tools: await this.getTools(mcpClient),
        stream: true,
      });

      let fullContent = "";
      let toolCalls: any[] = [];

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        
        if (delta?.content) {
          fullContent += delta.content;
          yield { type: 'content', data: delta.content };
        }

        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            if (!toolCalls[tc.index]) {
              toolCalls[tc.index] = { id: tc.id, name: '', args: '' };
            }
            if (tc.function?.name) toolCalls[tc.index].name += tc.function.name;
            if (tc.function?.arguments) toolCalls[tc.index].args += tc.function.arguments;
          }
        }
      }

      if (toolCalls.length > 0) {
        // Prepare for tool execution
        const assistantMessage: ChatCompletionMessageParam = {
          role: 'assistant',
          content: fullContent || null,
          tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.args }
          }))
        };
        currentMessages.push(assistantMessage);

        for (const tc of toolCalls) {
          const args = JSON.parse(tc.args);
          yield { type: 'tool_call', data: { name: tc.name, args } };
          
          const result = await mcpClient.callTool(tc.name, args);
          yield { type: 'tool_result', data: { name: tc.name, result } };

          currentMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(result)
          });
        }
        
        // Loop again to let the model react to tool results
        continue;
      }

      break;
    }

    yield { type: 'done', data: null };
  }

  private async getTools(mcpClient: McpClientWrapper): Promise<any[]> {
    const { tools } = await mcpClient.listTools();
    return tools.map(t => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema
      }
    }));
  }
}
