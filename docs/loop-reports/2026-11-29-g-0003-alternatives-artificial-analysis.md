---
date: 2026-11-29
item: g-0003
---

# Report: First content surface: /alternatives/artificial-analysis

## Acceptance
- [x] Page routes to `/alternatives/artificial-analysis`
- [x] Carries Article/FAQ JSON-LD structured data
- [x] Linked from site nav (header) and footer

## Summary
Updated the existing comparison page on branch `growth/g-0003-alternatives-artificial-analysis` to satisfy the full acceptance criteria:

1. **Article/FAQ JSON-LD**: Added structured data combining Article and FAQPage schema types. The JSON-LD includes:
   - Article headline, description, and about (SoftwareApplication for Modelright)
   - FAQPage with three questions matching the page content:
     - "Does Modelright track benchmarks?"
     - "What data source does Modelright use?"
     - "How does Modelright differ from Artificial Analysis?"

2. **Nav/Footer linkage**: Added `/alternatives/artificial-analysis` link to both:
   - Header navigation (between "Compare" and "Changes")
   - Footer links (between "API" and "agents.txt")

The page now fully meets the acceptance criteria: it routes, carries Article/FAQ JSON-LD, and is linked from the site nav/footer.

## Remaining
- None — all acceptance criteria met. Ready for review and merge.
