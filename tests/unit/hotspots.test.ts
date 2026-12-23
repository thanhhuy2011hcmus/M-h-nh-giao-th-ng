import { describe, expect, it } from 'vitest';
import { fmtWhen, mergeHotspots, mutedColor } from '../../src/hotspots/hotspotData';

// Fixture tổng hợp CHỈ dùng trong test — không xuất hiện trên website.
const line = [[106.70, 10.78], [106.701, 10.781]];
const hs = (over: Record<string, unknown> = {}) => ({
  rank: 1, name: 'Gần A / B', name_rule: 'near', days: 4, congested: 10, records: 20,
  first: '2020-11-27T18:12+07:00', last: '2020-11-27T20:57+07:00', center: [106.7005, 10.7805], lines: [line], ...over,
});
const raw = {
  meta: { params: { frequent_min_days: 3, stretch_radius_m: 150 } },
  roads: [
    { road_id: 'a', road_name: 'Đường A', mode: 'frequent', location_count: 5, frequent_count: 2, hotspots: [hs(), hs({ name: 'Gần C' })] },
    { road_id: 'b', road_name: 'Đường B', mode: 'single_event', location_count: 3, frequent_count: 0, hotspots: [hs({ days: 1 })] },
    { road_id: 'c', road_name: 'Đường C', mode: 'frequent', location_count: 1, frequent_count: 1,
      hotspots: [hs({ lines: [[[999, 0], [1, 1]]] }), hs({ congested: 30, records: 20 }), hs({ center: null })] },
    { road_id: 'not-top10', road_name: 'X', mode: 'frequent', location_count: 1, frequent_count: 1, hotspots: [hs()] },
  ],
};

describe('mergeHotspots', () => {
  const d = mergeHotspots(raw as never, ['a', 'b', 'c']);
  it('chỉ giữ tuyến top 10, đọc tham số', () => {
    expect([...d.byId.keys()]).toEqual(['a', 'b', 'c']);
    expect(d.minDays).toBe(3);
  });
  it('giữ thứ tự, đánh số lại hạng', () => {
    expect(d.byId.get('a')!.hotspots.map((h) => [h.rank, h.name])).toEqual([[1, 'Gần A / B'], [2, 'Gần C']]);
  });
  it('giữ chế độ "kẹt lớn 1 lần"', () => {
    expect(d.byId.get('b')!.mode).toBe('single_event');
  });
  it('bỏ điểm nghẽn hỏng (toạ độ sai, ùn tắc > tổng, thiếu tâm); hết điểm → mode none', () => {
    const c = d.byId.get('c')!;
    expect(c.hotspots).toHaveLength(0);
    expect(c.mode).toBe('none');
  });
  it('file rỗng không ném lỗi', () => {
    expect(mergeHotspots({} as never, ['a']).byId.size).toBe(0);
  });
});

describe('fmtWhen / mutedColor', () => {
  it('cùng ngày → một ngày + khoảng giờ', () => {
    expect(fmtWhen('2020-11-27T18:12+07:00', '2020-11-27T20:57+07:00')).toBe('27/11/2020, 18:12–20:57');
  });
  it('khác ngày → hai mốc', () => {
    expect(fmtWhen('2020-11-27T23:50+07:00', '2020-11-28T00:20+07:00')).toBe('27/11/2020 23:50 – 28/11/2020 00:20');
  });
  it('màu nhạt nằm giữa màu gốc và xám', () => {
    expect(mutedColor('#e87845', 0)).toBe('#e87845');
    expect(mutedColor('#e87845', 1)).toBe('#899ba3');
    expect(mutedColor('không phải màu')).toBe('#9aa7ad');
  });
});
