/**
 * Chế độ trình chiếu: dùng Fullscreen API khi có; nếu không (iOS Safari cũ, iframe bị chặn, trình duyệt
 * không vào fullscreen thật), fallback sang lớp CSS "presentation" chiếm toàn cửa sổ.
 * Không bao giờ tự bật khi tải trang. `wantOn` là ý định của người dùng — nguồn sự thật duy nhất,
 * tránh tranh chấp giữa sự kiện fullscreenchange đến muộn và thao tác bật/tắt nhanh.
 */
export class PresentationMode {
  private wantOn = false;
  private cssMode = false;
  private fallbackTimer = 0;

  constructor(private readonly root: HTMLElement, private readonly button: HTMLButtonElement, private readonly onChange: () => void) {
    button.addEventListener('click', () => void this.toggle());
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement && !this.wantOn) void document.exitFullscreen().catch(() => undefined);
      // Người dùng thoát fullscreen bằng phím Esc của trình duyệt → tắt luôn chế độ trình chiếu.
      if (!document.fullscreenElement && this.wantOn && !this.cssMode) this.wantOn = false;
      this.sync();
    });
  }

  get active(): boolean {
    return this.wantOn;
  }

  async toggle(): Promise<void> {
    window.clearTimeout(this.fallbackTimer);
    if (this.wantOn) {
      this.wantOn = false;
      this.cssMode = false;
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      this.sync();
      return;
    }
    this.wantOn = true;
    this.sync();
    if (document.fullscreenEnabled && this.root.requestFullscreen) {
      try {
        await this.root.requestFullscreen();
      } catch {
        this.cssMode = true;
      }
      // Một số môi trường resolve nhưng không vào fullscreen thật: chuyển sang chế độ CSS.
      this.fallbackTimer = window.setTimeout(() => {
        if (this.wantOn && !document.fullscreenElement) { this.cssMode = true; this.sync(); }
      }, 500);
    } else {
      this.cssMode = true;
    }
    this.sync();
  }

  /** Esc khi đang ở chế độ CSS (không có fullscreen thật). */
  exitCss(): boolean {
    if (!this.cssMode || !this.wantOn) return false;
    this.wantOn = false;
    this.cssMode = false;
    this.sync();
    return true;
  }

  private sync(): void {
    const on = this.wantOn;
    this.root.classList.toggle('is-presenting', on);
    this.button.setAttribute('aria-pressed', String(on));
    this.button.querySelector('.btn-label')!.textContent = on ? 'Thoát trình chiếu' : 'Trình chiếu';
    this.onChange();
  }
}
