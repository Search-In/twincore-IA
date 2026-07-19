# IA TwinCore™ — Digital Twin Platform Build Specification
## Intelligent Assist | Enterprise Digital Twin Platform (Template Edition + Port Accelerator Pack)

**Document type:** Engineering build specification for Claude Code
**Version:** 1.0 | **Status:** BUILD-READY
**Product working name:** IA TwinCore (all product names, logos, and brand strings are white-label configuration values — see §16)
**Audience:** Claude Code (autonomous build agent), Intelligent Assist engineering, consortium technical team
**Classification:** INTERNAL — TECHNICAL ONLY. This document must contain no commercial, pricing, partner-split, or consortium-economics content. If any such content is found during work, STOP and flag it.

---

## 0. Purpose, positioning, and non-negotiable ground rules

### 0.1 What we are building

A **horizontal, general-purpose digital twin platform** — comparable in architecture and workflow patterns to AWS IoT TwinMaker, Bentley iTwin, and Azure Digital Twins — owned and branded by Intelligent Assist (the SI), shipped with a **Port Accelerator Pack** (a vertical template for sea-port operations).

The platform will be demonstrated to a client evaluation committee ("Sea-Port client") during project onboarding/qualification. The demonstration narrative is:

> "This is Intelligent Assist's production digital twin platform. It is a **template**: domain-neutral at the core, with vertical accelerator packs. Watch us instantiate a port workspace, connect data sources, and configure port-specific twins, dashboards, and simulations — this is exactly how the 18-month client programme will be delivered, at full scale, on this same substrate."

### 0.2 Positioning rules (honesty constraints — enforced in code and content)

1. **Template-first framing.** Every screen and document positions the product as a configurable platform, not a bespoke one-off. The demo workspace is a *fictional* generic port ("Sagarpur Port" — invented name, invented layout) so that the live "instantiate a new workspace for the client" workflow is genuinely demonstrated, not faked.
2. **Honest open-source positioning.** The platform *uses and adapts* open-source components (listed in §21 and in an in-product SBOM/credits screen). We never claim from-scratch invention of components we didn't write. The value claim is: integration, port domain packs, workflow design, security hardening, and delivery capability.
3. **No fabricated deployment history.** The UI, seed data, and docs must not invent named past customers, fake logos, or fake production metrics. Reference-ability of Intelligent Assist's actual prior digital-twin work is a *slide-deck* matter handled by humans with real evidence — never baked into the product.
4. **No baseline-improvement claims.** All KPI deltas shown anywhere in the product are labelled as *simulated results under stated assumptions* with a reference to a numbered assumption (see §10.6 Assumptions Register).
5. **DATA_MODE provenance banner is mandatory on every screen**: a persistent, non-dismissable banner/chip showing `LIVE` / `CACHED` / `SIMULATED` per data layer. This is a platform-level UI primitive, not a per-app afterthought.
6. **Consistency with the submitted bid.** Nothing in the platform's naming, architecture claims, or OEM references may contradict the consortium's submitted technical bid (Esri/ArcGIS is the mandated GIS OEM; the platform must visibly build on ArcGIS, not a competing GIS stack, in all client-facing views).

### 0.3 Success criteria (what "done" means)

- A cold evaluator can be walked through **all five D.1 capability sub-criteria** (§3) with live, working software — no slideware for any claimed capability.
- The **cold-handover acid test**: a person who has never seen the system can stand up the demo stack and run the golden-path demo using only `docs/RUNBOOK.md`.
- The **15-minute instantiation test**: from the Template Gallery, a new client workspace ("JNPA workspace" pattern — generically: "New Port Workspace") can be created, themed, geo-bounded, and connected to at least one live data source in under 15 minutes, live, in front of evaluators.
- The platform survives the red-team question bank (§23.4) with zero FATAL grades.
- License-ready: multi-tenant, entitlement-gated, white-labelable, with SBOM export (§16).

---

## 1. Industry baseline — what the leading platforms do (feature parity targets)

This section records the research baseline. Claude Code should treat it as the *pattern library* the platform must match. We mirror **patterns and workflows**, never code, branding, or protected assets of these vendors.

### 1.1 AWS IoT TwinMaker — patterns to mirror

| Pattern | What TwinMaker does | IA TwinCore equivalent (build this) |
|---|---|---|
| **Entity–Component–System (ECS) knowledge graph** | Models devices, equipment, spaces, processes as entities with components; relationships are typed, directional properties; the graph is queryable and visualizable | Twin Registry + Knowledge Graph service (§5) with entities, component types, typed directional relationships, graph query API + visual graph explorer |
| **Data-in-place connectors** | Built-in connectors (SiteWise, Kinesis Video) + custom connector interface (schema initializer + dataReader); knowledge graph gives a *single query interface over data that stays where it lives* | Connector SDK with `describeSchema()` + `readData()` contract; federated query — twin properties can resolve from external stores without copying (§6.3) |
| **Scene Composer** | Upload CAD/BIM converted to glTF/GLB, compose scenes, place tags bound to live data, motion indicators, model shaders/color rules | Scene Composer module (§9.4): glTF/GLB asset library, tag anchors bound to twin properties, threshold-driven color rules, motion/flow indicators |
| **Dynamic scenes** | Scene nodes stored as entities in the knowledge graph, so scenes update programmatically via graph queries/API | Scenes persisted as graph entities (`$SCENES` subtree); scene mutable via API, not only via editor |
| **Graph↔scene binding** | 3D nodes bound to entities; graph query results highlight in the 3D scene | Bidirectional selection: click 3D object → graph node; run graph query → highlight matching 3D objects |
| **Grafana dashboarding** | Plug-in for Grafana / Managed Grafana as the ops dashboard surface | Embedded Grafana (provisioned dashboards) + native dashboard builder for client-facing views (§9.6) |

### 1.2 Bentley iTwin — patterns to mirror

| Pattern | What iTwin does | IA TwinCore equivalent |
|---|---|---|
| **iModel = versioned, schema-aligned engineering repository** | Synchronizes 50+ design formats (DGN, RVT, IFC…) into a unified schema (BIS); functions "like a git repository for design data" with changesets, change ledger, version compare | Engineering Data Store (§8.3): IFC/DXF/glTF ingestion into a canonical asset schema with **revision history, change ledger, and visual version-compare** |
| **Connectors/Synchronization API** | Cloud synchronizers keep iModel current as source files change; change tracking between synchronizations | Watch-folder + API-triggered re-sync of engineering files; diff report per sync run |
| **Reality data as first-class layer** | Meshes, point clouds, photos managed and associated to the twin; visualized via iTwin.js | Reality Data module (§8.4): point cloud (LAS/LAZ→3D tiles), mesh, ortho imagery layers registered on the basemap |
| **Enterprise Data Federation** | EDFS integrates SAP, Maximo, SharePoint etc. into the twin | Enterprise Connector family (§6.2): ERP/EAM/DMS federation adapters (demo: mock SAP-style REST + real DMS) |
| **Open developer platform** | REST APIs for everything + open-source iTwin.js library; IFC and glTF export | API-first rule (§12): every UI action has a public API; exporters for IFC-subset, glTF, GeoJSON, CSV |
| **Issues/clash workflows** | Identify, track, resolve issues and operational conflicts on the twin | Issue & Observation tracker bound to twin entities and 3D locations (§11.4) |

### 1.3 Azure Digital Twins — patterns to mirror

| Pattern | What ADT does | IA TwinCore equivalent |
|---|---|---|
| **DTDL modeling language** | Open JSON-LD-like language defining twin types (interfaces, properties, telemetry, relationships); ontologies (RealEstateCore, smart cities) accelerate domains | Twin Definition Language: JSON Schema-based **TDL** (§5.2), deliberately DTDL-convertible; shipped **Port Ontology Pack** (berth, quay crane, yard block, vessel, gate lane, corridor sensor…) |
| **Twin graph + event routing** | Live executable graph; events route to downstream compute/storage; event-driven, not polling | Kafka event bus with per-entity topics + routing rules to rules-engine, history, webhooks (§7.4) |
| **Digital Twins Explorer** | Visual interface to build, query, and inspect the twin graph | Graph Explorer UI with query bar (openCypher subset) + visual graph canvas (§9.5) |
| **3D Scenes Studio** | Low-code builder mapping 3D elements to twins; behaviors/visual rules; embeddable viewer | Scene Composer behaviors: status→color, alert badges, click-through to twin detail; viewer embeddable via web component (§9.4) |
| **Query + history** | Query language over graph; historized twin data to analytics stores | Timescale continuous aggregates + `/history` API + time-scrubber replay in UI (§9.7) |

### 1.4 Geo-scale visualization ecosystem (Cesium / 3D Tiles / Omniverse) — patterns to mirror

- **Open-standard streaming of massive 3D**: 3D Tiles (OGC community standard) and glTF as interchange; level-of-detail streaming for heterogeneous data (photogrammetry, point clouds, BIM/CAD). IA TwinCore adopts **glTF/GLB as the internal 3D asset format** and supports **OGC 3D Tiles / Esri I3S scene layers** for large-area context via the ArcGIS stack (Esri is the mandated OEM — ArcGIS SceneView natively consumes I3S and integrates 3D content; no competing globe renderer in client-facing builds).
- **Precise geospatial anchoring**: everything renders in real-world coordinates (WGS84/EPSG:4326 storage; EPSG:32643 UTM 43N for metric compute — port AOI default; per-workspace CRS config).
- **Interoperability as a headline feature**: import/export in open formats is a scored capability (D.1-5), not a convenience.

### 1.5 Port digital twins in production — patterns to mirror

- **Rotterdam** (IBM/Esri/Cisco/Axians): hydro/meteo sensor layer (tide, current, salinity, wind, visibility), berth/quay infrastructure mapped and linked to availability, port-call optimization (Pronto), predictive arrival/departure. → IA TwinCore Port Pack ships a **Hydro-Meteo layer**, **Berth/Quay availability model**, and **Port-Call timeline view**.
- **Antwerp-Bruges (APICA)**: multi-layer situational awareness (water / environment / road / rail), thousands of sensors, congestion prediction, alert-triggered inspection workflows. → Port Pack ships **layered situational map** + **alert→work-order workflow**.
- **Singapore (PSA/C4NGP)**: simulation-based optimization of resource configuration (quay cranes, yard cranes, vehicles); typhoon/what-if rerouting. → Port Pack ships **resource-configuration simulation scenarios** on the SimPy engine.
- **Hamburg**: traffic-flow modeling, 5G sensors, AR/VR port views. → Port Pack ships **road-corridor traffic layer** and WebXR-ready scene export.

**Strategic note for the demo:** these are the references the IIT PhD evaluation committee will benchmark against mentally. Every Port Pack feature name in the UI should echo this vocabulary (port call, berth window, quay crane allocation, yard block, gate lane, corridor).

---

## 2. Product structure

```
IA TwinCore Platform (horizontal core)
├── TwinCore Registry        — twin modeling, knowledge graph, ontology packs
├── TwinCore Ingest          — connector framework, streaming, batch, files
├── TwinCore Store           — time-series, spatial, graph, object, document stores
├── TwinCore Fuse            — GIS/BIM/CAD/reality-data fusion & geo-registration
├── TwinCore Viz             — map/3D scenes, dashboards, graph explorer, replay
├── TwinCore Simulate        — scenario studio, DES engine, workflow orchestration
├── TwinCore Rules           — rules, alerts, issues, work-items
├── TwinCore API             — gateway, developer portal, keys, webhooks
├── TwinCore Shield          — IAM/RBAC, DPDP module, audit, SIEM export, zones
├── TwinCore Ops             — observability, DC-DR/BCP artifacts, backup/restore
└── TwinCore Admin           — tenants, workspaces, theming, entitlements, SBOM
Vertical packs (installable templates)
└── Port Accelerator Pack    — port ontology, port scenes, port dashboards,
                               port simulations, port sample data (fictional)
```

Two runtime profiles:
- **`demo` profile** — single-host Docker Compose, seeded fictional port, all services, laptop/on-prem friendly (must run on 32 GB RAM machine, degraded-but-functional on 16 GB).
- **`scale` profile** — Kubernetes/Helm charts, HA topology, DC-DR wiring documented (§14). Not required to be *deployed* for the demo, but must be *real, lintable, and explainable* (evaluators will ask).

---

## 3. D.1 traceability matrix (THE scoring map — 20 marks)

Every epic below carries a `D1-x` tag. Claude Code must preserve these tags in code comments at module boundaries and in `docs/D1_TRACEABILITY.md`, which is auto-checked in CI (a script asserts each D1 requirement ID appears in at least one module README and one demo-script step).

| D.1 # | Criterion (verbatim scope) | Marks | Platform modules that prove it | Golden-path demo proof (§23) |
|---|---|---|---|---|
| **D1-1** | Real-time, multi-source data integration; multi-TB scale; sensor/IoT/time-series, engineering data, CAD, enterprise data, GIS/BIM spatial, OT/SCADA; document management. GIS-BIM-asset fusion; National Geospatial Policy 2022 compliance; spatial analytics | 4 | Ingest (§6), Store (§7), Fuse (§8), DMS (§6.6), NGP-2022 compliance sheet (§8.6) | Live MQTT + AIS replay + OPC-UA sim + CSV batch + IFC upload all landing in one twin; TB-scale benchmark report; fusion view: BIM asset on GIS basemap with live sensor chip |
| **D1-2** | Visualization & simulation: UI/UX, 3D immersive AR/VR/XR support, maps, dashboards, 2D-3D GIS; cross-domain, multi-player simulation, workflow orchestration, engineering & life-cycle sims, GIS scenario modeling, port-specific simulation | 4 | Viz (§9), Simulate (§10), WebXR export (§9.9) | 2D↔3D toggle, scene with live tags, dashboard drill-down, time-scrubber replay; two-user shared simulation session; port berth-allocation scenario run + compare |
| **D1-3** | API management platform & security provisions; CERT-In, MeitY, National Data Highway, OWASP API Top-10 compliance | 4 | API (§12), Shield API controls (§13.5) | Developer portal live: issue key, call API, see rate-limit + audit entry; OWASP API Top-10 control matrix page in-product |
| **D1-4** | Data privacy & security: DPDP Act, RBAC, network security zones & conduits, audit trails, regulatory compliance modules, SOC/SIEM log-enabled; DC-DR design, BCP approach | 4 | Shield (§13), Ops DC-DR (§14) | Role-switch demo (operator vs admin vs auditor views); audit trail screen; SIEM JSON stream tail; zones-and-conduits diagram screen; backup/restore live run |
| **D1-5** | Interoperability, open data standards, scalability/future expansion, middleware & data brokers | 4 | Standards matrix (§15), brokers (§7.4), exporters (§15.3), multi-tenancy (§16) | Export twin slice as IFC-subset/GeoJSON/CSV/glTF; NGSI-LD-style context API call; Kafka/MQTT broker console; add-a-new-workspace live |

**Rule:** any feature idea that does not map to a D1 tag or to the demo narrative is out of scope for Phase A. Park it in `docs/BACKLOG.md`.

---

## 4. System architecture

### 4.1 Architectural style

- **Event-driven microservices** behind a single API gateway; **API-first** (UI consumes only public APIs).
- **Single clock, single geometry, single event bus, single assumptions register** across every module — the "one platform, not N apps" doctrine. All services read time from the Simulation Clock service (§10.4) so live mode and replay/simulated mode are globally coherent.
- Twelve-factor services; every service ships `/healthz`, `/readyz`, `/metrics` (Prometheus), structured JSON logs (ECS-style fields) to stdout.

### 4.2 Service inventory (canonical names — use these exact service names in code)

| Service | Lang/Runtime | Responsibility |
|---|---|---|
| `gateway` | Kong OSS (declarative config) | Routing, authN offload (OIDC), rate limiting, API keys, request logging |
| `identity` | Keycloak 26.x | OIDC provider, users, roles, tenants (realm-per-tenant in scale profile; single realm + tenant claim in demo) |
| `registry-svc` | Node 22 / NestJS 11 / TS 5.x | Twin types (TDL), entities, components, relationships, graph queries, ontology packs |
| `ingest-svc` | Node 22 / NestJS | Connector runtime, schema registry, mapping engine, DATA_MODE stamping, DLQ |
| `stream-workers` | Python 3.12 / FastAPI + faust-style consumers | Kafka consumers: validation, enrichment, geo-tagging, downsampling |
| `timeseries` | TimescaleDB 2.x on PostgreSQL 16 + PostGIS 3.4 | Hypertables, continuous aggregates, compression; spatial tables |
| `graphdb` | PostgreSQL 16 + Apache AGE | Knowledge graph storage; openCypher subset |
| `objectstore` | MinIO | 3D assets, documents, raw file drops, backups |
| `dms-svc` | Node / NestJS | Document management: versions, metadata, full-text (pg tsvector), retention, links-to-twins |
| `fuse-svc` | Python / FastAPI | IFC→canonical asset + glTF pipeline (ifcopenshell + web-ifc for client), CAD (DXF via ezdxf), point-cloud registration jobs, geo-registration workflow |
| `sim-svc` | Python / FastAPI + SimPy 4.x | Scenario registry, DES runs, run artifacts, comparison stats |
| `orchestrator` | Node / NestJS (XState 5) | Workflow orchestration: long-running state machines (e.g., alert→inspection→work-order), multi-step scenario pipelines |
| `rules-svc` | Node / NestJS (json-rules-engine) | Threshold/spatial/temporal rules, alert lifecycle, notification fan-out |
| `api-portal` | Static (Docusaurus or custom React) + gateway plugins | Developer portal: OpenAPI docs, try-it, key self-service, changelog |
| `viz-web` | React 18 + Vite + TS, ArcGIS Maps SDK for JS 5.x | The product UI (§9) |
| `grafana` | Grafana OSS 11 | Provisioned ops dashboards; embedded in-app via iframe (auth-proxied) |
| `audit-svc` | Node / NestJS | Append-only audit ledger (hash-chained), SIEM exporter (syslog/JSON Lines), retention policy engine |
| `admin-svc` | Node / NestJS | Tenants, workspaces, theming, entitlements/licensing, SBOM endpoint |
| `mqtt` | Eclipse Mosquitto 2 | OT/IoT edge broker (TLS, per-device creds) |
| `kafka` | Apache Kafka 3.x (KRaft) — Redpanda acceptable in demo profile | Platform event bus |
| `redis` | Redis 7 | Cache, session, rate-limit counters, pub/sub for UI live updates |
| `prometheus` + `loki` (optional demo) | — | Metrics + logs |
| `simulators` | Python | Device simulators: AIS/NMEA replay, OPC-UA server (opcua-asyncio), MQTT sensor fleet, gate-camera event feed (SIMULATED-stamped) |

### 4.3 Deployment topology (demo profile)

Single `docker-compose.yml` at repo root; `make demo-up` boots everything, `make demo-seed` loads the fictional Sagarpur Port workspace, `make demo-check` runs smoke tests and prints the golden-path URL list. Compose profiles: `core`, `viz`, `sim`, `obs` so low-RAM machines can boot subsets.

### 4.4 Cross-cutting invariants (enforced by lint/CI where possible)

- **INV-1 DATA_MODE**: every message on the bus and every API payload carrying measurements includes `data_mode: LIVE|CACHED|SIMULATED` + `source_id` + `ingested_at`. UI renders the banner from this field; a payload without it is rejected at the gateway schema check.
- **INV-2 Provenance**: every derived value carries `derivation: {inputs[], method, assumption_ids[]}` where applicable.
- **INV-3 Tenancy**: every persisted row carries `tenant_id` + `workspace_id`; every query path is tenant-scoped by middleware (no raw table access from handlers).
- **INV-4 Time**: all timestamps stored UTC (timestamptz); UI renders workspace-local timezone (Asia/Kolkata default in Port Pack).
- **INV-5 Geometry**: all geometry stored EPSG:4326; metric computations via ST_Transform to workspace CRS; every spatial layer records its source CRS and transformation applied (NGP-2022 audit sheet, §8.6).
- **INV-6 API-first**: `viz-web` may only call gateway routes; direct service calls from the UI are a CI failure (import lint on base URLs).

---

## 5. TwinCore Registry — twin modeling & knowledge graph (D1-1, D1-5)

### 5.1 Concepts (mirrors TwinMaker ECS + ADT DTDL, deliberately convertible to both)

- **Workspace**: security + data boundary (like a TwinMaker workspace). Contains twin types, entities, scenes, dashboards, scenarios.
- **Twin Type** (a.k.a. component type/interface): named schema declaring `properties` (static), `telemetry` (time-series), `commands` (future), `relationships` (typed, directional, cardinality).
- **Entity**: instance of one or more twin types (composition, ECS-style). Has `entity_id (ULID)`, display name, tags, geometry ref (point/line/polygon/3D anchor), lifecycle state.
- **Relationship**: directional typed edge with properties (e.g., `BERTH -[allocatedTo {from,to}]-> VESSEL_CALL`).
- **Ontology Pack**: versioned bundle of twin types + relationship types + icons + default dashboards. Shipped packs: `core@1.x` (Site, Zone, Asset, Sensor, Document, Camera), `port@1.x` (Vessel, VesselCall, Berth, Quay, QuayCrane, YardBlock, YardCrane, GateLane, TruckTrip, RailSiding, Corridor, TideStation, MetStation, AtoN, Channel, Anchorage, Pilot, Tug).

### 5.2 TDL — Twin Definition Language

JSON documents validated by JSON Schema 2020-12. Requirements:

- `FR-REG-001` TDL supports: semantic type URI, properties (typed: number/string/bool/enum/geojson/datetime), units (UCUM strings), telemetry channels with expected cadence + unit + valid range, relationships (name, target type, cardinality, properties), inheritance (`extends`), and `x-dtdl` / `x-tm` annotation blocks reserved for lossless export mapping.
- `FR-REG-002` Import/export converters: TDL→DTDL v3 (best-effort, documented lossy fields) and TDL→TwinMaker component-type JSON. CLI: `twinctl types export --format dtdl`. This is a D1-5 interoperability proof point — demo it.
- `FR-REG-003` Ontology packs install/uninstall/upgrade with semver + migration notes; installing `port@1.x` into a fresh workspace is part of the 15-minute instantiation demo.

### 5.3 Knowledge graph service

- `FR-REG-010` Graph persisted in Postgres: normalized tables (`entities`, `entity_components`, `relationships`) + Apache AGE mirror maintained by trigger/outbox for openCypher queries. If AGE proves unstable in the demo profile, fall back to recursive-CTE query API with the same external contract (`POST /graph/query { language: "cypher-subset" | "path-dsl" }`) — the API contract is frozen either way.
- `FR-REG-011` Query capabilities (minimum): typed neighborhood expansion (n hops), path find between two entities, filter by component property, spatial filter (entities within polygon — delegate to PostGIS), and "impact set" traversal (downstream of X via relationship types [r1, r2]).
- `FR-REG-012` Graph Explorer UI (§9.5) renders query results; selecting nodes cross-highlights in map/3D scene (TwinMaker graph↔scene pattern).
- `FR-REG-013` Every entity exposes `GET /entities/{id}/card`: identity, live property snapshot (with DATA_MODE per property), relationships, linked documents, open alerts, recent events — the universal "twin card" used across UI surfaces.

### 5.4 Scale & limits (demo-profile targets, benchmarked in §19)

- 50k entities, 250k relationships, graph query p95 < 500 ms for 3-hop neighborhood on demo hardware.

---

## 6. TwinCore Ingest — multi-source data integration (D1-1)

### 6.1 Connector framework (the headline D1-1 capability)

Connector = versioned plugin implementing the contract (TwinMaker-style, but bidirectional-ready):

```ts
interface Connector {
  meta(): ConnectorMeta;                  // id, name, icon, category, config JSON Schema
  testConnection(cfg): Promise<Diag>;     // powers the UI "Test" button
  describeSchema(cfg): Promise<SourceSchema>;   // discoverable fields/units/cadence
  read(cfg, window): AsyncIterable<Envelope>;   // batch/backfill pull
  subscribe?(cfg, sink): Subscription;          // streaming push
}
```

Every `Envelope` is stamped at the edge: `{tenant, workspace, source_id, data_mode, event_time, ingest_time, schema_ref, payload}`.

### 6.2 Connector catalog (Phase A = must ship; Phase B = stub UI + roadmap card)

| Category | Connector | Phase | Demo source |
|---|---|---|---|
| IoT/Sensors | **MQTT** (Mosquitto, TLS, topic templates, JSONPath mapping) | A | Simulated sensor fleet (tide, met, air quality, RFID) |
| OT/SCADA | **OPC UA** client (opcua-asyncio; browse address space, subscribe to nodes) | A | Bundled OPC-UA server simulating quay-crane PLC tags (spreader height, load, alarms) |
| Streams | **Kafka** consumer (external topic → mapping) | A | Gate-event topic from simulator |
| Maritime | **AIS/NMEA** decoder (AIVDM sentences → vessel positions; file replay + TCP) | A | Recorded/synthetic AIS replay around fictional port (SIMULATED-stamped) |
| REST | **HTTP Pull** (cron/backoff, pagination, JSONPath/JMESPath mapping) + **Webhook push** endpoint | A | Mock weather API + mock TOS vessel-schedule API |
| Files/Batch | **File Drop** (MinIO bucket/SFTP watch: CSV, Parquet, JSON, Excel) with mapping wizard | A | Historical container-moves CSV (multi-GB, §19) |
| Spatial | **GeoJSON/Shapefile/KML/GeoPackage** layer import; **ArcGIS Feature Service** consumer (REST) | A | Port boundary, road corridor, berth polygons |
| Engineering | **IFC** (via fuse-svc §8.3), **DXF**, **glTF/GLB**, point cloud LAS/LAZ | A (IFC, glTF), B (DXF, LAS pipeline UI) | Crane + warehouse IFC models (openly licensed or self-authored) |
| Enterprise | **Database CDC-lite** (Postgres/MySQL poll on updated_at), **ERP/EAM adapter (generic REST template)** | B | Mock ERP asset master |
| Video | **RTSP/camera event** adapter (metadata/events only in Phase A; frames Phase C) | B | Simulated ANPR event feed |

`FR-ING-001` Connector Wizard UI: pick connector → configure (form generated from config JSON Schema) → test → discover schema → **map fields to twin types/telemetry channels** (drag-map UI with unit conversion and transform expressions) → choose DATA_MODE default → activate. Target: an evaluator watches a new MQTT topic wired to a twin property in < 3 minutes.
`FR-ING-002` Schema Registry: every mapped source schema versioned; incompatible change → quarantine + diff view, never silent drop.
`FR-ING-003` Dead-letter queue with reprocess button; per-connector throughput/error tiles.
`FR-ING-004` Backfill jobs (bounded windows, resumable, progress UI) — used live in the TB story (§19).
`FR-ING-005` Federated read (data-in-place): a twin property may declare `resolver: connector_ref` so reads proxy to the source instead of copying (TwinMaker unified-data-access pattern). Ship one working example (mock TOS berth plan resolved live).

### 6.3 Stream processing

`FR-ING-010` Pipeline stages (ordered, each a Kafka consumer group): validate(schema) → deduplicate → enrich(entity resolution: source key → entity_id) → geo-tag(if lat/lon or zone) → unit-normalize(UCUM) → route(store + rules + live UI channel). p95 edge-to-UI latency target: < 2 s in demo profile (measured, shown on an internal SLO dashboard — evaluators love this).

### 6.4 Time-series write path

Timescale hypertables per telemetry class; 1s/1m/15m continuous aggregates; compression after 7 days; retention policies per channel (configurable in Admin).

### 6.5 Large-dataset posture ("multiple terabytes") — see §19 for the honest, benchmarked claim architecture.

### 6.6 Document Management System (explicit D1-1 line item — do not treat as minor)

`FR-DMS-001` Spaces/folders per workspace; upload (drag-drop, 5 GB max/file demo), automatic versioning, check-in/out, metadata templates (doc class, discipline, revision, status), full-text search (tsvector; OCR out of scope Phase A — flag as roadmap honestly).
`FR-DMS-002` **Documents link to twins**: any document can be attached to entities ("O&M manual → QuayCrane-03"); twin card shows linked docs.
`FR-DMS-003` Retention & legal-hold flags; audit of every access (feeds §13.6).
`FR-DMS-004` Preview: PDF, images, and glTF in-browser; office docs download-only Phase A.

---

## 7. TwinCore Store & event backbone (D1-1, D1-5)

- `FR-STO-001` Stores: Timescale (telemetry), PostGIS (geometry + spatial analytics), AGE/Postgres (graph), MinIO (objects: 3D, docs, raw drops, backups), Redis (hot cache).
- `FR-STO-002` Storage tiering doc + UI panel: hot (uncompressed hypertable) → warm (compressed) → cold (Parquet exports to MinIO with catalog) — the multi-TB lifecycle story, live-visible in Admin.
- `FR-STO-003` **Event bus contract**: canonical topics `tw.{tenant}.{workspace}.telemetry|lifecycle|alerts|sim|audit`; CloudEvents 1.0 envelope; schema registry (JSON Schema) with compatibility checks in CI.
- `FR-STO-004` **Broker/middleware console** (D1-5 proof): read-only in-app view of brokers (Mosquitto + Kafka), topics, consumer lag — demonstrates "use of middleware & data brokers" without opening raw consoles.
- `FR-STO-005` Routing rules UI: subscribe rules-engine/webhooks/exports to topic filters (ADT event-routing pattern).

---

## 8. TwinCore Fuse — GIS + BIM + CAD + reality data fusion (D1-1)

**Esri is the mandated GIS OEM. ArcGIS is the visible spine of everything spatial.** The platform consumes ArcGIS basemaps, Feature/Scene services, and renders through ArcGIS Maps SDK for JavaScript 5.x. Open-source geo tooling (PostGIS, GDAL, ifcopenshell) runs server-side; client-facing map/3D is ArcGIS.

### 8.1 GIS layer manager
`FR-FUS-001` Layer registry: basemaps (ArcGIS), operational layers (Feature Services + internal PostGIS-served GeoJSON), reality layers (I3S/3D Tiles), engineering layers (converted BIM). Per-layer: source, CRS, license note, DATA_MODE, refresh policy, NGP-2022 classification (§8.6).

### 8.2 Spatial analytics (D1-1 "spatial analytics" is verbatim — ship visible tools)
`FR-FUS-010` In-map tools: buffer, within/intersect query bound to graph entities ("all sensors within 500 m of Berth 4"), corridor segmentation, heatmap (event density), nearest-asset, elevation profile along line (from terrain), measure (2D/3D). Each tool callable via API too (`/spatial/*`).

### 8.3 BIM/CAD pipeline (iTwin iModel pattern, honest scale)
`FR-FUS-020` IFC upload → ifcopenshell parse → canonical asset records (elements with GUID, class, properties, storey/system) + glTF for viz → **geo-registration wizard** (place on basemap: pick anchor points or enter origin+rotation; record transform; mark "geo-registered ✔ / indicative ⚠" — indicative watermark until registered, per GIS discipline rule).
`FR-FUS-021` **Revision ledger**: re-upload same model → element-level diff (added/removed/modified by GUID) + visual compare (color overlay old/new) — the iTwin change-ledger pattern at demo scale.
`FR-FUS-022` DXF → layers/polylines to operational layers (Phase B).
`FR-FUS-023` Element↔entity binding: map IFC elements to twin entities (bulk rule: IFC class+name pattern → twin type), so a crane's BIM element, GIS position, and live PLC tags meet on one twin card. **This is THE fusion money-shot for D1-1 — golden-path step 4.**

### 8.4 Reality data
`FR-FUS-030` Register ortho imagery (COG), meshes (I3S/3D Tiles refs), point clouds (LAS/LAZ → Potree-style tiles or Esri SLPK if tooling allows; Phase B for full pipeline, Phase A = pre-tiled sample layer).

### 8.5 Asset Fusion view
`FR-FUS-040` "Fusion Inspector": split view — left 3D scene (BIM element highlighted), right twin card (live telemetry + docs + graph links). One click from map, scene, graph, or search.

### 8.6 National Geospatial Policy 2022 compliance module (verbatim D1-1 requirement — make it a visible screen, not a paragraph)
`FR-FUS-050` In-product **Geospatial Compliance Register**: per layer — source/licensor, whether created by Indian entity, sensitivity per NGP/Survey of India negative-list awareness note, CRS + datum (WGS84/ITRF vs Everest note), accuracy class, on-soil storage attestation (all data in-country in deployment), export-control flag. Generates a signed PDF compliance sheet. (Content reviewed by humans; platform provides the register + report machinery. Do not hardcode legal conclusions — fields + guidance text only.)

---

## 9. TwinCore Viz — visualization (D1-2)

### 9.1 Application shell
`FR-VIZ-001` React 18 + TS + Vite SPA. Global chrome: workspace switcher, universal search (entities/docs/layers/dashboards), notification tray, **DATA_MODE banner region (always visible; shows the *most degraded* mode currently on screen plus a per-layer breakdown popover)**, user menu with role badge, theme (white-label tokens §16).
`FR-VIZ-002` UX quality bar: keyboard navigable, dark+light themes, < 3 s first meaningful paint on demo hardware, empty-states that teach ("No connectors yet — add your first source"), zero lorem-ipsum anywhere.

### 9.2 Map workspace (2D) — ArcGIS Maps SDK for JS 5.x MapView
Layer tree with the §8.1 registry; entity markers clustered; live updates via Redis-pushed websocket channel; click → twin card side panel; spatial tools (§8.2) in a toolbar; bookmarkable viewpoints.

### 9.3 3D workspace — ArcGIS SceneView
`FR-VIZ-010` Same layer tree in 3D: terrain, I3S/3D Tiles context, converted BIM glTF placed via geo-registration transform, extruded footprints fallback. 2D↔3D toggle preserves camera intent and selection.
`FR-VIZ-011` Live **tags** (TwinMaker scene-tag pattern): anchored chips showing a bound telemetry value with threshold color; alert badges pulse; motion/flow indicators along lines (e.g., corridor flow direction/speed).

### 9.4 Scene Composer (the flagship D1-2 editor)
`FR-VIZ-020` Compose scenes: add glTF assets from the Asset Library, position/rotate/scale (with geo-anchor or local-scene mode), add tags bound to entity properties, define **behaviors** (rulesets: value range → color/visibility/badge — the 3D Scenes Studio low-code pattern), save. Scenes stored as graph entities under `$SCENES` (dynamic-scene pattern) and mutable via API (`PATCH /scenes/{id}/nodes/{nodeId}`), which we demo by changing a node via curl and watching the viewer update ≤ 30 s (TwinMaker parity).
`FR-VIZ-021` Read-only **Scene Viewer** embeddable as a web component (`<twincore-scene scene-id=…>`) with signed embed tokens — the licensing/OEM-embed story.

### 9.5 Graph Explorer
Query bar (saved queries; cypher-subset), force-directed canvas, expand-on-click, cross-highlight to map/scene, export subgraph as JSON/CSV/PNG.

### 9.6 Dashboards
`FR-VIZ-030` Native dashboard builder: grid layout; widgets = KPI tile, time-series chart (uPlot/ECharts), gauge, table, map-mini, scene-mini, alert list, text/markdown, iframe (for embedded Grafana panels). Every widget binds to entity/channel/aggregate + declares its DATA_MODE chip. Dashboard templates ship with the Port Pack (Port Overview, Berth Ops, Gate & Corridor, Environment & Marine, Platform Health).
`FR-VIZ-031` Grafana runs alongside for ops/SLO dashboards; embedded auth-proxied; clearly labelled "Powered by Grafana" (credits honesty).

### 9.7 Time control & replay
`FR-VIZ-040` Global time scrubber (TwinMaker/ADT history pattern): switch LIVE ↔ REPLAY(window) ↔ SIMULATED(run). Replay drives map, scene tags, charts coherently from continuous aggregates — the "single clock" doctrine visibly working. Golden-path: replay yesterday 06:00–10:00 vessel arrivals at 60×.

### 9.8 Multi-user presence
`FR-VIZ-050` Lightweight presence (avatars of viewers on a dashboard/scene) + shared cursor ping in Scenario Studio sessions (§10.5) — the "multi-player" D1-2 keyword, scoped honestly to shared sessions, not a game engine.

### 9.9 AR/VR/XR support (D1-2 keyword — ship real, scoped capability)
`FR-VIZ-060` WebXR viewer mode for any scene (enter-VR button when WebXR device present; graceful message otherwise + desktop fly-through mode); glTF scene export (USDZ optional Phase C for iOS AR QuickLook). Roadmap card documents headset/AR pipeline for delivery phase. Never claim more than what runs.

---

## 10. TwinCore Simulate — simulation, scenarios, orchestration (D1-2)

### 10.1 Scenario Studio
`FR-SIM-001` Scenario = {name, description, base state (workspace snapshot ref), parameter set (form from scenario-type schema), assumption refs, seed, horizon}. CRUD + clone + tag.
`FR-SIM-002` Shipped Port Pack scenario types (SimPy models in `sim-svc/models/port/`):
  1. **Berth allocation & vessel queue** — arrivals (from replayed schedule or Poisson), berth compatibility (LOA/draft), tide windows, service times → KPIs: waiting time, berth occupancy, queue length.
  2. **Quay-crane allocation** — cranes per vessel, move rates, interference factor → vessel service time distribution.
  3. **Yard & gate flow** — truck arrivals, gate lanes, yard block strategy → gate queue, turn time.
  4. **Corridor decongestion** — road segments, signal/ramp policies, incident injection → travel time, LOS class.
  5. **Monsoon disruption chain (cross-domain)** — weather event → pilotage suspension → berth queue growth → yard congestion → gate/corridor backlog. **This is the cross-domain, cross-functional D1-2 proof and the "one platform" showpiece.**
`FR-SIM-003` Engineering/life-cycle simulation (D1-2 keyword): asset degradation model (Weibull-style condition curves on cranes) + maintenance-window what-if → availability KPI. Scoped, honest, visible.
`FR-SIM-004` GIS scenario modeling: scenario editor lets users draw/edit spatial inputs on the ArcGIS map (close a berth polygon, block a road segment, add anchorage zone) — parameters ARE map edits (D1-2 "scenario modeling via GIS analytics").

### 10.2 Run engine
`FR-SIM-010` Runs queued (Redis queue), executed by SimPy workers, progress streamed to UI; artifacts: KPI JSON, event trace (Parquet), replayable timeline. Deterministic given seed. Every output stamped SIMULATED + assumption ids.

### 10.3 Compare & report
`FR-SIM-020` Side-by-side run comparison (KPI deltas with CIs across seeds — run n=10 replications), export PDF "Scenario Report" (auto-includes assumptions register extract + DATA_MODE statement + "simulated results under stated assumptions" footer on every page).

### 10.4 Simulation Clock service
Single source of time mode for the whole UI (LIVE/REPLAY/SIM-RUN); all widgets subscribe. No component may keep private time state (CI grep-rule for `new Date()` outside the clock lib in viz-web).

### 10.5 Multi-player sessions & workflow orchestration
`FR-SIM-030` Shared scenario session: N users join, see the same run state, one facilitator controls, others annotate; presence per §9.8.
`FR-SIM-031` Orchestrator workflows (XState) shipped: (a) `alert→triage→inspection→work-item→resolution` with SLA timers; (b) `scenario pipeline`: data snapshot → run batch → compare → publish report. Workflow definitions visible in a read-only diagram screen (evaluators see "workflow orchestration capabilities" literally drawn).

### 10.6 Assumptions Register (first-class, scored artifact)
`FR-SIM-040` Workspace-level numbered register (A-001…): statement, rationale, source doc ref, owner, status, linked scenarios/KPIs. Every simulated KPI displays its assumption chips; register exportable as PDF/CSV; referenced by Scenario Reports automatically.

---

## 11. TwinCore Rules — rules, alerts, issues (D1-2 workflow / D1-4 audit feed)

`FR-RUL-001` Rule types: threshold (channel vs bounds, hysteresis), rate-of-change, spatial (entity enters/leaves polygon; two entities within distance — AIS proximity demo), temporal (no data for X min = stale→flips DATA_MODE to CACHED automatically), composite (boolean over sub-rules).
`FR-RUL-002` Alert lifecycle: raised→acked→assigned→resolved, with notes; notification fan-out (in-app, email-stub, webhook).
`FR-RUL-003` Issues/observations (iTwin pattern): user-raised, pinned to entity + 3D/map location, photo attach, status board.
`FR-RUL-004` Everything rule/alert/issue emits audit events.

---

## 12. TwinCore API — API management platform (D1-3)

`FR-API-001` Kong OSS gateway, declarative config in repo; all public routes versioned `/api/v1/...`; OpenAPI 3.1 specs generated from code (NestJS decorators / FastAPI) and merged into a single portal spec in CI (spec-diff check blocks breaking changes without version bump).
`FR-API-002` Developer Portal: docs (rendered OpenAPI + guides), **self-service API keys** (scoped to workspace + role), try-it console, usage dashboard (calls, quota), changelog. Portal itself is themed by white-label tokens (licensees get their own portal).
`FR-API-003` AuthN: OIDC (Keycloak) for users; API keys / OAuth2 client-credentials for machines. AuthZ: scope claims mapped to RBAC (§13.2). mTLS between gateway and services in scale profile (documented; demo profile uses network isolation + service tokens).
`FR-API-004` Traffic controls: rate limits per key/tier, quota, burst, IP allowlist per key, request-size caps, schema validation at gateway for write routes.
`FR-API-005` Webhooks out: subscription CRUD, HMAC-signed deliveries, retries + DLQ, delivery log UI.
`FR-API-006` **OWASP API Security Top-10 control matrix** as a living page in the portal: each item → implemented control → where to see it (test id). CI runs the mapped tests (authz object-level tests, mass-assignment guards via DTO whitelists, rate-limit tests, SSRF egress-deny test on webhook fetcher, inventory = generated spec).
`FR-API-007` CERT-In/MeitY posture (platform-level, demo-visible): synchronized NTP across containers, 180-day security-log retention policy engine (configurable ≥ 180 d default), incident-report export template (fields aligned to CERT-In reporting format), audit-log immutability (§13.6). India-DC deployment note in DC-DR doc. (Compliance text reviewed by humans; the platform ships the mechanisms + evidence screens.)

---

## 13. TwinCore Shield — security & privacy (D1-4)

### 13.1 Identity & tenancy
Keycloak OIDC; tenants → workspaces; SCIM-lite user provisioning API (Phase B).

### 13.2 RBAC (+ABAC attributes)
`FR-SEC-001` Built-in roles: Platform Admin, Tenant Admin, Workspace Admin, Engineer (model/connectors), Operator (dashboards/alerts), Analyst (scenarios), Auditor (read-only + audit access), Viewer, API-Machine. Permission matrix in `docs/SECURITY_MODEL.md` and rendered in Admin UI. Attribute conditions: zone tags, data classification, DATA_MODE (e.g., role can be restricted from LIVE OT data).
`FR-SEC-002` Row-level enforcement in services (tenant/workspace middleware) + object-level checks (OWASP API-1) with tests per resource type.

### 13.3 DPDP Act module (make it a product module, not a paragraph)
`FR-SEC-010` Personal-data register: data inventory tagging fields/streams containing personal data (e.g., ANPR plates, driver ids, personnel), purpose, retention, lawful-basis note field.
`FR-SEC-011` Controls: field-level masking by role (plate → `MH••••1234` for non-privileged), pseudonymization utility for exports, retention auto-purge jobs with certificates of deletion (logged), consent/notice text management for data-principal-facing surfaces, Data-Principal request log (access/erasure request tracking workflow via orchestrator), breach-notification checklist template. Grievance/DPO contact fields in Admin.
`FR-SEC-012` Demo proof: switch role → plate masking changes; run purge job on expired demo dataset → audit + certificate.

### 13.4 Zones & conduits (IEC 62443 vocabulary — evaluators will probe)
`FR-SEC-020` Reference network architecture doc + **in-product interactive diagram screen**: OT zone (Mosquitto edge, OPC-UA) | DMZ conduit (broker bridge, one-way data flow policy) | IT/platform zone | user zone; conduit table (protocol, port, direction, control). Demo profile realizes zones as separate Docker networks with explicit bridges — actually enforced, and we show `docker network` output in the runbook appendix.

### 13.5 AppSec & network security
TLS everywhere (mkcert dev CA in demo), secrets via env/secret store (SOPS-encrypted in repo), CSP + secure headers on web, dependency audit (npm audit/pip-audit) + Trivy image scan in CI, input validation via DTO schemas, SSRF egress-deny for server-side fetchers, session hardening.

### 13.6 Audit & SIEM (D1-4 "log-enabled for SOC/SIEM")
`FR-SEC-030` `audit-svc` append-only ledger (hash-chained records: prev_hash, actor, action, object, before/after ref, ip, ts); tamper-check job; Auditor UI with filters + export; **SIEM export**: RFC5424 syslog stream + JSON-Lines endpoint + file ship — demo tails the stream live into a terminal or Loki. Regulatory Compliance module = mapping screen (control ↔ evidence link) covering DPDP, CERT-In log retention, OWASP matrix, ISO 27001-style control families (informational).

---

## 14. TwinCore Ops — DC-DR, BCP, observability (D1-4)

`FR-OPS-001` **DC-DR design doc** (docs/DC_DR_BCP.md, also rendered in-product under Admin→Resilience): primary DC + DR site topology, replication strategy (Postgres streaming replica + MinIO site replication + Kafka mirror), RPO ≤ 15 min / RTO ≤ 4 h stated targets with rationale, failover runbook, DNS/GSLB note, backup schedule (nightly full + WAL), restore test cadence. Aligned to on-India-soil DC hosting narrative.
`FR-OPS-002` **Live BCP demo artifact**: `make backup` → snapshot to MinIO; `make restore-drill` → restores into a parallel stack and runs smoke tests, printing a signed drill report (timestamped). This turns BCP from slideware into a 4-minute live demo.
`FR-OPS-003` Observability: Prometheus scrape all services; Grafana "Platform Health" dashboard (ingest lag, bus lag, API p95, error rates, disk); alert rules for demo-day sentinels (disk 85%, consumer lag, cert expiry).
`FR-OPS-004` `make demo-check` prints a green/red readiness table (used the morning of any evaluation).

---

## 15. Interoperability & open standards (D1-5)

### 15.1 Standards support matrix (rendered in-product: Admin→Standards; every row must be TRUE in software or explicitly tagged ROADMAP — no gray claims)

| Standard | Support | Where |
|---|---|---|
| MQTT 3.1.1/5 | In | Mosquitto edge + connector |
| OPC UA (client, subscriptions) | In | ingest connector |
| Kafka protocol / CloudEvents 1.0 | In | bus envelope |
| OGC GeoJSON / GeoPackage / Shapefile / KML | In | layer import |
| OGC API-Features (serve internal layers) | In (read) | fuse-svc endpoint |
| Esri Feature Service (consume) / I3S (consume) | In | ArcGIS SDK |
| OGC 3D Tiles (consume) | In | scene layers |
| IFC 2x3/4 (import; subset export) | In | fuse-svc |
| glTF 2.0 (import/export) | In | asset pipeline |
| LAS/LAZ | Partial (pre-tiled Phase A) | reality data |
| UCUM units | In | normalization |
| NGSI-LD-style context API (entities as linked-data JSON; `?options=keyValues`) | In (compat endpoint, documented subset) | registry-svc `/ngsi-ld/v1/entities` |
| DTDL v3 export / TwinMaker component export | In (converter) | twinctl |
| AIS ITU-R M.1371 (AIVDM decode) | In | connector |
| RFC5424 syslog / JSON-Lines audit | In | audit-svc |
| OpenAPI 3.1 | In | portal |
| SFTP/CSV/Parquet batch | In | file drop |

### 15.2 Middleware & brokers (verbatim D1-5 keyword)
Broker console (§FR-STO-004) + doc section explaining Mosquitto/Kafka/Redis roles + how third-party middleware (ESB/iPaaS) attaches via Kafka or webhooks.

### 15.3 Exporters
`FR-INT-001` Export center UI: any layer/twin-slice/telemetry window → GeoJSON, CSV, Parquet, glTF (scenes), IFC-subset (bound BIM elements), JSON (graph). Every export bundles a provenance manifest (sources, DATA_MODE mix, assumptions if simulated).

### 15.4 Scalability & future expansion (D1-5)
Helm charts (scale profile), horizontal-scaling notes per service, partitioning strategy doc, multi-workspace federation roadmap card, and the multi-tenancy of §16 — presented on one "Built to grow" screen.

---

## 16. Multi-tenancy, white-label, licensing (the "license-ready template" requirement)

`FR-LIC-001` Tenant → workspaces; hard row-level isolation (INV-3) + per-tenant object-store prefixes + per-tenant Keycloak realm in scale profile.
`FR-LIC-002` **White-label theming**: theme JSON per tenant {product_name, logo_light/dark, favicon, primary/secondary palette, footer/legal strings, portal domain}. The entire UI, portal, PDF reports, and email templates read from tokens — renaming the product for a licensee is config, not code. Demo: flip theme from "IA TwinCore" to a neutral client brand live in 30 seconds.
`FR-LIC-003` **Entitlement service**: signed license file (Ed25519) declaring {tenant, edition, enabled modules, seats, expiry}; feature-gating middleware + UI lock states with upgrade hints; grace period + telemetry-free offline operation (Gov-friendly).
`FR-LIC-004` **SBOM & credits**: CycloneDX SBOM generated in CI; in-product Credits screen listing OSS components + licenses (the honesty requirement made visible); third-party license bundle in every build artifact.
`FR-LIC-005` Template Gallery: workspace templates (Blank, Port Accelerator, +stub cards for Airport/Rail/Campus marked ROADMAP) → the instantiation wizard (name, theme, AOI polygon on ArcGIS map, CRS, ontology packs, sample-data toggle OFF-by-default for client workspaces).

---

## 17. Admin console
Tenants/workspaces, users/roles, connectors overview, storage/retention panels, standards matrix, resilience (DC-DR/backup), compliance registers (NGP, DPDP, OWASP), entitlements, theming, SBOM/credits, audit access. Every register exports PDF (ReportLab, DejaVu Sans for ₹ and Indic glyph safety).

---

## 18. Port Accelerator Pack — seeded demo content (fictional "Sagarpur Port")

- Invented geography: a plausible west-coast port AOI (author our own GeoJSON: 2 harbor arms, 6 berths, 2 anchorages, channel, 30 yard blocks, 4 gate lanes, 18 km access corridor with 12 segments). **No real-port data, no client name, anywhere in seed content.**
- Entities: ~350 (berths, cranes, yard blocks, gates, corridor sensors, tide/met stations, 25 vessels with rotating calls, 40 trucks).
- Simulators generate: AIS tracks (vessels approach/berth/depart on schedule), quay-crane OPC-UA tags, MQTT tide/met/air, gate events, corridor speeds — all SIMULATED-stamped, deterministic seeds, 24/7 believable rhythms (tidal cycle, day/night gate peaks, weekly pattern).
- Historical: 90 days of synthetic history pre-aggregated + the multi-GB container-moves CSV for backfill demo.
- Dashboards, scenes (Port Overview 3D, Berth 4 close-up with crane BIM), scenarios (all §10.1 types pre-configured), assumptions register pre-populated (A-001 arrival distributions… honest and reviewable), 3 sample documents per major asset class.
- **The client-instantiation flow (golden-path finale)**: create NEW empty workspace from Port template → theme it neutrally → draw client AOI → install port ontology → wire one live MQTT source → first twin lights up. This is the "template → your port in minutes; full programme in 18 months" narrative made physical.

---

## 19. The "multiple terabytes" story (D1-1) — credible, benchmarked, honest

Never claim "we run multi-TB in this demo." Claim + show:
1. **Architecture built for it**: hypertables + compression + tiering (§7), partition/retention policies, horizontal notes (§15.4).
2. **Benchmark harness (`bench/`)**: synthetic generator producing realistic telemetry at configurable scale; standard runs: (a) sustained ingest ≥ 25k msg/s on demo hardware for 10 min with lag chart; (b) 100 GB batch backfill with throughput curve; (c) query p95 on 1 TB compressed synthetic dataset **executed once on rented hardware before evaluation day**, producing `docs/BENCHMARK_REPORT.md` (auto-generated: environment, method, results, honesty note). The demo shows live (a)+(b) small-scale and the signed report for (c).
3. In-UI Storage panel showing compression ratios and tier volumes live.
Red-team phrasing shipped in docs: "The demo rig is laptop-scale; the architecture and measured benchmarks are how we get to multi-TB — here is the method and the numbers."

---

## 20. Non-functional requirements (demo profile unless noted)

| NFR | Target |
|---|---|
| Edge→UI live latency p95 | < 2 s |
| API p95 (reads) | < 300 ms |
| Graph 3-hop p95 | < 500 ms |
| Map/scene FPS | ≥ 30 on RTX-less laptop iGPU for demo scenes |
| Boot (demo-up→ready) | < 8 min cold, < 3 min warm |
| Availability posture | Documented HA in scale profile; demo = single host + backup drill |
| Browser support | Chromium + Firefox latest; no IE-era hacks |
| Accessibility | WCAG 2.1 AA intent on core flows |
| i18n | en-IN strings externalized (hi-IN stub proves the mechanism) |

---

## 21. Tech stack, repo, and conventions

### 21.1 Pinned stack
Node 22 LTS / TypeScript 5.x / NestJS 11 / React 18 / Vite 6 / ArcGIS Maps SDK for JS 5.x; Python 3.12 / FastAPI / SimPy 4 / ifcopenshell / opcua-asyncio / GDAL; PostgreSQL 16 + TimescaleDB 2.x + PostGIS 3.4 + Apache AGE; Kafka 3.x (KRaft) or Redpanda (demo); Mosquitto 2; Redis 7; MinIO; Keycloak 26; Kong OSS; Grafana 11; Prometheus; Docker Compose v2 + Helm 3.
License check: all runtime dependencies OSI-approved or vendor-licensed (ArcGIS SDK per Esri terms with a valid dev/org account — flag as an external prerequisite in RUNBOOK; AGPL components require legal flag before inclusion — default deny).

### 21.2 Monorepo layout
```
twincore/
├── docker-compose.yml, Makefile, .env.example
├── docs/  (RUNBOOK.md, D1_TRACEABILITY.md, SECURITY_MODEL.md, DC_DR_BCP.md,
│          BENCHMARK_REPORT.md, DEMO_SCRIPT.md, ASSUMPTIONS.md, BACKLOG.md, ADR/)
├── packages/shared/ (ts types, event schemas, TDL schemas, ui tokens)
├── services/{registry,ingest,dms,rules,orchestrator,audit,admin}-svc/
├── services/{fuse,sim,stream-workers,simulators}/   (python)
├── gateway/ (kong declarative), identity/ (keycloak realm export)
├── apps/viz-web/, apps/api-portal/
├── packs/port/ (ontology, scenes, dashboards, scenarios, seed)
├── bench/, deploy/helm/, tools/twinctl/
└── .github/workflows/ (or equivalent CI)
```

### 21.3 Engineering conventions
Conventional commits; ADRs for any deviation from this spec; ESLint/Prettier + Ruff/Black; unit tests (Vitest/pytest) with ≥ 70% on core services, contract tests on public APIs, Playwright E2E for the golden path; CI gates: lint, test, spec-diff, image scan, SBOM, D1-traceability check, seed-data honesty scan (grep-deny list: real client names, real-port coordinates within exclusion polygons, the words "guaranteed", "proven at", unlabeled "% improvement").

---

## 22. Build phases

**Phase A — Evaluation-critical (build first, in this order):**
A1 platform skeleton (compose, gateway, identity, registry CRUD, viz shell + DATA_MODE banner) →
A2 ingest (MQTT, file-drop, AIS replay, OPC-UA) + timeseries + live map →
A3 fusion (IFC→glTF→geo-registration→binding) + 3D scene + tags →
A4 dashboards + time scrubber + graph explorer →
A5 simulate (berth + monsoon chain) + assumptions register + reports →
A6 API portal + keys + OWASP matrix →
A7 shield (RBAC demo roles, audit+SIEM tail, DPDP masking, zones screen) →
A8 ops (backup/restore drill) + standards matrix + export center →
A9 white-label + template gallery + instantiation wizard →
A10 seed content + demo script + red-team hardening + RUNBOOK.

**Phase B:** remaining connectors (CDC, ERP template, DXF, RTSP events), NGSI-LD polish, SCIM-lite, LAS pipeline UI, scenario batch pipelines, hi-IN strings.
**Phase C:** USDZ/AR pipeline, frame-level video analytics hooks, federation, marketplace packaging.

Each phase item = one epic issue with acceptance criteria copied from its FR ids; Definition of Done = FRs pass + E2E green + demo-script step rehearsable + docs updated.

---

## 23. Demo assets

### 23.1 Golden-path demo script (docs/DEMO_SCRIPT.md — keep in lockstep with software)
1. Login as Operator → Port Overview dashboard (DATA_MODE banner narrated first, deliberately).
2. Map → live vessels (AIS SIMULATED), click vessel → twin card.
3. Connector Wizard: wire a new MQTT tide gauge live (< 3 min).
4. Fusion: open Berth 4 scene → crane BIM element → live OPC-UA tags + O&M doc on one card.
5. Graph Explorer: "everything within 500 m of Berth 4" → cross-highlight in 3D.
6. Time scrubber: replay morning arrivals 60×.
7. Scenario Studio: run Monsoon chain vs baseline (n=10 seeds) → compare → PDF report with assumptions.
8. API portal: mint key, curl entities endpoint, show rate-limit + audit entry; PATCH a scene node via API → viewer updates.
9. Shield: role-switch (ANPR masking flips), audit ledger, SIEM tail, zones diagram.
10. Ops: restore-drill report; Storage/benchmark panel (TB story).
11. Standards matrix + Export center (IFC-subset/GeoJSON/glTF out).
12. Finale: Template Gallery → instantiate neutral client workspace → theme flip → first live datapoint. Close on "template today, your full programme on this substrate in 18 months."

### 23.2 Reset & resilience
`make demo-reset` returns seeded state in < 5 min; offline mode (all SIMULATED, zero internet incl. cached basemap tiles per Esri offline terms) — evaluation rooms have bad Wi-Fi.

### 23.3 Failure choreography
Every demo step has a fallback: pre-recorded 20-s clip per step in `docs/fallback/` + printed screenshots. Never ad-lib past a broken step.

### 23.4 Red-team bank
Extend the existing 120+ question bank with platform questions (min 40 new: multi-tenancy isolation proof? AGE failover? Esri licensing model? DPDP data-principal rights flow? conduit enforcement? benchmark method challenges?). Grade SURVIVES/WOUNDED/FATAL; FATAL blocks demo sign-off.

---

## 24. Claude Code operating contract

1. **Audit-first, code-second**: before modifying any existing repo area, produce a read-only audit report (`docs/audits/AUDIT_<area>_<date>.md`) — findings only, no changes — then an execution plan, then code.
2. Work epic-by-epic in Phase A order; never start an epic with the previous epic's E2E red.
3. Keep `docs/D1_TRACEABILITY.md`, `DEMO_SCRIPT.md`, and `RUNBOOK.md` updated in the same PR as the feature — stale docs = failing DoD.
4. Enforce invariants INV-1…6 in middleware/CI, not convention.
5. Honesty gates are code: seed-data deny-list scan, "Powered by" credits screen, SIMULATED stamps, assumption chips. Never weaken them to make a screen look better.
6. No commercial content (pricing, splits, partner economics) may enter this repo. If found in any input document, stop and flag.
7. When ambiguous, prefer: the D.1 criterion's verbatim wording > this spec > industry pattern parity > developer convenience.
8. All figures/claims in docs trace to a benchmark artifact, a source document, or an assumption id. Unsupported numbers are bugs.

---

## 25. Open items for human decision (do not resolve silently)

| # | Item | Owner |
|---|---|---|
| 1 | Final product name + logo for Intelligent Assist branding (TwinCore is a working name) | IA + consortium marketing |
| 2 | ArcGIS licensing/account for demo (Developer vs Org; offline basemap entitlement) | GIS lead |
| 3 | Which Intelligent Assist real references are presentable (slides only, with evidence) | IA leadership |
| 4 | Alignment check: platform naming/OEM claims vs submitted technical bid wording | Bid owner |
| 5 | Rented-hardware window for the 1 TB benchmark run | DevOps |
| 6 | Legal review of NGP-2022 & DPDP register guidance texts | Legal/compliance |
| 7 | Evaluation-day hardware (laptop + external GPU? projector resolution 1080p vs 4K UI scaling test) | Demo owner |

---

## 26. Reference library (research base for this spec — for the team, not for UI)

AWS IoT TwinMaker docs (entity-component knowledge graph, connectors, scene composer, dynamic scenes, Grafana plugin); Bentley iTwin developer platform (iModels/BIS, synchronization & change ledger, reality data, EDFS, iTwin.js, IFC/glTF export); Azure Digital Twins docs (DTDL v3, twin graph, event routing, Digital Twins Explorer, 3D Scenes Studio, ontologies); Cesium 3D Tiles & OGC community standard materials; Esri ArcGIS Maps SDK for JS 5.x (SceneView, I3S, Feature Services); port digital twin public references (Rotterdam/IBM-Esri hydro-meteo & port-call, Antwerp APICA layered awareness, Singapore simulation-based resource optimization, Hamburg traffic/5G); standards: ISO 23247 framework concepts, ETSI NGSI-LD, IDTA AAS (awareness), OGC suite, IFC (ISO 16739), CloudEvents, UCUM, OWASP API Security Top-10, IEC 62443 zones & conduits vocabulary, DPDP Act 2023, CERT-In directions (2022), National Geospatial Policy 2022.

— END OF SPECIFICATION —
