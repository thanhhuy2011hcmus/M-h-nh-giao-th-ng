/**
 * Lớp MapLibre cho Road Explorer: một lớp hit-test trong suốt + một lớp đường chỉ hiện khi hover/chọn.
 * Bình thường không tô gì (không phủ mạng neon lên bản đồ). Các lớp được chèn DƯỚI lớp top 10 để top 10
 * luôn vẽ đè và được ưu tiên.
 */
import type { ExpressionSpecification, Map as MlMap } from 'maplibre-gl';
import type { ExplorerData } from './explorerData';

export const XSRC = 'atlas-explorer';
export const XL = { shadow: 'atlas-x-shadow', line: 'atlas-x-line', hit: 'atlas-x-hit' } as const;
/** Màu tuyến explorer đang chọn — chỉ là dấu hiệu "đang chọn", không mang nghĩa ùn tắc/tốc độ tốt. */
export const EXPLORER_GREEN = '#39C98B';

export function addExplorerLayers(map: MlMap, data: ExplorerData, beforeId: string): void {
  if (map.getSource(XSRC)) return;
  map.addSource(XSRC, { type: 'geojson', data: data.collection });
  const fs = (k: string) => ['coalesce', ['feature-state', k], 0] as unknown as ExpressionSpecification;
  const before = map.getLayer(beforeId) ? beforeId : undefined;
  map.addLayer({
    id: XL.shadow, type: 'line', source: XSRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#000000',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 26, 17, 48],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 8, 14, 18, 17, 30],
      'line-opacity': ['*', 0.55, fs('lift')],
    },
  }, before);
  map.addLayer({
    id: XL.line, type: 'line', source: XSRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      // Khi nổi: đường mặt đất thành vết chiếu màu ngà, giống top 10.
      'line-color': ['case', ['>', fs('lift'), 0.5], '#c9d3d4', EXPLORER_GREEN],
      'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 10, 2.2, 13, 3.6, 16, 6.5],
      'line-opacity': ['max', ['*', 0.85, fs('hover')], fs('selected')],
    },
  }, before);
  map.addLayer({
    id: XL.hit, type: 'line', source: XSRC,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#000000', 'line-width': 14, 'line-opacity': 0 },
  }, before);
}

export function setExplorerState(map: MlMap, featureId: number, st: Record<string, number>): void {
  if (map.getSource(XSRC)) map.setFeatureState({ source: XSRC, id: featureId }, st);
}
