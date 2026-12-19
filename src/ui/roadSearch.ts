/**
 * Thanh tìm kiếm tên đường (combobox ARIA). Khi chọn kết quả, gọi đúng hàm chọn tuyến hiện có
 * (cùng camera, hiệu ứng nâng, xe máy và panel như khi bấm trên bản đồ) — không có cơ chế riêng.
 */
import { escapeHtml } from './rankingPanel';
import { SearchIndex, type SearchEntry } from './searchIndex';

const NOT_FOUND = 'Không tìm thấy tuyến đường trong dữ liệu khảo sát';

export class RoadSearch {
  readonly el: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLUListElement;
  private readonly index = new SearchIndex();
  private results: SearchEntry[] = [];
  private active = -1;

  constructor(parent: HTMLElement, private readonly onPick: (e: SearchEntry) => void) {
    this.el = document.createElement('div');
    this.el.className = 'road-search';
    this.el.innerHTML = `
      <svg class="rs-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.6 10.6L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      <input type="search" class="rs-input" placeholder="Tìm kiếm tên đường..." autocomplete="off" spellcheck="false"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="rs-list" aria-label="Tìm kiếm tên đường trong dữ liệu khảo sát" />
      <ul class="rs-list" id="rs-list" role="listbox" aria-label="Kết quả tìm kiếm" hidden></ul>`;
    parent.appendChild(this.el);
    this.input = this.el.querySelector('input')!;
    this.list = this.el.querySelector('ul')!;

    this.input.addEventListener('input', () => this.update());
    this.input.addEventListener('focus', () => { if (this.input.value.trim()) this.update(); });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    // pointerdown (trước blur) để chọn được kết quả bằng chuột/chạm.
    this.list.addEventListener('pointerdown', (e) => {
      const li = (e.target as HTMLElement).closest('li[data-i]') as HTMLElement | null;
      if (!li) return;
      e.preventDefault();
      this.pick(Number(li.dataset.i));
    });
    document.addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target as Node)) this.close(); });
  }

  setEntries(entries: SearchEntry[]): void {
    this.index.setEntries(entries);
    if (!this.list.hidden) this.update();
  }

  private update(): void {
    const q = this.input.value;
    if (!q.trim()) { this.close(); return; }
    this.results = this.index.search(q);
    this.active = this.results.length ? 0 : -1;
    this.render();
  }

  private render(): void {
    if (!this.results.length) {
      this.list.innerHTML = `<li class="rs-empty" role="option" aria-disabled="true">${NOT_FOUND}</li>`;
    } else {
      this.list.innerHTML = this.results.map((r, i) => `
        <li id="rs-opt-${i}" role="option" data-i="${i}" data-kind="${r.kind}" aria-selected="${i === this.active}"${i === this.active ? ' class="is-active"' : ''}>
          <span class="rs-name">${escapeHtml(r.name)}</span><span class="rs-hint">${escapeHtml(r.hint)}</span>
        </li>`).join('');
    }
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
    this.syncActive();
  }

  private syncActive(): void {
    this.list.querySelectorAll('li[data-i]').forEach((li, i) => {
      const on = i === this.active;
      li.classList.toggle('is-active', on);
      li.setAttribute('aria-selected', String(on));
      if (on) (li as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
    if (this.active >= 0) this.input.setAttribute('aria-activedescendant', `rs-opt-${this.active}`);
    else this.input.removeAttribute('aria-activedescendant');
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      // Không để Escape lan lên document (ở đó Escape = bỏ chọn tuyến).
      e.stopPropagation();
      if (!this.list.hidden) this.close();
      else if (this.input.value) this.input.value = '';
      else this.input.blur();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.list.hidden) { this.update(); return; }
      if (!this.results.length) return;
      const n = this.results.length;
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      this.syncActive();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.list.hidden) this.update();
      if (this.results.length) this.pick(Math.max(0, this.active));
    }
  }

  private pick(i: number): void {
    const r = this.results[i];
    if (!r) return;
    this.input.value = r.name;
    this.close();
    this.input.blur();
    this.onPick(r);
  }

  close(): void {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  }
}
