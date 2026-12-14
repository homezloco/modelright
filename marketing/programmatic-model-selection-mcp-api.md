# Programmatic Model Selection: Connecting AI Agents and Pipelines to Live LLM Specs

Hardcoding LLM provider endpoints, context limits, and pricing assumptions into application code creates silent technical debt. Model capabilities change, provider pricing shifts, and new benchmarks reframe performance tradeoffs. 

To choose models programmatically or let autonomous agents inspect capabilities at runtime, engineering teams need a live, structured registry rather than static configuration files.

## Live Catalog Synchronization and Data Sources

[Modelright](https://modelright.dev) serves as an LLM specification, benchmark, and pricing registry. The underlying Next.js and PostgreSQL infrastructure maintains up-to-date specs through:

* **Hourly Catalog Sync**: Continuous synchronization with the OpenRouter catalog to track model availability, status, and pricing changes.
* **Enriched Benchmark Metrics**: Data enrichment sourced from Artificial Analysis to surface latency and performance benchmarks alongside pricing.
* **Granular Change Tracking**: A dedicated changes feed tracking recent price and status updates, complete with an RSS feed for automated change notifications.

## Machine-Readable Surfaces for Developers and Autonomous Agents

Modelright exposes both human-interactive UI surfaces and machine-readable protocols:

1. **Searchable & Filterable Registry**: Browse model indexes, inspect model detail pages with cost calculators and benchmarks, or run side-by-side model comparisons.
2. **Public REST Endpoints**: Programmatically query structured data via public API endpoints for models, providers, and changes.
3. **Streamable-HTTP MCP Server**: Native Model Context Protocol (MCP) server enabling AI agents to search, compare, and retrieve live model specifications directly during execution.
4. **Agent-Ready Discovery**: Structured discovery endpoints including `/llms.txt`, `/agents.txt`, and standard registry and server cards.

## Eliminating Hardcoded Pricing and Spec Assumptions

When building multi-provider routing or cost-optimized AI workflows, querying live registry data ensures your system accounts for actual context limits, current per-token costs, and verified benchmarks.

Explore the catalog, integrate the MCP server, or query the REST endpoints at [modelright.dev](https://modelright.dev).
