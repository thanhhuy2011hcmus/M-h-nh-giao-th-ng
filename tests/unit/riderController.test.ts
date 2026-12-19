import { describe, expect, it } from 'vitest';
import { RiderController, type RiderClock } from '../../src/map/riderController';
import { RIDE_DURATION_MS } from '../../src/map/riderPath';
import { buildRiderPath } from '../../src/map/riderPath';

/** Đồng hồ điều khiển được: thời gian chỉ trôi khi test gọi advance(). */
function fakeClock() {
  let t = 1000, hidden = false, nextId = 1;
  const frames = new Map<number, () => void>();
  const vis: Array<() => void> = [];
  const clock: RiderClock = {
    now: () => t,
    raf: (cb) => { const id = nextId++; frames.set(id, cb); return id; },
    cancel: (id) => { frames.delete(id); },
    hidden: () => hidden,
    onVisibility: (cb) => { vis.push(cb); return () => vis.splice(vis.indexOf(cb), 1); },
  };
  const flush = () => { const fs = [...frames.values()]; frames.clear(); fs.forEach((f) => f()); };
  return {
    clock,
    /** chạy `ms` mili-giây theo các khung `frameMs` (mô phỏng FPS khác nhau) */
    advance(ms: number, frameMs = 16.7) { const end = t + ms; while (t < end) { t = Math.min(end, t + frameMs); flush(); } },
    setHidden(h: boolean) { hidden = h; vis.forEach((v) => v()); },
    pending: () => frames.size,
  };
}
function sink() {
  const s = { pose: null as null | { id: string; x: number; y: number }, calls: 0,
    setRiderPose(p: typeof s.pose) { s.pose = p; s.calls++; } };
  return s;
}
const path = buildRiderPath([[[0, 0], [5, 0], [1200, 0]]])!; // đoạn không đều: 5 m rồi 1195 m

describe('RiderController timing (30 s, arc length)', () => {
  for (const fps of [60, 24, 144]) {
    it(`start / 15 s middle / 30 s end at ${fps} FPS`, () => {
      const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => false, c.clock);
      rc.start('r', path);
      c.advance(16);
      expect(s.pose!.x).toBeLessThan(1);
      c.advance(RIDE_DURATION_MS / 2 - 16, 1000 / fps);
      expect(Math.abs(s.pose!.x - 600)).toBeLessThan(1200 * (1000 / fps) / RIDE_DURATION_MS + 0.5); // sai số ≤ 1 khung
      c.advance(RIDE_DURATION_MS / 2, 1000 / fps);
      expect(s.pose!.x).toBeCloseTo(1200, 3);
      expect(rc.progress).toBe(1);
      c.advance(30000);
      expect(s.pose!.x).toBeCloseTo(1200, 3); // dừng ở cuối, không nhảy về đầu
      expect(c.pending()).toBe(0); // hết lượt → ngừng vòng repaint
    });
  }

  it('pauses while the tab is hidden (counts active time only)', () => {
    const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => false, c.clock);
    rc.start('r', path);
    c.advance(10000);
    const before = rc.activeElapsedMs;
    c.setHidden(true);
    c.advance(45000); // tab ẩn 45 s (dài hơn cả lượt chạy)
    expect(rc.activeElapsedMs).toBeCloseTo(before, 0);
    c.setHidden(false);
    c.advance(1000);
    expect(rc.activeElapsedMs).toBeGreaterThan(before);
    expect(rc.activeElapsedMs).toBeLessThan(before + 1100); // không tua thêm 45 s
  });

  it('stop() hides immediately and a new start() begins a fresh run', () => {
    const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => false, c.clock);
    rc.start('a', path);
    c.advance(50000);
    rc.stop();
    expect(s.pose).toBeNull();
    expect(c.pending()).toBe(0);
    rc.start('b', path);
    c.advance(16);
    expect(s.pose!.id).toBe('b');
    expect(rc.activeElapsedMs).toBeLessThan(20);
  });

  it('switching roads quickly leaves only one active run', () => {
    const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => false, c.clock);
    rc.start('a', path); c.advance(100);
    rc.start('b', path); c.advance(100);
    rc.start('c', path); c.advance(100);
    expect(rc.activeId).toBe('c');
    expect(c.pending()).toBeLessThanOrEqual(1);
  });

  it('reduced motion: rider stays still at the start', () => {
    const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => true, c.clock);
    rc.start('r', path);
    c.advance(10000);
    expect(s.pose!.x).toBeCloseTo(0, 6);
    expect(c.pending()).toBe(0);
  });

  it('does not size the rider from road length (size is set in screen space by the layer)', () => {
    const c = fakeClock(), s = sink(), rc = new RiderController(s, () => {}, () => false, c.clock);
    rc.start('h', buildRiderPath([[[0, 0], [60, 0]]])!); // tuyến rất ngắn
    expect(s.pose).not.toBeNull();
    expect('riderMaxHeightM' in s).toBe(false);
  });
});
