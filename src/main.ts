import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import maplibregl, { type Map as MlMap, type MapMouseEvent, type PaddingOptions } from 'maplibre-gl';
import { loadAtlasData } from './data';
import { fmtInt } from './format';
import type { AtlasData, Bounds, RoadRecord } from './types';
import { AnimationController, easeInOutCubic, easeOutCubic } from './map/animationController';
import { CameraController, planCamera } from './map/cameraController';
import { addRoadLayers, createMap, L, SRC, tintBasemap } from './map/createMap';
import { FloatingRoadsLayer } from './map/roadLayer3D';
import { boundsOf, pointSegDist, type Vec2 } from './map/roadGeometry';
import { RankingPanel } from './ui/rankingPanel';
import { RoadDetail } from './ui/roadDetail';
import { renderLegend } from './ui/legend';
import { PresentationMode } from './ui/presentationMode';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Thông số chuyển động (thiết kế, không phải số liệu giao thông). */
const T = { camera: 1400, lift: 950, lower: 650, dim: 300, liftDelay: 260 };

const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileMq = window.matchMedia('(max-width: 760px)');

function showNotice(msg: string): void {
  $('notice-text').textContent = msg;
  $('notice').hidden = false;
}
$('notice-close').addEventListener('click', () => { $('notice').hidden = true; });

function renderMethod(data: AtlasData): void {
  const m = data.meta;
  $('method').innerHTML = `
    <p><strong>Cách đọc.</strong> Bản ghi ùn tắc: vận tốc &lt; 5 km/h. Tỷ lệ = bản ghi ùn tắc / tổng bản ghi của tên đường, chỉ xét tên có ≥ 500 bản ghi.</p>
    <p class="method-limits">Tỷ lệ bản ghi, không phải tỷ lệ thời gian ùn tắc. Chưa đối chiếu vị trí từng bản ghi; không phải xếp hạng toàn thành phố.</p>
    <details class="method-src">
      <summary>Nguồn dữ liệu</summary>
      <p>Thống kê: biểu đồ B6 của đồ án, ${m.period}; ${fmtInt(m.clean_record_total_dataset)} bản ghi sạch của toàn bộ dữ liệu (không phải tổng của 10 tuyến); segment_id gộp theo tên đường chuẩn hoá.</p>
      <p>Hình học tuyến: © OpenStreetMap contributors (ODbL), bản hiện hành, chỉ để tham chiếu vị trí, không phải phạm vi đo. Bản đồ nền: OpenFreeMap / OpenMapTiles.</p>
    </details>`;
}

async function boot(): Promise<void> {
  const loading = $('loading');
  const retry = $<HTMLButtonElement>('loading-retry');
  let data: AtlasData;
  try {
    data = await loadAtlasData();
  } catch (e) {
    $('loading-text').textContent = `Không tải được dữ liệu thống kê. ${(e as Error).message}`;
    retry.hidden = false;
    retry.onclick = () => {
      retry.hidden = true;
      $('loading-text').textContent = 'Đang tải dữ liệu…';
      void boot();
    };
    return;
  }
  renderMethod(data);
  renderLegend($('legend'));
  if (data.warnings.length) showNotice(data.warnings.join(' · '));
  start(data);
  loading.hidden = true;
}

function start(data: AtlasData): void {
  const app = $('app');
  const detailEl = $('detail');
  const scopeNote = $('scope-note');
  const layer3d = new FloatingRoadsLayer(data.roads);

  // ---------------------------------------------------------------- overview bounds
  const geoRoads = data.roads.filter((r) => r.feature);
  const isLong = (r: RoadRecord) => (layer3d.info.get(r.stat.id)?.shape.majorExtent ?? 0) > 15000;
  const urban = geoRoads.filter((r) => !isLong(r));
  const longRoads = geoRoads.filter(isLong);
  const overviewBounds: Bounds = boundsOf((urban.length ? urban : geoRoads).flatMap((r) => r.feature!.geometry.coordinates));
  const regionBounds: Bounds = geoRoads.length ? boundsOf(geoRoads.flatMap((r) => r.feature!.geometry.coordinates)) : [106.55, 10.7, 106.8, 10.9];
  const overviewNote = longRoads.length
    ? `Góc nhìn tổng quan không bao trọn ${longRoads.map((r) => r.stat.road_name).join(', ')} (tuyến dài). Bấm “Toàn vùng” để xem hết.`
    : '';

  const { map, usingFallback } = createMap($('map'), geoRoads.length ? overviewBounds : regionBounds, (msg) => {
    showNotice(`${msg} Đang dùng chế độ nền tối giản: lưới kinh–vĩ độ và hình học tuyến đường lưu local; không vẽ mạng đường thay thế.`);
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-right');

  // road_id ↔ feature id số (feature-state)
  const fid = new Map<string, number>();
  geoRoads.forEach((r, i) => fid.set(r.stat.id, i + 1));
  const setState = (id: string, st: Record<string, number>) => {
    const f = fid.get(id);
    if (f !== undefined && map.getSource(SRC)) map.setFeatureState({ source: SRC, id: f }, st);
  };

  // ---------------------------------------------------------------- state
  let selected: string | null = null;
  let hovered: string | null = null;
  const anim = new AnimationController(() => map.triggerRepaint());
  const reduced = () => reducedMotionMq.matches;

  const getPadding = (): PaddingOptions => {
    const stage = $('stage').getBoundingClientRect();
    if (mobileMq.matches) {
      const rail = $('rail').getBoundingClientRect();
      const det = detailEl.hidden ? 0 : detailEl.getBoundingClientRect().height;
      const covered = Math.max(stage.bottom - rail.top, det);
      return { top: 64, left: 24, right: 24, bottom: Math.min(stage.height * 0.6, covered + 16) };
    }
    const detW = detailEl.hidden ? 0 : detailEl.getBoundingClientRect().width + 32;
    return { top: 76, left: 48, right: Math.max(56, detW), bottom: 96 };
  };
  const camera = new CameraController(map, getPadding);

  const applyDim = (v: number) => {
    for (const r of geoRoads) setState(r.stat.id, { dim: r.stat.id === selected ? 0 : v });
  };
  const applyLift = (id: string, v: number) => {
    layer3d.setLift(id, v);
    setState(id, { lift: v });
  };

  // ---------------------------------------------------------------- UI
  const ranking = new RankingPanel($('ranking') as HTMLOListElement, data.roads, {
    onSelect: (id) => toggleSelect(id),
    onHover: (id) => setHover(id),
  });
  const detail = new RoadDetail(detailEl, data, {
    onClose: () => deselect(),
    onExplode: (on) => {
      if (!selected) return;
      const id = selected;
      if (reduced()) anim.set(`explode:${id}`, on ? 1 : 0, (v) => layer3d.setExplode(id, v));
      else anim.to(`explode:${id}`, on ? 1 : 0, { duration: 700, onUpdate: (v) => layer3d.setExplode(id, v) });
    },
  });
  const presentation = new PresentationMode(app, $<HTMLButtonElement>('btn-present'), () => {
    window.setTimeout(() => map.resize(), 60);
  });

  function setHover(id: string | null): void {
    if (hovered === id) return;
    if (hovered) setState(hovered, { hover: 0 });
    hovered = id;
    if (id && id !== selected) setState(id, { hover: 1 });
    ranking.setHover(id);
    map.getCanvas().style.cursor = id ? 'pointer' : '';
  }

  function lower(id: string): void {
    anim.to(`explode:${id}`, 0, { duration: 300, onUpdate: (v) => layer3d.setExplode(id, v) });
    if (reduced()) anim.set(`lift:${id}`, 0, (v) => applyLift(id, v));
    else anim.to(`lift:${id}`, 0, { duration: T.lower, easing: easeInOutCubic, onUpdate: (v) => applyLift(id, v) });
    setState(id, { selected: 0 });
  }

  function select(id: string): void {
    const rec = data.byId.get(id);
    if (!rec) return;
    const prev = selected;
    selected = id;
    // 1. Trạng thái + UI phản hồi ngay, không chờ animation.
    ranking.setSelected(id);
    ranking.scrollTo(id);
    detail.show(rec);
    app.classList.add('has-selection');
    scopeNote.hidden = true;
    if (hovered) setState(hovered, { hover: 0 });
    if (prev && prev !== id) lower(prev);

    if (!rec.feature || !layer3d.hasGroup(id)) {
      // Tuyến chưa có hình học: mở thống kê, không có hiệu ứng địa lý.
      anim.to('dim', 0, { duration: T.dim, onUpdate: applyDim });
      return;
    }
    setState(id, { selected: 1, hover: 0, dim: 0 });
    // 2. Làm mờ các tuyến khác.
    if (reduced()) anim.set('dim', 1, applyDim);
    else anim.to('dim', 1, { duration: T.dim, onUpdate: applyDim });
    // 3. Camera.
    const info = layer3d.info.get(id)!;
    const plan = planCamera(
      { shape: info.shape, liftHeight: info.liftHeight, localLines: info.localLines, toLngLat: layer3d.localToLngLat },
      { width: $('stage').clientWidth, height: $('stage').clientHeight, padding: getPadding() },
    );
    camera.focus(plan, reduced());
    // 4. Nâng tuyến.
    layer3d.setGlow(id, 1);
    if (reduced()) anim.set(`lift:${id}`, 1, (v) => applyLift(id, v));
    else anim.to(`lift:${id}`, 1, { duration: T.lift, delay: T.liftDelay, easing: easeOutCubic, onUpdate: (v) => applyLift(id, v) });
  }

  function deselect(): void {
    if (!selected) {
      camera.overview(overviewBounds, reduced());
      return;
    }
    const prev = selected;
    selected = null;
    lower(prev);
    ranking.setSelected(null);
    detail.hide();
    app.classList.remove('has-selection');
    if (reduced()) anim.set('dim', 0, applyDim);
    else anim.to('dim', 0, { duration: T.dim, onUpdate: applyDim });
    camera.overview(overviewBounds, reduced());
    scopeNote.hidden = !overviewNote;
  }

  function toggleSelect(id: string): void {
    if (selected === id) deselect();
    else select(id);
  }

  // ---------------------------------------------------------------- map picking
  /** Chọn tuyến gần con trỏ nhất trong số các tuyến dưới vùng chạm — tránh chọn nhầm hẻm thành đường lớn. */
  function pick(e: MapMouseEvent, radius: number): string | null {
    const p = e.point;
    const feats = map.queryRenderedFeatures([[p.x - radius, p.y - radius], [p.x + radius, p.y + radius]], { layers: [L.hit] });
    const ids = [...new Set(feats.map((f) => f.properties?.road_id as string))].filter(Boolean);
    if (ids.length <= 1) return ids[0] ?? null;
    let best: string | null = null, bestD = Infinity;
    for (const id of ids) {
      const lines = data.byId.get(id)?.feature?.geometry.coordinates ?? [];
      for (const l of lines) {
        let a = map.project(l[0] as [number, number]);
        for (let i = 1; i < l.length; i++) {
          const b = map.project(l[i] as [number, number]);
          const d = pointSegDist([p.x, p.y], [a.x, a.y] as Vec2, [b.x, b.y] as Vec2);
          if (d < bestD) { bestD = d; best = id; }
          a = b;
        }
      }
    }
    return best;
  }

  const onStyleLoad = () => {
    if (!usingFallback()) tintBasemap(map);
    addRoadLayers(map, data);
    if (!map.getLayer(layer3d.id)) map.addLayer(layer3d);
    // Khôi phục feature-state sau khi style nạp lại.
    for (const r of geoRoads) {
      const id = r.stat.id;
      setState(id, { dim: selected && id !== selected ? anim.get('dim') : 0, selected: id === selected ? 1 : 0, lift: anim.get(`lift:${id}`) });
    }
  };
  map.on('style.load', onStyleLoad);
  map.once('load', () => {
    camera.overview(overviewBounds, reduced());
    scopeNote.textContent = overviewNote;
    scopeNote.hidden = !overviewNote;
  });

  map.on('mousemove', L.hit, (e) => setHover(pick(e, 6)));
  map.on('mouseleave', L.hit, () => setHover(null));
  map.on('click', (e) => {
    const id = pick(e, e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'touch' ? 16 : 8);
    if (id) toggleSelect(id);
  });

  $('btn-overview').addEventListener('click', () => deselect());
  $('btn-region').addEventListener('click', () => {
    camera.overview(regionBounds, reduced(), { pitch: 20 });
    scopeNote.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (presentation.exitCss()) return;
    if (document.fullscreenElement) return; // trình duyệt tự thoát fullscreen
    deselect();
  });

  // Bottom sheet trên mobile.
  const handle = $<HTMLButtonElement>('sheet-handle');
  handle.addEventListener('click', () => {
    const open = !$('rail').classList.contains('is-expanded');
    $('rail').classList.toggle('is-expanded', open);
    handle.setAttribute('aria-expanded', String(open));
  });

  // Máy yếu: giảm pixel ratio và quầng sáng.
  const lowPower = (navigator.hardwareConcurrency ?? 8) <= 4;
  if (lowPower) {
    layer3d.lowPower = true;
    map.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  }

  map.on('webglcontextlost', () => {
    anim.dispose();
    showNotice('Mất ngữ cảnh WebGL (GPU bị đặt lại). Hãy tải lại trang nếu bản đồ không tự khôi phục.');
  });
  map.on('webglcontextrestored', () => {
    if (map.getLayer(layer3d.id)) map.removeLayer(layer3d.id);
    map.addLayer(layer3d);
  });
  window.addEventListener('pagehide', () => {
    anim.dispose();
    layer3d.destroy();
  });

  // Móc kiểm thử E2E (chỉ đọc trạng thái + gọi hành động công khai).
  (window as unknown as { __atlas: unknown }).__atlas = {
    map: map as MlMap,
    get selected() { return selected; },
    select: (id: string) => toggleSelect(id),
    reset: () => deselect(),
    liftOf: (id: string) => anim.get(`lift:${id}`),
    animating: () => anim.isAnimating() || map.isMoving(),
    visibleMeshes: () => data.roads.filter((r) => anim.get(`lift:${r.stat.id}`) > 0.002).map((r) => r.stat.id),
    usingFallback,
    gpuStats: () => layer3d.stats(),
  };
}

void boot();
