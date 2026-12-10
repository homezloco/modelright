# Portfolio Ground Truth & Anti-Hallucination Guardrails

Canonical source: `homezloco/livegraph` → `memory/product_facts.md`. Synced to the fleet repos by `apps/api/scripts/sync-product-facts.mjs` — edit it here, never in a downstream copy.
Last verified: 2026-12-09

- Modelright (modelright.dev): LLM specification, benchmark, and pricing registry with an hourly OpenRouter sync and MCP endpoint. NOT a database schema/migration linter.
- PocketEstimator: Repo homezloco/pocketestimator exists, but has no verified live public domain. Do not cite as a live public SaaS.
- SteadyBuild (steadybuild.com): Curated directory card grid (name, tagline, description, url, venueLinks, status, category). Hand-seeded; no evaluation rubric or protocol schema fields.
- LiveGraph (livegraph.ai): Interruptible agent orchestration canvas, visual DAG, synchronous blocking human-help, asynchronous approval gates, solve_captcha integration.
- LiveGraph supported models (verified 2026-11-28 against packages/providers/src/pricing.ts — name ONLY these when copy lists models): Claude Sonnet 5 / Opus 5 / Haiku 4.5, GPT-5 / GPT-5-mini, Gemini 3.x (3-pro / 3.1-pro / flash 3.1–3.8), DeepSeek v3.2 / v4.1, Grok 4, Llama 4 Scout, Qwen3-coder, GLM-4.7, gpt-oss-120b/20b — plus OpenRouter free pools and local inference via openai-compatible endpoints. GPT-4o is NOT supported; never name it, Claude 3.x, or any other model not on this list. When no roster was supplied, prefer capability phrasing ("multi-model routing across frontier models") over naming models at all.
- browser.casa (browser.casa): Persistent Chrome profile directories on disk, semantic/coordinate tool boundary (no arbitrary JS evaluate), synchronous stage takeover at /stage via request_human_help.
- CityAlert (cityalert.live): Municipal feeds and civic alerting.
- Citepath (citepath.ai): GEO platform — tracks brand citations/share-of-answer across ChatGPT, Perplexity, Gemini, Grok and AI Overviews; technical-readiness audits (robots.txt AI-crawler access, llms.txt, JSON-LD, sitemap, JS rendering); fix artifacts ship as reviewable GitHub PRs (humans merge, nothing auto-merges); applied fixes are re-crawled live to verify deployment. NOT an academic citation graph, paper dependency tracker, or link checker.
- Drafting Rule: Re-verify live endpoints and schemas in the current run. Never infer product capabilities from repo names.
- Drafting Rule (added 2026-11-28 — a shipped LinkedIn post advertised "GPT-4o"): model names, versions, prices, and feature claims come only from this file's verified lines, the request, or a check run in the current session — never completed from memory. If a claim isn't verifiable here, write around it or flag it.
