import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import type { Geometry } from 'geojson';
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
import { RiderController } from './map/riderController';
import { buildRiderPath, type RiderPath } from './map/riderPath';
import { loadExplorer, type ExplorerData } from './explorer/explorerData';
import { addExplorerLayers, EXPLORER_GREEN, isCoverageVisible, setCoverageVisible, setExplorerState, XL } from './explorer/explorerLayer';
import { RoadSearch } from './ui/roadSearch';
import type { SearchEntry } from './ui/searchIndex';
import { loadHotspots, mutedColor, type HotspotData } from './hotspots/hotspotData';
import { addHotspotGround, HotspotLabels, hotspotLegendHtml, HotspotPanel, removeHotspotGround } from './hotspots/hotspotView';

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

  // ---------------------------------------------------------------- nhân vật xe máy (một lượt / tuyến đang chọn)
  const riderPaths = new Map<string, RiderPath | null>();
  const rider = new RiderController(layer3d, () => map.triggerRepaint(), reduced);
  const pathFor = (gid: string): RiderPath | null => {
    if (!riderPaths.has(gid)) {
      const info = layer3d.info.get(gid);
      riderPaths.set(gid, info ? buildRiderPath(info.localLines) : null);
    }
    return riderPaths.get(gid) ?? null;
  };
  /** Chỉ gọi khi hiệu ứng nâng đã ổn định (onDone của tween nâng). */
  const startRider = (gid: string) => {
    if (hotMode) return;
    const p = pathFor(gid);
    if (p) rider.start(gid, p);
  };

  // ---------------------------------------------------------------- Road Explorer (tuyến có dữ liệu ngoài top 10)
  let explorer: ExplorerData | null = null;
  let selectedX: string | null = null;
  let hoveredX: string | null = null;
  const xgid = (rid: string) => `x:${rid}`;
  const setX = (rid: string, st: Record<string, number>) => {
    const r = explorer?.byId.get(rid);
    if (r) setExplorerState(map, r.featureId, st);
  };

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
  // ---------------------------------------------------------------- điểm nghẽn thường xuyên (tính năng thêm, tuỳ chọn)
  let hotspots: HotspotData | null = null;
  let hotMode: string | null = null; // road_id đang ở chế độ điểm nghẽn
  const hotHidden = new Map<string, string>(); // layer id → visibility trước khi ẩn
  const hgid = (id: string) => `hot:${id}`;
  const hotPanel = new HotspotPanel(detailEl, () => hotspots?.minDays ?? 3, (on) => (on ? enterHotspots() : exitHotspots(true)));
  const hotLabels = new HotspotLabels(map);
  const presentation = new PresentationMode(app, $<HTMLButtonElement>('btn-present'), () => {
    window.setTimeout(() => map.resize(), 60);
  });

  // ---------------------------------------------------------------- tìm kiếm tên đường + phạm vi khảo sát
  const toolbar = $('stage').querySelector('.toolbar') as HTMLElement;
  // Chọn kết quả = đúng hành vi khi bấm chọn tuyến (dùng lại select/selectExplorer: camera, nâng, xe, panel).
  const search = new RoadSearch($('stage'), (e: SearchEntry) => {
    if (e.kind === 'top10') { if (selected !== e.id) select(e.id); }
    else if (selectedX !== e.id) selectExplorer(e.id);
  });
  const top10Entries: SearchEntry[] = data.roads.map((r) => ({ kind: 'top10', id: r.stat.id, name: r.stat.road_name, hint: `Top 10 · Hạng ${r.stat.rank}` }));
  search.setEntries(top10Entries);
  const coverageBtn = document.createElement('button');
  coverageBtn.type = 'button';
  coverageBtn.className = 'tool-btn coverage-btn';
  coverageBtn.title = 'Hiện hoặc ẩn các tuyến đường có dữ liệu khảo sát';
  coverageBtn.setAttribute('aria-label', 'Phạm vi khảo sát: hiện hoặc ẩn các tuyến đường có dữ liệu khảo sát');
  coverageBtn.setAttribute('aria-pressed', 'false');
  coverageBtn.disabled = true; // bật khi dữ liệu tuyến có dữ liệu đã tải
  coverageBtn.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2.2l6 3.1-6 3.1-6-3.1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M2 8.3l6 3.1 6-3.1M2 11.2l6 3.1 6-3.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="btn-label">Phạm vi khảo sát</span>`;
  coverageBtn.addEventListener('click', () => {
    // Chỉ đổi visibility của một layer có sẵn: không bỏ chọn, không đụng camera, animation hay hành trình của xe.
    const on = !isCoverageVisible();
    setCoverageVisible(map, on);
    coverageBtn.setAttribute('aria-pressed', String(on));
  });
  toolbar.appendChild(coverageBtn);
  // Thanh tìm kiếm đặt ngay sau nhóm nút điều khiển (desktop); trên mobile vị trí do CSS quyết định.
  const placeSearch = () => {
    search.el.style.left = mobileMq.matches ? '' : `${toolbar.offsetLeft + toolbar.offsetWidth + 8}px`;
  };
  new ResizeObserver(placeSearch).observe(toolbar);
  mobileMq.addEventListener('change', placeSearch);
  placeSearch();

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
    rider.stop();
    exitHotspots(false);
    clearExplorerSelection();
    const prev = selected;
    selected = id;
    // 1. Trạng thái + UI phản hồi ngay, không chờ animation.
    ranking.setSelected(id);
    ranking.scrollTo(id);
    detail.show(rec);
    hotPanel.render(hotspots?.byId.get(id) ?? null);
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
    if (reduced()) {
      anim.set(`lift:${id}`, 1, (v) => applyLift(id, v));
      startRider(id);
    } else {
      anim.to(`lift:${id}`, 1, {
        duration: T.lift, delay: T.liftDelay, easing: easeOutCubic, onUpdate: (v) => applyLift(id, v),
        // 5. Xe máy xuất hiện ở đầu tuyến khi đường đã nâng ổn định.
        onDone: () => { if (selected === id) startRider(id); },
      });
    }
  }

  // ---------------------------------------------------------------- chọn tuyến explorer
  const applyLiftX = (rid: string, v: number) => {
    layer3d.setLift(xgid(rid), v);
    setX(rid, { lift: v });
  };
  function lowerExplorer(rid: string): void {
    if (reduced()) anim.set(`lift:${xgid(rid)}`, 0, (v) => applyLiftX(rid, v));
    else anim.to(`lift:${xgid(rid)}`, 0, { duration: T.lower, easing: easeInOutCubic, onUpdate: (v) => applyLiftX(rid, v) });
    setX(rid, { selected: 0 });
  }
  function clearExplorerSelection(): void {
    if (!selectedX) return;
    lowerExplorer(selectedX);
    selectedX = null;
  }
  function selectExplorer(rid: string): void {
    const road = explorer?.byId.get(rid);
    if (!road) return;
    rider.stop();
    exitHotspots(false);
    if (selected) {
      const prev = selected;
      selected = null;
      lower(prev);
      ranking.setSelected(null);
    }
    if (selectedX && selectedX !== rid) lowerExplorer(selectedX);
    selectedX = rid;
    const gid = xgid(rid);
    const info = layer3d.ensureDynamicGroup(gid, road.coordinates, EXPLORER_GREEN);
    detail.showExplorer(road.name, road.meanVelocityKmh, EXPLORER_GREEN);
    app.classList.add('has-selection');
    scopeNote.hidden = true;
    if (hoveredX) setX(hoveredX, { hover: 0 });
    setX(rid, { selected: 1, hover: 0 });
    // Cùng chuỗi hiệu ứng như top 10: làm mờ, camera, nâng, rồi xe máy.
    if (reduced()) anim.set('dim', 1, applyDim);
    else anim.to('dim', 1, { duration: T.dim, onUpdate: applyDim });
    const plan = planCamera(
      { shape: info.shape, liftHeight: info.liftHeight, localLines: info.localLines, toLngLat: layer3d.localToLngLat },
      { width: $('stage').clientWidth, height: $('stage').clientHeight, padding: getPadding() },
    );
    camera.focus(plan, reduced());
    layer3d.setGlow(gid, 1);
    if (reduced()) {
      anim.set(`lift:${gid}`, 1, (v) => applyLiftX(rid, v));
      startRider(gid);
    } else {
      anim.to(`lift:${gid}`, 1, {
        duration: T.lift, delay: T.liftDelay, easing: easeOutCubic, onUpdate: (v) => applyLiftX(rid, v),
        onDone: () => { if (selectedX === rid) startRider(gid); },
      });
    }
  }
  function toggleExplorer(rid: string): void {
    if (selectedX === rid) deselect();
    else selectExplorer(rid);
  }

  function deselect(): void {
    rider.stop();
    exitHotspots(false);
    if (!selected && !selectedX) {
      camera.overview(overviewBounds, reduced());
      return;
    }
    if (selected) {
      const prev = selected;
      selected = null;
      lower(prev);
      ranking.setSelected(null);
    }
    clearExplorerSelection();
    detail.hide();
    app.classList.remove('has-selection');
    if (reduced()) anim.set('dim', 0, applyDim);
    else anim.to('dim', 0, { duration: T.dim, onUpdate: applyDim });
    camera.overview(overviewBounds, reduced());
    scopeNote.hidden = !overviewNote;
  }

  // ---------------------------------------------------------------- chế độ điểm nghẽn
  /** Hạ tuyến đang chọn, ẩn mọi tuyến, nâng các đoạn điểm nghẽn bằng chính lớp 3D của tuyến. */
  function enterHotspots(): void {
    const id = selected;
    const rec = id ? data.byId.get(id) : undefined;
    const hr = id ? hotspots?.byId.get(id) : undefined;
    if (!id || !rec || !hr || !hr.hotspots.length || hotMode) return;
    hotMode = id;
    rider.stop();
    // Ẩn các lớp tuyến (top 10 + explorer), nhớ trạng thái để khôi phục đúng.
    for (const l of map.getStyle().layers ?? []) {
      if (!l.id.startsWith('atlas-')) continue;
      hotHidden.set(l.id, (map.getLayoutProperty(l.id, 'visibility') as string | undefined) ?? 'visible');
      map.setLayoutProperty(l.id, 'visibility', 'none');
    }
    if (reduced()) anim.set(`lift:${id}`, 0, (v) => applyLift(id, v));
    else anim.to(`lift:${id}`, 0, { duration: T.lower, easing: easeInOutCubic, onUpdate: (v) => applyLift(id, v) });
    const gid = hgid(id);
    const single = hr.mode === 'single_event';
    const info = layer3d.ensureDynamicGroup(gid, hr.hotspots.flatMap((h) => h.lines), single ? mutedColor(rec.color) : rec.color);
    layer3d.setGlow(gid, single ? 0.35 : 1);
    addHotspotGround(map, hr, layer3d.id);
    const pad = getPadding();
    // Chừa thêm chỗ cho nhãn tên điểm nghẽn (planCamera chỉ dùng padding để chọn zoom; tâm do CameraController dời theo panel).
    const plan = planCamera(
      { shape: info.shape, liftHeight: info.liftHeight, localLines: info.localLines, toLngLat: layer3d.localToLngLat },
      { width: $('stage').clientWidth, height: $('stage').clientHeight, padding: { ...pad, top: (pad.top ?? 0) + 60, right: (pad.right ?? 0) + 120, left: (pad.left ?? 0) + 60 } },
    );
    camera.focus(plan, reduced());
    if (reduced()) anim.set(`lift:${gid}`, 1, (v) => layer3d.setLift(gid, v));
    else anim.to(`lift:${gid}`, 1, { duration: T.lift, delay: T.liftDelay, easing: easeOutCubic, onUpdate: (v) => layer3d.setLift(gid, v) });
    // Nhãn: điểm giữa đoạn dài nhất của từng điểm nghẽn (thứ tự lines trong nhóm = thứ tự hotspots).
    let k = 0;
    const anchors = hr.hotspots.map((h) => {
      const own = info.localLines.slice(k, k + h.lines.length);
      k += h.lines.length;
      const l = own.reduce((a, b) => (b.length > a.length ? b : a), own[0]);
      return l[Math.floor(l.length / 2)] as [number, number];
    });
    hotLabels.show(hr, { anchors, liftHeight: info.liftHeight, matrix: layer3d.lastMatrix, lift: () => anim.get(`lift:${gid}`),
      rightLimit: () => (detailEl.hidden || detailEl.classList.contains('is-collapsed') ? Infinity : detailEl.getBoundingClientRect().left - map.getContainer().getBoundingClientRect().left) }, single ? mutedColor(rec.color) : rec.color);
    $('legend').innerHTML = hotspotLegendHtml(hr, hotspots?.minDays ?? 3);
    hotPanel.setOn(true);
  }

  /** Tắt chế độ điểm nghẽn. restore = true: nâng lại tuyến + camera + xe như khi vừa chọn (người dùng tự tắt). */
  function exitHotspots(restore: boolean): void {
    const id = hotMode;
    if (!id) return;
    hotMode = null;
    const gid = hgid(id);
    if (reduced() || !restore) anim.set(`lift:${gid}`, 0, (v) => layer3d.setLift(gid, v));
    else anim.to(`lift:${gid}`, 0, { duration: T.lower, easing: easeInOutCubic, onUpdate: (v) => layer3d.setLift(gid, v) });
    hotLabels.hide();
    removeHotspotGround(map);
    for (const [lid, vis] of hotHidden) if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', vis);
    hotHidden.clear();
    renderLegend($('legend'));
    hotPanel.setOn(false);
    if (!restore || selected !== id) return;
    const info = layer3d.info.get(id);
    if (!info) return;
    camera.focus(planCamera(
      { shape: info.shape, liftHeight: info.liftHeight, localLines: info.localLines, toLngLat: layer3d.localToLngLat },
      { width: $('stage').clientWidth, height: $('stage').clientHeight, padding: getPadding() },
    ), reduced());
    if (reduced()) {
      anim.set(`lift:${id}`, 1, (v) => applyLift(id, v));
      startRider(id);
    } else {
      anim.to(`lift:${id}`, 1, {
        duration: T.lift, delay: T.liftDelay, easing: easeOutCubic, onUpdate: (v) => applyLift(id, v),
        onDone: () => { if (selected === id && !hotMode) startRider(id); },
      });
    }
  }

  function toggleSelect(id: string): void {
    if (selected === id) deselect();
    else select(id);
  }

  // ---------------------------------------------------------------- map picking (bộ phân giải lựa chọn duy nhất)
  type Pick = { kind: 'top10' | 'explorer'; id: string } | null;
  /** Khoảng cách pixel từ con trỏ tới hình học (đã cắt theo tile) của một feature trả về từ queryRenderedFeatures. */
  function screenDist(geom: Geometry, p: { x: number; y: number }): number {
    const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
    let best = Infinity;
    for (const l of lines) {
      if (!l.length) continue;
      let a = map.project(l[0] as [number, number]);
      if (l.length === 1) best = Math.min(best, Math.hypot(a.x - p.x, a.y - p.y));
      for (let i = 1; i < l.length; i++) {
        const b = map.project(l[i] as [number, number]);
        best = Math.min(best, pointSegDist([p.x, p.y], [a.x, a.y] as Vec2, [b.x, b.y] as Vec2));
        a = b;
      }
    }
    return best;
  }
  /**
   * Tuyến gần con trỏ nhất trong vùng chạm — tránh chọn nhầm hẻm thành đường lớn. Top 10 luôn được ưu tiên
   * khi cách con trỏ gần ngang tuyến explorer (≤ 1,5 px) — đúng trường hợp hình học trùng nhau.
   */
  function pickAt(p: { x: number; y: number }, radius: number): Pick {
    const layers: string[] = [L.hit];
    if (explorer && map.getLayer(XL.hit)) layers.push(XL.hit);
    const feats = map.queryRenderedFeatures([[p.x - radius, p.y - radius], [p.x + radius, p.y + radius]], { layers });
    let top: Pick = null, topD = Infinity, ex: Pick = null, exD = Infinity;
    for (const f of feats) {
      const id = f.properties?.road_id as string | undefined;
      if (!id) continue;
      const isTop = f.layer.id === L.hit;
      const d = screenDist(f.geometry, p);
      if (isTop && d < topD) { topD = d; top = { kind: 'top10', id }; }
      if (!isTop && d < exD && explorer?.byId.has(id)) { exD = d; ex = { kind: 'explorer', id }; }
    }
    if (top && topD <= exD + 1.5) return top;
    return ex ?? top;
  }
  function setXHover(rid: string | null): void {
    if (hoveredX === rid) return;
    if (hoveredX) setX(hoveredX, { hover: 0 });
    hoveredX = rid;
    if (rid && rid !== selectedX) setX(rid, { hover: 1 });
  }
  function applyHover(pk: Pick): void {
    setHover(pk?.kind === 'top10' ? pk.id : null);
    setXHover(pk?.kind === 'explorer' ? pk.id : null);
    map.getCanvas().style.cursor = pk ? 'pointer' : '';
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
    if (explorer) {
      addExplorerLayers(map, explorer, L.shadow);
      if (selectedX) setX(selectedX, { selected: 1, lift: anim.get(`lift:${xgid(selectedX)}`) });
    }
    if (hotMode) {
      // Style nạp lại khi đang xem điểm nghẽn: dựng lại đường mặt đất và ẩn lại các lớp tuyến.
      const hr = hotspots?.byId.get(hotMode);
      if (hr) addHotspotGround(map, hr, layer3d.id);
      for (const l of map.getStyle().layers ?? []) if (l.id.startsWith('atlas-')) map.setLayoutProperty(l.id, 'visibility', 'none');
    }
  };
  map.on('style.load', onStyleLoad);
  map.once('load', () => {
    camera.overview(overviewBounds, reduced());
    scopeNote.textContent = overviewNote;
    scopeNote.hidden = !overviewNote;
  });

  // Hover: throttle bằng requestAnimationFrame; chỉ đổi trạng thái khi road_id thay đổi; không gọi mạng.
  let hoverRaf = 0;
  let hoverPt: { x: number; y: number } | null = null;
  map.on('mousemove', (e: MapMouseEvent) => {
    hoverPt = e.point;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      if (hoverPt) applyHover(pickAt(hoverPt, 6));
    });
  });
  map.getCanvas().addEventListener('mouseleave', () => { hoverPt = null; applyHover(null); });
  map.on('click', (e) => {
    const pk = pickAt(e.point, e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'touch' ? 16 : 8);
    if (!pk) return;
    if (pk.kind === 'top10') toggleSelect(pk.id);
    else toggleExplorer(pk.id);
  });

  // Lớp explorer tải độc lập: không chặn khởi tạo top 10; thiếu file → bỏ qua.
  void loadExplorer(data.roads.map((r) => r.stat.road_name)).then((d) => {
    explorer = d;
    if (d && map.getSource(SRC)) addExplorerLayers(map, d, L.shadow);
    if (d) {
      // Tên trùng ở nhiều khu vực (đã tách cụm khi tiền xử lý) → ghi rõ khu vực i/n để phân biệt.
      const count = new Map<string, number>();
      d.roads.forEach((r) => count.set(r.name, (count.get(r.name) ?? 0) + 1));
      const seen = new Map<string, number>();
      const xEntries: SearchEntry[] = d.roads.map((r) => {
        const n = count.get(r.name)!;
        const i = (seen.get(r.name) ?? 0) + 1;
        seen.set(r.name, i);
        return { kind: 'explorer', id: r.roadId, name: r.name, hint: n > 1 ? `Tuyến có dữ liệu · khu vực ${i}/${n}` : 'Tuyến có dữ liệu' };
      });
      search.setEntries([...top10Entries, ...xEntries]);
      coverageBtn.disabled = false;
    }
  });

  // Dữ liệu điểm nghẽn tải độc lập: thiếu file → nút không xuất hiện, phần còn lại không đổi.
  void loadHotspots(data.roads.map((r) => r.stat.id)).then((d) => {
    hotspots = d;
    if (d && selected && !detailEl.hidden) hotPanel.render(d.byId.get(selected) ?? null);
  });

  $('btn-overview').addEventListener('click', () => deselect());
  $('btn-region').addEventListener('click', () => {
    rider.stop();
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
    rider.dispose();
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
    visibleMeshes: () => [
      ...data.roads.filter((r) => anim.get(`lift:${r.stat.id}`) > 0.002).map((r) => r.stat.id),
      ...(explorer?.roads ?? []).filter((r) => anim.get(`lift:${xgid(r.roadId)}`) > 0.002).map((r) => xgid(r.roadId)),
    ],
    usingFallback,
    gpuStats: () => layer3d.stats(),
    // --- nâng cấp: rider + explorer
    get selectedExplorer() { return selectedX; },
    selectExplorer: (rid: string) => toggleExplorer(rid),
    explorerIds: () => (explorer?.roads ?? []).map((r) => r.roadId),
    explorerRoad: (rid: string) => {
      const r = explorer?.byId.get(rid);
      return r ? { name: r.name, mean: r.meanVelocityKmh, coordinates: r.coordinates } : null;
    },
    hovered: () => ({ top10: hovered, explorer: hoveredX }),
    rider: () => ({
      activeId: rider.activeId, progress: rider.progress, elapsedMs: rider.activeElapsedMs,
      distance: rider.distance, visible: layer3d.riderVisible(), world: layer3d.riderWorld(),
      lngLat: (() => { const w = layer3d.riderWorld(); return w ? layer3d.localToLngLat([w.x, w.y]) : null; })(),
      pathLength: rider.activeId ? pathFor(rider.activeId)?.length ?? null : null,
    }),
    riderPath: (gid: string) => {
      const p = pathFor(gid);
      return p ? { length: p.length, coverage: p.coverage, components: p.componentCount, start: layer3d.localToLngLat(p.points[0]), end: layer3d.localToLngLat(p.points[p.points.length - 1]) } : null;
    },
    debugHideRider: (on: boolean) => { layer3d.debugHideRider = on; map.triggerRepaint(); },
    coverageVisible: () => isCoverageVisible() && map.getLayoutProperty(XL.coverage, 'visibility') === 'visible',
    // --- điểm nghẽn thường xuyên
    hotspotsLoaded: () => hotspots !== null,
    hotspotMode: () => hotMode,
    setHotspots: (on: boolean) => (on ? enterHotspots() : exitHotspots(true)),
  };
}

void boot();
