import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Modelright vs. Artificial Analysis',
  description: 'How the Modelright open-source registry compares to the Artificial Analysis platform for AI model specs and pricing.',
};

export default function ArtificialAnalysisComparison() {
  return (
    <div className="max-w-4xl mx-auto py-12 px-6">
      <h1 className="text-3xl font-bold mb-6">Modelright vs. Artificial Analysis</h1>
      <p className="mb-4">
        Both Modelright and Artificial Analysis provide critical visibility into the fast-evolving AI model landscape.
      </p>
      <h2 className="text-2xl font-semibold mb-4">Core Differences</h2>
      <ul className="list-disc pl-6 mb-6">
        <li><strong>Open Registry:</strong> Modelright is an open, sync-focused registry powered by OpenRouter data.</li>
        <li><strong>Approach:</strong> While Artificial Analysis focuses on comprehensive performance benchmarking, Modelright focuses on technical specs, context window transparency, and up-to-the-minute API pricing.</li>
      </ul>
      <h2 className="text-2xl font-semibold mb-4">FAQ</h2>
      <div className="space-y-4">
        <div>
          <h3 className="font-bold">Does Modelright track benchmarks?</h3>
          <p>No, Modelright focuses on the technical specification, pricing, and availability layer of models.</p>
        </div>
      </div>
    </div>
  );
}
