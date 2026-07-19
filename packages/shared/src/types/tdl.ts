/**
 * TDL — Twin Definition Language (§5.2, FR-REG-001).
 * JSON-Schema-2020-12-validated twin type documents; deliberately convertible to
 * DTDL v3 and TwinMaker component-type JSON (x-dtdl / x-tm annotation blocks).
 */

export type TdlPropertyType = 'number' | 'string' | 'boolean' | 'enum' | 'geojson' | 'datetime';

export interface TdlProperty {
  name: string;
  type: TdlPropertyType;
  unit?: string; // UCUM
  enum?: string[];
  description?: string;
  required?: boolean;
}

export interface TdlTelemetryChannel {
  name: string;
  unit: string; // UCUM
  expected_cadence_s: number;
  valid_range?: [number, number];
  description?: string;
}

export interface TdlRelationshipDecl {
  name: string;
  target_type: string;
  cardinality: '1:1' | '1:n' | 'n:m';
  properties?: TdlProperty[];
  description?: string;
}

export interface TwinTypeDef {
  $schema: 'https://twincore.dev/schemas/tdl/v1';
  type_id: string; // e.g. port.QuayCrane
  semantic_uri: string; // e.g. https://twincore.dev/ontology/port#QuayCrane
  display_name: string;
  description: string;
  extends?: string;
  icon?: string;
  properties: TdlProperty[];
  telemetry: TdlTelemetryChannel[];
  commands?: { name: string; description: string }[];
  relationships: TdlRelationshipDecl[];
  'x-dtdl'?: Record<string, unknown>;
  'x-tm'?: Record<string, unknown>;
}

export interface OntologyPack {
  pack_id: string; // core | port
  version: string; // semver
  display_name: string;
  description: string;
  types: TwinTypeDef[];
  relationship_types: string[];
  migration_notes?: string[];
}
