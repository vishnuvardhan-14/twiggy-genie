# Twiggy Genie

Food-ordering AI assistant (AccioJob India AI Open 2026).

## Evaluation

Methodology: `evals/run-eval.ts` loads 30 sample intents from `dataset/twiggy_genie_v1/intents.json`, runs each through a deterministic agent simulator driving a real in-process MCP server (Streamable HTTP) over an isolated fake commerce API (no DB writes, no production mutation). LLM is not invoked (no LLM_API_KEY); cost is estimated.

Metrics (latest run):
- Intents evaluated: 30
- Task success rate: 100.0%
- Constraint violation count: 0
- Avg MCP tool calls per intent: 5.00
- Avg response latency: 161.83 ms
- Estimated LLM cost: $0.2025 USD (gpt-4o, $2.5/1M input, $10/1M output, ~1500 input + ~300 output tokens/intent)

Reproduce:
```
npx --prefix mcp-server tsx ../evals/run-eval.ts
```
Results: `evals/results.json`, `evals/summary.md`.
