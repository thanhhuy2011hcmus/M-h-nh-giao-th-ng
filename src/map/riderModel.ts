/**
 * "Yellow Scooter Rider" — mô hình 3D nguyên bản dựng hoàn toàn bằng geometry cơ bản của Three.js
 * (không tải model ngoài, không dùng ảnh 2D). Phong cách đồ chơi vinyl chibi: đầu tròn lớn, thân nhỏ,
 * mũ bảo hiểm retro vàng hai sọc nâu, kính bảo hộ gọng bạc, bộ đồ liền thân vàng ấm, găng ngà, giày nâu;
 * scooter cổ điển vàng bơ, đèn tròn viền bạc, hai gương bạc, yên nâu, lốp nâu đậm, mâm bạc, thùng hàng nâu.
 *
 * Hệ toạ độ mô hình: +X = phía trước, +Y = lên, Z = ngang; mặt đất tại y = 0; cao ≈ 1,9 đơn vị.
 * `createRider()` trả về group đã xoay sang hệ của lớp bản đồ (+X trước, +Z lên).
 *
 * Vật liệu: shader riêng (khuếch tán bọc + điểm sáng mờ + viền sáng), chiếu sáng theo pháp tuyến trong hệ
 * cục bộ và vẽ hai mặt. Lý do: ma trận chiếu của custom layer MapLibre có phép lật trục y (Mercator), làm
 * Three.js hiểu sai chiều mặt (winding) của vật liệu chuẩn; shader này không phụ thuộc chiều mặt.
 */
import * as THREE from 'three';

export const RIDER_PALETTE = {
  yellow: '#F5C84C', // bộ đồ, mũ
  butter: '#FFE18A', // thân scooter
  brown: '#765039', // sọc mũ, yên, thùng hàng, giày
  darkBrown: '#483529', // lốp
  ivory: '#F5F3EB', // găng tay, đèn
  silver: '#B8BEC3', // mâm, gương, viền đèn, gọng kính
  skin: '#F6D5B8',
  cheek: '#F2A0A0',
  ink: '#1E1A18', // mắt
  tail: '#D8574A', // đèn hậu
  lens: '#CFE3EA', // kính bảo hộ
} as const;

const VS = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vV = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uEmissive;
uniform vec3 uLightDir;
uniform vec3 uViewDir;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 n = normalize(vN);
  float ndl = dot(n, uLightDir);
  float diff = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);       // khuếch tán bọc (wrap) — mềm như vinyl
  diff = diff * diff * 0.85 + 0.15;
  vec3 h = normalize(uLightDir + uViewDir);
  float spec = pow(max(dot(n, h), 0.0), 28.0) * 0.18;  // điểm sáng mờ
  float rim = pow(1.0 - abs(dot(n, uViewDir)), 3.0) * 0.16;
  vec3 c = uColor * (0.34 + 0.78 * diff) + vec3(spec) + uColor * rim + uColor * uEmissive;
  gl_FragColor = vec4(c, uOpacity);
}`;

/** Hướng sáng/hướng nhìn trong hệ lớp bản đồ (x Đông, y Bắc, z lên). */
const LIGHT_DIR = new THREE.Vector3(-0.35, -0.45, 0.82).normalize();
const VIEW_DIR = new THREE.Vector3(0.0, -0.55, 0.83).normalize();

/**
 * Shader tự viết không chuyển không gian màu ở đầu ra, nên giữ nguyên giá trị sRGB của bảng màu
 * (THREE.Color(hex) sẽ tuyến tính hoá và làm vàng ngả cam/sẫm).
 */
function srgb(hex: string): THREE.Color {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Color().setRGB(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, THREE.LinearSRGBColorSpace);
}

export interface RiderHandle {
  /** Group gốc (đặt vị trí/hướng/tỉ lệ). */
  root: THREE.Group;
  /** Hai bánh xe — quay quanh trục ngang theo tiến độ. */
  wheels: THREE.Object3D[];
  /** Bóng tiếp xúc (mặt phẳng trong suốt dưới xe). */
  shadow: THREE.Mesh;
  /** Chiều cao thiết kế của mô hình (đơn vị mô hình). */
  height: number;
  setOpacity(v: number): void;
  dispose(): void;
}

export function createRider(): RiderHandle {
  const geos: THREE.BufferGeometry[] = [];
  const mats = new Map<string, THREE.ShaderMaterial>();
  const mat = (hex: string, emissive = 0): THREE.ShaderMaterial => {
    const key = `${hex}|${emissive}`;
    let m = mats.get(key);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: srgb(hex) }, uOpacity: { value: 1 }, uEmissive: { value: emissive },
          uLightDir: { value: LIGHT_DIR }, uViewDir: { value: VIEW_DIR },
        },
        vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide, transparent: false,
      });
      mats.set(key, m);
    }
    return m;
  };
  const P = RIDER_PALETTE;
  const g = <T extends THREE.BufferGeometry>(geo: T): T => { geos.push(geo); return geo; };
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, color: string,
    pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], emissive = 0) => {
    const m = new THREE.Mesh(geo, mat(color, emissive));
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.set(...scale);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };

  const model = new THREE.Group(); // hệ mô hình: +Y lên
  const SEG = 20;

  // ---------------------------------------------------------------- bánh xe
  const wheels: THREE.Object3D[] = [];
  const tireGeo = g(new THREE.TorusGeometry(0.17, 0.075, 10, 24));
  const rimGeo = g(new THREE.CylinderGeometry(0.115, 0.115, 0.11, SEG));
  const hubGeo = g(new THREE.SphereGeometry(0.05, 10, 8));
  for (const x of [0.6, -0.5]) {
    const w = new THREE.Group();
    w.position.set(x, 0.245, 0);
    add(w, tireGeo, P.darkBrown, [0, 0, 0]);
    add(w, rimGeo, P.silver, [0, 0, 0], [Math.PI / 2, 0, 0]);
    // nan hoa giản lược để thấy bánh quay
    add(w, g(new THREE.BoxGeometry(0.2, 0.025, 0.12)), P.brown, [0, 0, 0]);
    add(w, hubGeo, P.silver, [0, 0, 0.06]);
    model.add(w);
    wheels.push(w);
  }

  // ---------------------------------------------------------------- scooter (vàng bơ)
  const body = P.butter;
  // thân sau bo tròn
  add(model, g(new THREE.CapsuleGeometry(0.25, 0.42, 8, SEG)), body, [-0.32, 0.5, 0], [0, 0, Math.PI / 2], [1, 1, 0.82]);
  // sàn để chân
  add(model, g(new THREE.BoxGeometry(0.62, 0.08, 0.36)), body, [0.12, 0.31, 0]);
  // ốp mặt trước (leg shield), hơi ngả ra sau
  add(model, g(new THREE.CapsuleGeometry(0.15, 0.42, 8, SEG)), body, [0.5, 0.62, 0], [0, 0, -0.32], [1, 1, 1.25]);
  // chắn bùn trước
  add(model, g(new THREE.SphereGeometry(0.21, SEG, 12, 0, Math.PI * 2, 0, Math.PI / 2)), body, [0.6, 0.29, 0], [0, 0, 0], [1.15, 0.85, 0.75]);
  // cổ lái
  add(model, g(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 12)), P.silver, [0.62, 0.98, 0], [0, 0, -0.32]);
  // ghi-đông + tay nắm nâu
  add(model, g(new THREE.CylinderGeometry(0.035, 0.035, 0.62, 12)), P.silver, [0.67, 1.12, 0], [Math.PI / 2, 0, 0]);
  for (const z of [-0.29, 0.29]) add(model, g(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 12)), P.brown, [0.67, 1.12, z], [Math.PI / 2, 0, 0]);
  // đèn pha tròn + viền bạc
  add(model, g(new THREE.SphereGeometry(0.095, SEG, 12)), P.ivory, [0.79, 1.02, 0], [0, 0, 0], [0.7, 1, 1], 0.35);
  add(model, g(new THREE.TorusGeometry(0.1, 0.022, 8, SEG)), P.silver, [0.8, 1.02, 0], [0, Math.PI / 2, 0]);
  // hai gương bạc trên cần
  for (const z of [-0.24, 0.24]) {
    add(model, g(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6)), P.silver, [0.64, 1.23, z * 1.05], [z > 0 ? -0.35 : 0.35, 0, 0]);
    add(model, g(new THREE.SphereGeometry(0.055, 12, 8)), P.silver, [0.64, 1.33, z * 1.25], [0, 0, 0], [0.45, 1, 1]);
  }
  // yên nâu
  add(model, g(new THREE.CapsuleGeometry(0.11, 0.42, 6, SEG)), P.brown, [-0.26, 0.79, 0], [0, 0, Math.PI / 2], [1, 0.75, 1.15]);
  // thùng hàng nâu phía sau yên
  add(model, g(new THREE.BoxGeometry(0.36, 0.3, 0.38)), P.brown, [-0.72, 0.95, 0]);
  add(model, g(new THREE.BoxGeometry(0.38, 0.04, 0.4)), P.darkBrown, [-0.72, 1.11, 0]);
  // đèn hậu
  add(model, g(new THREE.SphereGeometry(0.05, 10, 8)), P.tail, [-0.72, 0.52, 0], [0, 0, 0], [0.6, 1, 1.4], 0.3);

  // ---------------------------------------------------------------- người lái (chibi)
  const suit = P.yellow;
  // thân
  add(model, g(new THREE.CapsuleGeometry(0.17, 0.2, 8, SEG)), suit, [-0.16, 1.07, 0], [0, 0, -0.22]);
  // hông/đùi ngồi trên yên
  for (const z of [-0.1, 0.1]) {
    add(model, g(new THREE.CapsuleGeometry(0.075, 0.28, 6, 12)), suit, [-0.04, 0.86, z], [0, 0, Math.PI / 2 - 0.15]);
    // cẳng chân xuống sàn
    add(model, g(new THREE.CapsuleGeometry(0.065, 0.3, 6, 12)), suit, [0.13, 0.6, z * 1.05], [0, 0, 0.25]);
    // giày nâu đặt trên sàn
    add(model, g(new THREE.SphereGeometry(0.075, 12, 8)), P.brown, [0.22, 0.39, z * 1.1], [0, 0, 0], [1.5, 0.75, 1]);
  }
  // tay: vai → ghi-đông
  for (const z of [-1, 1]) {
    const shoulder = new THREE.Vector3(-0.1, 1.2, 0.15 * z);
    const grip = new THREE.Vector3(0.64, 1.12, 0.27 * z);
    const dir = grip.clone().sub(shoulder);
    const len = dir.length();
    const arm = add(model, g(new THREE.CapsuleGeometry(0.066, len - 0.1, 6, 12)), suit,
      [(shoulder.x + grip.x) / 2, (shoulder.y + grip.y) / 2, (shoulder.z + grip.z) / 2]);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    // găng tay ngà ôm tay nắm
    add(model, g(new THREE.SphereGeometry(0.07, 12, 10)), P.ivory, [grip.x, grip.y + 0.01, grip.z]);
  }
  // đầu lớn
  const headY = 1.55;
  add(model, g(new THREE.SphereGeometry(0.29, 24, 18)), P.skin, [0.0, headY, 0]);
  // mũ bảo hiểm retro (nửa cầu trên, hơi lớn hơn đầu)
  add(model, g(new THREE.SphereGeometry(0.318, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.47)), suit, [-0.03, headY + 0.04, 0]);
  // viền nâu quanh mép mũ
  add(model, g(new THREE.TorusGeometry(0.312, 0.026, 8, 32)), P.brown, [-0.03, headY + 0.065, 0], [Math.PI / 2, 0, 0]);
  // hai sọc nâu dọc chạy trước–sau đỉnh mũ
  for (const z of [-0.075, 0.075]) {
    add(model, g(new THREE.TorusGeometry(0.312, 0.02, 6, 28, Math.PI * 0.86)), P.brown, [-0.03, headY + 0.06, z], [0, 0, Math.PI * 0.07]);
  }
  // kính bảo hộ: gọng bạc + mắt kính trong, đặt trên vành trước của mũ
  for (const z of [-0.085, 0.085]) {
    add(model, g(new THREE.TorusGeometry(0.055, 0.015, 8, 18)), P.silver, [0.255, headY + 0.2, z], [0, Math.PI / 2 - 0.85, 0]);
    add(model, g(new THREE.CircleGeometry(0.048, 16)), P.lens, [0.258, headY + 0.2, z], [0, Math.PI / 2 - 0.85, 0], [1, 1, 1], 0.2);
  }
  add(model, g(new THREE.BoxGeometry(0.03, 0.022, 0.06)), P.silver, [0.262, headY + 0.205, 0]);
  // mặt: mắt đen, má hồng, nụ cười
  for (const z of [-0.1, 0.1]) {
    add(model, g(new THREE.SphereGeometry(0.036, 10, 8)), P.ink, [0.268, headY - 0.02, z], [0, 0, 0], [0.55, 1.3, 1]);
    add(model, g(new THREE.SphereGeometry(0.045, 10, 8)), P.cheek, [0.245, headY - 0.1, z * 1.5], [0, 0, 0], [0.35, 0.65, 1]);
  }
  add(model, g(new THREE.TorusGeometry(0.04, 0.011, 6, 12, Math.PI)), P.darkBrown, [0.282, headY - 0.1, 0], [0, Math.PI / 2, Math.PI]);

  // ---------------------------------------------------------------- bóng tiếp xúc
  const shadowMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0.32 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `uniform float uOpacity; varying vec2 vUv;
      void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.15, d) * uOpacity; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const shadowGeo = g(new THREE.PlaneGeometry(2.1, 0.9));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2; // nằm trên mặt phẳng y = 0 của mô hình
  shadow.position.set(0.02, 0.012, 0);
  shadow.renderOrder = 3;
  shadow.frustumCulled = false;
  model.add(shadow);

  // Mô hình (+Y lên) → hệ lớp bản đồ (+Z lên): xoay +90° quanh X.
  model.rotation.x = Math.PI / 2;
  const root = new THREE.Group();
  root.add(model);
  root.name = 'yellow-scooter-rider';

  return {
    root, wheels, shadow, height: 1.9,
    setOpacity(v: number) {
      for (const m of mats.values()) {
        m.uniforms.uOpacity.value = v;
        m.transparent = v < 0.999;
      }
      shadowMat.uniforms.uOpacity.value = 0.32 * v;
    },
    dispose() {
      geos.forEach((x) => x.dispose());
      mats.forEach((m) => m.dispose());
      shadowMat.dispose();
    },
  };
}
