/**
 * Dữ liệu lớp Road Explorer (tuyến có bản ghi vận tốc, ngoài top 10). Tải bất đồng bộ, độc lập với top 10:
 * thiếu/lỗi file chỉ ghi console, không chặn hay làm hỏng dashboard cũ.
 */
import type { Feature, FeatureCollection } from 'geojson';
import type { LngLat } from '../types';

export interface ExplorerRoad {
  roadId: string;
  name: string;
  meanVelocityKmh: number;
  coordinates: LngLat[][];
  featureId: number;
}

export interface ExplorerData {
  roads: ExplorerRoad[];
  byId: Map<string, ExplorerRoad>;
  byFeatureId: Map<number, ExplorerRoad>;
  collection: FeatureCollection;
}

interface StatsFile { roads: Array<{ road_id: string; road_name: string; mean_velocity_kmh: number | null }> }
interface RoadsFile {
  type: 'FeatureCollection';
  features: Array<{ id: number; properties: { road_id: string; name: string }; geometry: { type: string; coordinates: LngLat[][] } }>;
}

/** Hợp nhất + kiểm tra. Chỉ giữ tuyến có mean hữu hạn VÀ hình học hợp lệ; loại tên trùng top 10 (top 10 ưu tiên). */
export function mergeExplorer(stats: StatsFile, roads: RoadsFile, top10Names: string[]): ExplorerData {
  const norm = (s: string) => s.normalize('NFC').replace(/Ð/g, 'Đ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/^đường\s+/, '');
  const top = new Set(top10Names.map(norm));
  const mean = new Map<string, number>();
  for (const r of stats.roads ?? []) {
    if (typeof r.mean_velocity_kmh === 'number' && Number.isFinite(r.mean_velocity_kmh) && r.mean_velocity_kmh >= 0) mean.set(r.road_id, r.mean_velocity_kmh);
  }
  const out: ExplorerRoad[] = [];
  const features: Feature[] = [];
  for (const f of roads.features ?? []) {
    const rid = f?.properties?.road_id;
    const m = rid ? mean.get(rid) : undefined;
    if (m === undefined || !f.properties.name || top.has(norm(f.properties.name))) continue;
    if (f.geometry?.type !== 'MultiLineString') continue;
    const coords = f.geometry.coordinates.filter((l) => Array.isArray(l) && l.length >= 2
      && l.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90));
    if (!coords.length) continue;
    const featureId = out.length + 1;
    out.push({ roadId: rid, name: f.properties.name, meanVelocityKmh: m, coordinates: coords, featureId });
    features.push({ type: 'Feature', id: featureId, properties: { road_id: rid }, geometry: { type: 'MultiLineString', coordinates: coords } });
  }
  return {
    roads: out,
    byId: new Map(out.map((r) => [r.roadId, r])),
    byFeatureId: new Map(out.map((r) => [r.featureId, r])),
    collection: { type: 'FeatureCollection', features },
  };
}

export async function loadExplorer(top10Names: string[]): Promise<ExplorerData | null> {
  const base = import.meta.env.BASE_URL;
  try {
    const [s, r] = await Promise.all([
      fetch(`${base}data/explorer_statistics.json`, { cache: 'no-cache' }),
      fetch(`${base}data/explorer_roads.geojson`, { cache: 'no-cache' }),
    ]);
    if (!s.ok || !r.ok) {
      console.info('[explorer] chưa có dữ liệu lớp khám phá (HTTP', s.status, r.status, ') — bỏ qua.');
      return null;
    }
    let sj: unknown, rj: unknown;
    try {
      [sj, rj] = [await s.json(), await r.json()];
    } catch {
      // Máy chủ tĩnh có thể trả index.html cho file không tồn tại — coi như chưa có dữ liệu.
      console.info('[explorer] chưa có dữ liệu lớp khám phá — bỏ qua.');
      return null;
    }
    const data = mergeExplorer(sj as Parameters<typeof mergeExplorer>[0], rj as Parameters<typeof mergeExplorer>[1], top10Names);
    console.info(`[explorer] ${data.roads.length} tuyến có dữ liệu được bật tương tác.`);
    return data.roads.length ? data : null;
  } catch (e) {
    console.warn('[explorer] không tải được dữ liệu lớp khám phá:', (e as Error).message);
    return null;
  }
}
