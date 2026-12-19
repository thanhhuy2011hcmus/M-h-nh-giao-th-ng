/**
 * Điều khiển nhân vật xe máy: mỗi lúc tối đa MỘT lượt chạy trên tuyến đang chọn.
 *
 * Thời gian: tiến độ t = clamp(activeElapsedMs / 120000, 0, 1), activeElapsed đo bằng đồng hồ đơn điệu
 * (performance.now) và KHÔNG tính thời gian tab bị ẩn. Vị trí lấy theo độ dài cung: s = t × chiều dài hành trình.
 * 120 giây là thời lượng mô phỏng phục vụ trình chiếu — không phải thời gian di chuyển thực tế hay vận tốc dữ liệu.
 */
import { poseAt, rideProgress, type RiderPath } from './riderPath';

export interface RiderSink {
  setRiderPose(pose: { id: string; x: number; y: number; comp: number; heading: number; wheel: number } | null): void;
  riderMaxHeightM: number;
}

export interface RiderClock {
  now(): number;
  raf(cb: () => void): number;
  cancel(id: number): void;
  hidden(): boolean;
  onVisibility(cb: () => void): () => void;
}

export const browserClock: RiderClock = {
  now: () => performance.now(),
  raf: (cb) => requestAnimationFrame(() => cb()),
  cancel: (id) => cancelAnimationFrame(id),
  hidden: () => document.visibilityState === 'hidden',
  onVisibility: (cb) => {
    document.addEventListener('visibilitychange', cb);
    return () => document.removeEventListener('visibilitychange', cb);
  },
};

/** Hằng số thời gian làm mượt hướng xe tại khúc cua (ms). */
const YAW_TAU_MS = 140;
/** Số vòng quay bánh trong một lượt — chỉ là hiệu ứng nhẹ. */
const WHEEL_TURNS = 160;

export class RiderController {
  private id: string | null = null;
  private path: RiderPath | null = null;
  private elapsed = 0;
  private last: number | null = null;
  private rafId = 0;
  private yaw = 0;
  private running = false;
  private readonly offVis: () => void;

  constructor(
    private readonly sink: RiderSink,
    private readonly repaint: () => void,
    private readonly reducedMotion: () => boolean,
    private readonly clock: RiderClock = browserClock,
  ) {
    this.offVis = clock.onVisibility(() => {
      // Tab ẩn: dừng tích luỹ thời gian; quay lại: tiếp tục từ thời điểm hiện tại (không tua xe).
      this.last = null;
      if (!clock.hidden() && this.running && !this.rafId) this.loop();
    });
  }

  get activeId(): string | null { return this.id; }
  get activeElapsedMs(): number { return this.elapsed; }
  get progress(): number { return rideProgress(this.elapsed); }

  /** Bắt đầu lượt mới trên tuyến `id` (gọi khi hiệu ứng nâng đã ổn định). */
  start(id: string, path: RiderPath): void {
    this.stop();
    if (!path || path.length <= 0) return;
    this.id = id;
    this.path = path;
    this.elapsed = 0;
    // Mốc thời gian tính từ lúc bắt đầu lượt (không bỏ mất khung đầu tiên).
    this.last = this.clock.hidden() ? null : this.clock.now();
    // Trên tuyến rất ngắn (hẻm) giới hạn chiều cao xe ≤ 4% chiều dài hành trình.
    this.sink.riderMaxHeightM = Math.max(3, path.length * 0.04);
    this.yaw = poseAt(path, 0, this.look()).heading;
    this.apply();
    if (this.reducedMotion()) {
      // Giảm chuyển động: xe đứng yên ở đầu tuyến, không chạy.
      this.repaint();
      return;
    }
    this.running = true;
    this.loop();
  }

  /** Dừng và ẩn ngay lập tức. */
  stop(): void {
    this.running = false;
    if (this.rafId) this.clock.cancel(this.rafId);
    this.rafId = 0;
    if (this.id !== null) {
      this.id = null;
      this.path = null;
      this.sink.setRiderPose(null);
      this.repaint();
    }
  }

  dispose(): void {
    this.stop();
    this.offVis();
  }

  private look(): number {
    return Math.min(60, Math.max(4, (this.path?.length ?? 0) * 0.004));
  }

  private loop(): void {
    this.rafId = this.clock.raf(() => {
      this.rafId = 0;
      this.tick();
      if (this.running && !this.clock.hidden()) this.loop();
    });
  }

  /** Một bước thời gian (public để kiểm thử với đồng hồ điều khiển được). */
  tick(): void {
    if (!this.running || !this.path) return;
    const now = this.clock.now();
    if (this.clock.hidden()) { this.last = null; return; }
    const dt = this.last === null ? 0 : Math.max(0, now - this.last);
    this.last = now;
    this.elapsed += dt;
    this.apply(dt);
    this.repaint();
    if (this.progress >= 1) {
      // Dừng ổn định ở cuối tuyến, không quay về đầu; ngừng repaint riêng của xe.
      this.running = false;
    }
  }

  private apply(dt = 0): void {
    if (!this.path || !this.id) return;
    const t = this.progress;
    const s = t * this.path.length;
    const p = poseAt(this.path, s, this.look());
    if (dt > 0) {
      let d = p.heading - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt / YAW_TAU_MS));
    }
    this.sink.setRiderPose({ id: this.id, x: p.x, y: p.y, comp: p.comp, heading: this.yaw, wheel: t * WHEEL_TURNS * Math.PI * 2 });
  }

  /** Vị trí độ dài cung hiện tại (m) — phục vụ kiểm thử. */
  get distance(): number {
    return this.path ? this.progress * this.path.length : 0;
  }
}
