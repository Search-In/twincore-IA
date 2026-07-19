# ADR-0003: Offline map engine now; ArcGIS Maps SDK adapter at deployment

Status: accepted · Date: 2026-07-19

## Context
Esri/ArcGIS is the mandated GIS OEM (§0.2.6, §8) and must be the visible spatial
spine in client-facing builds. However: (1) ArcGIS SDK licensing/accounts are an
unresolved human decision (§25 open item 2); (2) the demo must run fully offline
(§23.2) including basemaps; (3) no API key can ship in this repo.

## Decision
The map surface is built behind a MapEngine interface. Demo-lite ships a custom
offline Canvas engine rendering the fictional AOI (self-authored GeoJSON — no
basemap entitlement needed). The ArcGIS Maps SDK for JS adapter (MapView/SceneView,
Feature Service + I3S consumption per §8) is the deployment-profile implementation,
activated by ARCGIS_API_KEY config once open item 2 is resolved. The 3D scene
composer uses three.js — the same pattern as TwinMaker's own scene composer — and
is scoped to local/asset scenes, not a competing globe renderer.

## Consequences
+ Demo runs anywhere, offline, with zero third-party entitlements.
+ Esri mandate honored where it binds: architecture, standards matrix (Feature
  Service/I3S consume), and all client-facing deployment builds.
- Two map code paths to maintain until deployment; MapEngine interface contains it.
