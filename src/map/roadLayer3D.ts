/**
 * Lớp custom MapLibre (renderingMode '3d') dựng 10 nhóm đường nổi bằng Three.js trên chính WebGL context
 * của bản đồ. Camera Three.js nhận ma trận chiếu từ MapLibre mỗi khung hình (defaultProjectionData.mainMatrix,
 * API MapLibre GL JS 5.x), nên mesh luôn khớp toạ độ bản đồ.
 *
 * Mỗi nhóm: mesh dải đường (mặt trên + thành bên), mesh quầng sáng (halo) và các đường dẫn thẳng đứng.
 * Geometry dựng một lần; animation chỉ cập nhật uniform (độ nâng, độ mờ, độ sáng, tách lớp).
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat, RoadRecord } from '../types';
import { createRider, type RiderHandle } from './riderModel';
import {
  analyzeShape, buildRibbon, fromLocal, makeFrame, metersPerPixel, sampleAlong, toLocal,
  type LocalFrame, type Shape, type Vec2,
} from './roadGeometry';

const RIBBON_VS = /* glsl */ `
uniform float uWidth;
uniform float uThickness;
uniform float uLift;
uniform float uExplode;
uniform float uWidthScale;
uniform float uHalo;
attribute vec2 aOffset;
attribute float aLevel;
attribute float aFace;
attribute float aAcross;
attribute float aComp;
varying float vFace;
varying float vAcross;
varying float vLevel;
void main() {
  vec3 p = position;
  p.xy += aOffset * (0.5 * uWidth * uWidthScale);
  float level = mix(aLevel, 0.5, uHalo);
  // Thành phần khác nhau lệch nhẹ theo z để tránh z-fighting giữa các làn song song chồng nhau.
  p.z = uLift + aComp * (uExplode + uThickness * 0.04) + level * uThickness;
  vFace = aFace;
  vAcross = aAcross;
  vLevel = aLevel;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const SOLID_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uGlow;
varying float vFace;
varying float vAcross;
varying float vLevel;
void main() {
  vec3 c;
  if (vFace < 0.5) {
    float a = abs(vAcross);
    c = uColor * (1.02 + 0.18 * uGlow);
    // viền sáng mảnh ở mép mặt trên
    c = mix(c, vec3(1.0, 0.95, 0.88), smoothstep(0.80, 0.98, a) * 0.45);
  } else {
    // thành bên tối, đậm dần xuống đáy
    c = uColor * mix(0.18, 0.46, vLevel);
  }
  gl_FragColor = vec4(c, uOpacity);
}`;

const HALO_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uGlow;
varying float vFace;
varying float vAcross;
void main() {
  if (vFace > 0.5) discard;
  float a = 1.0 - abs(vAcross);
  float g = a * a * 0.34 * uOpacity * uGlow;
  gl_FragColor = vec4(uColor * g, g);
}`;

const LEADER_VS = /* glsl */ `
uniform float uLift;
attribute float aLevel;
varying float vLevel;
void main() {
  vec3 p = position;
  p.z = aLevel * uLift;
  vLevel = aLevel;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const LEADER_FS = /* glsl */ `
uniform float uOpacity;
varying float vLevel;
void main() {
  float a = uOpacity * mix(0.15, 0.55, vLevel);
  gl_FragColor = vec4(0.87, 0.90, 0.90, a);
}`;

interface RoadGroup {
  id: string;
  object: THREE.Group;
  solidU: Record<string, THREE.IUniform>;
  haloU: Record<string, THREE.IUniform>;
  leaderU: Record<string, THREE.IUniform>;
  disposables: Array<{ dispose(): void }>;
  shape: Shape;
  liftHeight: number;
  lift: number; // 0..1
  opacity: number;
  explode: number; // 0..1
  componentCount: number;
}

export interface RoadGeometryInfo {
  shape: Shape;
  liftHeight: number;
  componentCount: number;
  localLines: Vec2[][];
}

/** Pixel CSS cho bề rộng/độ dày của dải nổi — bề rộng trình diễn, không phải bề rộng thật của đường. */
const RIBBON_WIDTH_PX = 7;
const RIBBON_THICKNESS_PX = 4;
/** Chiều cao trình diễn của nhân vật xe máy trên màn hình (px) — không phải kích thước thật. */
const RIDER_PX = 40;
/**
 * Kích thước chiếu chuẩn của nhân vật (px CSS, cạnh lớn nhất của hộp bao trên màn hình): đo từ nhân vật trên
 * Trương Định ở góc nhìn mặc định ngay sau khi chọn đường. Áp dụng thống nhất cho mọi tuyến.
 */
const RIDER_REF_SCREEN_PX = 45.6;
/** Phản ứng nhẹ theo zoom của người dùng: kích thước × 2^(Δzoom × k), giới hạn trong [MIN, MAX] × chuẩn. */
const RIDER_ZOOM_RESPONSE = 0.35;
const RIDER_MIN_FACTOR = 0.6;
const RIDER_MAX_FACTOR = 1.6;
/** Hộp bao mô hình (đơn vị mô hình, hệ lớp bản đồ: x trước, y ngang, z lên) — đo từ riderModel.ts. */
const RIDER_BOX: [number[], number[], number[]] = [[-0.92, 0.92], [-0.36, 0.36], [0, 1.92]];
/** Số mesh tuyến explorer tối đa giữ trên GPU cùng lúc. */
const MAX_DYNAMIC = 3;

export class FloatingRoadsLayer implements CustomLayerInterface {
  readonly id = 'floating-roads';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MlMap | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly frame: LocalFrame;
  private readonly groups = new Map<string, RoadGroup>();
  readonly info = new Map<string, RoadGeometryInfo>();
  private readonly mainM = new THREE.Matrix4();
  private readonly localM: THREE.Matrix4;
  /** Ma trận chiếu gần nhất (để chiếu điểm nổi ra màn hình khi cần). */
  readonly lastMatrix = new THREE.Matrix4();
  lowPower = false;

  constructor(roads: RoadRecord[]) {
    const all = roads.flatMap((r) => r.feature?.geometry.coordinates.flat() ?? []);
    const lon = all.reduce((s, p) => s + p[0], 0) / Math.max(all.length, 1);
    const lat = all.reduce((s, p) => s + p[1], 0) / Math.max(all.length, 1);
    this.frame = makeFrame([lon || 106.68, lat || 10.78]);
    this.localM = new THREE.Matrix4()
      .makeTranslation(this.frame.ox, this.frame.oy, 0)
      .scale(new THREE.Vector3(this.frame.scale, -this.frame.scale, this.frame.scale));
    for (const r of roads) if (r.feature) this.buildGroup(r);
  }

  private buildGroup(r: RoadRecord): void {
    this.buildGroupFrom(r.stat.id, r.feature!.geometry.coordinates, r.color);
  }

  private buildGroupFrom(id: string, coords: LngLat[][], colorHex: string): void {
    const lines = coords.map((l) => l.map((p) => toLocal(this.frame, p)));
    const shape = analyzeShape(lines);
    // Độ nâng trình diễn tỷ lệ với kích thước tuyến (≈ 7% trục chính), không mã hoá dữ liệu.
    const liftHeight = Math.min(1100, Math.max(45, shape.majorExtent * 0.07));
    const rb = buildRibbon(lines);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(rb.position, 3));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(rb.offset, 2));
    geo.setAttribute('aLevel', new THREE.BufferAttribute(rb.level, 1));
    geo.setAttribute('aFace', new THREE.BufferAttribute(rb.face, 1));
    geo.setAttribute('aAcross', new THREE.BufferAttribute(rb.across, 1));
    geo.setAttribute('aComp', new THREE.BufferAttribute(rb.comp, 1));
    geo.setIndex(new THREE.BufferAttribute(rb.index, 1));

    const color = new THREE.Color(colorHex);
    const shared = {
      uWidth: { value: 20 }, uThickness: { value: 8 }, uLift: { value: 0 }, uExplode: { value: 0 },
      uColor: { value: color }, uOpacity: { value: 1 }, uGlow: { value: 1 },
    };
    const solidU = { ...shared, uWidthScale: { value: 1 }, uHalo: { value: 0 } };
    const haloU = { ...shared, uWidthScale: { value: 4.2 }, uHalo: { value: 1 } };
    const solidMat = new THREE.ShaderMaterial({
      uniforms: solidU, vertexShader: RIBBON_VS, fragmentShader: SOLID_FS,
      transparent: true, side: THREE.DoubleSide, depthWrite: true,
    });
    const haloMat = new THREE.ShaderMaterial({
      uniforms: haloU, vertexShader: RIBBON_VS, fragmentShader: HALO_FS,
      transparent: true, side: THREE.DoubleSide, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const solid = new THREE.Mesh(geo, solidMat);
    const halo = new THREE.Mesh(geo, haloMat);
    solid.frustumCulled = halo.frustumCulled = false;
    halo.renderOrder = 2;
    solid.renderOrder = 1;

    // Đường dẫn thẳng đứng tại vài điểm cách đều — giải thích độ nâng, không tạo "hàng rào".
    const samples = sampleAlong(lines, Math.max(4, Math.min(9, Math.round(shape.majorExtent / 700) + 3)));
    const lp = new Float32Array(samples.length * 6);
    const ll = new Float32Array(samples.length * 2);
    samples.forEach(([x, y], i) => {
      lp.set([x, y, 0, x, y, 0], i * 6);
      ll.set([0, 1], i * 2);
    });
    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lgeo.setAttribute('aLevel', new THREE.BufferAttribute(ll, 1));
    const leaderU = { uLift: shared.uLift, uOpacity: { value: 1 } };
    const lmat = new THREE.ShaderMaterial({
      uniforms: leaderU, vertexShader: LEADER_VS, fragmentShader: LEADER_FS, transparent: true, depthWrite: false,
    });
    const leaders = new THREE.LineSegments(lgeo, lmat);
    leaders.frustumCulled = false;
    leaders.renderOrder = 0;

    const object = new THREE.Group();
    object.add(leaders, solid, halo);
    object.visible = false;
    this.scene.add(object);
    const componentCount = lines.length;
    this.groups.set(id, {
      id, object, solidU, haloU, leaderU, disposables: [geo, lgeo, solidMat, haloMat, lmat],
      shape, liftHeight, lift: 0, opacity: 1, explode: 0, componentCount,
    });
    this.info.set(id, { shape, liftHeight, componentCount, localLines: lines });
  }

  // ------------------------------------------------------------------ nhóm động (tuyến explorer)
  /** Thứ tự sử dụng các nhóm động (tuyến ngoài top 10) — chỉ giữ tối đa MAX_DYNAMIC nhóm trên GPU. */
  private readonly dynamicOrder: string[] = [];

  /**
   * Dựng (hoặc tái sử dụng) mesh nổi cho một tuyến ngoài top 10 khi nó được chọn. Không dựng mesh cho toàn
   * mạng đường; nhóm cũ không còn hiển thị bị giải phóng khi vượt giới hạn.
   */
  ensureDynamicGroup(id: string, coords: LngLat[][], colorHex: string): RoadGeometryInfo {
    if (!this.groups.has(id)) {
      this.buildGroupFrom(id, coords, colorHex);
      this.dynamicOrder.push(id);
    } else {
      const i = this.dynamicOrder.indexOf(id);
      if (i >= 0) { this.dynamicOrder.splice(i, 1); this.dynamicOrder.push(id); }
    }
    while (this.dynamicOrder.length > MAX_DYNAMIC) {
      const victim = this.dynamicOrder.find((v) => v !== id && !this.groups.get(v)?.object.visible);
      if (!victim) break;
      this.disposeGroup(victim);
      this.dynamicOrder.splice(this.dynamicOrder.indexOf(victim), 1);
    }
    return this.info.get(id)!;
  }

  private disposeGroup(id: string): void {
    const g = this.groups.get(id);
    if (!g) return;
    this.scene.remove(g.object);
    g.disposables.forEach((d) => d.dispose());
    this.groups.delete(id);
    this.info.delete(id);
  }

  // ------------------------------------------------------------------ nhân vật xe máy
  private riderHandle: RiderHandle | null = null;
  private riderPose: { id: string; x: number; y: number; comp: number; heading: number; wheel: number } | null = null;
  /** Ẩn nhân vật (chỉ dùng cho ảnh so sánh hồi quy). */
  debugHideRider = false;

  /** Đặt tư thế nhân vật trên tuyến `id` (toạ độ cục bộ của tâm mặt trên); null = ẩn ngay. */
  setRiderPose(pose: { id: string; x: number; y: number; comp: number; heading: number; wheel: number } | null): void {
    this.riderPose = pose;
    if (pose && !this.riderHandle) {
      this.riderHandle = createRider();
      this.riderHandle.root.visible = false;
      this.scene.add(this.riderHandle.root);
    }
    if (!pose && this.riderHandle) this.riderHandle.root.visible = false;
  }

  riderVisible(): boolean {
    return Boolean(this.riderHandle?.root.visible);
  }

  /** Vị trí thế giới (cục bộ) hiện tại của nhân vật + kích thước chiếu trên màn hình — phục vụ kiểm thử. */
  riderWorld(): { x: number; y: number; z: number; scale: number; roadTopZ: number; screenPx: number } | null {
    const r = this.riderHandle;
    if (!r || !r.root.visible) return null;
    return { x: r.root.position.x, y: r.root.position.y, z: r.root.position.z, scale: r.root.scale.x, roadTopZ: r.root.position.z, screenPx: this.riderScreenPx };
  }

  private riderZoomId: string | null = null;
  private riderZoom0 = 0;
  private riderScreenPx = 0;
  private readonly tmpV = new THREE.Vector4();

  /**
   * Cạnh lớn nhất (px CSS) của hình chiếu hộp bao mô hình lên màn hình, với nhân vật đặt tại (x, y, z), hướng
   * `heading`, scale `s`. Dùng chính ma trận chiếu của khung hình hiện tại. null nếu có góc nằm sau camera.
   */
  private projectedRiderPx(x: number, y: number, z: number, heading: number, s: number): number | null {
    const canvas = this.map?.getCanvas();
    if (!canvas) return null;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const c = Math.cos(heading), sn = Math.sin(heading);
    const M = this.camera.projectionMatrix;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const bx of RIDER_BOX[0]) for (const by of RIDER_BOX[1]) for (const bz of RIDER_BOX[2]) {
      const v = this.tmpV.set(x + s * (bx * c - by * sn), y + s * (bx * sn + by * c), z + s * bz, 1).applyMatrix4(M);
      if (v.w <= 1e-9) return null;
      const sx = ((v.x / v.w + 1) / 2) * W, sy = ((1 - v.y / v.w) / 2) * H;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
    }
    return Math.max(maxX - minX, maxY - minY);
  }

  private updateRider(mpp: number, zoom: number): void {
    const r = this.riderHandle, pose = this.riderPose;
    if (!r) return;
    const g = pose ? this.groups.get(pose.id) : undefined;
    // Chỉ hiện khi tuyến đã nâng ổn định và không ở chế độ tách hình học.
    if (!pose || !g || !g.object.visible || g.lift < 0.999 || g.explode > 0.01 || this.debugHideRider) {
      r.root.visible = false;
      return;
    }
    const thickness = g.solidU.uThickness.value as number;
    // Cùng công thức z với shader của dải đường: lift + comp·(explode + 4% độ dày) + độ dày (mặt trên).
    const roadTop = (g.solidU.uLift.value as number) + pose.comp * ((g.solidU.uExplode.value as number) + thickness * 0.04) + thickness;
    // Adaptive screen-space scaling: đo kích thước CHIẾU THỰC của hộp bao mô hình qua ma trận camera hiện tại
    // (zoom, pitch, bearing, khoảng cách, phối cảnh) rồi chỉnh scale đều 3 trục để kích thước trên màn hình
    // bằng mức chuẩn. Không phụ thuộc chiều dài/chiều rộng tuyến.
    if (this.riderZoomId !== pose.id) { this.riderZoomId = pose.id; this.riderZoom0 = zoom; }
    const zoomFactor = Math.min(RIDER_MAX_FACTOR, Math.max(RIDER_MIN_FACTOR, Math.pow(2, (zoom - this.riderZoom0) * RIDER_ZOOM_RESPONSE)));
    const targetPx = RIDER_REF_SCREEN_PX * zoomFactor;
    let s: number;
    const px1 = this.projectedRiderPx(pose.x, pose.y, roadTop, pose.heading, 1);
    if (px1 && px1 > 1e-9) {
      s = targetPx / px1;
      // Một bước hiệu chỉnh cho phần phi tuyến của phối cảnh.
      const pxS = this.projectedRiderPx(pose.x, pose.y, roadTop, pose.heading, s);
      if (pxS && pxS > 1e-9) s *= targetPx / pxS;
    } else {
      s = (RIDER_PX * mpp) / r.height; // dự phòng khi một góc hộp nằm sau camera
    }
    this.riderScreenPx = this.projectedRiderPx(pose.x, pose.y, roadTop, pose.heading, s) ?? 0;
    // Gốc mô hình (y = 0) là điểm tiếp xúc bánh xe → đặt đúng mặt trên của dải nổi ở mọi scale.
    r.root.position.set(pose.x, pose.y, roadTop + 0.002 * s * r.height);
    r.root.rotation.set(0, 0, pose.heading);
    r.root.scale.setScalar(s);
    for (const w of r.wheels) w.rotation.z = -pose.wheel;
    r.root.visible = true;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false; // không xoá color/depth buffer của MapLibre
  }

  onRemove(): void {
    // Chỉ giải phóng renderer; geometry/material giữ lại để tái sử dụng khi style đổi (gọi destroy() để huỷ hẳn).
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  destroy(): void {
    for (const g of this.groups.values()) g.disposables.forEach((d) => d.dispose());
    this.groups.clear();
    this.riderHandle?.dispose();
    this.riderHandle = null;
  }

  localToLngLat = (p: Vec2): [number, number] => fromLocal(this.frame, p);

  hasGroup(id: string): boolean {
    return this.groups.has(id);
  }

  /** t: 0 (nằm trên mặt đất, ẩn) → 1 (nâng tối đa). */
  setLift(id: string, t: number): void {
    const g = this.groups.get(id);
    if (!g) return;
    g.lift = t;
    g.solidU.uLift.value = g.liftHeight * t;
    // Hiện dần trong 15% đầu để tránh z-fighting với lớp đường mặt đất khi vừa rời mặt đất.
    const fade = Math.min(1, t / 0.15);
    g.solidU.uOpacity.value = g.opacity * fade;
    g.haloU.uOpacity.value = g.opacity * fade;
    g.leaderU.uOpacity.value = g.opacity * Math.min(1, t / 0.5);
    g.object.visible = t > 0.002;
  }

  setExplode(id: string, t: number): void {
    const g = this.groups.get(id);
    if (!g) return;
    g.explode = t;
    // Tách các thành phần theo z, tổng biên độ ≈ 60% độ nâng.
    const step = g.componentCount > 1 ? (g.liftHeight * 0.6) / (g.componentCount - 1) : 0;
    g.solidU.uExplode.value = step * t;
  }

  setGlow(id: string, v: number): void {
    const g = this.groups.get(id);
    if (g) g.solidU.uGlow.value = this.lowPower ? v * 0.4 : v;
  }

  /** Số đối tượng trong scene và tài nguyên GPU (kiểm tra rò rỉ khi đổi tuyến lặp lại). */
  stats(): { sceneChildren: number; geometries: number; textures: number; programs: number } {
    const info = this.renderer?.info;
    return {
      sceneChildren: this.scene.children.length,
      geometries: info?.memory.geometries ?? -1,
      textures: info?.memory.textures ?? -1,
      programs: info?.programs?.length ?? -1,
    };
  }

  anyVisible(): boolean {
    for (const g of this.groups.values()) if (g.object.visible) return true;
    return false;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.renderer || !this.map || !this.anyVisible()) return;
    const zoom = this.map.getZoom();
    const lat = this.map.getCenter().lat;
    const mpp = metersPerPixel(lat, zoom);
    for (const g of this.groups.values()) {
      if (!g.object.visible) continue;
      g.solidU.uWidth.value = RIBBON_WIDTH_PX * mpp;
      g.solidU.uThickness.value = RIBBON_THICKNESS_PX * mpp;
    }
    this.mainM.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix.copy(this.mainM).multiply(this.localM);
    this.lastMatrix.copy(this.camera.projectionMatrix);
    // Sau khi có ma trận chiếu của khung hình này → đo kích thước chiếu thực của nhân vật.
    this.updateRider(mpp, zoom);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    // Trả trạng thái GL sạch cho MapLibre.
    this.renderer.resetState();
  }
}
