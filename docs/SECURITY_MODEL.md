# Security Model (§13, D1-4)

Rendered in-product: Shield → Roles & Access. This document is the engineering
source; the UI matrix is generated from `ROLES` in `packages/shared/src/types/platform.ts`.

## 1. Identity

- **Demo profile**: role-switchable demo identity (`x-demo-role` header, session-scoped,
  every switch audited). Purpose: the role-comparison demo (§FR-SEC-012) without an IdP
  dependency in offline evaluation rooms.
- **Compose/scale profile**: Keycloak 26 OIDC (`identity/twincore-realm.json`): console
  PKCE public client, machine client-credentials client, realm roles mirroring the
  matrix below. Scale: realm-per-tenant (§4.2); demo: single realm + tenant claim.
- **Machines**: API keys (prefix + secret, shown once, revocable, scope-limited,
  rate-limited, usage-metered) via the portal (FR-API-003).

## 2. RBAC matrix (summary)

| Role | Model/Types | Connectors/Layers | Dashboards/Scenes | Scenarios/Assumptions | DMS | Alerts/Issues | Audit | Admin |
|---|---|---|---|---|---|---|---|---|
| Platform Admin | RW | RW | RW | RW | RW | RW | RW | RW |
| Tenant Admin | R | R | R | R | R | R | R | RW (tenant scope) |
| Workspace Admin | RW | RW | RW | R | RW | RW | — | R |
| Engineer | RW | RW | RW | R | RW | R | — | — |
| Operator | R | — | R | — | R | RW | — | — |
| Analyst | R | — | R | RW | R | R | — | — |
| Auditor | R | R | R | R | R | R | RW | R |
| Viewer | R | — | R | — | — | — | — | — |
| API-Machine | scoped by key | — | — | — | — | — | — | — |

ABAC attributes (FR-SEC-001): zone tags (OT-zone data restrictable), data
classification, DATA_MODE (a role can be barred from LIVE OT data). DPDP masking:
roles without `personal_data_unmasked` see `MH••••1234` plates (FR-SEC-011).

## 3. Enforcement points

1. **Route guards**: `requirePermission(ctx, 'resource.verb')` on every non-public
   route; denials return 403 AND append an audit record (OWASP API-5).
2. **Object-level checks** (OWASP API-1): handlers resolve the object then verify
   scope; tenancy middleware scopes all queries (INV-3).
3. **DTO whitelists** (OWASP API-3): PATCH handlers copy named fields only.
4. **Gateway**: Kong rate limiting, request-size caps, key-auth (compose profile).
5. **SSRF egress-deny** (OWASP API-7): webhook URLs rejected for private ranges.

## 4. Audit & SIEM (FR-SEC-030)

Append-only ledger, hash-chained (`sha256(prev_hash + canonical(record))`), genesis-
anchored; tamper check re-walks the chain (`/api/v1/audit/verify`). Exports: JSON
Lines + RFC5424 syslog; live tail on Shield → SIEM. Retention ≥ 180 days (CERT-In).

## 5. Zones & conduits (IEC 62443 vocabulary, FR-SEC-020)

OT zone (Mosquitto edge, OPC-UA sim) → DMZ conduit (broker bridge, one-way) →
IT/platform zone → user zone. Demo compose realizes zones as separate Docker
networks with explicit bridges; the conduit table (protocol/port/direction/control)
is a live screen (Shield → Zones & Conduits).

## 6. AppSec posture (§13.5)

TLS everywhere in deployment (mkcert dev CA for demo), secrets via env (SOPS in
repo for deployment values), CSP + secure headers at gateway, dependency audit +
image scan in CI, input validation via schema'd DTOs, session hardening at Keycloak.
Demo-lite runs HTTP on localhost by design (offline evaluation rooms) — stated openly.
