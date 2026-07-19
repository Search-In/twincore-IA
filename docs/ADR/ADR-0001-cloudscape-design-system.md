# ADR-0001: Cloudscape Design System as the console component base

Status: accepted · Date: 2026-07-19

## Context
§9.1 demands an industry-grade console UX (TwinMaker/iTwin parity) with white-label
theming, dark/light modes, WCAG 2.1 AA intent, and dense data surfaces — under demo
timelines and with many surfaces built in parallel.

## Decision
Use Cloudscape Design System (Apache-2.0, the open-source system behind the AWS
console, including IoT TwinMaker console) as the component base, with a TwinCore
brand layer (white-label tokens: product name, logos, accent) applied at runtime.

## Consequences
+ Exact enterprise-console pattern language the evaluators benchmark against.
+ Accessibility, density, dark mode, tables/wizards/forms come proven.
+ Credited openly on the SBOM/Credits screen (§0.2.2 honesty rule).
- Accent-level theming only (Cloudscape constrains deep re-theming); accepted —
  white-label = naming/logo/accent/legal strings per FR-LIC-002.
