/**
 * Hình học thuần (không phụ thuộc WebGL) — kiểm thử được bằng Vitest.
 *
 * Hệ toạ độ cục bộ: x = Đông (m), y = Bắc (m), z = lên (m), gốc tại `origin`.
 * Phép chuyển dùng Web Mercator giống hệt MapLibre: x_m = (X - X0) / s, y_m = -(Y - Y0) / s,
 * với X, Y là MercatorCoordinate (0..1) và s = số đơn vị mercator trên một mét tại gốc.
 * Nhờ vậy các đỉnh khớp chính xác lớp đường MapLibre. Lưu ý: "mét" ở đây là mét theo quy ước cầu Web Mercator
 * của MapLibre (R = 6 378 137 m), lệch khoảng 0,7% so với mét geodesic WGS84 theo phương Bắc–Nam ở vĩ độ TP.HCM.
 * Đơn vị này chỉ dùng cho hiển thị (độ nâng, bề rộng dải trình diễn); chiều dài báo cáo được tính bằng Vincenty
 * trong scripts/fetch_roads.py.
 */
import type { Bounds, LngLat } from '../types';

export type Vec2 = [number, number];

export const EARTH_CIRCUMFERENCE_M = 40075016.68557849;

export function lngToMercX(lng: number): number {
  return (180 + lng) / 360;
}
export function latToMercY(lat: number): number {
  return (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360;
}
/** Số đơn vị mercator cho 1 mét tại vĩ độ lat (giống MercatorCoordinate.meterInMercatorCoordinateUnits). */
export function mercatorUnitsPerMeter(lat: number): number {
  return 1 / (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180));
}

export interface LocalFrame {
  origin: LngLat;
  ox: number;
  oy: number;
  scale: number; // mercator units per meter at origin
}

export function makeFrame(origin: LngLat): LocalFrame {
  return { origin, ox: lngToMercX(origin[0]), oy: latToMercY(origin[1]), scale: mercatorUnitsPerMeter(origin[1]) };
}

export function toLocal(frame: LocalFrame, p: LngLat): Vec2 {
  return [(lngToMercX(p[0]) - frame.ox) / frame.scale, -(latToMercY(p[1]) - frame.oy) / frame.scale];
}

export function fromLocal(frame: LocalFrame, p: Vec2): LngLat {
  const mx = frame.ox + p[0] * frame.scale;
  const my = frame.oy - p[1] * frame.scale;
  const lng = mx * 360 - 180;
  const lat = (360 / Math.PI) * Math.atan(Math.exp(((180 - my * 360) * Math.PI) / 180)) - 90;
  return [lng, lat];
}

/** Bỏ điểm trùng liên tiếp (đoạn dài 0) — tránh pháp tuyến NaN. */
export function dedupe(pts: Vec2[], eps = 0.01): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p);
  }
  return out;
}

export interface RibbonBuffers {
  position: Float32Array; // tâm (x, y, 0)
  offset: Float32Array; // vec2: hướng miter × hệ số (đơn vị nửa bề rộng)
  level: Float32Array; // 0 = đáy, 1 = mặt trên
  face: Float32Array; // 0 = mặt trên, 1 = thành bên
  across: Float32Array; // -1..1 ngang mặt đường
  comp: Float32Array; // chỉ số thành phần (polyline)
  index: Uint32Array;
  vertexCount: number;
}

const MITER_LIMIT = 2.5;

/**
 * Dựng dải đường có độ dày (mặt trên + hai thành bên + nắp đầu) từ các polyline cục bộ.
 * Bề rộng/độ dày/độ nâng được áp trong shader bằng uniform, nên mesh chỉ dựng một lần.
 * Góc gấp: miter, giới hạn MITER_LIMIT (chuyển thành vát khi quá nhọn); U-turn: dùng pháp tuyến đoạn trước.
 */
export function buildRibbon(lines: Vec2[][]): RibbonBuffers {
  const pos: number[] = [], off: number[] = [], lev: number[] = [], face: number[] = [], acr: number[] = [], comp: number[] = [];
  const idx: number[] = [];
  let base = 0;
  let ci = 0;
  for (const raw of lines) {
    const pts = dedupe(raw);
    if (pts.length < 2) continue;
    const n = pts.length;
    const miters: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const prev = i > 0 ? normal(pts[i - 1], pts[i]) : null;
      const next = i < n - 1 ? normal(pts[i], pts[i + 1]) : null;
      let m: Vec2;
      if (prev && next) {
        const sx = prev[0] + next[0], sy = prev[1] + next[1];
        const len = Math.hypot(sx, sy);
        if (len < 1e-6) {
          m = prev; // U-turn 180°
        } else {
          m = [sx / len, sy / len];
          const d = m[0] * prev[0] + m[1] * prev[1];
          const k = Math.min(MITER_LIMIT, 1 / Math.max(d, 1e-6));
          m = [m[0] * k, m[1] * k];
        }
      } else {
        m = (prev ?? next)!;
      }
      miters.push(m);
    }
    // 6 đỉnh mỗi điểm: top L, top R, wallL top, wallL bottom, wallR top, wallR bottom
    for (let i = 0; i < n; i++) {
      const [x, y] = pts[i];
      const [mx, my] = miters[i];
      const verts: Array<[number, number, number, number, number]> = [
        // sign, level, face, across
        [1, 1, 0, -1, 0], [-1, 1, 0, 1, 0],
        [1, 1, 1, -1, 0], [1, 0, 1, -1, 0],
        [-1, 1, 1, 1, 0], [-1, 0, 1, 1, 0],
      ];
      for (const [s, l, f, a] of verts) {
        pos.push(x, y, 0);
        off.push(mx * s, my * s);
        lev.push(l);
        face.push(f);
        acr.push(a);
        comp.push(ci);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 6, b = base + (i + 1) * 6;
      // mặt trên
      idx.push(a, a + 1, b, a + 1, b + 1, b);
      // thành trái
      idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
      // thành phải
      idx.push(a + 4, a + 5, b + 4, a + 5, b + 5, b + 4);
    }
    // nắp hai đầu (dùng đỉnh thành bên)
    const s0 = base, s1 = base + (n - 1) * 6;
    idx.push(s0 + 2, s0 + 3, s0 + 4, s0 + 3, s0 + 5, s0 + 4);
    idx.push(s1 + 2, s1 + 4, s1 + 3, s1 + 3, s1 + 4, s1 + 5);
    base += n * 6;
    ci++;
  }
  return {
    position: new Float32Array(pos), offset: new Float32Array(off), level: new Float32Array(lev),
    face: new Float32Array(face), across: new Float32Array(acr), comp: new Float32Array(comp),
    index: new Uint32Array(idx), vertexCount: base,
  };
}

function normal(a: Vec2, b: Vec2): Vec2 {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  return [-dy / len, dx / len];
}

export function polylineLength(pts: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

/** Các điểm cách đều theo chiều dài (dùng cho đường dẫn thẳng đứng giải thích độ nâng). */
export function sampleAlong(lines: Vec2[][], count: number): Vec2[] {
  const total = lines.reduce((s, l) => s + polylineLength(l), 0);
  if (total === 0 || count <= 0) return [];
  const step = total / (count + 1);
  const out: Vec2[] = [];
  let target = step, acc = 0;
  for (const l of lines) {
    for (let i = 1; i < l.length; i++) {
      const seg = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
      while (seg > 0 && acc + seg >= target && out.length < count) {
        const t = (target - acc) / seg;
        out.push([l[i - 1][0] + t * (l[i][0] - l[i - 1][0]), l[i - 1][1] + t * (l[i][1] - l[i - 1][1])]);
        target += step;
      }
      acc += seg;
    }
  }
  return out;
}

export interface Shape {
  /** Góc phương vị (độ, theo chiều kim đồng hồ từ Bắc) của trục chính, trong [0, 180). */
  axisAzimuth: number;
  /** Tỷ lệ độ dài trục chính / trục phụ (≥ 1). */
  elongation: number;
  /** Bề ngang lớn nhất theo trục chính và trục phụ (m). */
  majorExtent: number;
  minorExtent: number;
}

/** Phân tích thành phần chính (PCA) theo chiều dài các đoạn, trong hệ mét cục bộ. */
export function analyzeShape(lines: Vec2[][]): Shape {
  let sw = 0, mx = 0, my = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const w = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    sw += w; mx += w * (l[i][0] + l[i - 1][0]) / 2; my += w * (l[i][1] + l[i - 1][1]) / 2;
  }
  if (sw === 0) return { axisAzimuth: 0, elongation: 1, majorExtent: 0, minorExtent: 0 };
  mx /= sw; my /= sw;
  let sxx = 0, syy = 0, sxy = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const w = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    const x = (l[i][0] + l[i - 1][0]) / 2 - mx, y = (l[i][1] + l[i - 1][1]) / 2 - my;
    const dx = l[i][0] - l[i - 1][0], dy = l[i][1] - l[i - 1][1];
    // mô-men bậc hai của một đoạn thẳng đồng chất: trung điểm + d·dᵀ/12
    sxx += w * (x * x + dx * dx / 12); syy += w * (y * y + dy * dy / 12); sxy += w * (x * y + dx * dy / 12);
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy); // góc từ trục Đông, ngược chiều kim đồng hồ
  const ux = Math.cos(theta), uy = Math.sin(theta);
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (const l of lines) for (const p of l) {
    const a = p[0] * ux + p[1] * uy, b = -p[0] * uy + p[1] * ux;
    minA = Math.min(minA, a); maxA = Math.max(maxA, a); minB = Math.min(minB, b); maxB = Math.max(maxB, b);
  }
  const major = maxA - minA, minor = maxB - minB;
  let az = 90 - (theta * 180) / Math.PI;
  az = ((az % 180) + 180) % 180;
  return { axisAzimuth: az, elongation: major / Math.max(minor, 1), majorExtent: major, minorExtent: minor };
}

/** Chuẩn hoá góc về (-180, 180]. */
export function normAngle(a: number): number {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

/**
 * Chọn bearing để tuyến chạy chéo nhẹ ngang màn hình (≈ 25° so với phương ngang), ưu tiên góc xoay
 * nhỏ nhất so với hướng Bắc để người xem không mất định hướng.
 */
export function chooseBearing(shape: Shape): number {
  if (shape.elongation < 1.6) return -18; // tuyến gọn/cong: góc chéo nhẹ mặc định
  const a = shape.axisAzimuth;
  const candidates = [a - 65, a + 65, a - 115, a + 115].map(normAngle);
  return candidates.reduce((best, c) => (Math.abs(c) < Math.abs(best) ? c : best));
}

export function boundsOf(lines: LngLat[][]): Bounds {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const l of lines) for (const [x, y] of l) {
    w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y);
  }
  return [w, s, e, n];
}

/** Mét trên một pixel CSS tại vĩ độ lat và mức zoom (tile 512 px như MapLibre). */
export function metersPerPixel(lat: number, zoom: number): number {
  return (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, zoom));
}

/** Khoảng cách pixel từ điểm p tới đoạn ab. */
export function pointSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
