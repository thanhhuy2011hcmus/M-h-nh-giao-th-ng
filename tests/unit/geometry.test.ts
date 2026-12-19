import { describe, expect, it } from 'vitest';
import {
  analyzeShape, buildRibbon, chooseBearing, dedupe, fromLocal, makeFrame, mercatorUnitsPerMeter,
  normAngle, sampleAlong, toLocal, type Vec2,
} from '../../src/map/roadGeometry';

describe('local frame', () => {
  const f = makeFrame([106.68, 10.78]);
  it('round-trips lng/lat', () => {
    const p: [number, number] = [106.7, 10.8];
    const back = fromLocal(f, toLocal(f, p));
    expect(back[0]).toBeCloseTo(p[0], 9);
    expect(back[1]).toBeCloseTo(p[1], 9);
  });
  it('x is east, y is north, in MapLibre spherical-mercator metres (within 1% of WGS84 metres)', () => {
    const east = toLocal(f, [106.69, 10.78]);
    const north = toLocal(f, [106.68, 10.79]);
    expect(east[0]).toBeGreaterThan(0);
    expect(Math.abs(east[1])).toBeLessThan(1e-6);
    expect(north[1]).toBeGreaterThan(0);
    // Cầu R=6378137: 0.01° ≈ 1113.2 m × cos(lat) theo Đông, ≈ 1113.2 m theo Bắc gần gốc.
    expect(east[0]).toBeCloseTo(1113.19 * Math.cos((10.78 * Math.PI) / 180), 0);
    expect(north[1]).toBeCloseTo(1113.2, 0);
    // So với geodesic WGS84 (0.01° kinh ≈ 1093.6 m, 0.01° vĩ ≈ 1105.9 m) sai lệch < 1%.
    expect(Math.abs(east[0] / 1093.6 - 1)).toBeLessThan(0.01);
    expect(Math.abs(north[1] / 1105.9 - 1)).toBeLessThan(0.01);
  });
  it('matches MapLibre meterInMercatorCoordinateUnits formula', () => {
    expect(mercatorUnitsPerMeter(0)).toBeCloseTo(1 / 40075016.68557849, 15);
  });
});

describe('buildRibbon', () => {
  it('creates 6 vertices per point and no NaN', () => {
    const rb = buildRibbon([[[0, 0], [100, 0], [100, 100]]]);
    expect(rb.vertexCount).toBe(18);
    expect([...rb.offset].every(Number.isFinite)).toBe(true);
    expect(rb.index.length).toBe(2 * 18 + 12);
  });
  it('drops zero-length segments', () => {
    expect(dedupe([[0, 0], [0, 0], [1, 0]])).toHaveLength(2);
    const rb = buildRibbon([[[0, 0], [0, 0], [10, 0]]]);
    expect(rb.vertexCount).toBe(12);
  });
  it('handles a U-turn without NaN and limits miter', () => {
    const rb = buildRibbon([[[0, 0], [100, 0], [0, 0.0001]]]);
    expect([...rb.offset].every(Number.isFinite)).toBe(true);
    for (let i = 0; i < rb.offset.length; i += 2) expect(Math.hypot(rb.offset[i], rb.offset[i + 1])).toBeLessThanOrEqual(2.5 + 1e-9);
  });
  it('right-angle corner uses miter length √2', () => {
    const rb = buildRibbon([[[0, 0], [100, 0], [100, 100]]]);
    const k = 6; // đỉnh đầu tiên của điểm giữa
    expect(Math.hypot(rb.offset[k * 2], rb.offset[k * 2 + 1])).toBeCloseTo(Math.SQRT2, 6);
  });
  it('skips degenerate polylines and keeps components separate (no fake joins)', () => {
    const rb = buildRibbon([[[0, 0]], [[0, 0], [10, 0]], [[50, 0], [60, 0]]]);
    expect(rb.vertexCount).toBe(24);
    expect(new Set(rb.comp)).toEqual(new Set([0, 1]));
    // không có tam giác nào nối đỉnh của hai thành phần
    for (let i = 0; i < rb.index.length; i += 3) {
      const c = new Set([rb.comp[rb.index[i]], rb.comp[rb.index[i + 1]], rb.comp[rb.index[i + 2]]]);
      expect(c.size).toBe(1);
    }
  });
});

describe('shape & bearing', () => {
  const ew: Vec2[][] = [[[-2000, 0], [2000, 30]]];
  const ns: Vec2[][] = [[[0, -2000], [20, 2000]]];
  it('detects east–west axis', () => {
    const s = analyzeShape(ew);
    expect(Math.abs(s.axisAzimuth - 90)).toBeLessThan(2);
    expect(s.elongation).toBeGreaterThan(10);
  });
  it('detects north–south axis', () => {
    const s = analyzeShape(ns);
    expect(Math.min(s.axisAzimuth, 180 - s.axisAzimuth)).toBeLessThan(2);
  });
  it('bearing makes the road run ~25° off horizontal with minimal rotation', () => {
    const b = chooseBearing(analyzeShape(ew));
    expect(Math.abs(b)).toBeLessThanOrEqual(26);
    const bn = chooseBearing(analyzeShape(ns));
    const rel = Math.abs(normAngle(0 - bn));
    expect(Math.min(rel, 180 - rel)).toBeCloseTo(65, 0);
  });
  it('compact shape uses default diagonal', () => {
    expect(chooseBearing(analyzeShape([[[0, 0], [100, 0], [100, 100], [0, 100]]]))).toBe(-18);
  });
});

describe('sampleAlong', () => {
  it('returns evenly spaced points on the line', () => {
    const pts = sampleAlong([[[0, 0], [1000, 0]]], 4);
    expect(pts.map((p) => Math.round(p[0]))).toEqual([200, 400, 600, 800]);
  });
});
