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

  // ============================================================ NÂNG CẤP: rider + Road Explorer
  const roadsGeo = JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'roads.geojson'), 'utf8'));
  const distToRoadM = (ll, id) => {
    const f = roadsGeo.features.find((x) => x.id === id);
    const kx = 111320 * Math.cos((ll[1] * Math.PI) / 180), ky = 110574;
    let best = Infinity;
    for (const l of f.geometry.coordinates) for (let i = 1; i < l.length; i++) {
      const ax = (l[i - 1][0] - ll[0]) * kx, ay = (l[i - 1][1] - ll[1]) * ky, bx = (l[i][0] - ll[0]) * kx, by = (l[i][1] - ll[1]) * ky;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  };
  {
    const { page: u, consoleErrors: uErr } = await openPage({ width: 1920, height: 1080 });
    await waitReady(u);
    // U1. Rider trên cả 10 tuyến: xuất hiện sau khi nâng xong, nằm trên hình học tuyến (sai lệch ngang ≤ 3 m), z > 0 (mặt nổi)
    const per = [];
    for (const s of sorted) {
      await u.click(`.rank-row[data-road-id="${s.id}"]`);
      await settle(u, 300);
      // SwiftShader (GPU giả lập bằng CPU) có thể không vẽ khung hình vài giây — đợi khung hình đầu có xe.
      await u.waitForFunction((id) => { const r = window.__atlas.rider(); return r.activeId === id && r.visible; }, s.id, { timeout: 10000 }).catch(() => {});
      const r = await u.evaluate(() => window.__atlas.rider());
      const panel = await u.textContent('#detail');
      const d = r.lngLat ? distToRoadM(r.lngLat, s.id) : null;
      per.push({ id: s.id, visible: r.visible, active: r.activeId, onRoad_m: d === null ? null : +d.toFixed(2), z: r.world ? +r.world.z.toFixed(1) : null, progress: +r.progress.toFixed(4), panelUnchanged: !/Vận tốc trung bình/.test(panel) && panel.includes(fmtPct(s.reported_rate_pct)) });
      if (s.id === 'truong-dinh') await u.screenshot({ path: join(SHOTS, '11-rider-truong-dinh.png') });
    }
    record('U1. Rider xuất hiện trên phần nổi của cả 10 tuyến, panel top 10 không đổi',
      per.every((p) => p.visible && p.active === p.id && p.onRoad_m !== null && p.onRoad_m <= 3 && p.z > 0 && p.panelUnchanged), JSON.stringify(per));

    // U2. Lifecycle: đổi nhanh → đúng 1 rider; Tổng quan/Toàn vùng/Esc → ẩn ngay
    for (const id of ['truong-dinh', '3-thang-2', 'hem-373-ly-thuong-kiet']) { await u.click(`.rank-row[data-road-id="${id}"]`); await u.waitForTimeout(150); }
    await settle(u, 800);
    const one = await u.evaluate(() => ({ r: window.__atlas.rider(), vis: window.__atlas.visibleMeshes() }));
    await u.click('#btn-region');
    await u.waitForTimeout(60);
    const afterRegion = await u.evaluate(() => window.__atlas.rider());
    await u.click('#btn-overview');
    await u.waitForTimeout(60);
    const afterReset = await u.evaluate(() => window.__atlas.rider());
    record('U2. Đổi nhanh 3 tuyến → 1 rider/1 đường nổi; Toàn vùng & Tổng quan ẩn rider ngay',
      one.r.activeId === 'hem-373-ly-thuong-kiet' && one.vis.join() === 'hem-373-ly-thuong-kiet' && !afterRegion.visible && afterRegion.activeId === null && !afterReset.visible,
      JSON.stringify({ active: one.r.activeId, vis: one.vis, afterRegion: afterRegion.activeId, afterReset: afterReset.visible }));
    await settle(u, 400);

    // U3. Pan/zoom không reset xe
    await u.click('.rank-row[data-road-id="truong-dinh"]');
    await settle(u, 1500);
    const p0 = await u.evaluate(() => window.__atlas.rider().elapsedMs);
    await u.evaluate(() => window.__atlas.map.zoomTo(window.__atlas.map.getZoom() + 0.6, { duration: 0 }));
    await u.mouse.move(1000, 600); await u.mouse.down(); await u.mouse.move(900, 560, { steps: 5 }); await u.mouse.up();
    await u.waitForTimeout(500);
    const p1 = await u.evaluate(() => ({ e: window.__atlas.rider().elapsedMs, a: window.__atlas.rider().activeId }));
    record('U3. Pan/zoom không reset lượt chạy', p1.a === 'truong-dinh' && p1.e > p0, `trước ${p0.toFixed(0)} ms → sau ${p1.e.toFixed(0)} ms`);

    // U3b. Ẩn/hiện panel: độc lập với X; không đổi lựa chọn, độ nâng, camera hay hành trình của xe
    // (chọn lại tuyến để bắt đầu lượt 30 s mới — bước pan/zoom ở trên có thể đã dùng hết lượt cũ)
    await u.click('#btn-overview');
    await settle(u, 300);
    await u.click('.rank-row[data-road-id="truong-dinh"]');
    await settle(u, 300);
    await u.waitForFunction(() => { const r = window.__atlas.rider(); return r.activeId === 'truong-dinh' && r.visible; }, null, { timeout: 10000 });
    const snap = () => u.evaluate(() => {
      const m = window.__atlas.map, c = m.getCenter(), d = document.querySelector('#detail');
      const rv = document.querySelector('.detail-reveal');
      return { sel: window.__atlas.selected, lift: window.__atlas.liftOf('truong-dinh'), cam: [c.lng.toFixed(6), c.lat.toFixed(6), m.getZoom().toFixed(4), m.getPitch().toFixed(2), m.getBearing().toFixed(2)].join(','),
        r: window.__atlas.rider(), collapsed: d.classList.contains('is-collapsed'), panelVisible: getComputedStyle(d).visibility !== 'hidden' && !d.hidden,
        reveal: rv && !rv.hidden ? rv.getBoundingClientRect().toJSON() : null, text: d.textContent.replace(/\s+/g, ' ').trim() };
    });
    const s0 = await snap();
    await u.click('#detail [data-action="collapse"]');
    // Chờ theo trạng thái (SwiftShader có thể dừng khung hình khiến transition CSS chạy trễ).
    await u.waitForFunction(() => getComputedStyle(document.querySelector('#detail')).visibility === 'hidden', null, { timeout: 8000 }).catch(() => {});
    const s1 = await snap();
    const ctrl = await u.evaluate(() => document.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect().toJSON());
    const overlap = s1.reveal && !(s1.reveal.right <= ctrl.left || s1.reveal.left >= ctrl.right || s1.reveal.bottom <= ctrl.top || s1.reveal.top >= ctrl.bottom);
    await u.screenshot({ path: join(SHOTS, '14-panel-hidden-truong-dinh.png') });
    await u.waitForTimeout(1500);
    await u.click('.detail-reveal');
    await u.waitForFunction(() => getComputedStyle(document.querySelector('#detail')).opacity === '1', null, { timeout: 8000 }).catch(() => {});
    const s2 = await snap();
    record('U3b. Ẩn thông tin → panel ẩn, nút "Hiện thông tin" không che điều khiển bản đồ; tuyến vẫn nổi, camera giữ nguyên, xe tiếp tục; Hiện lại → nội dung y nguyên',
      s1.collapsed && !s1.panelVisible && s1.reveal && !overlap && s1.sel === 'truong-dinh' && s1.lift === 1 && s1.cam === s0.cam
      && s1.r.activeId === 'truong-dinh' && s1.r.visible && s2.r.elapsedMs > s1.r.elapsedMs && s1.r.elapsedMs > s0.r.elapsedMs
      && !s2.collapsed && s2.panelVisible && !s2.reveal && s2.text === s0.text && s2.cam === s0.cam && s2.sel === 'truong-dinh',
      JSON.stringify({ elapsed: [s0.r.elapsedMs, s1.r.elapsedMs, s2.r.elapsedMs].map((x) => Math.round(x)), cam: s1.cam === s0.cam && s2.cam === s0.cam, reveal: s1.reveal, overlap }));
    // X vẫn hoạt động như cũ (bỏ chọn), kể cả sau khi ẩn/hiện
    await u.click('#detail [data-action="close"]');
    await settle(u, 300);
    const afterX = await u.evaluate(() => ({ sel: window.__atlas.selected, hidden: document.querySelector('#detail').hidden, reveal: !document.querySelector('.detail-reveal').hidden, rider: window.__atlas.rider().activeId }));
    record('U3c. Nút X giữ nguyên chức năng (bỏ chọn, ẩn panel, dừng xe), không để lại nút "Hiện thông tin"',
      afterX.sel === null && afterX.hidden && !afterX.reveal && afterX.rider === null, JSON.stringify(afterX));

    // U4. Explorer
    const xIds = await u.evaluate(() => window.__atlas.explorerIds());
    if (!xIds.length) {
      record('U4. Explorer: chưa có dữ liệu (lớp mới không chạy, top 10 vẫn hoạt động)', true, '0 tuyến');
    } else {
      await u.keyboard.press('Escape');
      await settle(u, 300);
      // chọn một tuyến explorer có đoạn đủ dài, cách xa mọi tuyến top 10
      const cand = await u.evaluate(([ids]) => {
        for (const id of ids) {
          const r = window.__atlas.explorerRoad(id);
          const l = r.coordinates.reduce((a, b) => (b.length > a.length ? b : a));
          if (l.length < 3) continue;
          const m = l[Math.floor(l.length / 2)];
          return { id, name: r.name, mean: r.mean, pt: m };
        }
        return null;
      }, [xIds.slice(0, 400)]);
      const tryPoint = async (pt) => {
        await u.evaluate((pt) => window.__atlas.map.jumpTo({ center: pt, zoom: 17, pitch: 0, bearing: 0 }), pt);
        await u.waitForTimeout(1500);
        return u.evaluate((pt) => { const q = window.__atlas.map.project(pt); const r = document.querySelector('#map').getBoundingClientRect(); return { x: q.x + r.left, y: q.y + r.top }; }, pt);
      };
      const sp = await tryPoint(cand.pt);
      await u.mouse.move(sp.x, sp.y);
      await u.waitForTimeout(250);
      const hov = await u.evaluate(() => window.__atlas.hovered());
      await u.mouse.move(sp.x + 160, sp.y + 140);
      await u.waitForTimeout(250);
      const hovOff = await u.evaluate(() => window.__atlas.hovered());
      record('U4. Hover tuyến có dữ liệu → sáng đúng tuyến; rời chuột → tắt; không mở panel/nâng',
        hov.explorer === cand.id && hovOff.explorer !== cand.id && (await u.evaluate(() => document.querySelector('#detail').hidden && window.__atlas.visibleMeshes().length === 0)),
        JSON.stringify({ id: cand.id, hov, hovOff }));
      await u.mouse.click(sp.x, sp.y);
      await settle(u, 1500);
      const xs = await u.evaluate(() => ({ sel: window.__atlas.selectedExplorer, top: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider(), panel: document.querySelector('#detail').textContent.replace(/\s+/g, ' ').trim(), pressed: document.querySelectorAll('.rank-row[aria-pressed="true"]').length }));
      const expectKmh = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(cand.mean) + ' km/h';
      const panelOk = xs.panel.includes(cand.name) && xs.panel.includes(expectKmh) && !/Hạng|%|bản ghi|ùn tắc|Tổng|km\b(?!\/h)|giây|phút/.test(xs.panel.replace('Màu xanh chỉ đánh dấu tuyến đang được chọn, không thể hiện mức độ ùn tắc hay tốc độ tốt.', ''));
      await u.screenshot({ path: join(SHOTS, '12-explorer-selected.png') });
      record('U5. Click tuyến explorer → nổi xanh + rider; panel chỉ có tên + vận tốc trung bình; sidebar không active',
        xs.sel === cand.id && xs.top === null && xs.vis.join() === `x:${cand.id}` && xs.r.activeId === `x:${cand.id}` && xs.r.visible && panelOk && xs.pressed === 0,
        JSON.stringify({ ...xs, panel: xs.panel.slice(0, 160), expectKmh }));
      // Ẩn/hiện cũng áp dụng cho tuyến xanh
      const xr0 = await u.evaluate(() => window.__atlas.rider().elapsedMs);
      await u.click('#detail [data-action="collapse"]');
      await u.waitForTimeout(400);
      const xh = await u.evaluate(() => ({ c: document.querySelector('#detail').classList.contains('is-collapsed'), sel: window.__atlas.selectedExplorer, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider() }));
      await u.screenshot({ path: join(SHOTS, '15-panel-hidden-explorer.png') });
      await u.click('.detail-reveal');
      await u.waitForTimeout(400);
      const xs2 = await u.evaluate(() => document.querySelector('#detail').textContent.replace(/\s+/g, ' ').trim());
      record('U5b. Ẩn/hiện panel trên tuyến xanh: vẫn chọn, vẫn nổi, xe tiếp tục, nội dung y nguyên',
        xh.c && xh.sel === cand.id && xh.vis.join() === `x:${cand.id}` && xh.r.visible && xh.r.elapsedMs > xr0 && xs2 === xs.panel, JSON.stringify({ ...xh, r: xh.r.elapsedMs }));
      // chuỗi top10 → explorer → top10 → Esc
      await u.click('.rank-row[data-road-id="to-hien-thanh"]');
      await settle(u, 1200);
      const back = await u.evaluate(() => ({ sel: window.__atlas.selectedExplorer, top: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider().activeId, panel: document.querySelector('#detail').textContent }));
      await u.evaluate((id) => window.__atlas.selectExplorer(id), cand.id);
      await u.waitForTimeout(200);
      await u.keyboard.press('Escape');
      await settle(u, 600);
      const end = await u.evaluate(() => ({ sel: window.__atlas.selectedExplorer, top: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider(), hidden: document.querySelector('#detail').hidden }));
      record('U6. Chuỗi explorer → top 10 → explorer → Esc: không sót đường nổi, highlight hay rider',
        back.sel === null && back.top === 'to-hien-thanh' && back.vis.join() === 'to-hien-thanh' && back.r === 'to-hien-thanh' && /27,92%/.test(back.panel)
        && end.sel === null && end.top === null && end.vis.length === 0 && !end.r.visible && end.hidden,
        JSON.stringify({ back: { ...back, panel: undefined }, end }));
      // hover vùng không có dữ liệu
      await u.evaluate(() => window.__atlas.map.jumpTo({ center: [106.74, 10.70], zoom: 15 }));
      await u.waitForTimeout(800);
      await u.mouse.move(1100, 540);
      await u.waitForTimeout(250);
      const none = await u.evaluate(() => window.__atlas.hovered());
      record('U7. Hover nơi không có tuyến dữ liệu: không hiệu ứng', none.explorer === null && none.top10 === null, JSON.stringify(none));
    }
    record('U. Không có lỗi console (nâng cấp)', uErr.length === 0, uErr.slice(0, 4).join(' | '));
    await u.context().close();
  }

  // ============================================================ TÌM KIẾM + PHẠM VI KHẢO SÁT
  {
    const { page: s, consoleErrors: sErr } = await openPage({ width: 1920, height: 1080 });
    await s.waitForFunction(() => window.__atlas && window.__atlas.map.loaded() && window.__atlas.explorerIds().length > 0, null, { timeout: 60000 });
    await settle(s, 800);
    const listNames = () => s.$$eval('.rs-list li[data-i] .rs-name', (els) => els.map((e) => e.textContent));
    const typeQ = async (q) => { await s.fill('.rs-input', q); await s.waitForTimeout(250); };
    const visibleRows = () => s.evaluate(() => { const l = document.querySelector('.rs-list'); return l.hidden ? 0 : Math.round(l.clientHeight / 46); });

    // S1. Tìm kiếm không dấu / có dấu / không tồn tại
    await typeQ('Truong Dinh');
    const r1 = await listNames();
    await typeQ('Hoa Binh');
    const r2 = await listNames();
    await typeQ('nguyen');
    const rows6 = await visibleRows();
    const nAll = (await listNames()).length;
    await typeQ('Duong khong ton tai xyz');
    const nf = await s.textContent('.rs-list');
    record('S1. "Truong Dinh" → Trương Định; "Hoa Binh" → Hòa Bình; không tồn tại → thông báo; tối đa 6 dòng hiển thị',
      r1[0] === 'Trương Định' && r2.length >= 1 && r2.every((x) => /^Ho(à|a)\s?Bình$|^Hòa Bình$/.test(x.normalize('NFC'))) && /Không tìm thấy tuyến đường trong dữ liệu khảo sát/.test(nf) && nAll > 6 && rows6 <= 6,
      JSON.stringify({ r1: r1.slice(0, 3), r2, nguyen: { total: nAll, visibleRows: rows6 } }));

    // S2. Bàn phím: ↓ + Enter chọn top 10; Escape trong ô tìm kiếm chỉ đóng danh sách (không bỏ chọn tuyến)
    await typeQ('truong dinh');
    await s.keyboard.press('Enter');
    await settle(s, 300);
    await s.waitForFunction(() => { const r = window.__atlas.rider(); return r.activeId === 'truong-dinh' && r.visible; }, null, { timeout: 15000 }).catch(() => {});
    const a = await s.evaluate(() => ({ sel: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider(), panel: document.querySelector('#detail').textContent, listHidden: document.querySelector('.rs-list').hidden, pressed: [...document.querySelectorAll('.rank-row[aria-pressed="true"]')].map((e) => e.dataset.roadId) }));
    await typeQ('Hoa');
    await s.keyboard.press('Escape');
    const afterEsc = await s.evaluate(() => ({ sel: window.__atlas.selected, listHidden: document.querySelector('.rs-list').hidden }));
    record('S2. Chọn kết quả top 10 (Enter) → nâng + camera + xe + panel 83,43%; Escape chỉ đóng gợi ý',
      a.sel === 'truong-dinh' && a.vis.join() === 'truong-dinh' && a.r.visible && /83,43%/.test(a.panel) && a.listHidden && a.pressed.join() === 'truong-dinh' && afterEsc.sel === 'truong-dinh' && afterEsc.listHidden,
      JSON.stringify({ sel: a.sel, vis: a.vis, rider: a.r.visible, afterEsc }));

    // S3. Chọn kết quả ngoài top 10 bằng chuột (Hòa Bình)
    await typeQ('Hoa Binh');
    const hb = await s.$$eval('.rs-list li[data-i]', (els) => els.map((e) => ({ kind: e.dataset.kind, name: e.querySelector('.rs-name').textContent })));
    const idx = hb.findIndex((x) => x.name === 'Hòa Bình');
    await s.click(`.rs-list li[data-i="${idx}"]`);
    await settle(s, 300);
    await s.waitForFunction(() => { const r = window.__atlas.rider(); return r.activeId && r.activeId.startsWith('x:') && r.visible; }, null, { timeout: 15000 }).catch(() => {});
    const b2 = await s.evaluate(() => ({ x: window.__atlas.selectedExplorer, top: window.__atlas.selected, vis: window.__atlas.visibleMeshes(), r: window.__atlas.rider(), panel: document.querySelector('#detail').textContent.replace(/\s+/g, ' '), pressed: document.querySelectorAll('.rank-row[aria-pressed="true"]').length }));
    record('S3. Chọn kết quả ngoài top 10 → nâng xanh + xe; panel chỉ tên + vận tốc trung bình; top 10 bỏ active',
      b2.x && b2.top === null && b2.vis.join() === `x:${b2.x}` && b2.r.visible && /Hòa Bình/.test(b2.panel) && /km\/h/.test(b2.panel) && !/Hạng|%/.test(b2.panel) && b2.pressed === 0,
      JSON.stringify({ x: b2.x, vis: b2.vis, rider: b2.r.visible, panel: b2.panel.slice(0, 80) }));

    // S4. Phạm vi khảo sát khi xe đang chạy: bật/tắt không bỏ chọn, không đổi camera, xe tiếp tục
    const cam = () => s.evaluate(() => { const m = window.__atlas.map, c = m.getCenter(); return [c.lng.toFixed(6), c.lat.toFixed(6), m.getZoom().toFixed(4), m.getPitch().toFixed(2), m.getBearing().toFixed(2)].join(','); });
    const c0 = await cam();
    const e0 = await s.evaluate(() => window.__atlas.rider().elapsedMs);
    const defaultOff = await s.evaluate(() => window.__atlas.coverageVisible());
    await s.click('.coverage-btn');
    await s.waitForTimeout(600);
    const on = await s.evaluate(() => ({ v: window.__atlas.coverageVisible(), x: window.__atlas.selectedExplorer, r: window.__atlas.rider(), pressed: document.querySelector('.coverage-btn').getAttribute('aria-pressed') }));
    await s.screenshot({ path: join(SHOTS, '16-search-coverage-explorer.png') });
    await s.click('.coverage-btn');
    await s.waitForTimeout(600);
    const off = await s.evaluate(() => ({ v: window.__atlas.coverageVisible(), x: window.__atlas.selectedExplorer, r: window.__atlas.rider() }));
    const c1 = await cam();
    record('S4. Phạm vi khảo sát mặc định TẮT; bật/tắt khi xe đang chạy không bỏ chọn, không đổi camera, xe tiếp tục',
      !defaultOff && on.v && on.pressed === 'true' && !off.v && on.x === b2.x && off.x === b2.x && on.r.elapsedMs > e0 && off.r.elapsedMs > on.r.elapsedMs && off.r.activeId === b2.r.activeId && c0 === c1,
      JSON.stringify({ defaultOff, elapsed: [e0, on.r.elapsedMs, off.r.elapsedMs].map(Math.round), camSame: c0 === c1 }));

    // S5. Khi chưa chọn đường + hiệu năng: bật/tắt 20 lần → không thêm layer/source, đo thời gian
    await s.keyboard.press('Escape');
    await settle(s, 500);
    const before = await s.evaluate(() => { const st = window.__atlas.map.getStyle(); return { layers: st.layers.length, sources: Object.keys(st.sources).length, cov: st.layers.filter((l) => l.id === 'atlas-x-coverage').length }; });
    const perf = await s.evaluate(async () => {
      const btn = document.querySelector('.coverage-btn'), t = [];
      for (let i = 0; i < 20; i++) { const t0 = performance.now(); btn.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); t.push(performance.now() - t0); }
      return { median: t.sort((a, b) => a - b)[10], max: t[t.length - 1] };
    });
    const after = await s.evaluate(() => { const st = window.__atlas.map.getStyle(); return { layers: st.layers.length, sources: Object.keys(st.sources).length, cov: st.layers.filter((l) => l.id === 'atlas-x-coverage').length, v: window.__atlas.coverageVisible() }; });
    const netBefore = await s.evaluate(() => performance.getEntriesByType('resource').filter((e) => /explorer_/.test(e.name)).length);
    record('S5. Chưa chọn đường: bật/tắt 20 lần không tạo layer/source trùng, không tải lại dữ liệu',
      before.layers === after.layers && before.sources === after.sources && after.cov === 1 && !after.v && netBefore === 2,
      JSON.stringify({ before, after, explorerRequests: netBefore, toggle2framesMs: perf }));

    // S6. Kết hợp: bật phạm vi rồi tìm và chọn top 10 khác; top 10 giữ màu, panel cũ
    await s.click('.coverage-btn');
    await typeQ('3 thang 2');
    await s.keyboard.press('Enter');
    await settle(s, 300);
    const c6 = await s.evaluate(() => ({ sel: window.__atlas.selected, cov: window.__atlas.coverageVisible(), panel: document.querySelector('#detail').textContent }));
    record('S6. Phạm vi bật + tìm "3 thang 2" → chọn đúng top 10, lớp phạm vi vẫn bật, panel top 10 nguyên vẹn',
      c6.sel === '3-thang-2' && c6.cov && /33,62%/.test(c6.panel) && /875/.test(c6.panel), JSON.stringify({ sel: c6.sel, cov: c6.cov }));

    // S7. Trình chiếu: thanh tìm kiếm không chồng lên nút/panel
    await s.click('#btn-present');
    await s.waitForFunction(() => document.querySelector('#app').classList.contains('is-presenting'), null, { timeout: 5000 }).catch(() => {});
    await s.waitForTimeout(600);
    const lay = await s.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      const sr = r('.road-search'), tb = r('.toolbar'), dt = r('#detail'), nav = r('.maplibregl-ctrl-top-right');
      const ov = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
      return { search_toolbar: ov(sr, tb), search_detail: ov(sr, dt), search_nav: ov(sr, nav) };
    });
    await s.click('#btn-present');
    await s.waitForTimeout(800);
    record('S7. Chế độ trình chiếu: tìm kiếm không chồng lên thanh nút, panel hay điều khiển bản đồ', !lay.search_toolbar && !lay.search_detail && !lay.search_nav, JSON.stringify(lay));
    record('S. Không có lỗi console (tìm kiếm + phạm vi)', sErr.length === 0, sErr.slice(0, 3).join(' | '));
    await s.context().close();
  }
  // U8. Một lượt thực 30 s (đồng hồ thật) trên Trương Định
  if (process.env.E2E_SKIP_LONG !== '1') {
    const { page: lp } = await openPage({ width: 1440, height: 900 });
    await waitReady(lp);
    await lp.click('.rank-row[data-road-id="truong-dinh"]');
    await lp.waitForFunction(() => window.__atlas.rider().activeId === 'truong-dinh', null, { timeout: 15000 });
    // Đo bằng đồng hồ trong trang: Playwright dò trạng thái theo khung hình nên mốc phía test có thể trễ khi
    // SwiftShader dừng khung hình. Kiểm tra: (a) tiến độ = elapsed/30 000 và quãng đường = tiến độ × chiều dài;
    // (b) elapsed trôi khớp đồng hồ thật giữa hai mẫu; (c) tới cuối, dừng đúng điểm cuối.
    const sample = () => lp.evaluate(() => ({ r: window.__atlas.rider(), t: performance.now() }));
    const a = await sample();
    await lp.waitForTimeout(8000);
    const mid = await sample();
    await lp.screenshot({ path: join(SHOTS, '13-rider-truong-dinh-15s.png') });
    await lp.waitForTimeout(31000);
    const fin = await lp.evaluate(() => ({ r: window.__atlas.rider(), end: window.__atlas.riderPath('truong-dinh').end }));
    const kx = 111320 * Math.cos((10.78 * Math.PI) / 180);
    const endErr = Math.hypot((fin.r.lngLat[0] - fin.end[0]) * kx, (fin.r.lngLat[1] - fin.end[1]) * 110574);
    const m = mid.r;
    const progressOk = Math.abs(m.progress - m.elapsedMs / 30000) < 1e-9 && Math.abs(m.distance - m.progress * m.pathLength) < 1e-6;
    const clockRatio = (m.elapsedMs - a.r.elapsedMs) / (mid.t - a.t);
    record('U8. Lượt thực 30 s: tiến độ = thời gian/30 s theo đồng hồ thật, tới cuối và dừng ở 30 s',
      progressOk && clockRatio > 0.9 && clockRatio < 1.1 && fin.r.progress === 1 && endErr < 1 && fin.r.visible,
      `mẫu giữa: elapsed ${(m.elapsedMs / 1000).toFixed(2)} s → tiến độ ${m.progress.toFixed(4)} (${m.distance.toFixed(0)}/${m.pathLength.toFixed(0)} m); `
      + `elapsed/đồng hồ thật = ${clockRatio.toFixed(3)}; cuối: tiến độ ${fin.r.progress}, elapsed ${(fin.r.elapsedMs / 1000).toFixed(2)} s, cách điểm cuối ${endErr.toFixed(2)} m`);
    await lp.context().close();
  }
  // U9. Thiếu file explorer → dashboard cũ vẫn chạy
  {
    const { page: nx, consoleErrors: nxErr } = await openPage({ width: 1440, height: 900 }, {
      route: (p) => p.route(/explorer_(roads|statistics)/, (r) => r.fulfill({ status: 404, body: 'nf' })),
    });
    await waitReady(nx);
    const st = await nx.evaluate(() => ({ rows: document.querySelectorAll('.rank-row').length, x: window.__atlas.explorerIds().length, loading: !document.querySelector('#loading').hidden, notice: !document.querySelector('#notice').hidden }));
    await nx.click('.rank-row[data-road-id="3-thang-2"]');
    await settle(nx, 1200);
    const r = await nx.evaluate(() => window.__atlas.rider());
    record('U9. Thiếu dữ liệu explorer: top 10 + rider vẫn hoạt động, không kẹt tải, không overlay lỗi',
      st.rows === 10 && st.x === 0 && !st.loading && !st.notice && r.visible && nxErr.filter((e) => !/404/.test(e)).length === 0, JSON.stringify(st));
    await nx.context().close();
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
