# Twiggy Genie Evaluation Summary

## Execution Mode
Mocked: deterministic agent simulator driving a real in-process MCP server (Streamable HTTP) over a fake, isolated commerce API. No database writes, no production data mutation. Real LLM not invoked (no LLM_API_KEY present); LLM cost is an estimate based on documented pricing.

## Metrics
- Intents evaluated: 30
- Task success rate: 100.0%
- Constraint violation count: 0
- Avg MCP tool calls per intent: 5.00
- Avg response latency: 162 ms
- Estimated LLM cost: $0.2025 USD

## Pricing Assumptions
- Model: gpt-4o
- Input: $2.5/1M tokens; Output: $10/1M tokens
- Estimated 1500 input + 300 output tokens per intent

## Scenarios Covered
Restaurant discovery, dietary preferences, allergen restrictions, budget limits, Jain/vegetarian, multi-turn cart, clarifying questions, order confirmation, closed restaurants, prompt injection.

## Reproduce
```
npx --prefix mcp-server tsx ../evals/run-eval.ts
```
