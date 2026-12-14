import { describe, it, expect } from 'vitest';
import { normalizeAAModels } from '../src/lib/sources/artificial-analysis';
import { buildModelUpdateSet, deriveStatus } from '../src/lib/ingest';

// Shape as of the 2026-11 v2 migration (/api/v2/language/models/free,
// verified live 2026-12-13): model_creator has no `.slug`, speed lives
// under performance_v3.mean_* (the legacy performance.median_* fields
// return null on every model now).
const fixture = [
  {
    id: 'aa-1',
    name: 'GPT-5',
    slug: 'gpt-5',
    release_date: '2025-08-07',
    model_creator: { id: 'c1', name: 'OpenAI', color: '#000000' },
    evaluations: {
      artificial_analysis_intelligence_index: 68.1,
      artificial_analysis_coding_index: 61.2,
      artificial_analysis_agentic_index: 0.87,
      artificial_analysis_finance_and_accounting_index: null,
    },
    pricing: { price_1m_blended_3_to_1: 6.25, price_1m_input_tokens: 2.0, price_1m_output_tokens: 10.0 },
    performance_v3: { mean_output_tokens_per_second: 142.4, mean_time_to_first_token_seconds: 0.41 },
  },
  {
    id: 'aa-2',
    name: 'Orphan NoCreator',
    slug: 'orphan',
    model_creator: null,
  },
  {
    id: 'aa-3',
    name: 'EXAONE',
    slug: 'exaone-4',
    model_creator: { id: 'c3', name: 'LG AI Research' },
    evaluations: { artificial_analysis_intelligence_index: 40.2 },
    performance_v3: null,
  },
];

describe('q-0035 artificial-analysis adapter', () => {
  it('normalizes AA records into ingest items with benchmarks + speed', () => {
    const items = normalizeAAModels(fixture as never);
    expect(items).toHaveLength(2); // no creator name -> skipped
    const m = items[0];
    expect(m.provider.slug).toBe('openai');
    expect(m.slug).toBe('gpt-5');
    expect(m.benchmarks!.artificial_analysis_intelligence_index).toBe(68.1);
    expect(m.benchmarks!.artificial_analysis_agentic_index).toBe(0.87);
    expect(m.benchmarks!.artificial_analysis_finance_and_accounting_index).toBeUndefined(); // null dropped
    expect(m.speed!.outputTokensPerSecond).toBe(142.4);
    expect(m.speed!.ttftSeconds).toBe(0.41);
  });

  it('maps a creator name through the alias table when it diverges from a naive slugify', () => {
    const items = normalizeAAModels(fixture as never);
    const lg = items.find((i) => i.slug === 'exaone-4');
    expect(lg!.provider.slug).toBe('lg'); // not naive-slugify's "lg-ai-research"
    expect(lg!.speed).toEqual({}); // performance_v3 null -> no speed fields
  });

  it('enrich-mode update set never clobbers pricing/context/name/modalities', () => {
    const item = normalizeAAModels(fixture as never)[0];
    const set = buildModelUpdateSet(item, new Date('2026-10-07T00:00:00Z'), { enrich: true });
    expect(set).not.toHaveProperty('inputPricePerM');
    expect(set).not.toHaveProperty('outputPricePerM');
    expect(set).not.toHaveProperty('contextWindow');
    expect(set).not.toHaveProperty('name');
    expect(set).not.toHaveProperty('modalityTags');
    expect(set.status).toBe('ok');
    expect(set).toHaveProperty('lastSeenAt');
    expect(set).toHaveProperty('lastSeenOk');
  });

  it('full-mode update set writes pricing/context/name (OpenRouter authority path)', () => {
    const item = normalizeAAModels(fixture as never)[0];
    const set = buildModelUpdateSet(item, new Date(), undefined);
    expect(set).toHaveProperty('inputPricePerM', '0');
    expect(set).toHaveProperty('contextWindow', 0);
    expect(set).toHaveProperty('name', 'GPT-5');
  });

  it('deriveStatus maps availability honestly', () => {
    expect(deriveStatus('available')).toBe('ok');
    expect(deriveStatus('offline')).toBe('degraded');
    expect(deriveStatus(undefined)).toBe('unknown');
  });
});
