import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rateToHex } from '../../src/color';
import { mergeData, validateStats } from '../../src/data';
import { fmtInt, fmtPct } from '../../src/format';
import type { GeometryReport, RoadsFile, StatsFile } from '../../src/types';

const read = <T>(f: string): T => JSON.parse(readFileSync(resolve(__dirname, '../../public/data', f), 'utf8')) as T;
const stats = read<StatsFile>('traffic_statistics.json');
const roads = read<RoadsFile>('roads.geojson');
const report = read<GeometryReport>('road_geometry_report.json');

describe('format vi-VN', () => {
  it('formats percentages with comma and 2 decimals', () => {
    expect(fmtPct(83.43)).toBe('83,43%');
    expect(fmtPct(41.6)).toBe('41,60%');
  });
  it('formats integers with dot grouping', () => {
    expect(fmtInt(10274)).toBe('10.274');
    expect(fmtInt(82158)).toBe('82.158');
  });
});

describe('statistics (B6)', () => {
  it('has no warnings for the source data', () => {
    expect(validateStats(stats.roads)).toEqual([]);
  });
  it('reproduces the source rates from counts after rounding', () => {
    for (const r of stats.roads) {
      expect(Math.round((10000 * r.congested_count) / r.sample_count) / 100).toBeCloseTo(r.reported_rate_pct, 10);
    }
  });
  it('rejects invalid stats', () => {
    const bad = structuredClone(stats.roads);
    bad[0].congested_count = bad[0].sample_count + 1;
    expect(() => validateStats(bad)).toThrow();
    expect(() => validateStats(stats.roads.slice(0, 9))).toThrow();
  });
  it('3 Tháng 2 is rank 8 with 875/2603 and 33.62%', () => {
    const r = stats.roads.find((x) => x.id === '3-thang-2')!;
    expect([r.rank, r.congested_count, r.sample_count, r.reported_rate_pct]).toEqual([8, 875, 2603, 33.62]);
  });
});

describe('mergeData', () => {
  it('links all 10 roads to geometry and keeps order', () => {
    const d = mergeData(stats, roads, report);
    expect(d.roads.map((r) => r.stat.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(d.roads.filter((r) => r.feature).length).toBe(report.roads.filter((r) => r.verification_status !== 'unavailable').length);
  });
  it('marks roads unavailable when geometry is missing, without inventing any', () => {
    const d = mergeData(stats, null, null);
    expect(d.roads.every((r) => r.feature === null && r.report.verification_status === 'unavailable')).toBe(true);
    expect(d.roads).toHaveLength(10);
  });
  it('colour depends only on the rate', () => {
    expect(rateToHex(83.43)).not.toBe(rateToHex(27.92));
  });
});
