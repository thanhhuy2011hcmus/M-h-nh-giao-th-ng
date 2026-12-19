import { describe, expect, it } from 'vitest';
import { mergeExplorer } from '../../src/explorer/explorerData';
import { fmtKmh } from '../../src/format';

// Fixture tổng hợp CHỈ dùng trong test — không xuất hiện trên website.
const TOP10 = ['Trương Định', 'Nguyễn Đình Chiểu', 'Quốc Lộ 1'];
const line = [[106.70, 10.78], [106.701, 10.781]] as [number, number][];
const stats = {
  roads: [
    { road_id: 'duong-a', road_name: 'Đường A', mean_velocity_kmh: 23.456 },
    { road_id: 'duong-b', road_name: 'Đường B', mean_velocity_kmh: null }, // không có velocity hợp lệ
    { road_id: 'ndc', road_name: 'Nguyễn Ðình Chiểu', mean_velocity_kmh: 10 }, // trùng top 10 (chữ Ð Eth)
    { road_id: 'ql1', road_name: 'Quốc lộ 1', mean_velocity_kmh: 30 }, // trùng top 10 (khác hoa/thường)
    { road_id: 'ql1a', road_name: 'Quốc lộ 1A', mean_velocity_kmh: 31 }, // KHÔNG trùng
    { road_id: 'no-geom', road_name: 'Đường C', mean_velocity_kmh: 40 },
  ],
};
const feat = (id: string, name: string, coords: unknown = [line]) =>
  ({ id: 0, properties: { road_id: id, name }, geometry: { type: 'MultiLineString', coordinates: coords } });
const roads = {
  type: 'FeatureCollection' as const,
  features: [
    feat('duong-a', 'Đường A'), feat('duong-b', 'Đường B'), feat('ndc', 'Nguyễn Ðình Chiểu'),
    feat('ql1', 'Quốc lộ 1'), feat('ql1a', 'Quốc lộ 1A'), feat('bad', 'Đường X', [[[NaN, 1], [2, 3]]]),
  ] as never,
};

describe('explorer data merge', () => {
  const d = mergeExplorer(stats as never, roads, TOP10);
  it('keeps only roads with a real mean AND valid geometry', () => {
    expect(d.roads.map((r) => r.roadId).sort()).toEqual(['duong-a', 'ql1a']);
  });
  it('never shows 0 or a made-up value for roads without valid velocity', () => {
    expect(d.byId.has('duong-b')).toBe(false);
    expect(d.byId.has('no-geom')).toBe(false);
  });
  it('top 10 has priority: same-name roads (incl. Ð/Đ, case) are excluded', () => {
    expect(d.byId.has('ndc')).toBe(false);
    expect(d.byId.has('ql1')).toBe(false);
    expect(d.byId.has('ql1a')).toBe(true);
  });
  it('keeps full float precision; rounds only for display', () => {
    expect(d.byId.get('duong-a')!.meanVelocityKmh).toBe(23.456);
    expect(fmtKmh(23.456)).toBe('23,5 km/h');
  });
  it('assigns stable unique numeric feature ids', () => {
    const ids = d.collection.features.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
