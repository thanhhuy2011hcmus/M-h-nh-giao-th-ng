/**
 * Bộ điều khiển animation duy nhất: một vòng requestAnimationFrame, chỉ chạy khi còn tween.
 * Tween được định danh bằng key; gọi lại cùng key sẽ retarget từ giá trị hiện tại (không chồng loop).
 */
export type Easing = (t: number) => number;

export const easeInOutCubic: Easing = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic: Easing = (t) => 1 - Math.pow(1 - t, 3);
export const easeOutQuart: Easing = (t) => 1 - Math.pow(1 - t, 4);

interface Tween {
  from: number;
  to: number;
  start: number;
  delay: number;
  duration: number;
  easing: Easing;
  value: number;
  onUpdate: (v: number) => void;
  onDone?: () => void;
}

export class AnimationController {
  private tweens = new Map<string, Tween>();
  private values = new Map<string, number>();
  private raf = 0;
  private disposed = false;

  constructor(
    private readonly onFrame: () => void,
    private readonly now: () => number = () => performance.now(),
    private readonly schedule: (cb: FrameRequestCallback) => number = (cb) => requestAnimationFrame(cb),
    private readonly cancel: (id: number) => void = (id) => cancelAnimationFrame(id),
  ) {}

  /** Giá trị hiện tại của một key (0 nếu chưa có). */
  get(key: string): number {
    return this.values.get(key) ?? 0;
  }

  isAnimating(key?: string): boolean {
    return key ? this.tweens.has(key) : this.tweens.size > 0;
  }

  /** Đặt giá trị tức thì (dùng cho prefers-reduced-motion), huỷ tween đang chạy. */
  set(key: string, value: number, onUpdate: (v: number) => void): void {
    this.tweens.delete(key);
    this.values.set(key, value);
    onUpdate(value);
    this.onFrame();
  }

  to(key: string, target: number, opts: {
    duration: number; delay?: number; easing?: Easing; onUpdate: (v: number) => void; onDone?: () => void;
  }): void {
    if (this.disposed) return;
    const from = this.get(key);
    if (Math.abs(from - target) < 1e-4 && !this.tweens.has(key)) {
      this.values.set(key, target);
      opts.onUpdate(target);
      opts.onDone?.();
      return;
    }
    // Retarget: rút ngắn thời lượng theo quãng đường còn lại để chuyển động liền mạch.
    this.tweens.set(key, {
      from, to: target, start: this.now(), delay: opts.delay ?? 0, duration: Math.max(1, opts.duration),
      easing: opts.easing ?? easeInOutCubic, value: from, onUpdate: opts.onUpdate, onDone: opts.onDone,
    });
    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (!this.raf && !this.disposed) this.raf = this.schedule(this.tick);
  }

  private tick = (): void => {
    this.raf = 0;
    const t = this.now();
    const done: Tween[] = [];
    for (const [key, tw] of this.tweens) {
      const elapsed = t - tw.start - tw.delay;
      if (elapsed < 0) continue;
      const k = Math.min(1, elapsed / tw.duration);
      tw.value = tw.from + (tw.to - tw.from) * tw.easing(k);
      this.values.set(key, tw.value);
      tw.onUpdate(tw.value);
      if (k >= 1) {
        this.tweens.delete(key);
        done.push(tw);
      }
    }
    this.onFrame();
    for (const tw of done) tw.onDone?.();
    if (this.tweens.size) this.ensureLoop();
  };

  dispose(): void {
    this.disposed = true;
    if (this.raf) this.cancel(this.raf);
    this.raf = 0;
    this.tweens.clear();
  }
}
