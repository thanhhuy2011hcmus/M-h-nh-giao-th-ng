import maplibregl, { type Map as MlMap, type StyleSpecification } from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';
import type { AtlasData, Bounds } from '../types';

export const DEFAULT_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
export const STYLE_URL: string = (import.meta.env.VITE_MAP_STYLE_URL as string | undefined)?.trim() || DEFAULT_STYLE_URL;

export const SRC = 'atlas-roads';
export const L = {
  shadow: 'atlas-roads-shadow',
  casing: 'atlas-roads-casing',
  line: 'atlas-roads-line',
  hit: 'atlas-roads-hit',
  label: 'atlas-roads-label',
} as const;

/** Bảng màu bản đồ nền — tinh chỉnh sau khi xem render thật (xem docs/DESIGN_BRIEF.md). */
const BASE = {
  bg: '#0f161b',
  land: '#111a20',
  water: '#0b1f2a',
  park: '#13211d',
  building: '#141e25',
  buildingOutline: '#1a262e',
  roadMinor: '#1a252c',
  roadMajor: '#24323a',
  roadCasing: '#18232a',
  label: '#6f8188',
  labelHalo: '#0f161b',
};

/** Style tối giản khi không tải được bản đồ nền: chỉ nền + lưới kinh/vĩ độ thật + dữ liệu local. */
export function fallbackStyle(): StyleSpecification {
  const lines: Feature[] = [];
  for (let lon = 106.4; lon <= 107.0001; lon += 0.05) {
    lines.push({ type: 'Feature', properties: { major: Math.abs((lon * 10) % 1) < 0.01 }, geometry: { type: 'LineString', coordinates: [[lon, 10.5], [lon, 11.1]] } });
  }
  for (let lat = 10.5; lat <= 11.1001; lat += 0.05) {
    lines.push({ type: 'Feature', properties: { major: Math.abs((lat * 10) % 1) < 0.01 }, geometry: { type: 'LineString', coordinates: [[106.4, lat], [107.0, lat]] } });
  }
  return {
    version: 8,
    sources: { graticule: { type: 'geojson', data: { type: 'FeatureCollection', features: lines } } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': BASE.bg } },
      {
        id: 'graticule', type: 'line', source: 'graticule',
        paint: { 'line-color': ['case', ['get', 'major'], '#33454f', '#202d35'], 'line-width': ['case', ['get', 'major'], 1.2, 1] },
      },
    ],
  };
}

/** Phủ lại màu style nền cho thống nhất với bảng màu của atlas (chỉ đổi paint, không đổi dữ liệu). */
export function tintBasemap(map: MlMap): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  const set = (id: string, prop: string, v: unknown) => {
    try { map.setPaintProperty(id, prop, v); } catch { /* lớp có thể không có thuộc tính này */ }
  };
  for (const layer of style.layers) {
    const id = layer.id;
    if (id.startsWith('atlas-')) continue;
    if (layer.type === 'background') set(id, 'background-color', BASE.bg);
    else if (layer.type === 'fill') {
      if (/water/.test(id)) set(id, 'fill-color', BASE.water);
      else if (/park|wood|grass|landcover/.test(id)) { set(id, 'fill-color', BASE.park); set(id, 'fill-opacity', 0.7); }
      else if (/building/.test(id)) { set(id, 'fill-color', BASE.building); set(id, 'fill-outline-color', BASE.buildingOutline); set(id, 'fill-opacity', 0.55); }
      else if (/residential|landuse/.test(id)) { set(id, 'fill-color', BASE.land); set(id, 'fill-opacity', 0.5); }
    } else if (layer.type === 'line') {
      if (/aeroway/.test(id)) { set(id, 'line-color', BASE.roadMinor); set(id, 'line-opacity', 0.6); }
      else if (/waterway/.test(id)) set(id, 'line-color', BASE.water);
      else if (/casing/.test(id)) set(id, 'line-color', BASE.roadCasing);
      else if (/motorway|major|trunk|primary/.test(id)) set(id, 'line-color', BASE.roadMajor);
      else if (/minor|path|highway|road/.test(id)) set(id, 'line-color', BASE.roadMinor);
      else if (/rail/.test(id)) { set(id, 'line-color', '#1d2930'); }
      else if (/boundary/.test(id)) set(id, 'line-opacity', 0.25);
    } else if (layer.type === 'symbol') {
      set(id, 'text-color', BASE.label);
      set(id, 'text-halo-color', BASE.labelHalo);
      // Nhãn tiếng Việt (tên địa phương) thay vì tên tiếng Anh của style gốc.
      const lay = layer.layout as Record<string, unknown> | undefined;
      if (lay && 'text-field' in lay && !/country|state|continent/.test(id)) {
        try { map.setLayoutProperty(id, 'text-field', ['coalesce', ['get', 'name:vi'], ['get', 'name']]); } catch { /* bỏ qua */ }
      }
      if (/road_oneway|oneway/.test(id)) map.setLayoutProperty(id, 'visibility', 'none');
      if (/poi/.test(id)) map.setLayoutProperty(id, 'visibility', 'none');
    }
  }
}

export function roadsFeatureCollection(data: AtlasData): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: data.roads.filter((r) => r.feature).map((r, i) => ({
      type: 'Feature',
      id: i + 1, // feature-state cần id số
      properties: {
        road_id: r.stat.id, rank: r.stat.rank, name: r.stat.road_name, color: r.color,
        rate: r.stat.reported_rate_pct, minor: r.stat.id.startsWith('hem-') ? 1 : 0,
      },
      geometry: r.feature!.geometry,
    })),
  };
}

/** Thêm nguồn + lớp mặt đất. Gọi lại an toàn sau mỗi lần style được nạp lại. */
export function addRoadLayers(map: MlMap, data: AtlasData): void {
  if (map.getSource(SRC)) return;
  map.addSource(SRC, { type: 'geojson', data: roadsFeatureCollection(data), promoteId: undefined });
  const fs = (k: string) => ['coalesce', ['feature-state', k], 0] as unknown as maplibregl.ExpressionSpecification;
  // ['zoom'] phải nằm ở interpolate cấp cao nhất; phần feature-state cộng vào từng điểm dừng.
  const zoomW = (base: unknown, extra: unknown) => ['interpolate', ['exponential', 1.4], ['zoom'],
    10, ['+', ['*', base, 0.55], extra], 13, ['+', base, extra], 16, ['+', ['*', base, 2.2], extra]] as unknown as maplibregl.ExpressionSpecification;

  map.addLayer({
    id: L.shadow, type: 'line', source: SRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#000000',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 26, 17, 48],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 8, 14, 18, 17, 30],
      'line-opacity': ['*', 0.55, fs('lift')],
    },
  });
  map.addLayer({
    id: L.casing, type: 'line', source: SRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#0b1115',
      'line-width': zoomW(4.2, ['+', ['*', 3, fs('hover')], ['*', 2, fs('selected')]]),
      'line-opacity': ['-', 0.9, ['*', 0.6, fs('dim')]],
    },
  });
  map.addLayer({
    id: L.line, type: 'line', source: SRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      // Khi tuyến được nâng, đường trên mặt đất chuyển thành vết chiếu màu ngà để phân biệt với vật thể nổi.
      'line-color': ['case', ['>', fs('lift'), 0.5], '#c9d3d4', ['get', 'color']],
      'line-width': zoomW(['case', ['==', ['get', 'minor'], 1], 2.2, 2.6], ['+', ['*', 2, fs('hover')], ['*', 1.5, fs('selected')]]),
      'line-opacity': ['-', 1, ['*', 0.78, fs('dim')]],
    },
  });
  map.addLayer({
    id: L.hit, type: 'line', source: SRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#000000', 'line-width': 22, 'line-opacity': 0 },
  });
}

export interface CreateMapResult {
  map: MlMap;
  usingFallback: () => boolean;
}

export function createMap(container: HTMLElement, initialBounds: Bounds, onBasemapFailure: (msg: string) => void): CreateMapResult {
  let fallback = false;
  const map = new maplibregl.Map({
    container,
    style: STYLE_URL,
    bounds: initialBounds,
    fitBoundsOptions: { padding: 40 },
    pitch: 0,
    maxPitch: 70,
    minZoom: 9,
    maxZoom: 18.5,
    attributionControl: false,
    canvasContextAttributes: { antialias: true },
    renderWorldCopies: false,
  });
  map.addControl(new maplibregl.AttributionControl({
    compact: false,
    customAttribution: 'Hình học tuyến: © OpenStreetMap contributors (ODbL) · Thống kê: B6, đồ án 2020–2021',
  }), 'bottom-right');

  // Style nền tham chiếu một vài pattern không có trong sprite → thay bằng ảnh trong suốt 1×1.
  map.on('styleimagemissing', (e) => {
    if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });

  const switchToFallback = (reason: string) => {
    if (fallback) return;
    fallback = true;
    onBasemapFailure(reason);
    map.setStyle(fallbackStyle());
  };

  // Style không tải được (mất mạng / URL sai) → chuyển chế độ tối giản.
  let styleArrived = false;
  const styleTimer = window.setTimeout(() => {
    if (!styleArrived) switchToFallback('Hết thời gian chờ tải style bản đồ nền.');
  }, 12000);
  map.once('style.load', () => { styleArrived = true; window.clearTimeout(styleTimer); });

  let tileErrors = 0;
  map.on('error', (e) => {
    const err = e.error as (Error & { status?: number; url?: string }) | undefined;
    const msg = err?.message ?? 'lỗi không xác định';
    if (!styleArrived && !fallback) {
      window.clearTimeout(styleTimer);
      console.warn('[map] style error:', msg);
      switchToFallback('Không tải được bản đồ nền (mất mạng hoặc máy chủ tile không phản hồi).');
      return;
    }
    // Lỗi lập trình (ví dụ biểu thức style) không phải lỗi mạng: ghi console, không đổi chế độ nền.
    if (!/tile|pbf|Failed to fetch|NetworkError|AJAXError|status/i.test(msg)) { console.error('[map]', msg); return; }
    if (!fallback) {
      tileErrors++;
      if (tileErrors === 4) onBasemapFailure('Một số ô bản đồ nền không tải được; hình học tuyến đường vẫn hiển thị từ dữ liệu local.');
    }
  });
  return { map, usingFallback: () => fallback };
}
