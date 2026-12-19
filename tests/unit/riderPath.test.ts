import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeFrame, toLocal, type Vec2 } from '../../src/map/roadGeometry';
import { buildRiderPath, poseAt, principalAxis, rideProgress, RIDE_DURATION_MS } from '../../src/map/riderPath';
import type { RoadsFile } from '../../src/types';

describe('rider path on synthetic geometry', () => {
  it('chains touching polylines and never invents joins across gaps', () => {
    const lines: Vec2[][] = [
      [[0, 0], [100, 0]],
      [[100, 0], [200, 10]],
      [[400, 0], [500, 0]], // rời 200 m — không được nối
    ];
    const p = buildRiderPath(lines)!;
    expect(p.componentCount).toBe(2);
    expect(p.length).toBeCloseTo(100 + Math.hypot(100, 10), 6);
    expect(p.edgeOrder.sort()).toEqual([0, 1]);
    // không có bước nhảy nào dài hơn đoạn dài nhất của hình học gốc
    for (let i = 1; i < p.points.length; i++) {
      expect(Math.hypot(p.points[i][0] - p.points[i - 1][0], p.points[i][1] - p.points[i - 1][1])).toBeLessThanOrEqual(101);
    }
  });

  it('on a dual carriageway picks ONE direction, not both overlapped', () => {
    // hai làn song song cùng nối hai nút giao A(0,0) và B(1000,0)
    const lines: Vec2[][] = [
      [[0, 0], [500, 15], [1000, 0]],
      [[1000, 0], [500, -15], [0, 0]],
    ];
    const p = buildRiderPath(lines)!;
    expect(p.edgeOrder).toHaveLength(1);
    expect(p.coverage).toBeCloseTo(0.5, 2);
  });

  it('arc-length parameterisation: 0 s start, 15 s middle, 30 s end', () => {
    // các đoạn dài không đều: 10 m, 990 m
    const p = buildRiderPath([[[0, 0], [10, 0], [1000, 0]]])!;
    const atT = (ms: number) => poseAt(p, rideProgress(ms) * p.length);
    expect(atT(0).x).toBeCloseTo(p.points[0][0], 6);
    const mid = atT(RIDE_DURATION_MS / 2);
    const endX = p.points[p.points.length - 1][0];
    expect(Math.abs(mid.x - (p.points[0][0] + endX) / 2)).toBeLessThan(1e-6);
    expect(atT(RIDE_DURATION_MS).x).toBeCloseTo(endX, 6);
    // dừng ở cuối, không quay về đầu
    expect(atT(RIDE_DURATION_MS + 50000).x).toBeCloseTo(endX, 6);
    expect(rideProgress(-5)).toBe(0);
  });

  it('heading follows the tangent', () => {
    const p = buildRiderPath([[[0, 0], [0, 100]]])!;
    const h = poseAt(p, 50, 5).heading;
    expect(Math.abs(Math.abs(h) - Math.PI / 2)).toBeLessThan(1e-6);
  });
});

describe('rider path on the 10 real roads', () => {
  const roads = JSON.parse(readFileSync(resolve(__dirname, '../../public/data/roads.geojson'), 'utf8')) as RoadsFile;
  const all = roads.features.flatMap((f) => f.geometry.coordinates.flat());
  const frame = makeFrame([all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length]);
  const summary: Record<string, unknown>[] = [];
  for (const f of roads.features) {
    it(`${f.id}: path exists, stays on geometry, no fake jumps`, () => {
      const lines = f.geometry.coordinates.map((l) => l.map((p) => toLocal(frame, p)));
      const t0 = performance.now();
      const p = buildRiderPath(lines)!;
      const ms = performance.now() - t0;
      expect(p).not.toBeNull();
      expect(p.length).toBeGreaterThan(0);
      // Mọi điểm VÀ trung điểm mọi bước của hành trình nằm trên hình học gốc (≤ 2 m: dung sai snap tại nút).
      // Trung điểm nằm trên hình học ⇒ không có đoạn nối giả băng qua khoảng trống.
      const distToGeom = (q: Vec2) => {
        let best = Infinity;
        for (const l of lines) for (let i = 1; i < l.length; i++) {
          const ax = l[i - 1][0], ay = l[i - 1][1], dx = l[i][0] - ax, dy = l[i][1] - ay;
          const L2 = dx * dx + dy * dy;
          const t = L2 ? Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / L2)) : 0;
          best = Math.min(best, Math.hypot(q[0] - (ax + t * dx), q[1] - (ay + t * dy)));
        }
        return best;
      };
      let snapped = 0;
      for (let i = 0; i < p.points.length; i++) {
        expect(distToGeom(p.points[i])).toBeLessThan(0.01);
        if (i > 0) {
          const m: Vec2 = [(p.points[i][0] + p.points[i - 1][0]) / 2, (p.points[i][1] + p.points[i - 1][1]) / 2];
          const d = distToGeom(m);
          if (d > 0.01) snapped++;
          expect(d).toBeLessThan(2.0);
        }
      }
      const ax = principalAxis(lines);
      const pr = (q: Vec2) => q[0] * ax[0] + q[1] * ax[1];
      const ext = (pts: Vec2[]) => Math.max(...pts.map(pr)) - Math.min(...pts.map(pr));
      summary.push({
        id: f.id, polylines: lines.length, components: p.componentCount, path_m: Math.round(p.length),
        length_coverage: +p.coverage.toFixed(3), axial_coverage: +(ext(p.points) / ext(lines.flat())).toFixed(3),
        edges_used: p.edgeOrder.length, node_snaps: snapped, ms: +ms.toFixed(1),
      });
      expect(ms).toBeLessThan(3000);
    });
  }
  it('writes summary', () => {
    mkdirSync(resolve(__dirname, '../e2e/output'), { recursive: true });
    writeFileSync(resolve(__dirname, '../e2e/output/rider_paths.json'), JSON.stringify(summary, null, 2));
    expect(summary.length).toBe(roads.features.length);
  });
});
