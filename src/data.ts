import { rateToHex } from './color';
import type {
  AtlasData, GeometryReport, GeometryReportEntry, RoadFeature, RoadRecord, RoadsFile, RoadStat, StatsFile,
} from './types';

const BASE = import.meta.env.BASE_URL;

export class DataError extends Error {
  constructor(message: string, readonly file: string) {
    super(message);
  }
}

async function fetchJson<T>(file: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}data/${file}`, { signal, cache: 'no-cache' });
  } catch (e) {
    throw new DataError(`Không tải được ${file}: ${(e as Error).message}`, file);
  }
  if (!res.ok) throw new DataError(`Không tải được ${file} (HTTP ${res.status})`, file);
  try {
    return (await res.json()) as T;
  } catch {
    throw new DataError(`${file} không phải JSON hợp lệ`, file);
  }
}

/** Kiểm tra ràng buộc thống kê; ném lỗi nếu dữ liệu không dùng được, trả về cảnh báo nếu lệch nhỏ. */
export function validateStats(roads: RoadStat[]): string[] {
  const warnings: string[] = [];
  if (!Array.isArray(roads) || roads.length !== 10) throw new DataError('Cần đúng 10 dòng thống kê', 'traffic_statistics.json');
  const ids = new Set(roads.map((r) => r.id));
  if (ids.size !== roads.length) throw new DataError('ID thống kê bị trùng', 'traffic_statistics.json');
  const ranks = roads.map((r) => r.rank).sort((a, b) => a - b);
  if (ranks.some((r, i) => r !== i + 1)) throw new DataError('Rank phải là 1..10', 'traffic_statistics.json');
  for (const r of roads) {
    const ints = [r.congested_count, r.sample_count];
    if (ints.some((v) => !Number.isInteger(v) || v < 0)) throw new DataError(`${r.road_name}: số đếm không hợp lệ`, 'traffic_statistics.json');
    if (r.congested_count > r.sample_count) throw new DataError(`${r.road_name}: ùn tắc > tổng`, 'traffic_statistics.json');
    if (r.sample_count < 500) warnings.push(`${r.road_name}: ít hơn 500 bản ghi`);
    if (!Number.isFinite(r.reported_rate_pct)) throw new DataError(`${r.road_name}: tỷ lệ không hữu hạn`, 'traffic_statistics.json');
    const diff = Math.round((100 * r.congested_count) / r.sample_count * 100) / 100 - r.reported_rate_pct;
    if (Math.abs(diff) >= 0.005) warnings.push(`${r.road_name}: tỷ lệ tính lại lệch ${diff.toFixed(2)} điểm % so với nguồn`);
  }
  return warnings;
}

export function mergeData(stats: StatsFile, roads: RoadsFile | null, report: GeometryReport | null): AtlasData {
  const warnings = validateStats(stats.roads);
  const feats = new Map<string, RoadFeature>();
  for (const f of roads?.features ?? []) {
    const ok = f?.geometry?.type === 'MultiLineString'
      && f.geometry.coordinates.every((l) => l.length >= 2 && l.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));
    if (ok) feats.set(f.id, f);
    else warnings.push(`Bỏ qua hình học không hợp lệ: ${f?.id}`);
  }
  const reps = new Map<string, GeometryReportEntry>((report?.roads ?? []).map((r) => [r.road_id, r]));

  const records: RoadRecord[] = [...stats.roads]
    .sort((a, b) => a.rank - b.rank)
    .map((stat) => {
      const computed = (100 * stat.congested_count) / stat.sample_count;
      let rep = reps.get(stat.id);
      let feature = feats.get(stat.id) ?? null;
      if (!rep) {
        rep = {
          road_id: stat.id, road_name_b6: stat.road_name, verification_status: 'unavailable',
          verification_notes: report ? 'Không có mục trong báo cáo hình học.' : 'Không tải được báo cáo hình học.',
          osm_way_ids: [], matched_names: [], geometry_scope: null, bounds: null, focus_point: null,
        };
      }
      if (rep.verification_status === 'unavailable') feature = null;
      if (!feature && rep.verification_status !== 'unavailable') {
        rep = { ...rep, verification_status: 'unavailable', verification_notes: 'Thiếu hình học trong roads.geojson.' };
      }
      return {
        stat,
        computedRatePct: computed,
        rateDiscrepancy: Math.round(computed * 100) / 100 - stat.reported_rate_pct,
        report: rep,
        feature,
        color: rateToHex(stat.reported_rate_pct),
      };
    });
  return {
    meta: stats.meta,
    roads: records,
    byId: new Map(records.map((r) => [r.stat.id, r])),
    report: report ?? { generated_at: '', summary: { verified_reference: 0, ambiguous_reference: 0, unavailable: 10 }, status_definitions: {} as GeometryReport['status_definitions'], roads: [] },
    geoAttribution: roads?.metadata?.attribution ?? '',
    warnings,
  };
}

/**
 * Tải dữ liệu. Thống kê là bắt buộc (không có thì không hiển thị gì).
 * Hình học là tuỳ chọn: lỗi hình học → thống kê vẫn dùng được, tuyến bị đánh dấu "unavailable".
 */
export async function loadAtlasData(signal?: AbortSignal): Promise<AtlasData> {
  const stats = await fetchJson<StatsFile>('traffic_statistics.json', signal);
  const [roads, report] = await Promise.allSettled([
    fetchJson<RoadsFile>('roads.geojson', signal),
    fetchJson<GeometryReport>('road_geometry_report.json', signal),
  ]);
  const data = mergeData(
    stats,
    roads.status === 'fulfilled' ? roads.value : null,
    report.status === 'fulfilled' ? report.value : null,
  );
  if (roads.status === 'rejected') data.warnings.unshift(`Hình học tuyến đường: ${(roads.reason as Error).message}`);
  if (report.status === 'rejected') data.warnings.unshift(`Báo cáo hình học: ${(report.reason as Error).message}`);
  return data;
}
