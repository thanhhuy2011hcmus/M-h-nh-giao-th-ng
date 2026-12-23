/**
 * Dữ liệu "Xem điểm nghẽn thường xuyên" (public/data/hotspots.json, sinh bởi scripts/build_hotspots.py).
 * Tải bất đồng bộ, độc lập: thiếu hoặc lỗi file chỉ ghi console, nút không xuất hiện, dashboard cũ không đổi.
 */
import type { LngLat } from '../types';

export type HotspotMode = 'frequent' | 'single_event' | 'none';

export interface Hotspot {
  rank: number;
  name: string;
  nameRule: string;
  days: number;
  congested: number;
  records: number;
  first: string;
  last: string;
  center: LngLat;
  lines: LngLat[][];
  approxPosition: boolean;
}

export interface HotspotRoad {
  roadId: string;
  roadName: string;
  mode: HotspotMode;
  locationCount: number;
  frequentCount: number;
  hotspots: Hotspot[];
}

export interface HotspotData {
  minDays: number;
  stretchM: number;
  byId: Map<string, HotspotRoad>;
}

interface RawFile {
  meta?: { params?: { frequent_min_days?: number; stretch_radius_m?: number } };
  roads?: Array<{
    road_id: string; road_name: string; mode: string; location_count: number; frequent_count: number;
    hotspots: Array<{
      rank: number; name: string; name_rule: string; days: number; congested: number; records: number;
      first: string; last: string; center: number[]; lines: number[][][]; approx_position?: boolean;
    }>;
  }>;
}

const okPt = (p: unknown): p is LngLat => Array.isArray(p) && p.length >= 2
  && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0] as number) <= 180 && Math.abs(p[1] as number) <= 90;
const okInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/** Kiểm tra + chuẩn hoá. Bỏ điểm nghẽn hỏng (không có hình học hợp lệ, số đếm sai); chỉ giữ road_id thuộc top 10. */
export function mergeHotspots(raw: RawFile, top10Ids: string[]): HotspotData {
  const top = new Set(top10Ids);
  const byId = new Map<string, HotspotRoad>();
  for (const r of raw.roads ?? []) {
    if (!r || !top.has(r.road_id) || byId.has(r.road_id)) continue;
    const mode: HotspotMode = r.mode === 'frequent' || r.mode === 'single_event' ? r.mode : 'none';
    const hotspots: Hotspot[] = [];
    for (const h of r.hotspots ?? []) {
      const lines = (h?.lines ?? []).filter((l) => Array.isArray(l) && l.length >= 2 && l.every(okPt)) as LngLat[][];
      if (!lines.length || !okPt(h.center) || !h.name) continue;
      if (![h.days, h.congested, h.records].every(okInt) || h.congested > h.records) continue;
      hotspots.push({
        rank: hotspots.length + 1, name: String(h.name), nameRule: String(h.name_rule ?? ''),
        days: h.days, congested: h.congested, records: h.records, first: String(h.first ?? ''), last: String(h.last ?? ''),
        center: [h.center[0], h.center[1]], lines, approxPosition: Boolean(h.approx_position),
      });
    }
    byId.set(r.road_id, {
      roadId: r.road_id, roadName: String(r.road_name ?? ''), mode: hotspots.length ? mode : 'none',
      locationCount: okInt(r.location_count) ? r.location_count : 0,
      frequentCount: okInt(r.frequent_count) ? r.frequent_count : 0,
      hotspots,
    });
  }
  return {
    minDays: raw.meta?.params?.frequent_min_days ?? 3,
    stretchM: raw.meta?.params?.stretch_radius_m ?? 150,
    byId,
  };
}

export async function loadHotspots(top10Ids: string[]): Promise<HotspotData | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/hotspots.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return mergeHotspots((await res.json()) as RawFile, top10Ids);
  } catch (e) {
    console.warn('[hotspots] không tải được hotspots.json — ẩn tính năng điểm nghẽn:', (e as Error).message);
    return null;
  }
}

/** "27/11/2020, 18:12–20:57" từ hai mốc ISO có múi giờ (+07:00). */
export function fmtWhen(first: string, last: string): string {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(first);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(last);
  if (!m1) return '';
  const d1 = `${m1[3]}/${m1[2]}/${m1[1]}`;
  if (!m2) return `${d1}, ${m1[4]}:${m1[5]}`;
  const d2 = `${m2[3]}/${m2[2]}/${m2[1]}`;
  return d1 === d2 ? `${d1}, ${m1[4]}:${m1[5]}–${m2[4]}:${m2[5]}` : `${d1} ${m1[4]}:${m1[5]} – ${d2} ${m2[4]}:${m2[5]}`;
}

/** Màu nhạt hơn (pha với xám nhạt của giao diện) cho chế độ "kẹt lớn 1 lần". */
export function mutedColor(hex: string, k = 0.55): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#9aa7ad';
  const a = parseInt(m[1], 16), g = 0x899ba3;
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((g >> s) & 255) * k);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}
