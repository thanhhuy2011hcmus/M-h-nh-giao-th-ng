import { legendGradientCss, RATE_DOMAIN } from '../color';
import { fmtPct } from '../format';

export function renderLegend(el: HTMLElement): void {
  const [lo, hi] = RATE_DOMAIN;
  el.innerHTML = `
    <p class="lg-title">Tỷ lệ bản ghi ùn tắc theo tên đường</p>
    <div class="lg-scale" style="background:${legendGradientCss()}" aria-hidden="true"></div>
    <div class="lg-ticks" aria-hidden="true"><span>${fmtPct(lo)}</span><span>${fmtPct((lo + hi) / 2)}</span><span>${fmtPct(hi)}</span></div>
    <p class="lg-note">Mỗi tuyến một màu duy nhất từ tỷ lệ tổng hợp; màu không thể hiện ùn tắc tại từng vị trí. Độ nâng 3D chỉ là hiệu ứng trình bày.</p>`;
}
