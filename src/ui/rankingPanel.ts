import { fmtInt, fmtPct } from '../format';
import type { RoadRecord } from '../types';

export interface RankingCallbacks {
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}

const STATUS_HINT: Record<string, string> = {
  ambiguous_reference: 'phạm vi tham chiếu',
  unavailable: 'chưa có hình học',
};

export class RankingPanel {
  private rows = new Map<string, HTMLButtonElement>();

  constructor(private readonly list: HTMLOListElement, roads: RoadRecord[], cb: RankingCallbacks) {
    list.innerHTML = '';
    for (const r of roads) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rank-row';
      btn.dataset.roadId = r.stat.id;
      btn.style.setProperty('--road-color', r.color);
      btn.style.setProperty('--rate', `${r.stat.reported_rate_pct}%`);
      const hint = STATUS_HINT[r.report.verification_status];
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label',
        `Hạng ${r.stat.rank}: ${r.stat.road_name}, tỷ lệ bản ghi ùn tắc ${fmtPct(r.stat.reported_rate_pct)}, ` +
        `${fmtInt(r.stat.congested_count)} trên ${fmtInt(r.stat.sample_count)} bản ghi${hint ? `, ${hint}` : ''}`);
      btn.innerHTML = `
        <span class="rank-no" aria-hidden="true">${String(r.stat.rank).padStart(2, '0')}</span>
        <span class="rank-name" aria-hidden="true">${escapeHtml(r.stat.road_name)}</span>
        <span class="rank-rate" aria-hidden="true">${fmtPct(r.stat.reported_rate_pct)}</span>
        <span class="rank-bar" aria-hidden="true"><span></span></span>
        <span class="rank-counts" aria-hidden="true">${fmtInt(r.stat.congested_count)} / ${fmtInt(r.stat.sample_count)} bản ghi${hint ? ` <em>· ${hint}</em>` : ''}</span>`;
      btn.addEventListener('click', () => cb.onSelect(r.stat.id));
      btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') cb.onHover(r.stat.id); });
      btn.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') cb.onHover(null); });
      btn.addEventListener('focus', () => cb.onHover(r.stat.id));
      btn.addEventListener('blur', () => cb.onHover(null));
      li.appendChild(btn);
      list.appendChild(li);
      this.rows.set(r.stat.id, btn);
    }
    // Phím mũi tên di chuyển giữa các dòng.
    list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const btns = [...this.rows.values()];
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      btns[Math.max(0, Math.min(btns.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    });
  }

  setSelected(id: string | null): void {
    for (const [rid, btn] of this.rows) {
      const on = rid === id;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    this.list.classList.toggle('has-selection', id !== null);
  }

  setHover(id: string | null): void {
    for (const [rid, btn] of this.rows) btn.classList.toggle('is-hover', rid === id);
  }

  scrollTo(id: string): void {
    this.rows.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
