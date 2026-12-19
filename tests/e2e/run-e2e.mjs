/**
 * Kiểm thử E2E bằng Playwright (Chromium, WebGL qua SwiftShader khi không có GPU).
 *
 *   npm run build && npm run e2e
 *
 * Tự khởi động `vite preview` (cổng 4173) trên bản build dist/, chạy các kịch bản trong đề bài,
 * lưu ảnh chụp thật vào docs/screenshots/ và kết quả vào tests/e2e/output/results.json.
 * Thoát mã 1 nếu có kịch bản thất bại.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const OUT = join(ROOT, 'tests', 'e2e', 'output');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 4173);
const BASE = process.env.E2E_URL || `http://localhost:${PORT}/`;
const stats = JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'traffic_statistics.json'), 'utf8'));
const report = JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'road_geometry_report.json'), 'utf8'));
const fmtPct = (n) => `${new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}%`;
const fmtInt = (n) => new Intl.NumberFormat('vi-VN').format(n);

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function waitServer(url, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await fetch(url)).ok) return true; } catch { /* chưa lên */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

let server = null;
if (!process.env.E2E_URL) {
  const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  if (!(await waitServer(BASE))) {
    console.error('Không khởi động được vite preview — đã chạy `npm run build` chưa?');
    server.kill();
    process.exit(1);
  }
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function openPage(viewport = { width: 1920, height: 1080 }, opts = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: Boolean(opts.touch), isMobile: Boolean(opts.mobile), reducedMotion: opts.reducedMotion ?? 'no-preference' });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  if (opts.route) await opts.route(page);
  await page.goto(BASE, { waitUntil: 'load' });
  return { page, context, consoleErrors };
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__atlas && window.__atlas.map.loaded(), null, { timeout: 60000 });
  await settle(page);
}
async function settle(page, extra = 600) {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !window.__atlas.animating(), null, { timeout: 30000 });
  await page.waitForTimeout(extra);
}
const geomIds = new Set(report.roads.filter((r) => r.verification_status !== 'unavailable').map((r) => r.road_id));

try {
  // ------------------------------------------------------------ 1. mở trang
  const { page, consoleErrors } = await openPage();
  await waitReady(page);
  const rows = await page.$$eval('.rank-row', (els) => els.map((e) => ({ id: e.dataset.roadId, text: e.textContent.replace(/\s+/g, ' ').trim() })));
  record('1. Đúng 10 dòng xếp hạng', rows.length === 10, `${rows.length} dòng`);
  const sorted = [...stats.roads].sort((a, b) => a.rank - b.rank);
  const rowsOk = sorted.every((s, i) => rows[i]?.id === s.id && rows[i].text.includes(s.road_name)
    && rows[i].text.includes(fmtPct(s.reported_rate_pct)) && rows[i].text.includes(`${fmtInt(s.congested_count)} / ${fmtInt(s.sample_count)}`));
  record('1. Thứ hạng, tên, tỷ lệ, số đếm khớp B6', rowsOk);
  const canvasOk = await page.evaluate(() => {
    const c = document.querySelector('.maplibregl-canvas');
    return Boolean(c && c.width > 0 && c.height > 0);
  });
  record('1. Bản đồ có canvas WebGL, không trắng màn hình', canvasOk);
  const fits1080 = await page.evaluate(() => { const l = document.querySelector('#ranking'); return l.scrollHeight <= l.clientHeight + 1; });
  record('1. 1920×1080: đủ 10 dòng xếp hạng không cần cuộn', fits1080);
  await page.screenshot({ path: join(SHOTS, '01-overview-1920.png') });

  // ------------------------------------------------------------ 9. attribution + ghi chú
  const attrib = await page.textContent('.maplibregl-ctrl-attrib');
  record('9. Attribution OpenStreetMap hiển thị', /OpenStreetMap/.test(attrib || ''), (attrib || '').slice(0, 120));
  const method = await page.textContent('#method');
  record('9. Ghi chú: dữ liệu lịch sử + tỷ lệ bản ghi không phải tỷ lệ thời gian',
    /không phải tỷ lệ thời gian/.test(method || '') && /Dữ liệu lịch sử/.test(await page.textContent('.eyebrow')));
  const liveBadge = await page.$$eval('body *', (els) => els.some((e) => /real-?time|trực tiếp|LIVE/i.test(e.textContent || '') && e.children.length === 0));
  record('9. Không có badge real-time/live', !liveBadge);

  // ------------------------------------------------------------ 2. chọn từng tuyến
  const perRoad = [];
  for (const s of sorted) {
    await page.click(`.rank-row[data-road-id="${s.id}"]`);
    await settle(page, 300);
    const st = await page.evaluate((id) => ({
      selected: window.__atlas.selected, lift: window.__atlas.liftOf(id), visible: window.__atlas.visibleMeshes(),
      detail: document.querySelector('#detail')?.textContent?.replace(/\s+/g, ' ') ?? '',
      hidden: document.querySelector('#detail')?.hidden, pitch: window.__atlas.map.getPitch(), zoom: window.__atlas.map.getZoom(),
      bearing: window.__atlas.map.getBearing(),
    }), s.id);
    const hasGeom = geomIds.has(s.id);
    const detailOk = st.detail.includes(s.road_name) && st.detail.includes(fmtPct(s.reported_rate_pct))
      && st.detail.includes(fmtInt(s.congested_count)) && st.detail.includes(fmtInt(s.sample_count)) && st.detail.includes('velocity < 5 km/h');
    const ok = st.selected === s.id && !st.hidden && detailOk
      && (hasGeom ? (st.lift > 0.99 && st.visible.length === 1 && st.visible[0] === s.id) : st.visible.length === 0);
    perRoad.push({ id: s.id, ok, lift: +st.lift.toFixed(3), pitch: +st.pitch.toFixed(1), zoom: +st.zoom.toFixed(2), bearing: +st.bearing.toFixed(1) });
    if (['3-thang-2', 'quoc-lo-1', 'hem-373-ly-thuong-kiet', 'truong-dinh', 'vo-van-kiet'].includes(s.id)) {
      await page.screenshot({ path: join(SHOTS, `02-selected-${s.id}.png`) });
    }
  }
  record('2. Chọn cả 10 tuyến: nổi + camera + panel đúng số liệu', perRoad.every((r) => r.ok), JSON.stringify(perRoad));
  const bearings = new Set(perRoad.map((r) => Math.round(r.bearing)));
  const zooms = new Set(perRoad.map((r) => r.zoom.toFixed(1)));
  record('2. Camera không dùng một zoom/bearing cứng cho mọi tuyến', bearings.size > 3 && zooms.size > 3, `${bearings.size} bearing, ${zooms.size} zoom khác nhau`);
  const pitchOk = perRoad.every((r) => r.pitch >= 44 && r.pitch <= 66);
  record('2. Pitch trong khoảng 45–65°', pitchOk, perRoad.map((r) => r.pitch).join(', '));

  // ------------------------------------------------------------ 5. 3 Tháng 2
  await page.click('.rank-row[data-road-id="3-thang-2"]');
  await settle(page);
  const r32 = await page.evaluate(() => document.querySelector('#detail').textContent.replace(/\s+/g, ' '));
  record('5. 3 Tháng 2: hạng 8, 875/2.603, 33,62%', /Hạng 8 \/ 10/.test(r32) && r32.includes('875') && r32.includes('2.603') && r32.includes('33,62%'));
  // Hạ xuống: mesh nổi về 0 và biến mất → chỉ còn vết mặt đất (cùng toạ độ).
  await page.click('#btn-overview');
  await settle(page);
  const afterReset = await page.evaluate(() => ({ sel: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), lift: window.__atlas.liftOf('3-thang-2') }));
  record('5. Hạ 3 Tháng 2: mesh nổi về Z=0 và ẩn', afterReset.sel === null && afterReset.vis.length === 0 && afterReset.lift === 0, JSON.stringify(afterReset));

  // ------------------------------------------------------------ 3. chọn trực tiếp trên bản đồ
  const clickRoadAt = async (id, zoom) => {
    const fp = report.roads.find((r) => r.road_id === id).focus_point;
    await page.evaluate(([fp, zoom]) => window.__atlas.map.jumpTo({ center: fp, zoom, pitch: 0, bearing: 0 }), [fp, zoom]);
    await page.waitForTimeout(900);
    const pt = await page.evaluate((fp) => { const p = window.__atlas.map.project(fp); const r = document.querySelector('#map').getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, fp);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(200);
    return page.evaluate(() => window.__atlas.selected);
  };
  const sel32 = await clickRoadAt('3-thang-2', 14);
  record('3. Click trên bản đồ chọn đúng 3 Tháng 2', sel32 === '3-thang-2', `selected=${sel32}`);
  await page.keyboard.press('Escape');
  await settle(page);
  const selHem = await clickRoadAt('hem-373-ly-thuong-kiet', 17);
  record('6. Click Hẻm 373 (sát Lý Thường Kiệt) chọn đúng hẻm', selHem === 'hem-373-ly-thuong-kiet', `selected=${selHem}`);
  await page.keyboard.press('Escape');
  await settle(page);
  const selLtk = await clickRoadAt('ly-thuong-kiet', 16);
  record('3. Click Lý Thường Kiệt chọn đúng Lý Thường Kiệt', selLtk === 'ly-thuong-kiet', `selected=${selLtk}`);
  await page.keyboard.press('Escape');
  await settle(page);

  // ------------------------------------------------------------ 6. dữ liệu hẻm 373 / QL1
  const hem = report.roads.find((r) => r.road_id === 'hem-373-ly-thuong-kiet');
  const ltk = report.roads.find((r) => r.road_id === 'ly-thuong-kiet');
  record('6. Hẻm 373 không dùng way của Lý Thường Kiệt', !hem.osm_way_ids.some((w) => ltk.osm_way_ids.includes(w)),
    `${hem.osm_way_ids.length} way hẻm, ${hem.reference_length_m} m vs ${ltk.reference_length_m} m`);
  const ql1 = report.roads.find((r) => r.road_id === 'quoc-lo-1');
  const [w, s, e, n] = ql1.bounds;
  record('6. Quốc Lộ 1: ambiguous_reference, nằm trong vùng khảo sát mở rộng hợp lý',
    ql1.verification_status === 'ambiguous_reference' && w > 106.5 && e < 106.85 && s > 10.65 && n < 10.95, `bounds ${ql1.bounds.join(', ')}`);

  // ------------------------------------------------------------ 4. đổi nhanh khi animation đang chạy
  for (const id of ['truong-dinh', 'vo-van-kiet', '3-thang-2', 'nguyen-kiem']) {
    await page.click(`.rank-row[data-road-id="${id}"]`);
    await page.waitForTimeout(140);
  }
  const mid = await page.evaluate(() => window.__atlas.visibleMeshes());
  await settle(page);
  const after4 = await page.evaluate(() => ({ sel: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), pressed: [...document.querySelectorAll('.rank-row[aria-pressed="true"]')].map((e) => e.dataset.roadId) }));
  record('4. Đổi nhanh 4 tuyến: chỉ tuyến cuối còn nổi', after4.sel === 'nguyen-kiem' && after4.vis.join() === 'nguyen-kiem' && after4.pressed.join() === 'nguyen-kiem',
    `giữa chừng: [${mid}] → cuối: ${JSON.stringify(after4)}`);
  await page.click('#btn-overview');
  await settle(page);
  const reset4 = await page.evaluate(() => ({ sel: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), detailHidden: document.querySelector('#detail').hidden, pressed: document.querySelectorAll('.rank-row[aria-pressed="true"]').length }));
  record('4. Reset: không còn mesh nổi, UI về tổng quan', reset4.sel === null && reset4.vis.length === 0 && reset4.detailHidden && reset4.pressed === 0, JSON.stringify(reset4));

  // ------------------------------------------------------------ 10. rò rỉ khi đổi tuyến lặp lại
  const g0 = await page.evaluate(() => window.__atlas.gpuStats());
  const heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const cycle = ['truong-dinh', 'quoc-lo-1', 'hem-373-ly-thuong-kiet', '3-thang-2', 'vo-van-kiet'];
  for (let i = 0; i < 30; i++) {
    await page.click(`.rank-row[data-road-id="${cycle[i % cycle.length]}"]`);
    await page.waitForTimeout(120);
  }
  await settle(page);
  await page.click('#btn-overview');
  await settle(page);
  const g1 = await page.evaluate(() => window.__atlas.gpuStats());
  const heap1 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  record('10. 30 lần đổi tuyến: số đối tượng scene/geometry/program không tăng',
    g0.sceneChildren === g1.sceneChildren && g1.geometries <= g0.geometries + 0 && g1.programs <= Math.max(g0.programs, 3),
    `trước ${JSON.stringify(g0)} → sau ${JSON.stringify(g1)}; JS heap ${heap0 ? (heap0 / 1e6).toFixed(1) : '?'} MB → ${heap1 ? (heap1 / 1e6).toFixed(1) : '?'} MB (chỉ tham khảo)`);

  // ------------------------------------------------------------ 7. bàn phím, fullscreen, resize
  await page.focus('.rank-row[data-road-id="truong-dinh"]');
  await page.keyboard.press('ArrowDown');
  const focused = await page.evaluate(() => document.activeElement?.dataset?.roadId);
  await page.keyboard.press('Enter');
  await settle(page, 200);
  const kbSel = await page.evaluate(() => window.__atlas.selected);
  await page.keyboard.press('Escape');
  await settle(page, 200);
  const kbEsc = await page.evaluate(() => window.__atlas.selected);
  record('7. Bàn phím: mũi tên + Enter chọn, Escape bỏ chọn', focused === 'nguyen-thi-minh-khai' && kbSel === 'nguyen-thi-minh-khai' && kbEsc === null, `focus=${focused}, chọn=${kbSel}, sau Esc=${kbEsc}`);
  // Chuyển fullscreen của Chromium headless có thể mất ~1 s: chờ theo trạng thái thay vì thời gian cố định.
  // Không chụp ảnh khi đang fullscreen: thao tác chụp làm Chromium thoát fullscreen.
  const waitCls = (on) => page.waitForFunction((on) => document.querySelector('#app').classList.contains('is-presenting') === on, on, { timeout: 4000 }).then(() => true, () => false);
  await page.click('#btn-present');
  const presenting = await waitCls(true);
  await page.waitForTimeout(1200);
  await page.click('#btn-present');
  const notPresenting = await waitCls(false);
  await page.waitForTimeout(1200);
  record('7. Nút trình chiếu bật/tắt được', presenting && notPresenting, `bật=${presenting}, tắt=${notPresenting}`);
  await page.click('#btn-region');
  await settle(page);
  const regionOk = await page.evaluate(() => {
    const b = window.__atlas.map.getBounds();
    return b.getWest() < 106.6 && b.getEast() > 106.79 && b.getNorth() > 10.87;
  });
  record('7. "Toàn vùng" bao trọn tuyến dài Quốc Lộ 1', regionOk);
  await page.screenshot({ path: join(SHOTS, '03-region-view.png') });

  for (const [vw, vh] of [[1440, 900], [1280, 720]]) {
    await page.setViewportSize({ width: vw, height: vh });
    await page.click('#btn-overview');
    await settle(page);
    await page.click('.rank-row[data-road-id="3-thang-2"]');
    await settle(page);
    const lay = await page.evaluate(() => {
      const rail = document.querySelector('.rail').getBoundingClientRect();
      const det = document.querySelector('#detail').getBoundingClientRect();
      const list = document.querySelector('#ranking');
      const overflowX = document.documentElement.scrollWidth > window.innerWidth;
      // Cả 10 dòng nằm trong vùng nhìn thấy của danh sách, không cần cuộn.
      const allRowsFit = list.scrollHeight <= list.clientHeight + 1;
      // Panel chi tiết không che tâm khung nhìn bản đồ (nơi camera đặt tuyến được chọn).
      const stage = document.querySelector('#stage').getBoundingClientRect();
      const cx = stage.left + (stage.width - det.width - 32) / 2;
      const detailClearOfCenter = det.left > cx;
      return { railW: Math.round(rail.width), detW: Math.round(det.width), allRowsFit, overflowX, mapShare: +((window.innerWidth - rail.width) / window.innerWidth).toFixed(2), detailClearOfCenter };
    });
    await page.screenshot({ path: join(SHOTS, `04-${vw}x${vh}-3-thang-2.png`) });
    record(`7. Responsive ${vw}×${vh}: không tràn ngang, bản đồ ≥ 70%, đủ 10 dòng không cuộn, panel không che tuyến`,
      !lay.overflowX && lay.mapShare >= 0.7 && lay.allRowsFit && lay.detailClearOfCenter, JSON.stringify(lay));
  }
  record('1. Không có lỗi console (desktop)', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
  await page.context().close();

  // ------------------------------------------------------------ 7. mobile
  {
    const { page: m, consoleErrors: mErr } = await openPage({ width: 390, height: 844 }, { touch: true, mobile: true });
    await waitReady(m);
    await m.screenshot({ path: join(SHOTS, '05-mobile-overview.png') });
    await m.tap('.rank-row[data-road-id="3-thang-2"]');
    await settle(m);
    const ms = await m.evaluate(() => ({ sel: window.__atlas.selected, overflowX: document.documentElement.scrollWidth > window.innerWidth, lift: window.__atlas.liftOf('3-thang-2') }));
    await m.screenshot({ path: join(SHOTS, '06-mobile-selected-3-thang-2.png') });
    record('7. Mobile 390×844: chạm chọn tuyến, không tràn ngang', ms.sel === '3-thang-2' && !ms.overflowX && ms.lift > 0.99, JSON.stringify(ms));
    record('7. Không có lỗi console (mobile)', mErr.length === 0, mErr.slice(0, 3).join(' | '));
    await m.context().close();
  }

  // ------------------------------------------------------------ reduced motion
  {
    const { page: rm } = await openPage({ width: 1440, height: 900 }, { reducedMotion: 'reduce' });
    await waitReady(rm);
    await rm.click('.rank-row[data-road-id="truong-dinh"]');
    await rm.waitForTimeout(120);
    const st = await rm.evaluate(() => ({ lift: window.__atlas.liftOf('truong-dinh'), moving: window.__atlas.map.isMoving() }));
    record('7. prefers-reduced-motion: nâng và chuyển camera tức thời', st.lift === 1 && !st.moving, JSON.stringify(st));
    await rm.context().close();
  }

  // ------------------------------------------------------------ 8. lỗi mạng / dữ liệu
  {
    const { page: off, consoleErrors: offErr } = await openPage({ width: 1440, height: 900 }, {
      route: (p) => p.route(/openfreemap\.org|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort('internetdisconnected')),
    });
    await off.waitForFunction(() => window.__atlas && window.__atlas.usingFallback(), null, { timeout: 30000 });
    await off.waitForFunction(() => window.__atlas.map.loaded(), null, { timeout: 30000 });
    await off.waitForTimeout(1500);
    const noticeVisible = await off.isVisible('#notice');
    await off.click('.rank-row[data-road-id="3-thang-2"]');
    await settle(off);
    const offSel = await off.evaluate(() => ({ sel: window.__atlas.selected, lift: window.__atlas.liftOf('3-thang-2') }));
    await off.screenshot({ path: join(SHOTS, '08-offline-fallback.png') });
    record('8. Mất bản đồ nền: cảnh báo + chế độ tối giản, tuyến local vẫn chọn/nổi được', noticeVisible && offSel.sel === '3-thang-2' && offSel.lift > 0.99, JSON.stringify(offSel));
    void offErr;
    await off.context().close();
  }
  {
    const { page: ng } = await openPage({ width: 1440, height: 900 }, {
      route: (p) => p.route(/roads\.geojson/, (r) => r.fulfill({ status: 404, body: 'not found' })),
    });
    await waitReady(ng);
    const hints = await ng.$$eval('.rank-counts em', (els) => els.length);
    await ng.click('.rank-row[data-road-id="truong-dinh"]');
    await ng.waitForTimeout(500);
    const st = await ng.evaluate(() => ({ sel: window.__atlas.selected, warn: Boolean(document.querySelector('.d-warn')), vis: window.__atlas.visibleMeshes() }));
    await ng.screenshot({ path: join(SHOTS, '09-missing-geometry.png') });
    record('8. Thiếu hình học: 10 tuyến đánh dấu, vẫn mở thống kê, không vẽ tuyến giả', hints === 10 && st.sel === 'truong-dinh' && st.warn && st.vis.length === 0, JSON.stringify({ hints, ...st }));
    await ng.context().close();
  }
  {
    const { page: bad } = await openPage({ width: 1280, height: 720 }, {
      route: (p) => p.route(/traffic_statistics\.json/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"roads": [broken' })),
    });
    await bad.waitForSelector('#loading-retry:not([hidden])', { timeout: 15000 });
    const msg = await bad.textContent('#loading-text');
    const rowsBad = await bad.$$eval('.rank-row', (e) => e.length);
    record('8. JSON thống kê lỗi: thông báo + nút thử lại, không hiển thị số liệu', rowsBad === 0 && /JSON/.test(msg || ''), msg);
    await bad.context().close();
  }
} catch (e) {
  record('Lỗi không mong đợi khi chạy E2E', false, e.stack || String(e));
} finally {
  await browser.close();
  server?.kill();
}

const passed = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ ran_at: new Date().toISOString(), base: BASE, passed, total: results.length, results }, null, 2));
console.log(`\n${passed}/${results.length} kiểm tra đạt`);
process.exit(passed === results.length ? 0 : 1);
