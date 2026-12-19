import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { foldVi, SearchIndex, type SearchEntry } from '../../src/ui/searchIndex';

// Dùng dữ liệu THẬT của dự án (top 10 + tuyến có dữ liệu).
const stats = JSON.parse(readFileSync(resolve(__dirname, '../../public/data/traffic_statistics.json'), 'utf8'));
const xstats = JSON.parse(readFileSync(resolve(__dirname, '../../public/data/explorer_statistics.json'), 'utf8'));
const entries: SearchEntry[] = [
  ...stats.roads.map((r: { id: string; road_name: string; rank: number }) => ({ kind: 'top10', id: r.id, name: r.road_name, hint: `Top 10 · Hạng ${r.rank}` })),
  ...xstats.roads.map((r: { road_id: string; road_name: string }) => ({ kind: 'explorer', id: r.road_id, name: r.road_name, hint: 'Tuyến có dữ liệu' })),
];
const idx = new SearchIndex();
idx.setEntries(entries);

describe('foldVi', () => {
  it('removes diacritics, case, đ/Ð and the "Đường" prefix', () => {
    expect(foldVi('Trương Định')).toBe('truong dinh');
    expect(foldVi('Đường Hòa Bình')).toBe('hoa binh');
    expect(foldVi('Nguyễn Ðình Chiểu')).toBe('nguyen dinh chieu'); // chữ Ð (Eth) trong dữ liệu nguồn
    expect(foldVi('  3   THÁNG 2 ')).toBe('3 thang 2');
  });
});

describe('road search on real project data', () => {
  it('"Truong Dinh" → Trương Định (top 10) first', () => {
    const r = idx.search('Truong Dinh');
    expect(r[0]).toMatchObject({ kind: 'top10', id: 'truong-dinh', name: 'Trương Định' });
  });
  it('"Hoa Binh" → Hòa Bình (all same-name areas), exact matches first', () => {
    const r = idx.search('Hoa Binh');
    const exact = r.filter((x) => foldVi(x.name) === 'hoa binh');
    expect(exact.length).toBeGreaterThanOrEqual(1);
    expect(r.slice(0, exact.length).every((x) => foldVi(x.name) === 'hoa binh')).toBe(true);
    // Dữ liệu nguồn có cả hai cách đặt dấu "Hòa Bình" và "Hoà Bình" — đều là Hòa Bình.
    expect(exact.every((x) => ['Hòa Bình', 'Hoà Bình'].includes(x.name.normalize('NFC')))).toBe(true);
    expect(exact.some((x) => x.name === 'Hòa Bình')).toBe(true);
  });
  it('accented, lowercase and partial input work', () => {
    expect(idx.search('trương định')[0].id).toBe('truong-dinh');
    expect(idx.search('TRUONG')[0].name.startsWith('Trương')).toBe(true);
    expect(idx.search('thi minh kh').some((x) => x.id === 'nguyen-thi-minh-khai')).toBe(true);
  });
  it('unknown street returns nothing (no invented roads)', () => {
    expect(idx.search('Đường Không Tồn Tại Xyz')).toEqual([]);
    expect(idx.search('   ')).toEqual([]);
  });
  it('only returns roads that exist in project data', () => {
    const names = new Set(entries.map((e) => e.id));
    for (const q of ['nguyen', 'le', 'tran', 'hoa']) for (const r of idx.search(q)) expect(names.has(r.id)).toBe(true);
  });
});
