# Programmatic Model Selection via Modelright's MCP Server and Public API

As autonomous AI agents take over complex software engineering and data pipelines, model routing decisions can no longer remain hardcoded in static environment variables or config files. Provider pricing shifts, context limits change, and speed/latency benchmarks update continuously across model families.

To keep AI workloads cost-effective and performant, autonomous agent workflows require dynamic access to live model specifications, pricing updates, and benchmark metrics.

## Live LLM Registry Data for Autonomous Agents

[Modelright](https://modelright.dev) acts as a live registry for LLM specifications, speed benchmarks, and pricing tracking. Rather than relying on outdated model cards or manual provider documentation checks, developers and production AI systems can query up-to-date specs directly at runtime or during pipeline orchestration.

Modelright aggregates live specs and enriches profiles with:
* **Hourly OpenRouter Sync**: Real-time status, context limits, and token pricing changes synced every hour.
* **Artificial Analysis Integration**: Benchmark rankings and speed metrics integrated directly into model profiles.
* **Task Picks & Rankings**: Categorized model recommendations optimized for specific workloads, including coding, chat, long-context reasoning, vision, and cheap bulk operations.
* **Real-Time Changes Feed**: Audit trail for price drops, context increases, and model status updates.

## Integrating Modelright into Agent Workflows (`/api/mcp`)

Modelright exposes a native Model Context Protocol (MCP) server endpoint at `/api/mcp`, enabling AI agents (such as Claude Desktop, Cursor, or custom MCP-compliant agent runtimes) to inspect model parameters on the fly.

### Key API & MCP Capabilities

1. **Searchable Model Catalog**: Programmatically query models by provider, context window, capabilities (e.g., vision, function calling), and pricing constraints.
2. **Model Comparison**: Retrieve side-by-side benchmark and pricing metrics to evaluate performance-to-cost ratios before dispatching heavy jobs.
3. **Public JSON & OpenAPI Specifications**: Integrate model metadata directly into custom microservices or CI/CD model-governance validation steps via standard JSON endpoints.

## Automating Model Routing in Production

By pairing Modelright's `/api/mcp` endpoint or Public API with an automated routing layer, development teams can build self-optimizing pipelines that:
* Select the cheapest viable model meeting minimum benchmark and context window criteria for bulk data processing.
* Route latency-sensitive interactive tasks to top-ranked models based on live speed metrics.
* Detect provider pricing updates automatically without requiring code deployments.

Explore live model benchmarks, task rankings, and API documentation at [modelright.dev](https://modelright.dev).
