import type { IngestModelItem } from '@/lib/ingest';

export interface AAModel {
  id: string;
  name: string;
  slug: string;
  release_date?: string;
  // `.slug` was dropped from model_creator before the 2026-11 v2 migration
  // — `.name` is all that's left to key a provider match on.
  model_creator?: { id?: string; name?: string; color?: string };
  evaluations?: Record<string, number | null>;
  pricing?: {
    price_1m_blended_3_to_1?: number | null;
    price_1m_input_tokens?: number | null;
    price_1m_output_tokens?: number | null;
  };
  // Legacy `performance.median_*` fields exist on the wire but have
  // returned null for every model since 2026-12-10 (confirmed live,
  // 2026-12-13) — `performance_v3.mean_*` is what's actually populated now.
  performance_v3?: {
    mean_output_tokens_per_second?: number | null;
    mean_time_to_first_token_seconds?: number | null;
  } | null;
}

export interface EnrichedModelItem extends IngestModelItem {
  benchmarks?: Record<string, number>;
  speed?: { outputTokensPerSecond?: number; ttftSeconds?: number };
}

// The old /api/v2/data/llms/models endpoint was retired 2026-11-04 (410
// Gone, confirmed live 2026-12-13 — it had been silently dead for 40 days).
// /api/v2/language/models needs a Pro subscription (403 on this deployment's
// key, also confirmed live); /free is what this deployment's AA_API_KEY
// actually has access to.
const AA_ENDPOINT = 'https://artificialanalysis.ai/api/v2/language/models/free';

export async function fetchAAModels(apiKey = process.env.AA_API_KEY): Promise<AAModel[]> {
  if (!apiKey) throw new Error('AA_API_KEY is not set');
  const res = await fetch(AA_ENDPOINT, { headers: { 'x-api-key': apiKey } });
  if (!res.ok) throw new Error(`Artificial Analysis fetch failed: ${res.status}`);
  const body = await res.json();
  const data = body?.data;
  if (!Array.isArray(data)) throw new Error('Artificial Analysis response missing data array');
  return data as AAModel[];
}

// The free tier's actual `evaluations` keys (verified live, 2026-12-13) —
// a different, smaller set than the Pro-tier docs describe. The old list
// here (mmlu_pro, gpqa, hle, livecodebench, math_500, aime) matched none of
// them; mmlu_pro in particular no longer exists on any tier.
const EVAL_KEYS = [
  'artificial_analysis_intelligence_index',
  'artificial_analysis_coding_index',
  'artificial_analysis_agentic_index',
  'artificial_analysis_finance_and_accounting_index',
  'artificial_analysis_strategy_and_ops_index',
  'artificial_analysis_legal_index',
  'artificial_analysis_healthcare_and_medical_index',
  'artificial_analysis_engineering_index',
  'artificial_analysis_economics_index',
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Most AA creator names slugify straight onto our (OpenRouter-sourced)
 * provider slugs ("Google" -> "google", "DeepSeek" -> "deepseek"). This
 * covers the ones that don't — verified live against this deployment's
 * actual `providers` table on 2026-12-13, not guessed.
 */
const CREATOR_SLUG_ALIASES: Record<string, string> = {
  AI9Stars: 'ai9star',
  'Allen Institute for AI': 'ai2',
  'Institute of Foundation Models': 'ifm',
  'LG AI Research': 'lg',
  'Liquid AI': 'liquidai',
  'Multiverse Computing': 'multiversecomputing',
  SpaceXAI: 'xai',
};

function creatorSlug(name: string | undefined): string | null {
  if (!name) return null;
  return CREATOR_SLUG_ALIASES[name] ?? slugify(name);
}

/**
 * AA rows carry AA-side pricing/context semantics we deliberately do NOT
 * trust as catalog truth (OpenRouter is the pricing/availability authority).
 * normalize emits contextWindow 0 / prices 0 placeholders — the ingest
 * pipeline's `enrich` mode refuses inserts and ignores these columns on
 * update, so placeholders never reach a row.
 */
export function normalizeAAModels(models: AAModel[]): EnrichedModelItem[] {
  const items: EnrichedModelItem[] = [];
  for (const m of models) {
    const providerSlug = creatorSlug(m.model_creator?.name);
    if (!providerSlug || !m.slug) continue;

    const benchmarks: Record<string, number> = {};
    for (const k of EVAL_KEYS) {
      const v = m.evaluations?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) benchmarks[k] = v;
    }

    const outputTokensPerSecond = m.performance_v3?.mean_output_tokens_per_second;
    const ttftSeconds = m.performance_v3?.mean_time_to_first_token_seconds;

    items.push({
      provider: { slug: providerSlug, name: m.model_creator?.name || providerSlug },
      slug: m.slug.toLowerCase(),
      name: m.name || m.slug,
      contextWindow: 0,
      inputPricePerM: 0,
      outputPricePerM: 0,
      modalityTags: [],
      availability: 'available',
      ...(Object.keys(benchmarks).length > 0 ? { benchmarks } : {}),
      speed: {
        ...(typeof outputTokensPerSecond === 'number' ? { outputTokensPerSecond } : {}),
        ...(typeof ttftSeconds === 'number' ? { ttftSeconds } : {}),
      },
    });
  }
  return items;
}
