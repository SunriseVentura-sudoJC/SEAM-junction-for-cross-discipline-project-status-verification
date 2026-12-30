# Contributing

This repository stays intentionally small: boundary schemas, preflight gates, and standalone verification helpers for cross-team file handoffs.

## In Scope
- Strict runtime schemas (Zod) for narrow file, spreadsheet, or `.zip` handoffs
- Standalone verification helpers using platform built-ins (`node:crypto`, `node:fs`)
- CSP-safe static input helpers with zero inline scripts or build steps
- Negative test cases proving bad types, wrong roles, missing evidence, or altered digests fail loudly

## Out of Scope
- Full workflow apps, dashboards, user accounts, or database layers
- Blockchain or wallet dependencies
- Changes that weaken runtime type checks or overwrite historical failed records

## Pull Request Rules
1. Keep one clear boundary per schema or example folder.
2. Bump the contract version for any breaking field, limit, or ownership change.
3. Include a minimal smoke-test command showing both one passing drop and one rejected drop.
4. Never commit private keys (`*.key.pem`), real contractor license numbers, or live site photos.
