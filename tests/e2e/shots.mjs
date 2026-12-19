/**
 * Chụp các trạng thái cố định để so sánh hồi quy (baseline ↔ sau nâng cấp).
 *
 *   node tests/e2e/shots.mjs <thư-mục-ra> [--hide-rider]
 *
 * Tự chạy `vite preview` trên dist/ (cổng 4174). --hide-rider ẩn nhân vật (nếu bản build có) để so
 * sánh từng điểm ảnh phần giao diện cũ.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = resolve(process.argv[2] || join(ROOT, 'tests', 'e2e', 'output', 'shots'));
const hideRider = process.argv.includes('--hide-rider');
mkdirSync(out, { recursive: true });
const PORT = 4174;
const BASE = `http://localhost:${PORT}/`;
const server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 75; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* chờ */ } await new Promise((r) => setTimeout(r, 400)); }

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const settle = async (page, extra = 1500) => {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !window.__atlas.animating(), null, { timeout: 30000 });
  await page.waitForTimeout(extra);
};
async function session(viewport, states, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: !!opts.mobile, isMobile: !!opts.mobile });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.waitForFunction(() => window.__atlas && window.__atlas.map.loaded(), null, { timeout: 60000 });
  if (hideRider) await page.evaluate(() => window.__atlas.debugHideRider?.(true));
  await settle(page, 3000);
  for (const [name, id] of states) {
    if (id) {
      if (opts.mobile) await page.tap(`.rank-row[data-road-id="${id}"]`);
      else await page.click(`.rank-row[data-road-id="${id}"]`);
      await settle(page, 2500);
    }
    await page.screenshot({ path: join(out, `${name}.png`) });
    if (id) { await page.evaluate(() => window.__atlas.reset()); await settle(page, 1500); }
  }
  await ctx.close();
}
try {
  await session({ width: 1920, height: 1080 }, [
    ['overview-1920', null], ['truong-dinh-1920', 'truong-dinh'], ['3-thang-2-1920', '3-thang-2'],
    ['quoc-lo-1-1920', 'quoc-lo-1'], ['hem-373-1920', 'hem-373-ly-thuong-kiet'],
  ]);
  await session({ width: 1440, height: 900 }, [['truong-dinh-1440', 'truong-dinh']]);
  await session({ width: 390, height: 844 }, [['mobile-overview', null], ['mobile-truong-dinh', 'truong-dinh']], { mobile: true });
} finally {
  await browser.close();
  server.kill();
}
console.log('Đã lưu ảnh vào', out);
