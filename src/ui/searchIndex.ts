/**
 * Chỉ mục tìm kiếm tên đường — chỉ từ dữ liệu của dự án (top 10 + tuyến có dữ liệu), không gọi dịch vụ ngoài.
 * Hỗ trợ có dấu / không dấu, hoa / thường, gõ chưa hết tên, tiền tố "Đường".
 */
export interface SearchEntry {
  kind: 'top10' | 'explorer';
  id: string;
  name: string;
  /** Dòng phụ hiển thị dưới tên (hạng top 10, hoặc khu vực khi trùng tên). */
  hint: string;
}

/** "Đường Hòa Bình" → "hoa binh"; "Nguyễn Ðình Chiểu" (chữ Ð Eth) → "nguyen dinh chieu". */
export function foldVi(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐÐð]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^duong\s+/, '');
}

interface Indexed extends SearchEntry { folded: string; words: string[] }

export class SearchIndex {
  private items: Indexed[] = [];

  setEntries(entries: SearchEntry[]): void {
    this.items = entries.map((e) => {
      const folded = foldVi(e.name);
      return { ...e, folded, words: folded.split(' ') };
    });
  }

  /**
   * Thứ tự ưu tiên: khớp chính xác → bắt đầu bằng chuỗi tìm → một từ bắt đầu bằng chuỗi tìm → chứa chuỗi tìm.
   * Cùng mức: top 10 trước, rồi tên ngắn hơn, rồi theo bảng chữ cái.
   */
  search(query: string): SearchEntry[] {
    const q = foldVi(query);
    if (!q) return [];
    const scored: Array<{ e: Indexed; s: number }> = [];
    for (const e of this.items) {
      let s = -1;
      if (e.folded === q) s = 0;
      else if (e.folded.startsWith(q)) s = 1;
      else if (e.words.some((_w, i) => i > 0 && e.words.slice(i).join(' ').startsWith(q))) s = 2;
      else if (e.folded.includes(q)) s = 3;
      if (s >= 0) scored.push({ e, s });
    }
    scored.sort((a, b) => a.s - b.s
      || (a.e.kind === b.e.kind ? 0 : a.e.kind === 'top10' ? -1 : 1)
      || a.e.folded.length - b.e.folded.length
      || a.e.name.localeCompare(b.e.name, 'vi')
      || a.e.hint.localeCompare(b.e.hint, 'vi'));
    return scored.map(({ e }) => ({ kind: e.kind, id: e.id, name: e.name, hint: e.hint }));
  }
}
