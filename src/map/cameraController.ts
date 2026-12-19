import type { Map as MlMap, PaddingOptions } from 'maplibre-gl';
import type { Bounds, LngLat } from '../types';
import { chooseBearing, metersPerPixel, type Shape, type Vec2 } from './roadGeometry';

export interface FocusTarget {
  shape: Shape;
  liftHeight: number;
  localLines: Vec2[][];
  /** Hàm chuyển mét cục bộ → lng/lat (để đặt tâm camera). */
  toLngLat: (p: Vec2) => LngLat;
}

export interface CameraPlan {
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
}

/**
 * Tính góc nhìn cho một tuyến: bearing theo trục chính (nhìn chéo dọc tuyến), pitch theo hình dạng,
 * zoom để toàn bộ tuyến (đã nâng) nằm trong vùng nhìn thấy sau khi trừ padding của panel.
 */
export function planCamera(t: FocusTarget, view: { width: number; height: number; padding: PaddingOptions }): CameraPlan {
  const { shape, liftHeight, localLines } = t;
  const bearing = chooseBearing(shape);
  const pitch = shape.majorExtent > 15000 ? 46 : shape.elongation > 3 ? 58 : 52;

  // Hệ màn hình: u = phải, v = lên (theo hướng bearing).
  const b = (bearing * Math.PI) / 180;
  const upE = Math.sin(b), upN = Math.cos(b); // hướng "lên màn hình" trên mặt đất
  const rtE = Math.cos(b), rtN = -Math.sin(b);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const l of localLines) for (const [x, y] of l) {
    const u = x * rtE + y * rtN, v = x * upE + y * upN;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const p = (pitch * Math.PI) / 180;
  const availW = Math.max(120, view.width - (view.padding.left ?? 0) - (view.padding.right ?? 0));
  const availH = Math.max(120, view.height - (view.padding.top ?? 0) - (view.padding.bottom ?? 0));
  const extU = maxU - minU;
  // Theo phương dọc màn hình: chiều sâu bị nén ~cos(pitch), cộng phần nhô lên của độ nâng.
  const extV = (maxV - minV) * Math.cos(p) + liftHeight * Math.sin(p);
  const mppNeeded = Math.max(extU / availW, extV / availH) * 1.18; // biên an toàn cho phối cảnh
  // Tâm khung: giữa vùng bao theo hệ màn hình, dời "về phía trước" một nửa độ nâng × tan(pitch)
  // để cả đường nổi lẫn vết chiếu trên mặt đất cùng nằm giữa khung.
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2 + 0.5 * liftHeight * Math.tan(p) * 0.6;
  const cx = cu * rtE + cv * upE;
  const cy = cu * rtN + cv * upN;
  const center = t.toLngLat([cx, cy]);
  const zoom0 = Math.log2((40075016.68557849 * Math.cos((center[1] * Math.PI) / 180)) / (512 * mppNeeded));
  const zoom = Math.min(17.2, Math.max(10, zoom0));
  return { center, zoom, bearing, pitch };
}

export class CameraController {
  constructor(private readonly map: MlMap, private readonly getPadding: () => PaddingOptions) {}

  focus(plan: CameraPlan, reducedMotion: boolean): void {
    const padding = this.getPadding();
    const opts = { center: plan.center, zoom: plan.zoom, bearing: plan.bearing, pitch: plan.pitch, padding };
    this.map.stop();
    if (reducedMotion) this.map.jumpTo(opts);
    else this.map.easeTo({ ...opts, duration: 1400, easing: (t) => 1 - Math.pow(1 - t, 3), essential: false });
  }

  overview(bounds: Bounds, reducedMotion: boolean, opts: { pitch?: number; bearing?: number } = {}): void {
    const padding = this.getPadding();
    const cam = this.map.cameraForBounds(bounds, { padding, bearing: opts.bearing ?? 0 });
    if (!cam) return;
    const target = { ...cam, pitch: opts.pitch ?? 32, bearing: opts.bearing ?? 0, padding, zoom: (cam.zoom ?? 12) - 0.1 };
    this.map.stop();
    if (reducedMotion) this.map.jumpTo(target);
    else this.map.easeTo({ ...target, duration: 1300, easing: (t) => 1 - Math.pow(1 - t, 3) });
  }
}

/** Kiểm tra nhanh: trả về mét/pixel tại góc nhìn hiện tại (dùng trong test E2E). */
export function currentMpp(map: MlMap): number {
  return metersPerPixel(map.getCenter().lat, map.getZoom());
}
