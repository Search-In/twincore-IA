/** UI-side view types for platform payloads. */

export type DataMode = 'LIVE' | 'CACHED' | 'SIMULATED';

export interface ClockState {
  mode: 'LIVE' | 'REPLAY' | 'SIM';
  platform_time: string;
  from_ms?: number;
  to_ms?: number;
  speed?: number;
  paused?: boolean;
  run_id?: string;
}

export interface AisVessel {
  vessel_id: string;
  name?: string;
  phase: 'at_sea' | 'anchored' | 'inbound' | 'alongside' | 'departing';
  pos: [number, number];
  sog_kn: number;
  cog_deg: number;
  heading_deg: number;
  berth_id?: string;
}

export interface LivePoint {
  entity_id: string;
  channel: string;
  ts: string;
  value: number | string | boolean;
  unit?: string;
  data_mode: DataMode;
  quality?: string;
}
