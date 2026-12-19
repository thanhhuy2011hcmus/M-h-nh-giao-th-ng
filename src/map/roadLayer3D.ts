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
import type { RoadRecord } from '../types';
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
    const lines = r.feature!.geometry.coordinates.map((l) => l.map((p) => toLocal(this.frame, p)));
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

    const color = new THREE.Color(r.color);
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
    this.groups.set(r.stat.id, {
      id: r.stat.id, object, solidU, haloU, leaderU, disposables: [geo, lgeo, solidMat, haloMat, lmat],
      shape, liftHeight, lift: 0, opacity: 1, explode: 0, componentCount,
    });
    this.info.set(r.stat.id, { shape, liftHeight, componentCount, localLines: lines });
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
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    // Trả trạng thái GL sạch cho MapLibre.
    this.renderer.resetState();
  }
}
