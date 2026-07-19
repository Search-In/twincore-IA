# Interoperability Notes (§15, FR-REG-002)

## TDL → DTDL v3 mapping (best-effort, documented lossy fields)

| TDL | DTDL v3 | Loss notes |
|---|---|---|
| `type_id` | `@id` (`dtmi:twincore:<pack>:<Type>;1`) | none |
| `extends` | `extends` | single inheritance only (both sides) |
| properties typed number/string/bool/datetime | `Property` with schema double/string/boolean/dateTime | `enum` flattens to string + description; `geojson` → string (DTDL has no geometry schema) |
| telemetry channels | `Telemetry` (double) + `unit` | UCUM strings carried verbatim; DTDL semantic-unit vocabulary mapped where 1:1, else annotation |
| `valid_range`, `expected_cadence_s` | annotations (`x-*`) | not first-class in DTDL |
| relationships | `Relationship` with `target` | relationship *properties* → annotation block (DTDL v3 limitation) |

## TDL → TwinMaker component type

`propertyDefinitions` with `isTimeSeries: true` for telemetry; `componentTypeId`
from the `x-tm` annotation. Composition (multiple types per entity) maps to
TwinMaker's multi-component entities naturally.

## NGSI-LD compat endpoint (documented subset)

`GET /ngsi-ld/v1/entities?type=<Type>&options=keyValues&limit=n` — JSON-LD-shaped
entities with `urn:ngsi-ld:` ids, Property/GeoProperty wrappers (or keyValues
flattening). Subset: read-only, no temporal API, core context only. Full NGSI-LD
conformance is a Phase B item (BACKLOG).

## Exports (FR-INT-001)

GeoJSON (entities/layers) · CSV (entities, telemetry windows) · JSON (graph slice)
· glTF 2.0 (scene structure) · IFC-subset (ISO-10303-21 SPF, bound elements).
Every export bundles a provenance manifest: sources, DATA_MODE mix, assumption ids
when simulated, generator stamp.
