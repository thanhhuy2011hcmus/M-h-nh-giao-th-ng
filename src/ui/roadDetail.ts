import { fmtDate, fmtInt, fmtKm, fmtKmh, fmtPct } from '../format';
import type { AtlasData, RoadRecord } from '../types';
import { escapeHtml } from './rankingPanel';

const STATUS_LABEL: Record<string, string> = {
  verified_reference: 'Tuyến tham chiếu đã kiểm tra',
  ambiguous_reference: 'Tham chiếu chưa chắc chắn',
  unavailable: 'Chưa có hình học',
};

/** Quá nhiều thành phần (VD: đường song hành nhiều làn) thì tách lớp chỉ tạo nhiễu — ẩn chế độ này. */
const MAX_EXPLODE_COMPONENTS = 12;

export interface DetailCallbacks {
  onClose: () => void;
  onExplode: (on: boolean) => void;
}

/** Nút "Ẩn thông tin" trong panel — độc lập với nút X (chỉ ẩn panel, không bỏ chọn tuyến). */
const COLLAPSE_BTN = `<button type="button" class="d-collapse" data-action="collapse" aria-controls="detail" aria-expanded="true">Ẩn thông tin</button>`;

export class RoadDetail {
  private explodeOn = false;
  /** Nút nhỏ "Hiện thông tin" hiển thị khi panel đang ẩn. */
  private readonly revealBtn: HTMLButtonElement;

  constructor(private readonly el: HTMLElement, private readonly data: AtlasData, cb: DetailCallbacks) {
    this.revealBtn = document.createElement('button');
    this.revealBtn.type = 'button';
    this.revealBtn.className = 'detail-reveal';
    this.revealBtn.textContent = 'Hiện thông tin';
    this.revealBtn.setAttribute('aria-controls', 'detail');
    this.revealBtn.setAttribute('aria-expanded', 'false');
    this.revealBtn.hidden = true;
    this.revealBtn.addEventListener('click', () => this.expand(true));
    el.parentElement?.appendChild(this.revealBtn);
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-action="collapse"]')) this.collapse();
      if (t.closest('[data-action="close"]')) cb.onClose();
      if (t.closest('[data-action="explode"]')) {
        this.explodeOn = !this.explodeOn;
        (t.closest('[data-action="explode"]') as HTMLElement).setAttribute('aria-pressed', String(this.explodeOn));
        cb.onExplode(this.explodeOn);
      }
    });
  }

  /**
   * Panel cho tuyến ngoài top 10 (Road Explorer): cùng khung, vị trí, nền, kiểu chữ và nút đóng, nhưng nội dung
   * CHỈ gồm tên đường và vận tốc trung bình quan sát sau làm sạch.
   */
  showExplorer(name: string, meanKmh: number, color: string): void {
    this.explodeOn = false;
    this.el.style.setProperty('--road-color', color);
    this.el.dataset.status = 'explorer';
    this.expand(false);
    this.el.innerHTML = `
      <header class="d-head">
        ${COLLAPSE_BTN}
        <h2 class="d-name" id="detail-title">${escapeHtml(name)}</h2>
        <button type="button" class="icon-btn d-close" data-action="close" aria-label="Đóng thông tin, về tổng quan">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </header>
      <dl class="d-meta d-explorer">
        <div><dt>Vận tốc trung bình</dt><dd>${fmtKmh(meanKmh)}</dd></div>
      </dl>
      <span class="sr-only">Màu xanh chỉ đánh dấu tuyến đang được chọn, không thể hiện mức độ ùn tắc hay tốc độ tốt.</span>`;
    this.el.hidden = false;
    requestAnimationFrame(() => this.el.classList.add('is-open'));
  }

  show(r: RoadRecord): void {
    this.explodeOn = false;
    const s = r.stat;
    const rep = r.report;
    const non = s.sample_count - s.congested_count;
    const share = (100 * s.congested_count) / s.sample_count;
    const comps = rep.component_count ?? 0;
    const status = rep.verification_status;
    const discrepancy = Math.abs(r.rateDiscrepancy) >= 0.005
      ? `<p class="d-note">Tỷ lệ tính lại từ số đếm: ${fmtPct(r.computedRatePct)} (lệch ${r.rateDiscrepancy.toFixed(2)} điểm % do làm tròn của nguồn).</p>` : '';
    this.el.style.setProperty('--road-color', r.color);
    this.el.dataset.status = status;
    this.expand(false);
    this.el.innerHTML = `
      <header class="d-head">
        ${COLLAPSE_BTN}
        <p class="d-rank">Hạng ${s.rank} / ${this.data.roads.length}</p>
        <h2 class="d-name" id="detail-title">${escapeHtml(s.road_name)}</h2>
        <button type="button" class="icon-btn d-close" data-action="close" aria-label="Đóng thông tin, về tổng quan">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="d-figure">
        <span class="d-rate">${fmtPct(s.reported_rate_pct)}</span>
        <span class="d-rate-label">tỷ lệ bản ghi ùn tắc</span>
      </div>
      <div class="d-split" role="img" aria-label="${fmtInt(s.congested_count)} bản ghi ùn tắc, ${fmtInt(non)} bản ghi không ùn tắc">
        <span class="d-split-a" style="width:${share}%"></span>
      </div>
      <dl class="d-stats">
        <div><dt>Bản ghi ùn tắc</dt><dd>${fmtInt(s.congested_count)}</dd></div>
        <div><dt>Không ùn tắc</dt><dd>${fmtInt(non)}</dd></div>
        <div><dt>Tổng bản ghi</dt><dd>${fmtInt(s.sample_count)}</dd></div>
      </dl>
      ${discrepancy}
      <dl class="d-meta">
        <div><dt>Ngưỡng ùn tắc</dt><dd>velocity &lt; 5 km/h</dd></div>
        <div><dt>Thời kỳ dữ liệu</dt><dd>${escapeHtml(this.data.meta.period)} · dữ liệu lịch sử</dd></div>
        <div><dt>Hình học</dt><dd><span class="status-dot" data-status="${status}"></span>${STATUS_LABEL[status]}</dd></div>
        ${rep.reference_length_m ? `<div><dt>Chiều dài tham chiếu</dt><dd>${fmtKm(rep.reference_length_m)} <small>(hình học OSM, không phải chiều dài khảo sát)</small></dd></div>` : ''}
      </dl>
      <details class="d-prov">
        <summary>Nguồn &amp; ghi chú hình học</summary>
        <p>${escapeHtml(rep.verification_notes)}</p>
        ${rep.geometry_scope ? `<p><strong>Phạm vi:</strong> ${escapeHtml(rep.geometry_scope)}</p>` : ''}
        ${rep.retrieved_at ? `<p>OpenStreetMap, truy xuất ${fmtDate(rep.retrieved_at)} — ${rep.osm_way_ids.length} way. Ngày truy xuất không phải thời điểm đo giao thông.</p>` : ''}
      </details>
      ${status === 'unavailable' ? '<p class="d-warn">Tuyến này chưa có hình học đáng tin cậy nên không hiển thị trên bản đồ; thống kê B6 vẫn đầy đủ.</p>' : ''}
      ${status !== 'unavailable' && comps > 1 && comps <= MAX_EXPLODE_COMPONENTS ? `
        <button type="button" class="text-btn" data-action="explode" aria-pressed="false">Tách hình học (${comps} đoạn OSM)</button>
        <p class="d-fine">Tách các polyline OSM theo chiều cao để xem cấu trúc (làn song song, nhánh). Không phải segment_id của bộ dữ liệu và không mang số liệu riêng.</p>` : ''}
    `;
    this.el.hidden = false;
    requestAnimationFrame(() => this.el.classList.add('is-open'));
  }

  hide(): void {
    this.expand(false);
    this.el.classList.remove('is-open');
    this.el.hidden = true;
  }

  /** Ẩn panel (tuyến vẫn được chọn, đường vẫn nổi, camera và nhân vật không bị ảnh hưởng). */
  collapse(): void {
    if (this.el.hidden || this.el.classList.contains('is-collapsed')) return;
    this.el.classList.add('is-collapsed');
    this.el.setAttribute('aria-hidden', 'true');
    this.el.inert = true;
    this.revealBtn.hidden = false;
    requestAnimationFrame(() => this.revealBtn.classList.add('is-visible'));
    this.revealBtn.focus({ preventScroll: true });
  }

  /** Hiện lại panel với nguyên nội dung của tuyến đang chọn. */
  expand(focus: boolean): void {
    const wasCollapsed = this.el.classList.contains('is-collapsed');
    this.el.classList.remove('is-collapsed');
    this.el.removeAttribute('aria-hidden');
    this.el.inert = false;
    this.revealBtn.classList.remove('is-visible');
    this.revealBtn.hidden = true;
    if (focus && wasCollapsed) (this.el.querySelector('[data-action="collapse"]') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  get collapsed(): boolean {
    return this.el.classList.contains('is-collapsed');
  }
}
