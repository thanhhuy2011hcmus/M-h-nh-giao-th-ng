/**
 * Phần hiển thị của "Xem điểm nghẽn thường xuyên": khối nút + danh sách trong panel chi tiết, đường mặt đất
 * (chép đúng kiểu của tuyến đang được nâng) và nhãn số trên đỉnh dải nổi. Không sửa thành phần cũ nào.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { fmtInt } from '../format';
import { escapeHtml } from '../ui/rankingPanel';
import type { Matrix4 } from 'three';
import { fmtWhen, type HotspotRoad } from './hotspotData';
import './hotspots.css';

// ------------------------------------------------------------------ panel

export class HotspotPanel {
  private road: HotspotRoad | null = null;
  private on = false;

  constructor(private readonly detailEl: HTMLElement, private readonly minDays: () => number, onToggle: (on: boolean) => void) {
    detailEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-action="hotspots"]');
      if (b && this.road) onToggle(!this.on);
    });
  }

  /** Gắn khối điểm nghẽn vào cuối panel (gọi sau mỗi lần panel vẽ lại). null → không có khối. */
  render(road: HotspotRoad | null, on = false): void {
    this.road = road && road.hotspots.length ? road : null;
    this.on = Boolean(this.road) && on;
    this.detailEl.querySelector('.hs')?.remove();
    if (!this.road) return;
    const el = document.createElement('div');
    el.className = 'hs';
    el.innerHTML = this.html(this.road, this.on);
    this.detailEl.appendChild(el);
  }

  setOn(on: boolean): void {
    if (!this.road) return;
    this.render(this.road, on);
    if (on) this.detailEl.querySelector('.hs-list')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  get isOn(): boolean { return this.on; }

  private html(r: HotspotRoad, on: boolean): string {
    const n = this.minDays();
    const single = r.mode === 'single_event';
    const rest = r.frequentCount - r.hotspots.length;
    const rare = r.locationCount - r.frequentCount - (single ? 1 : 0);
    const note = !on
      ? `Chỉ hiện các đoạn có ùn tắc (velocity &lt; 5 km/h) lặp lại ở ≥ ${n} ngày khác nhau; các tuyến khác tạm ẩn.`
      : single
        ? `Không có vị trí nào ùn tắc lặp lại ở ≥ ${n} ngày khác nhau. Đang hiện điểm kẹt nặng nhất trên tuyến: chỉ xảy ra 1 lần, không phải điểm nghẽn thường xuyên.${rare > 0 ? ` ${rare} vị trí khác cũng chỉ ùn tắc 1–2 ngày.` : ''}`
        : `Đoạn ~300 m quanh vị trí có ùn tắc lặp lại ở ≥ ${n} ngày khác nhau${rest > 0 ? ` (top ${r.hotspots.length}; còn ${rest} vị trí khác đạt ngưỡng)` : ''}.${rare > 0 ? ` ${rare} vị trí chỉ ùn tắc 1–2 ngày không hiển thị.` : ''}`;
    const rows = on ? r.hotspots.map((h) => single
      ? `<div><dt>${escapeHtml(h.name)}</dt><dd>Kẹt lớn 1 lần<small>${fmtWhen(h.first, h.last)} · ${fmtInt(h.congested)} bản ghi ùn tắc</small></dd></div>`
      : `<div><dt><span class="hs-num">${h.rank}</span>${escapeHtml(h.name)}</dt><dd>${h.days} ngày có ùn tắc<small>${fmtInt(h.congested)}/${fmtInt(h.records)} bản ghi ùn tắc</small></dd></div>`).join('') : '';
    return `
      <button type="button" class="text-btn" data-action="hotspots" aria-pressed="${on}">${on ? 'Hiện lại toàn tuyến' : 'Xem điểm nghẽn thường xuyên'}</button>
      <p class="d-fine">${note}</p>
      ${on ? `<dl class="d-meta hs-list">${rows}</dl>` : ''}`;
  }
}

export function hotspotLegendHtml(r: HotspotRoad, minDays: number): string {
  return r.mode === 'single_event' ? `
    <p class="lg-title">Điểm kẹt nặng nhất · ${escapeHtml(r.roadName)}</p>
    <p class="lg-note hs-lg-note">Tuyến không có điểm nghẽn lặp lại ≥ ${minDays} ngày. Dải màu nhạt = điểm kẹt lớn nhất, chỉ xảy ra 1 lần (velocity &lt; 5 km/h). Các tuyến khác đang được ẩn.</p>` : `
    <p class="lg-title">Điểm nghẽn thường xuyên · ${escapeHtml(r.roadName)}</p>
    <p class="lg-note hs-lg-note">Mỗi dải nổi là một đoạn có ùn tắc (velocity &lt; 5 km/h) lặp lại ở ≥ ${minDays} ngày khác nhau. Các tuyến khác đang được ẩn. Độ nâng 3D chỉ là hiệu ứng trình bày.</p>`;
}

// ------------------------------------------------------------------ đường mặt đất

export const HS_SRC = 'hotspot-ground';
export const HL = { shadow: 'hotspot-ground-shadow', casing: 'hotspot-ground-casing', line: 'hotspot-ground-line' } as const;

/** Cùng kiểu với atlas-roads-* khi tuyến đang được chọn + nâng (selected = 1, lift = 1, hover = dim = 0). */
export function addHotspotGround(map: MlMap, r: HotspotRoad, beforeId?: string): void {
  removeHotspotGround(map);
  const data = { type: 'Feature' as const, properties: {}, geometry: { type: 'MultiLineString' as const, coordinates: r.hotspots.flatMap((h) => h.lines) } };
  map.addSource(HS_SRC, { type: 'geojson', data });
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  map.addLayer({ id: HL.shadow, type: 'line', source: HS_SRC, layout, paint: {
    'line-color': '#000000', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 26, 17, 48],
    'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 8, 14, 18, 17, 30], 'line-opacity': 0.55 } }, before);
  map.addLayer({ id: HL.casing, type: 'line', source: HS_SRC, layout, paint: {
    'line-color': '#0b1115', 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 10, 4.31, 13, 6.2, 16, 11.24], 'line-opacity': 0.9 } }, before);
  map.addLayer({ id: HL.line, type: 'line', source: HS_SRC, layout, paint: {
    'line-color': '#c9d3d4', 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 10, 2.93, 13, 4.1, 16, 7.22] } }, before);
}

export function removeHotspotGround(map: MlMap): void {
  for (const id of [HL.line, HL.casing, HL.shadow]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(HS_SRC)) map.removeSource(HS_SRC);
}

// ------------------------------------------------------------------ nhãn trên đỉnh dải nổi

export interface LabelSource {
  /** Điểm giữa (hệ mét cục bộ của lớp 3D) của từng điểm nghẽn, theo thứ tự hotspots. */
  anchors: Array<[number, number]>;
  liftHeight: number;
  matrix: Matrix4;
  /** 0..1 — mức nâng hiện tại (nhãn mờ dần theo). */
  lift: () => number;
  /** Mép phải được phép đặt nhãn (px trong khung bản đồ) — để nhãn không nằm dưới panel chi tiết. */
  rightLimit?: () => number;
}

export class HotspotLabels {
  private readonly root: HTMLDivElement;
  private readonly svg: SVGSVGElement;
  private items: HTMLDivElement[] = [];
  private src: LabelSource | null = null;

  constructor(map: MlMap) {
    this.root = document.createElement('div');
    this.root.className = 'hs-labels';
    this.root.setAttribute('aria-hidden', 'true');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.root.appendChild(this.svg);
    map.getContainer().appendChild(this.root);
    map.on('render', () => this.update());
  }

  show(r: HotspotRoad, src: LabelSource, color: string): void {
    this.hide();
    this.src = src;
    this.root.style.setProperty('--road-color', color);
    const single = r.mode === 'single_event';
    this.items = r.hotspots.map((h) => {
      const d = document.createElement('div');
      d.className = 'hs-label';
      d.innerHTML = single ? escapeHtml(h.name) : `<b>${h.rank}</b>${escapeHtml(h.name)}`;
      this.root.appendChild(d);
      return d;
    });
    this.update();
  }

  hide(): void {
    this.src = null;
    this.items.forEach((d) => d.remove());
    this.items = [];
    this.svg.replaceChildren();
  }

  private update(): void {
    const s = this.src;
    if (!s || !this.items.length) return;
    const t = s.lift();
    this.root.style.opacity = String(Math.max(0, Math.min(1, (t - 0.6) / 0.4)));
    const W = this.root.clientWidth, H = this.root.clientHeight;
    const e = s.matrix.elements, z = s.liftHeight * t;
    const pts = s.anchors.map(([x, y]) => {
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12], cy = e[1] * x + e[5] * y + e[9] * z + e[13], cw = e[3] * x + e[7] * y + e[11] * z + e[15];
      return cw > 0 ? { x: ((cx / cw + 1) / 2) * W, y: ((1 - cy / cw) / 2) * H } : null;
    });
    // Đặt nhãn phía trên dải, tránh chồng lên nhãn khác và lên chính các dải (vật cản 90×28 px quanh điểm neo).
    const placed = pts.filter(Boolean).map((p) => ({ l: p!.x - 45, t: p!.y - 14, w: 90, h: 28 }));
    const order = pts.map((p, i) => ({ p, i })).filter((o) => o.p).sort((a, b) => b.p!.y - a.p!.y);
    const lines: string[] = [];
    for (const { p, i } of order) {
      const d = this.items[i];
      const w = d.offsetWidth, h = d.offsetHeight;
      const right = Math.min(W, s.rightLimit?.() ?? W);
      const left = Math.max(8, Math.min(right - w - 8, p!.x - w / 2));
      let top = p!.y - 30 - h;
      const hit = () => placed.some((r) => left < r.l + r.w + 6 && left + w + 6 > r.l && top < r.t + r.h + 6 && top + h + 6 > r.t);
      for (let k = 0; k < 40 && hit(); k++) top -= 8;
      placed.push({ l: left, t: top, w, h });
      d.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      d.hidden = false;
      lines.push(`<line x1="${p!.x.toFixed(1)}" y1="${(p!.y - 4).toFixed(1)}" x2="${p!.x.toFixed(1)}" y2="${(top + h).toFixed(1)}"/>`);
    }
    pts.forEach((p, i) => { if (!p) this.items[i].hidden = true; });
    this.svg.innerHTML = lines.join('');
  }
}
