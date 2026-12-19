/**
 * Lập đường đi tham chiếu cho nhân vật xe máy trên hình học thật của một tuyến (hệ mét cục bộ).
 *
 * Nguyên tắc:
 * - Chỉ đi trên các polyline đang được render; không bao giờ nối hai đoạn rời bằng đoạn thẳng giả.
 * - Hai polyline được coi là nối nhau khi đầu mút trùng nhau (≤ SNAP_M) — đúng như cách hình học được gộp
 *   ở bước tiền xử lý (chỉ gộp tại đầu mút chung).
 * - Đường đôi/hai chiều: chọn MỘT hành trình tiến đơn điệu theo trục chính của tuyến (không quay đầu,
 *   không chạy chồng hai chiều). Trong các hành trình đơn điệu, chọn hành trình dài nhất.
 * - Nếu tuyến gồm nhiều thành phần rời, hành trình chỉ nằm trong một thành phần liên thông; phạm vi phủ
 *   được báo qua `coverage`.
 */
import type { Vec2 } from './roadGeometry';

export const SNAP_M = 2.0;
/** Cho phép lùi tối đa (m) theo trục chính trên một cạnh — dung sai cho khúc cua nhỏ. */
const BACKTRACK_TOL_M = 25;
const MAX_DFS_STEPS = 250000;

export interface RiderPath {
  points: Vec2[];
  /** Chỉ số thành phần (polyline gốc) cho từng điểm — để lấy đúng độ lệch z của thành phần đó. */
  comps: number[];
  /** Độ dài cung tích luỹ tại từng điểm (m). */
  cum: number[];
  length: number;
  /** Các polyline (theo chỉ số) mà hành trình đi qua, theo thứ tự. */
  edgeOrder: number[];
  /** Tỷ lệ độ dài hành trình / tổng độ dài hình học của tuyến (0..1). */
  coverage: number;
  /** Số thành phần liên thông của hình học. */
  componentCount: number;
}

interface Edge { a: number; b: number; pts: Vec2[]; len: number; idx: number }

function plen(pts: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

/** Trục chính (vector đơn vị) theo PCA có trọng số chiều dài đoạn. */
export function principalAxis(lines: Vec2[][]): Vec2 {
  let sw = 0, mx = 0, my = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const w = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    sw += w; mx += w * (l[i][0] + l[i - 1][0]) / 2; my += w * (l[i][1] + l[i - 1][1]) / 2;
  }
  if (!sw) return [1, 0];
  mx /= sw; my /= sw;
  let sxx = 0, syy = 0, sxy = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const w = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    const x = (l[i][0] + l[i - 1][0]) / 2 - mx, y = (l[i][1] + l[i - 1][1]) / 2 - my;
    const dx = l[i][0] - l[i - 1][0], dy = l[i][1] - l[i - 1][1];
    sxx += w * (x * x + dx * dx / 12); syy += w * (y * y + dy * dy / 12); sxy += w * (x * y + dx * dy / 12);
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return [Math.cos(th), Math.sin(th)];
}

/**
 * Nút giao chữ T: đầu mút của polyline này chạm (≤ SNAP_M) vào phần GIỮA polyline khác. Đây là nút chung có
 * thật trong OSM (sau giản lược đỉnh có thể lệch < 2 m), nên tách polyline bị chạm thành hai cạnh tại đó.
 * Không tạo đoạn nối mới nào — chỉ chèn điểm chạm lên chính polyline.
 */
function splitAtTouchPoints(src: Array<{ l: Vec2[]; idx: number }>): void {
  for (let guard = 0; guard < 5000; guard++) {
    let changed = false;
    const ends: Vec2[] = src.flatMap(({ l }) => [l[0], l[l.length - 1]]);
    for (let k = 0; k < src.length && !changed; k++) {
      const l = src[k].l;
      for (const p of ends) {
        let bestD = Infinity, bi = -1, bt = 0;
        for (let i = 1; i < l.length; i++) {
          const ax = l[i - 1][0], ay = l[i - 1][1], dx = l[i][0] - ax, dy = l[i][1] - ay;
          const L2 = dx * dx + dy * dy;
          const t = L2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2)) : 0;
          const d = Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy));
          if (d < bestD) { bestD = d; bi = i; bt = t; }
        }
        if (bestD > SNAP_M) continue;
        const q: Vec2 = [l[bi - 1][0] + bt * (l[bi][0] - l[bi - 1][0]), l[bi - 1][1] + bt * (l[bi][1] - l[bi - 1][1])];
        const nearEnd = Math.hypot(q[0] - l[0][0], q[1] - l[0][1]) <= SNAP_M || Math.hypot(q[0] - l[l.length - 1][0], q[1] - l[l.length - 1][1]) <= SNAP_M;
        if (nearEnd) continue;
        const a = [...l.slice(0, bi), q];
        const b = [q, ...l.slice(bi)];
        src.splice(k, 1, { l: a, idx: src[k].idx }, { l: b, idx: src[k].idx });
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
}

export function buildRiderPath(lines: Vec2[][]): RiderPath | null {
  // Bỏ polyline suy biến, giữ chỉ số gốc.
  const src = lines.map((l, idx) => ({ l, idx })).filter(({ l }) => l.length >= 2 && plen(l) > 0.5);
  if (!src.length) return null;
  const total = src.reduce((s, { l }) => s + plen(l), 0);
  splitAtTouchPoints(src);

  // Gom đầu mút thành nút đồ thị (snap ≤ SNAP_M).
  const nodes: Vec2[] = [];
  const nodeOf = (p: Vec2): number => {
    for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1]) <= SNAP_M) return i;
    nodes.push(p);
    return nodes.length - 1;
  };
  const edges: Edge[] = src.map(({ l, idx }) => ({ a: nodeOf(l[0]), b: nodeOf(l[l.length - 1]), pts: l, len: plen(l), idx }));
  const adj: number[][] = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push(i); if (e.b !== e.a) adj[e.b].push(i); });

  // Thành phần liên thông.
  const compOfNode = new Array(nodes.length).fill(-1);
  let ncomp = 0;
  for (let s = 0; s < nodes.length; s++) {
    if (compOfNode[s] >= 0) continue;
    const st = [s]; compOfNode[s] = ncomp;
    while (st.length) {
      const n = st.pop()!;
      for (const ei of adj[n]) {
        const e = edges[ei];
        for (const m of [e.a, e.b]) if (compOfNode[m] < 0) { compOfNode[m] = ncomp; st.push(m); }
      }
    }
    ncomp++;
  }

  const axis = principalAxis(src.map((s) => s.l));
  const proj = (p: Vec2) => p[0] * axis[0] + p[1] * axis[1];

  // DFS tìm hành trình đơn điệu dài nhất. Mỗi cạnh dùng tối đa một lần; mỗi nút thăm tối đa một lần.
  let best: { len: number; seq: Array<{ e: number; fwd: boolean }> } = { len: -1, seq: [] };
  let steps = 0;
  for (const dir of [1, -1]) {
    // Thử các nút xuất phát theo thứ tự từ đầu trục (theo hướng dir) — hành trình dài thường bắt đầu ở đó,
    // nên kết quả tốt được tìm thấy sớm nếu ngân sách DFS bị giới hạn.
    const starts = nodes.map((_, i) => i).sort((p, q) => dir * (proj(nodes[p]) - proj(nodes[q])));
    for (const start of starts) {
      const usedNode = new Set<number>([start]);
      const seq: Array<{ e: number; fwd: boolean }> = [];
      const dfs = (n: number, len: number, front: number) => {
        if (++steps > MAX_DFS_STEPS) return;
        if (len > best.len) best = { len, seq: [...seq] };
        for (const ei of adj[n]) {
          const e = edges[ei];
          const fwd = e.a === n;
          const m = fwd ? e.b : e.a;
          if (usedNode.has(m)) continue;
          const endP = fwd ? e.pts[e.pts.length - 1] : e.pts[0];
          const adv = dir * (proj(endP) - proj(nodes[n]));
          // Không lùi quá dung sai so với điểm xa nhất đã đạt.
          if (dir * proj(endP) < front - BACKTRACK_TOL_M || adv < -BACKTRACK_TOL_M) continue;
          usedNode.add(m); seq.push({ e: ei, fwd });
          dfs(m, len + e.len, Math.max(front, dir * proj(endP)));
          seq.pop(); usedNode.delete(m);
        }
      };
      dfs(start, 0, dir * proj(nodes[start]));
      if (steps > MAX_DFS_STEPS) break;
    }
  }
  if (best.seq.length === 0) {
    // Không có cạnh nào thoả (không xảy ra với dữ liệu hợp lệ) — dùng polyline dài nhất.
    const e = edges.reduce((a, b) => (b.len > a.len ? b : a));
    best = { len: e.len, seq: [{ e: edges.indexOf(e), fwd: true }] };
  }

  const points: Vec2[] = [];
  const comps: number[] = [];
  for (const { e, fwd } of best.seq) {
    const ed = edges[e];
    const pts = fwd ? ed.pts : [...ed.pts].reverse();
    pts.forEach((p, i) => {
      if (points.length && i === 0) return; // điểm nối trùng nút
      points.push(p); comps.push(ed.idx);
    });
  }
  // Loại điểm trùng liên tiếp.
  const P: Vec2[] = [], C: number[] = [];
  points.forEach((p, i) => {
    const q = P[P.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.01) { P.push(p); C.push(comps[i]); }
  });
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const length = cum[cum.length - 1];
  // Hướng chạy: từ Tây/Bắc sang Đông/Nam không quan trọng; giữ hướng của DFS (đi theo trục chính).
  return {
    points: P, comps: C, cum, length,
    edgeOrder: best.seq.map((s) => edges[s.e].idx),
    coverage: total > 0 ? length / total : 0,
    componentCount: ncomp,
  };
}

export interface PathPose { x: number; y: number; comp: number; heading: number }

/** Vị trí theo độ dài cung (arc-length): s ∈ [0, length]. Hướng = tiếp tuyến trung bình trong ±lookM. */
export function poseAt(path: RiderPath, s: number, lookM = 0): PathPose {
  const L = path.length;
  const sc = Math.min(L, Math.max(0, s));
  const at = (d: number): { p: Vec2; i: number } => {
    const dd = Math.min(L, Math.max(0, d));
    // tìm nhị phân đoạn chứa dd
    let lo = 0, hi = path.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (path.cum[mid] <= dd) lo = mid; else hi = mid;
    }
    const seg = path.cum[hi] - path.cum[lo];
    const t = seg > 0 ? (dd - path.cum[lo]) / seg : 0;
    const a = path.points[lo], b = path.points[hi];
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], i: lo };
  };
  const c = at(sc);
  const look = Math.max(lookM, 0.5);
  let a = at(sc - look).p, b = at(sc + look).p;
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) { a = path.points[Math.max(0, c.i)]; b = path.points[Math.min(path.points.length - 1, c.i + 1)]; }
  return { x: c.p[0], y: c.p[1], comp: path.comps[c.i] ?? 0, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** Thời lượng một lượt đi hết hành trình — thời gian mô phỏng phục vụ trình chiếu, không phải dữ liệu. */
export const RIDE_DURATION_MS = 120000;

/** Tiến độ 0..1 từ thời gian hoạt động đã trôi qua. */
export function rideProgress(activeElapsedMs: number): number {
  return Math.min(1, Math.max(0, activeElapsedMs / RIDE_DURATION_MS));
}
