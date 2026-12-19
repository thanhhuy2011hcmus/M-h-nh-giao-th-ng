/**
 * So sánh điểm ảnh hai thư mục ảnh chụp cùng tên (baseline ↔ sau nâng cấp). Dùng canvas trong Chromium
 * (không thêm thư viện). Xuất ảnh diff (điểm khác tô hồng trên nền mờ) và thống kê.
 *
 *   node tests/e2e/diff.mjs <thư-mục-baseline> <thư-mục-mới> <thư-mục-diff>
 *
 * Một điểm ảnh được tính là khác khi chênh lệch lớn nhất giữa các kênh > 24/255 (bỏ qua nhiễu khử răng cưa).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const [a, b, out] = process.argv.slice(2).map((p) => resolve(p));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');
const results = [];
for (const f of readdirSync(a).filter((x) => x.endsWith('.png'))) {
  let bb;
  try { bb = readFileSync(join(b, f)); } catch { results.push({ file: f, missing: true }); continue; }
  const aa = readFileSync(join(a, f));
  const r = await page.evaluate(async ([A, B]) => {
    const load = (b64) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = `data:image/png;base64,${b64}`; });
    const [ia, ib] = await Promise.all([load(A), load(B)]);
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
    const c = document.getElementById('c'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.drawImage(ia, 0, 0); const da = x.getImageData(0, 0, w, h).data;
    x.clearRect(0, 0, w, h); x.drawImage(ib, 0, 0); const db = x.getImageData(0, 0, w, h);
    const d = db.data;
    let diff = 0, minX = w, minY = h, maxX = -1, maxY = -1;
    // bảng chia vùng: rail trái (0..rail), bản đồ, panel phải
    for (let i = 0; i < d.length; i += 4) {
      const m = Math.max(Math.abs(da[i] - d[i]), Math.abs(da[i + 1] - d[i + 1]), Math.abs(da[i + 2] - d[i + 2]));
      const p = i / 4, px = p % w, py = (p / w) | 0;
      if (m > 24) {
        diff++; d[i] = 255; d[i + 1] = 40; d[i + 2] = 160; d[i + 3] = 255;
        if (px < minX) minX = px; if (py < minY) minY = py; if (px > maxX) maxX = px; if (py > maxY) maxY = py;
      } else { d[i] = da[i] * 0.25; d[i + 1] = da[i + 1] * 0.25; d[i + 2] = da[i + 2] * 0.25; d[i + 3] = 255; }
    }
    x.putImageData(db, 0, 0);
    return { w, h, diff, pct: +(100 * diff / (w * h)).toFixed(3), bbox: maxX >= 0 ? [minX, minY, maxX, maxY] : null, png: c.toDataURL('image/png').split(',')[1], sizeMatch: ia.width === ib.width && ia.height === ib.height };
  }, [aa.toString('base64'), bb.toString('base64')]);
  writeFileSync(join(out, f), Buffer.from(r.png, 'base64'));
  delete r.png;
  results.push({ file: f, ...r });
  console.log(`${f}: ${r.pct}% điểm ảnh khác, vùng ${JSON.stringify(r.bbox)}`);
}
writeFileSync(join(out, 'diff_summary.json'), JSON.stringify(results, null, 2));
await browser.close();
