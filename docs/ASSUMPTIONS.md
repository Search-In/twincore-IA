# Assumptions Register (FR-SIM-040) — canonical source

The workspace-level register is live at **Simulate → Assumptions Register** (CRUD,
status workflow, links to scenarios/KPIs, CSV export). This file records the seeded
baseline and the register's governance rules.

Governance: every simulated KPI displays its assumption chips; scenario reports
embed the register extract automatically; no simulated figure ships without an
A-id (INV-2 derivation.assumption_ids). Status flow: draft → reviewed → approved → retired.

| ID | Statement (abbreviated — full text in-product) | Status | Owner |
|---|---|---|---|
| A-001 | Vessel arrivals follow the seeded schedule; Poisson substitution fitted to the same schedule | approved | arjun.analyst |
| A-002 | Container berth service 16–34 h; bulk/liquid 30–54 h | approved | arjun.analyst |
| A-003 | QC gross productivity 22–30 mv/h; ≤ 35% weather derating | approved | arjun.analyst |
| A-004 | Pilotage suspended at wind > 17 m/s or visibility < 1 km | approved | arjun.analyst |
| A-005 | Gate lane capacity 52 txn/h/lane | approved | arjun.analyst |
| A-006 | Truck double-peak day curve (10:30, 20:00 IST), Sunday ×0.45 | approved | arjun.analyst |
| A-007 | Corridor free-flow 62 km/h (S1–S4), 74 km/h (S5–S12) | approved | arjun.analyst |
| A-008 | Yard block 1,200–1,600 TEU; 96 reefer plugs row E | approved | arjun.analyst |
| A-009 | Crane degradation Weibull β=2.1 between maintenance windows | reviewed | arjun.analyst |
| A-010 | Monsoon squalls: visibility ≤ 1 km for 45–120 min, surge +0.35 m | reviewed | arjun.analyst |

All values are fictional calibrations for the Sagarpur demo workspace, stated so an
evaluator can challenge them — that is the point of the register.
