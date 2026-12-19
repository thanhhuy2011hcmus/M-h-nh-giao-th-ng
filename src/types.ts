export type VerificationStatus = 'verified_reference' | 'ambiguous_reference' | 'unavailable';

/** Một dòng thống kê B6 (chép nguyên từ đồ án). */
export interface RoadStat {
  id: string;
  rank: number;
  road_name: string;
  congested_count: number;
  sample_count: number;
  reported_rate_pct: number;
}

export interface StatsMeta {
  title: string;
  source: string;
  period: string;
  clean_record_total_dataset: number;
  clean_record_total_note: string;
  congestion_definition: string;
  rate_definition: string;
  aggregation: string;
  filter: string;
  limitations: string[];
}

export interface StatsFile {
  meta: StatsMeta;
  roads: RoadStat[];
}

export type LngLat = [number, number];
export type Bounds = [number, number, number, number];

export interface RoadFeature {
  type: 'Feature';
  id: string;
  properties: {
    road_id: string;
    verification_status: VerificationStatus;
    focus_point: LngLat;
    bounds: Bounds;
  };
  geometry: { type: 'MultiLineString'; coordinates: LngLat[][] };
}

export interface RoadsFile {
  type: 'FeatureCollection';
  metadata: { attribution: string; generated_at: string; note: string };
  features: RoadFeature[];
}

export interface GeometryReportEntry {
  road_id: string;
  road_name_b6: string;
  source?: string;
  source_url?: string;
  retrieved_at?: string;
  verification_status: VerificationStatus;
  verification_notes: string;
  osm_way_ids: number[];
  matched_names: string[];
  geometry_scope: string | null;
  bounds: Bounds | null;
  focus_point: LngLat | null;
  reference_length_m?: number;
  component_count?: number;
}

export interface GeometryReport {
  generated_at: string;
  summary: Record<VerificationStatus, number>;
  status_definitions: Record<VerificationStatus, string>;
  roads: GeometryReportEntry[];
}

/** Bản ghi hợp nhất dùng trong UI: thống kê B6 + hình học tham chiếu (nếu có). */
export interface RoadRecord {
  stat: RoadStat;
  computedRatePct: number;
  rateDiscrepancy: number;
  report: GeometryReportEntry;
  feature: RoadFeature | null;
  color: string;
}

export interface AtlasData {
  meta: StatsMeta;
  roads: RoadRecord[];
  byId: Map<string, RoadRecord>;
  report: GeometryReport;
  geoAttribution: string;
  warnings: string[];
}
