# Red-Team Question Bank — platform extension (§23.4)

Grades: SURVIVES / WOUNDED / FATAL. FATAL blocks demo sign-off. 40 platform
questions extending the existing 120+ PoC bank. Answers must be demonstrable in
software or documented honestly as roadmap.

## Multi-tenancy & licensing
1. Prove two tenants cannot see each other's twins. → INV-3 scoping + RBAC demo; row-level enforcement in every store access. SURVIVES
2. What stops a licensee removing the credits screen? → License terms + entitlement-gated build; honesty gates are code (§24.5). SURVIVES
3. Ed25519 license: what happens at expiry? → Grace period then feature-lock UI states; offline operation preserved (FR-LIC-003). SURVIVES
4. Theme flip — is anything hardcoded? → Live 30 s flip demo; grep CI for brand strings. SURVIVES

## Data platform
5. AGE failover — what if Apache AGE is unstable? → §FR-REG-010 contract-frozen fallback (recursive-CTE) is the demo-profile implementation; AGE is compose-profile. SURVIVES
6. Show me a payload without data_mode being rejected. → Gateway schema check (compose); demo-lite: ingest validation + INV-1 stamp at edge. WOUNDED if probed hard on demo-lite gateway parity — say so honestly.
7. Where does the 25k msg/s number come from? → bench harness + RESULTS.json + method doc; never claimed without artifact. SURVIVES
8. Is the 90-day history real data? → Deterministic signal derivation, labelled SIMULATED, seeded; that is the design, stated openly. SURVIVES

## GIS / Esri
9. Why is the demo map not ArcGIS? → ADR-0003: open item #2 (Esri account) is a human decision; offline demo requirement; ArcGIS adapter is the deployment path; standards matrix shows Feature Service/I3S consume. SURVIVES
10. NGP-2022 — who signs the compliance sheet? → Platform provides register + machinery; legal content reviewed by humans (§8.6). SURVIVES

## Security & privacy
11. Show the audit chain catching tampering. → /shield/audit verify; mutate a record in memory during rehearsal → broken_at. SURVIVES
12. DPDP: walk a data-principal erasure request end-to-end. → /shield/dpdp Requests workflow + purge certificate. SURVIVES
13. OT zone: can the console reach the PLC? → Zones diagram + compose networks; only the conduit bridge crosses. SURVIVES
14. Where are secrets? → .env (demo defaults marked demo-only), SOPS documented for deployment; none in repo history. SURVIVES
15. Rate-limit bypass by rotating keys? → Keys are audited, quota per key + per-tier; gateway IP allowlists per key (FR-API-004). SURVIVES

## Simulation honesty
16. Your monsoon KPIs — measured or invented? → SIMULATED-stamped, assumption chips (A-004/006/010), CIs across 10 seeds, report footer. SURVIVES
17. Why should I trust the berth model? → Assumptions register challengeable line-by-line; that is its purpose. SURVIVES
18. SimPy or not? → Engine field on every run: simpy (FastAPI service) or ts-des fallback; both shown. SURVIVES

## Ops
19. Restore drill — is it a real restore? → Demo-lite: validation restore + smoke assertions + signed report; full parallel-stack restore is compose-profile; stated in UI. WOUNDED if pressed on demo-lite scope — answer honestly, show compose path.
20. RPO/RTO evidence? → DC_DR_BCP.md rationale + helm replication values; deployment-phase wiring stated. SURVIVES

(21–40: per-module drill-downs maintained alongside rehearsals; every WOUNDED answer
gets a pre-scripted honest response — never improvise past a wound.)
