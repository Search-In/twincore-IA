# Golden-Path Demo Script (§23.1) — keep in lockstep with software

Duration ~25 min. Presenter + navigator. Every step lists: URL, actions, narration
anchor, D1 tag, and fallback (§23.3: 20-s clip + printed screenshot per step in
`docs/fallback/` — never ad-lib past a broken step).

**Pre-flight (morning of):** `make demo-check` all green; Wi-Fi off after boot;
projector at 1080p; role = Operator; theme = dark.

---

### 1. Port Overview — narrate the DATA_MODE banner FIRST (D1-1)
URL `/` as **Operator**.
- Point to the persistent banner: "Every screen declares its data provenance —
  LIVE, CACHED or SIMULATED, per layer. This demo runs the fictional Sagarpur Port
  entirely on labelled simulated data; nothing pretends to be a real port."
- KPI tiles, tide/wind chart ticking, port-calls table.
- Fallback: fallback/01-overview.mp4

### 2. Map — live vessels, twin card (D1-1, D1-2)
URL `/map`.
- Live AIS triangles moving; toggle layers (berths, corridor LOS colors).
- Click an inbound vessel → twin card side panel: live SOG/COG with SIMULATED chips,
  relationships, linked docs. "One universal twin card everywhere — map, 3D, graph, search."
- Fallback: fallback/02-map.mp4

### 3. Connector Wizard — wire a live MQTT tide gauge in < 3 min (D1-1)
URL `/connectors/wizard`.
- Pick MQTT → config form (generated from the connector's JSON Schema) → Test →
  Discover schema → map `level_m` → Tide Station T1 `water_level` → activate.
- Open T1's twin card: the channel now shows a **LIVE** chip; banner breakdown gains a live stream.
- "Schema registry versioning and a dead-letter queue sit behind every connector."
- Fallback: fallback/03-wizard.mp4

### 4. Fusion Inspector — the D1-1 money-shot
URL `/fuse/inspector`.
- Crane BIM element (IFC GUID, revision ledger) on the left; the same twin's live
  OPC-UA tags + O&M manual on the right. "BIM element, GIS position, live PLC tags
  and controlled documents meet on one twin."
- Show `/fuse/models` revision diff (added/removed/modified) — the change-ledger pattern.
- Fallback: fallback/04-fusion.mp4

### 5. Graph Explorer — spatial + graph in one query (D1-1, D1-5)
URL `/graph`.
- Run saved query "everything within 500 m of Berth 4" → force-directed result;
  click through to a crane; note cross-highlighting into map/3D via the twin card.
- Run the cypher-subset example. "openCypher-style queries over the twin graph."
- Fallback: fallback/05-graph.mp4

### 6. Time scrubber — replay 06:00–10:00 at ×60 (D1-2)
Any screen, bottom bar → Replay → "Yesterday 06:00–10:00 ×60".
- Map vessels re-run the morning arrivals; charts and dashboards follow the same
  cursor. "One platform clock — live, replay and simulation are globally coherent."
- Back to live.
- Fallback: fallback/06-replay.mp4

### 7. Scenario Studio — Monsoon disruption chain vs baseline (D1-2)
URL `/simulate`.
- Open "Monsoon squall — 4 h suspension" (assumption chips A-004/A-006/A-010 visible).
- Run n=10 → live progress → Runs: compare vs metered-recovery variant → KPI deltas
  with confidence intervals → export Scenario Report PDF: assumptions extract + the
  "simulated results under stated assumptions" footer on every page.
- "Weather → pilotage → berth queue → yard → gate → corridor: one cross-domain model,
  because it is one platform."
- Fallback: fallback/07-simulate.mp4

### 8. API portal — key → call → rate-limit → audit; PATCH a scene via curl (D1-3)
URL `/portal`.
- Mint a key (secret shown once) → try-it console: GET /entities with the key →
  point at rate-limit headers → show the call in the audit ledger.
- Terminal: `curl -X PATCH .../api/v1/scenes/scene-berth4/nodes/n-qc-05 …` → the 3D
  viewer updates within 30 s (TwinMaker dynamic-scene parity).
- Fallback: fallback/08-portal.mp4

### 9. Shield — roles, DPDP masking, audit chain, SIEM tail, zones (D1-4)
URLs `/shield/dpdp`, `/shield/audit`, `/shield/siem`, `/shield/zones`.
- Role-switch Operator → Auditor: ANPR plate un-masks (DPDP field-level control);
  switch back — masked again. Run the retention purge → certificate of deletion.
- Audit ledger: verify hash chain live. SIEM: RFC5424 stream tailing this session's
  own actions. Zones: OT | DMZ | IT | user diagram + conduit table.
- Fallback: fallback/09-shield.mp4

### 10. Ops — backup/restore drill + the TB story (D1-4, D1-1)
URLs `/ops/backup`, `/ops/storage`, `/ops/bench`.
- Run backup (sha256 manifest) → run restore drill → signed drill report. "BCP is a
  four-minute live demo, not a slide."
- Storage tiers + benchmark method: "The demo rig is laptop-scale; the architecture
  and measured benchmarks are how we get to multi-TB — here is the method and numbers."
- Fallback: fallback/10-ops.mp4

### 11. Standards & exports (D1-5)
URLs `/admin/standards`, `/admin/export`.
- Standards matrix: 17 rows, each In/Partial/ROADMAP — "no gray claims."
- Export a twin slice: GeoJSON + IFC-subset + glTF, each with its provenance manifest.
  NGSI-LD curl one-liner. Broker console for the middleware story.
- Fallback: fallback/11-standards.mp4

### 12. Finale — Template Gallery → client workspace in minutes
URL `/admin/templates`.
- New Port Workspace: name it neutrally → pick the neutral client theme → AOI +
  EPSG:32643 → install port ontology → sample data OFF → create → ready.
- Theme flip live (30 s): product renames, accent changes — "white-label is config,
  not code."
- Close: **"Template today; your full programme delivered on this same substrate
  over 18 months."**
- Fallback: fallback/12-finale.mp4

---

D1 coverage check: D1-1 (1,2,3,4,5) · D1-2 (6,7, scenes in 8) · D1-3 (8) · D1-4 (9,10) · D1-5 (5,11,12).
