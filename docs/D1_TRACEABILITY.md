# D.1 Traceability Matrix (§3 — the scoring map, 20 marks)

CI asserts every D1 tag below appears in module code and in `DEMO_SCRIPT.md`.
Column "Proof in software" links the running surface; nothing here is slideware.

## D1-1 — Real-time multi-source data integration, GIS-BIM fusion, spatial analytics (4 marks)

| Capability (verbatim scope) | Module / code | Proof in software |
|---|---|---|
| Multi-source connectors: sensor/IoT, OT/SCADA, streams, maritime, REST, files | `services/ingest-svc` (catalog: MQTT, OPC UA, Kafka, AIS/NMEA, HTTP, file-drop; Phase B cards honest) | /connectors — wizard wires a live MQTT source in < 3 min (golden step 3) |
| Time-series at scale; multi-TB posture | `ingest-svc/telemetry.ts`, storage tiering (§7), `bench/` | /ops/storage, /ops/bench (§19 honest claim architecture) |
| Engineering data / CAD / BIM | `dms-svc/fuse.ts` (IFC→canonical elements, revision ledger) | /fuse/models — element diff + geo-registration |
| Enterprise data, document management | `dms-svc` (versions, links-to-twins, retention, full-text) | /dms; twin card shows linked O&M docs |
| GIS-BIM-asset fusion | Element↔entity bindings (FR-FUS-023) | /fuse/inspector — BIM element + GIS position + live PLC tags on one twin card (golden step 4) |
| Spatial analytics | `registry-svc` graph spatial/near + map tools (FR-FUS-010) | /map toolbar; /graph spatial queries |
| NGP-2022 compliance | Geospatial Compliance Register (FR-FUS-050) | /fuse/ngp + generated compliance sheet |
| DATA_MODE provenance (INV-1) | every envelope + banner primitive | any screen — persistent banner + per-layer popover |

## D1-2 — Visualization & simulation (4 marks)

| Capability | Module / code | Proof |
|---|---|---|
| UI/UX quality, dashboards, 2D-3D GIS | `viz-web` (Cloudscape console, §9) | /, /dashboards, /map (2D↔3D toggle) |
| 3D immersive, AR/VR/XR support | Scene engine + WebXR mode (FR-VIZ-060, honest scope) | /scenes/view/scene-port-overview — Enter VR when device present |
| Scene composer, behaviors | FR-VIZ-020/021, scenes-as-graph-entities API | /scenes/compose/… + curl PATCH → viewer updates ≤ 30 s (golden step 8) |
| Time control / replay | Simulation Clock (§10.4), scrubber (FR-VIZ-040) | bottom bar — replay yesterday 06:00–10:00 ×60 (golden step 6) |
| Cross-domain, multi-player simulation | Monsoon disruption chain + shared sessions (FR-SIM-002.5, FR-SIM-030) | /simulate — monsoon vs baseline compare (golden step 7) |
| Workflow orchestration | `orchestrator-svc` state machines (FR-SIM-031) | /workflows — definitions literally drawn + live instances |
| Engineering & life-cycle sims | Weibull degradation what-if (FR-SIM-003) | /simulate — asset_lifecycle scenario type |
| GIS scenario modeling | map-edit parameters (FR-SIM-004, honest scope) | scenario editor spatial inputs |

## D1-3 — API management & security provisions (4 marks)

| Capability | Module / code | Proof |
|---|---|---|
| API platform: gateway, keys, quotas | Kong declarative (`gateway/kong`), portal module (FR-API-001..004) | /portal — mint key, call API, watch rate-limit headers (golden step 8) |
| Developer portal + OpenAPI 3.1 | `admin-svc/portal.ts` openapi.json | /portal reference + try-it console |
| Webhooks + SSRF egress-deny | FR-API-005 + OWASP API7 control | /portal/webhooks — private-range URL rejected with policy message |
| OWASP API Top-10 compliance | living control matrix (FR-API-006) | /portal/owasp |
| CERT-In / MeitY posture | 180-day log retention, NTP note, incident template (FR-API-007) | /shield/compliance |

## D1-4 — Data privacy & security, DC-DR/BCP (4 marks)

| Capability | Module / code | Proof |
|---|---|---|
| DPDP Act module | FR-SEC-010..012 (register, masking, purge+certificate, requests) | /shield/dpdp — role switch flips ANPR plate masking (golden step 9) |
| RBAC (+ABAC attributes) | 9 roles, permission middleware (FR-SEC-001/002) | /shield/rbac matrix; 403s are audited |
| Zones & conduits (IEC 62443 vocabulary) | FR-SEC-020 + compose networks | /shield/zones interactive diagram; `docker network` output |
| Audit trails, SOC/SIEM | hash-chained ledger, RFC5424/JSONL export (FR-SEC-030) | /shield/audit verify-chain; /shield/siem live tail |
| DC-DR design, BCP | `docs/DC_DR_BCP.md` + in-product Resilience (FR-OPS-001) | /ops/resilience; live backup + restore drill (golden step 10) |

## D1-5 — Interoperability, open standards, scalability, middleware (4 marks)

| Capability | Module / code | Proof |
|---|---|---|
| Standards matrix (no gray claims) | §15.1 rendered in-product | /admin/standards — 17 rows In/Partial/ROADMAP |
| Open exports | Export center (FR-INT-001): GeoJSON/CSV/glTF/IFC-subset/JSON + provenance manifest | /admin/export (golden step 11) |
| DTDL / TwinMaker converters | FR-REG-002 | /registry/types → Export; `twinctl types export` |
| NGSI-LD-style context API | documented subset | `GET /ngsi-ld/v1/entities?options=keyValues` |
| Middleware & brokers | broker console (FR-STO-004) | /brokers — topics, rates, consumers |
| Scalability / multi-tenancy / white-label | §15.4 + §16 (FR-LIC-001..005) | /admin/templates instantiation + 30 s theme flip (golden step 12) |

**Rule (§3):** features that map to no D1 tag live in `docs/BACKLOG.md`, not in Phase A.
