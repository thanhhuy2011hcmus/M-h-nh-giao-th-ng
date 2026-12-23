/**
 * E2E cho "Xem điểm nghẽn thường xuyên" + chụp ảnh cho docs/screenshots/.
 *
 *   npm run build && node tests/e2e/hotspots.mjs [--no-shots]
 *
 * Tự chạy `vite preview` trên dist/ (cổng 4175). Kiểm tra: nút xuất hiện cho mỗi tuyến có dữ liệu, bật → chỉ còn
 * điểm nghẽn (mọi lớp tuyến ẩn, dải điểm nghẽn nâng, xe máy dừng), tắt → khôi phục đúng trạng thái cũ, đổi tuyến /
 * Tổng quan / Esc khi đang bật đều thoát chế độ sạch sẽ.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const shots = !process.argv.includes('--no-shots');
mkdirSync(SHOTS, { recursive: true });
const PORT = 4175;
const BASE = `http://localhost:${PORT}/`;
const server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 75; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* chờ */ } await new Promise((r) => setTimeout(r, 400)); }

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const settle = async (page, extra = 1500) => {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !window.__atlas.animating(), null, { timeout: 30000 });
  await page.waitForTimeout(extra);
};
const layerVis = (page) => page.evaluate(() => Object.fromEntries(window.__atlas.map.getStyle().layers
  .filter((l) => l.id.startsWith('atlas-')).map((l) => [l.id, window.__atlas.map.getLayoutProperty(l.id, 'visibility') ?? 'visible'])));

try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__atlas && window.__atlas.map.loaded() && window.__atlas.hotspotsLoaded(), null, { timeout: 60000 });
  await settle(page, 2500);
  const ids = await page.$$eval('.rank-row', (els) => els.map((e) => e.dataset.roadId));

  for (const [n, id] of ids.entries()) {
    await page.click(`.rank-row[data-road-id="${id}"]`);
    await settle(page, 1500);
    const before = await layerVis(page);
    const btn = await page.$('#detail [data-action="hotspots"]');
    check(`${id}: có nút "Xem điểm nghẽn thường xuyên"`, Boolean(btn));
    if (!btn) continue;
    await btn.click();
    await settle(page, 2500);
    const on = await page.evaluate((id) => ({
      mode: window.__atlas.hotspotMode(),
      pressed: document.querySelector('#detail [data-action="hotspots"]')?.getAttribute('aria-pressed'),
      rows: document.querySelectorAll('#detail .hs-list > div').length,
      labels: document.querySelectorAll('.hs-label').length,
      lift: window.__atlas.liftOf(id),
      rider: window.__atlas.rider().visible,
      legend: document.querySelector('#legend .lg-title')?.textContent ?? '',
    }), id);
    const vis = await layerVis(page);
    check(`${id}: bật chế độ`, on.mode === id && on.pressed === 'true' && on.rows > 0 && on.rows === on.labels, JSON.stringify(on));
    check(`${id}: mọi lớp tuyến bị ẩn, tuyến đã hạ, xe dừng`, Object.values(vis).every((v) => v === 'none') && on.lift < 0.01 && !on.rider);
    if (shots) await page.screenshot({ path: join(SHOTS, `diem-nghen-${String(n + 1).padStart(2, '0')}-${id}.png`) });
    await page.click('#detail [data-action="hotspots"]');
    await settle(page, 1200);
    const off = await page.evaluate((id) => ({
      mode: window.__atlas.hotspotMode(), lift: window.__atlas.liftOf(id), sel: window.__atlas.selected,
      legend: document.querySelector('#legend .lg-title')?.textContent ?? '', labels: document.querySelectorAll('.hs-label').length,
      ground: Boolean(window.__atlas.map.getLayer('hotspot-ground-line')),
    }), id);
    const visAfter = await layerVis(page);
    check(`${id}: tắt → khôi phục`, off.mode === null && off.sel === id && off.lift > 0.99 && off.labels === 0 && !off.ground
      && off.legend.startsWith('Tỷ lệ') && JSON.stringify(visAfter) === JSON.stringify(before), JSON.stringify(off));
  }

  // Đang bật mà đổi tuyến / về tổng quan / Esc → thoát sạch.
  await page.click('.rank-row[data-road-id="quoc-lo-1"]'); await settle(page, 800);
  await page.click('#detail [data-action="hotspots"]'); await settle(page, 800);
  await page.click('.rank-row[data-road-id="3-thang-2"]'); await settle(page, 1200);
  let st = await page.evaluate(() => ({ mode: window.__atlas.hotspotMode(), sel: window.__atlas.selected, l: window.__atlas.liftOf('3-thang-2'), labels: document.querySelectorAll('.hs-label').length, pressed: document.querySelector('#detail [data-action="hotspots"]')?.getAttribute('aria-pressed') }));
  check('Đổi tuyến khi đang bật → thoát chế độ, tuyến mới nâng bình thường', st.mode === null && st.sel === '3-thang-2' && st.l > 0.99 && st.labels === 0 && st.pressed === 'false', JSON.stringify(st));
  await page.click('#detail [data-action="hotspots"]'); await settle(page, 800);
  await page.click('#btn-overview'); await settle(page, 1200);
  st = await page.evaluate(() => ({ mode: window.__atlas.hotspotMode(), sel: window.__atlas.selected, vis: window.__atlas.visibleMeshes() }));
  const vis0 = await layerVis(page);
  check('Tổng quan khi đang bật → thoát, không còn mesh nào, lớp tuyến hiện lại', st.mode === null && st.sel === null && st.vis.length === 0 && vis0['atlas-roads-line'] === 'visible', JSON.stringify(st));
  await page.click('.rank-row[data-road-id="truong-dinh"]'); await settle(page, 800);
  await page.click('#detail [data-action="hotspots"]'); await settle(page, 800);
  await page.keyboard.press('Escape'); await settle(page, 1200);
  st = await page.evaluate(() => ({ mode: window.__atlas.hotspotMode(), sel: window.__atlas.selected }));
  check('Esc khi đang bật → thoát + bỏ chọn', st.mode === null && st.sel === null, JSON.stringify(st));
  check('Không có lỗi JS', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // Mobile: nút có trong bottom sheet, bật được.
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const mp = await m.newPage();
  await mp.goto(BASE);
  await mp.waitForFunction(() => window.__atlas && window.__atlas.map.loaded() && window.__atlas.hotspotsLoaded(), null, { timeout: 60000 });
  await settle(mp, 2000);
  await mp.tap('.rank-row[data-road-id="ly-thuong-kiet"]'); await settle(mp, 1500);
  await mp.evaluate(() => window.__atlas.setHotspots(true)); await settle(mp, 2000);
  st = await mp.evaluate(() => ({ mode: window.__atlas.hotspotMode(), labels: document.querySelectorAll('.hs-label').length }));
  check('Mobile: bật chế độ điểm nghẽn', st.mode === 'ly-thuong-kiet' && st.labels > 0, JSON.stringify(st));
  await m.close();
} finally {
  await browser.close();
  server.kill();
}
const fail = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - fail}/${results.length} kiểm tra đạt${shots ? `; ảnh lưu ở ${SHOTS}` : ''}`);
process.exit(fail ? 1 : 0);
