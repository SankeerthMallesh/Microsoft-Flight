// CesiumJS world: globe/scenery, aircraft model, lights, clouds, sky and cameras.
/* global Cesium */
import { updateFlames } from './model/afterburner.js';
import { D2R, R2D, clamp, lerp, qrot, quatToEuler, wrapPi } from './sim/math.js';

import { buildAirportRunways, runwayInfo, offsetLL } from './runways.js';
import { buildAirport3D, fetchAirportOSM } from './airport3d.js';
import { AirportLights } from './airportlights.js';
import { AirportGates } from './airportgates.js';
const LITE_H = 0.3; // lite scenery: flat airport surfaces sit just above the ellipsoid globe
const C = () => window.Cesium;

export class World {
  constructor(containerId) {
    this.containerId = containerId;
    this.mode = null;
    this.model = null;
    this.cam = { mode: 'chase', lookYaw: 0, lookPitch: 0, orbitYaw: 200 * D2R, orbitPitch: -8 * D2R, orbitDist: null, chaseYaw: null, fov: 60, zoom: 1 };
    this.clouds = [];
    this.weather = 'scattered';
  }

  async init(settings) {
    const Cesium = C();
    if (settings.ionToken) Cesium.Ion.defaultAccessToken = settings.ionToken;
    this.settings = settings;
    const viewer = new Cesium.Viewer(this.containerId, {
      animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, vrButton: false,
      baseLayer: false, shadows: false, msaaSamples: settings.quality === 'high' ? 2 : 1, requestRenderMode: false,
      useBrowserRecommendedResolution: false, // resolutionScale below explicitly budgets device-pixel work
      contextOptions: { webgl: { powerPreference: 'high-performance', preserveDrawingBuffer: !!settings.preserveBuffer } },
    });
    this.viewer = viewer;
    // Frame cap only on high-refresh screens. Cesium renders a frame only when MORE than 1000/targetFrameRate ms
    // have passed, so a 60 fps cap on a 60 Hz screen skips every vsync that arrives a hair early (constant stutter).
    // 60 Hz screens need no cap; on 90-144 Hz screens a 62 fps cap renders every 2nd vsync (steady ~60 fps).
    viewer.targetFrameRate = undefined;
    this.detectRefreshRate();
    this._wantedMsaa = settings.quality === 'high' ? 2 : 1;
    // if the GPU driver resets (overheating / out of video memory) Cesium cannot recover the WebGL context:
    // step quality down one level and reload instead of leaving a frozen black screen
    viewer.canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      try {
        const k = 'openskies.settings', st = JSON.parse(localStorage.getItem(k) || '{}');
        st.quality = { high: 'medium', medium: 'low' }[st.quality || 'medium'] || 'low';
        st.autoQuality = true;
        localStorage.setItem(k, JSON.stringify(st));
      } catch { /* storage blocked: reload anyway */ }
      const d = document.createElement('div');
      d.textContent = 'Graphics driver reset. Reloading at lower quality to protect your computer.';
      d.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000c;color:#fff;font:600 20px system-ui;z-index:99999';
      document.body.appendChild(d);
      setTimeout(() => location.reload(), 2500);
    }, false);
    const scene = viewer.scene;
    scene.globe.enableLighting = true;
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.showGroundAtmosphere = true;
    // Keep enough atmospheric depth for the horizon, but don't wash out cities from cruise altitude.
    scene.fog.enabled = true; scene.fog.density = 2.5e-5; scene.fog.minimumBrightness = 0.14; scene.fog.screenSpaceErrorFactor = 0.25;
    if ('visualDensityScalar' in scene.fog) scene.fog.visualDensityScalar = 0.08;
    scene.skyAtmosphere.show = true;
    this.applyGraphics(settings.quality || 'medium');
    scene.screenSpaceCameraController.enableCollisionDetection = true;
    this.setRenderBudget(settings.quality || 'medium');
    scene.camera.frustum.near = 0.2;
    viewer.cesiumWidget.creditContainer.style.display = 'block';
    viewer.clock.shouldAnimate = true;
    viewer.clock.multiplier = 1;
    // lights
    this.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    this.rwyPoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    this.cloudCollection = scene.primitives.add(new Cesium.CloudCollection({ noiseDetail: 20 }));
    return viewer;
  }

  // ------------------------------------------------------------------ graphics presets
  // Filmic HDR tone mapping, sun-lit atmosphere, bloom, ambient occlusion and shadows, scaled by quality.
  applyGraphics(q) {
    const Cesium = C(), viewer = this.viewer, scene = viewer.scene, pp = scene.postProcessStages;
    this.quality = q;
    // HDR tone mapping darkens Google's photoreal tiles and the sky, so keep the LDR pipeline (crisper colours)
    scene.highDynamicRange = false;
    pp.fxaa.enabled = true;
    scene.light = new Cesium.SunLight({ intensity: 2.0 });
    try { scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.OFF; } catch (e) { /* */ } // our own day/night tint handles darkness; sun-driven atmosphere turned tiles red
    // bloom: gentle glow on sun glare, bright paint and lights
    const bloom = pp.bloom;
    bloom.enabled = q === 'high'; // full-screen passes are expensive at high pixel counts
    this._wantedBloom = !!bloom.enabled;
    bloom.uniforms.glowOnly = false; bloom.uniforms.contrast = 118; bloom.uniforms.brightness = -0.45; bloom.uniforms.delta = 1.0; bloom.uniforms.sigma = 2.6; bloom.uniforms.stepSize = 1.2;
    // ambient occlusion: contact shadows between parts and on buildings (high only, it is expensive)
    const ao = pp.ambientOcclusion;
    ao.enabled = false; // Cesium AO renders black together with photoreal 3D tiles
    ao.uniforms.intensity = 2.2; ao.uniforms.bias = 0.12; ao.uniforms.lengthCap = 0.12; ao.uniforms.directionCount = 8; ao.uniforms.stepCount = 24; ao.uniforms.stepSize = 1.2; ao.uniforms.blurStepSize = 0.86;
    // sun shadows (aircraft onto itself / runway / buildings)
    viewer.shadows = q === 'high' || !!this.settings.shadows;
    const sm = scene.shadowMap;
    // 4096px shadow maps are disproportionately expensive on mid-range integrated GPUs.
    this._wantedMsaa = q === 'high' ? 2 : 1;
    if (sm) { sm.softShadows = true; sm.size = q === 'high' ? 2048 : 1024; sm.maximumDistance = 900; sm.darkness = 0.35; sm.fadingEnabled = true; }
    viewer.terrainShadows = Cesium.ShadowMode.RECEIVE_ONLY;
  }

  // ------------------------------------------------------------------ scenery
  async setScenery(mode, onStatus = () => {}) {
    const Cesium = C(), viewer = this.viewer, scene = viewer.scene;
    if (this.mode === mode) return this.mode;
    // clean previous
    if (this.tileset) { this.clearRunwaySurfaces(); this.removeOsmBuildings(); scene.primitives.remove(this.tileset); this.tileset = null; }
    if (this.buildings) { scene.primitives.remove(this.buildings); this.buildings = null; }
    viewer.imageryLayers.removeAll();
    scene.globe.show = true;
    const hasToken = !!this.settings.ionToken;
    try {
      if (mode === 'photoreal') {
        if (!hasToken) throw new Error('Photorealistic 3D needs a Cesium ion token');
        onStatus('Loading photorealistic 3D tiles…');
        scene.setTerrain(Cesium.Terrain.fromWorldTerrain());
        viewer.imageryLayers.add(Cesium.ImageryLayer.fromWorldImagery());
        // A flight camera spends much of its time several thousand feet up. The previous
        // settings relaxed distant/peripheral tiles too aggressively, so cities and towers
        // stayed soft even after the camera had settled. Keep a tighter LOD target and let
        // the adaptive controller below trade detail only when the frame budget is exceeded.
        const q = this.settings.quality || 'medium';
        const ram = navigator.deviceMemory || 8; // GB, Chrome/Edge report up to 8
        const memScale = ram <= 2 ? 0.35 : ram <= 4 ? 0.55 : 1;
        const sse = { high: 3.5, medium: 5.5, low: 9 }[q] ?? 5.5;
        this.baseSSE = sse;
        this._adaptiveSSELimit = sse + (q === 'low' ? 8 : 7); // room to trade distant tile detail instead of pixels
        const ts = await Cesium.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true }, {
          maximumScreenSpaceError: sse,
          // scale the scenery cache to the machine's RAM so low-memory PCs never run out and crash the tab
          cacheBytes: Math.round(({ high: 1024, medium: 768, low: 512 }[q] ?? 768) * memScale) * 1024 * 1024,
          maximumCacheOverflowBytes: Math.round(({ high: 512, medium: 384, low: 256 }[q] ?? 384) * memScale) * 1024 * 1024,
          preloadFlightDestinations: true,
          // Flight views move continuously. Do not defer requested tiles just because the camera is moving,
          // and do not intentionally soften the edge of the screen where distant skylines often sit.
          cullRequestsWhileMoving: false, foveatedScreenSpaceError: false,
          // Keep distance-based LOD relaxation very mild. At higher altitudes the view already spans
          // a large area; a strong dynamic error turns whole city blocks and skyscrapers into blobs.
          dynamicScreenSpaceError: true, dynamicScreenSpaceErrorDensity: 2.0e-5,
          dynamicScreenSpaceErrorFactor: 1.5, dynamicScreenSpaceErrorHeightFalloff: 0.75,
        });
        ts.shadows = Cesium.ShadowMode.RECEIVE_ONLY;
        this.tileset = scene.primitives.add(ts);
        if (this._applied) { this._applied.sse = this._applied.shadows = undefined; this.applyQualityLevel(this.qLevel || 0); } // keep the governor's current rung
        scene.globe.show = false;
      } else if (mode === 'terrain') {
        if (!hasToken) throw new Error('World terrain needs a Cesium ion token');
        onStatus('Loading Cesium World Terrain + Bing aerial imagery…');
        scene.setTerrain(Cesium.Terrain.fromWorldTerrain({ requestWaterMask: true }));
        viewer.imageryLayers.add(Cesium.ImageryLayer.fromWorldImagery());
        try { this.buildings = scene.primitives.add(await Cesium.createOsmBuildingsAsync()); } catch (e) { console.warn('OSM buildings failed', e); }
      } else {
        throw new Error('lite');
      }
      this.mode = mode;
    } catch (err) {
      if (err.message !== 'lite') console.warn('Scenery fallback:', err);
      scene.setTerrain(new Cesium.Terrain(Promise.resolve(new Cesium.EllipsoidTerrainProvider())));
      let layer;
      try {
        const prov = await Promise.race([
          Cesium.ArcGisMapServerImageryProvider.fromUrl('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer', { enablePickFeatures: false }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
        ]);
        layer = new Cesium.ImageryLayer(prov);
      } catch (e) {
        const prov = await Cesium.TileMapServiceImageryProvider.fromUrl(Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII'));
        layer = new Cesium.ImageryLayer(prov);
      }
      viewer.imageryLayers.add(layer);
      this.mode = 'lite';
    }
    if (this.mode !== 'photoreal') this.addNightLights(); // the globe is hidden under photoreal 3D tiles
    return this.mode;
  }
  // City lights on the night side (NASA VIIRS Black Marble, public domain): one extra imagery layer that Cesium blends in
  // only where the sun is down (globe lighting), so it costs nothing by day
  addNightLights() {
    const Cesium = C();
    try {
      const prov = new Cesium.UrlTemplateImageryProvider({
        url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
        maximumLevel: 8, credit: 'City lights: NASA Earth Observatory / GIBS (Black Marble 2016)',
      });
      const l = this.viewer.imageryLayers.addImageryProvider(prov);
      l.dayAlpha = 0; l.nightAlpha = 0.95; l.brightness = 1.6; l.contrast = 1.3;
      this.nightLayer = l;
    } catch (e) { console.warn('night lights unavailable', e); }
  }

  groundHeight(latR, lonR) {
    const Cesium = C(), scene = this.viewer.scene;
    const carto = new Cesium.Cartographic(lonR, latR, 0);
    if (this.mode === 'lite') return 0;
    if (this.tileset && scene.sampleHeightSupported) {
      try {
        const ex = [this.points, this.rwyPoints, this.cloudCollection]; if (this.model) ex.push(this.model);
        if (this.excludeExtra) ex.push(...this.excludeExtra()); // e.g. traffic models / lights
        const hgt = scene.sampleHeight(carto, ex, 1.5);
        if (hgt !== undefined) return hgt;
      } catch (e) { /* ignore */ }
    }
    const hg = scene.globe.getHeight(carto);
    return hg;
  }

  // ---------------------------------------------------------------- render budget + adaptive quality
  detectRefreshRate() {
    const ds = []; let last = 0;
    const f = (t) => {
      if (last) ds.push(t - last);
      last = t;
      if (ds.length < 45) { requestAnimationFrame(f); return; }
      // the quickest intervals reveal the screen's refresh rate even while loading makes most frames slow
      ds.sort((a, b) => a - b);
      const fast = ds[Math.floor(ds.length * 0.1)];
      this.refreshHz = Math.round(1000 / fast);
      if (this.viewer && !this.viewer.isDestroyed()) this.viewer.targetFrameRate = fast < 12.5 ? 62 : undefined;
    };
    requestAnimationFrame(f);
  }
  // Pixels per CSS pixel (RPR) is independent of monitor DPR. Never below 1.0 (blocky image).
  setRenderBudget(q) {
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.rprTarget = Math.min(dpr, { high: 1.6, medium: 1.3, low: 1.0 }[q] ?? 1.3);
    this.rprMin = Math.min(dpr, 1.0);
    // "mid": still sharper than 1.0 and hard to tell from the target on a Retina screen, but far fewer pixels
    this.rprMid = Math.max(this.rprMin, Math.min(this.rprTarget, 1.25));
    this._wantedShadows = !!this.viewer.shadows;
    this.qLevel = 0; this._applied = {}; this._good = 0; this._upNeed = 3; this._lastUp = 0; this._lastDown = 0;
    this.applyQualityLevel(0);
  }
  // Quality ladder: each rung is cheaper to render than the one before and costs as little visible quality as
  // possible. The governor walks down when frames run long and back up when there is headroom.
  //  0 full · 1 no MSAA (FXAA stays) · 2 no bloom · 3-4 resolution to ~1.25x · 5 no shadows ·
  //  6-8 coarser distant scenery · 9-10 resolution to the 1.0x floor
  static MAX_LEVEL = 10;
  applyQualityLevel(L) {
    const v = this.viewer, sc = v.scene, ts = this.tileset, base = this.baseSSE || 8;
    const lim = this._adaptiveSSELimit || base + 6;
    const want = {
      msaa: L >= 1 ? 1 : this._wantedMsaa || 1,
      bloom: L >= 2 ? false : !!this._wantedBloom,
      rpr: L >= 10 ? this.rprMin : L >= 9 ? (this.rprMid + this.rprMin) / 2 : L >= 4 ? this.rprMid : L >= 3 ? Math.max(this.rprMid, this.rprTarget - 0.15) : this.rprTarget,
      shadows: L >= 5 ? false : !!this._wantedShadows,
      sse: L >= 8 ? lim : L >= 7 ? base + (lim - base) * 0.6 : L >= 6 ? base + (lim - base) * 0.3 : base,
    };
    const a = this._applied || (this._applied = {});
    if (a.msaa !== want.msaa) { try { sc.msaaSamples = want.msaa; } catch (e) { /* not supported */ } a.msaa = want.msaa; }
    if (a.bloom !== want.bloom) { sc.postProcessStages.bloom.enabled = want.bloom; a.bloom = want.bloom; }
    if (a.rpr !== want.rpr) { this.rpr = +want.rpr.toFixed(2); v.resolutionScale = this.rpr / this.dpr; a.rpr = want.rpr; }
    if (a.shadows !== want.shadows) {
      v.shadows = want.shadows;
      if (ts) ts.shadows = want.shadows ? C().ShadowMode.RECEIVE_ONLY : C().ShadowMode.DISABLED;
      a.shadows = want.shadows;
    }
    if (ts && a.sse !== want.sse) { ts.maximumScreenSpaceError = want.sse; a.sse = want.sse; }
    this.qLevel = L;
  }
  // Called about once a second with the smoothed frame rate. Aims for a steady 55-60 fps: steps down when frames
  // drop under ~50 fps (two rungs when very slow), climbs back one rung after a few seconds of headroom, and backs
  // off (waits longer) when climbing caused a drop, so it doesn't oscillate.
  adaptQuality(fps) {
    if (this.qLevel === undefined) this.setRenderBudget(this.quality || 'medium');
    const now = performance.now(), max = World.MAX_LEVEL;
    if (fps < 50) {
      this._good = 0;
      if (this.qLevel < max) {
        if (now - this._lastUp < 8000) this._upNeed = Math.min(40, this._upNeed * 2); // the last climb didn't hold
        this.applyQualityLevel(Math.min(max, this.qLevel + (fps < 28 ? 2 : 1)));
        this._lastDown = now;
      }
    } else if (fps >= 57) {
      if (++this._good >= this._upNeed && this.qLevel > 0) {
        this.applyQualityLevel(this.qLevel - 1);
        this._lastUp = now; this._good = 0;
      }
      if (now - this._lastDown > 60000) this._upNeed = Math.max(3, this._upNeed >> 1); // stable for a minute
    } else {
      this._good = 0;
    }
  }

  // ---------------------------------------------------------------- fast ground height
  // Runways come from the airport database (exact, flat, free); elsewhere terrain is sampled
  // asynchronously. Expensive scene.sampleHeight is only used once per airport for calibration.
  setGroundAirports(aps) {
    this.gAirports = aps || [];
    this.aptGeoid = this.aptGeoid || {}; this._geoPending = this._geoPending || {};
    for (const a of this.gAirports) if (this.aptGeoid[a.i] === undefined && !this._geoPending[a.i]) this.measureGeoid(a);
  }
  async measureGeoid(a) {
    const Cesium = C();
    if (this.mode === 'lite') { this.aptGeoid[a.i] = -a.e * 0.3048; return; }
    const tp = this.viewer.scene.terrainProvider;
    if (!tp || tp instanceof Cesium.EllipsoidTerrainProvider) { this.aptGeoid[a.i] = -a.e * 0.3048; return; }
    this._geoPending[a.i] = true;
    try {
      const [p] = await Cesium.sampleTerrainMostDetailed(tp, [Cesium.Cartographic.fromDegrees(a.lo, a.la)]);
      if (isFinite(p.height) && this.aptGeoid[a.i] === undefined) this.aptGeoid[a.i] = p.height - a.e * 0.3048;
    } catch (e) { /* keep undefined */ }
    this._geoPending[a.i] = false;
  }
  // one-off calibration against the rendered 3D tiles: median of samples along every runway centreline,
  // so one bump or dip in lumpy photogrammetry can't put the runway too high or too low
  sampleTile(lat, lon) {
    const Cesium = C(), scene = this.viewer.scene;
    if (!this.tileset || !scene.sampleHeightSupported) return undefined;
    try {
      const ex = [this.points, this.rwyPoints, this.cloudCollection, ...(this.model ? [this.model] : []), ...(this.cockpit ? [this.cockpit] : []), ...this.runwayPrims(), ...(this.excludeExtra ? this.excludeExtra() : [])];
      return scene.sampleHeight(new Cesium.Cartographic(lon, lat), ex, 1);
    } catch (e) { return undefined; }
  }
  calibrateAirport(a) {
    if (this.mode === 'lite') return true; // flat globe: nothing to calibrate
    if (!this.tileset || !this.viewer.scene.sampleHeightSupported || !a.r.length) return false;
    if (this.rwySurf?.has(a.i)) return true; // already flattened: tiles under the runway are clipped
    const offs = [];
    for (const r of a.r.slice(0, 4)) {
      const info = runwayInfo(r);
      for (let k = 1; k <= 7; k++) {
        const t = k / 8, [la, lo] = offsetLL(info.la1, info.lo1, info.hdg, info.L * t);
        const h = this.sampleTile(la, lo);
        if (h !== undefined && isFinite(h)) offs.push(h - (info.e1 + (info.e2 - info.e1) * t));
      }
    }
    if (offs.length < 3) return false;
    offs.sort((x, y) => x - y);
    const g = offs[Math.floor(offs.length / 2)];
    if (Math.abs(g) >= 130) return false;
    this.aptGeoid[a.i] = g;
    return true;
  }
  // replace the (often lumpy) photogrammetry under an airport's runways with flat textured strips
  runwayPrims() {
    const out = [];
    for (const v of (this.rwySurf || new Map()).values()) out.push(...v.prims);
    for (const v of (this.ap3d || new Map()).values()) out.push(...v.prims);
    return out;
  }
  flattenAirport(a) {
    const lite = this.mode === 'lite';
    if ((!lite && (!this.tileset || this.mode !== 'photoreal')) || !a?.r?.length) return false;
    this.rwySurf = this.rwySurf || new Map(); this.ap3d = this.ap3d || new Map(); this.aptPlane = this.aptPlane || {};
    if (lite && !this.aptPlane[a.i]) this.aptPlane[a.i] = () => LITE_H;
    if (this.rwySurf.has(a.i)) { this.fetch3D(a); return true; }
    const g = this.aptGeoid?.[a.i]; if (g === undefined) return false;
    if (!this.buildRunways(a)) return false;
    // keep at most a few airports flattened (departure, destination, nearby)
    while (this.rwySurf.size > 3) this.dropAirport(this.rwySurf.keys().next().value);
    this.applyClipping();
    this.fetch3D(a);
    return true;
  }
  // taxiways, aprons and buildings from OpenStreetMap (async; retried while the airport stays nearby)
  fetch3D(a) {
    if (this.osmEnabled === false || this.ap3d.has(a.i) || this._fetching?.[a.i]) return;
    this._fetching = this._fetching || {}; this._fetching[a.i] = true;
    fetchAirportOSM(a).then((el) => { if (el && this.rwySurf.has(a.i) && !this.ap3d.has(a.i)) this.addAirport3D(a, el); })
      .catch(() => {}).finally(() => { this._fetching[a.i] = false; });
  }
  buildRunways(a) {
    let built;
    try { built = buildAirportRunways(a, this.aptGeoid[a.i], (la, lo) => this.sampleTile(la, lo), this.aptPlane[a.i]); } catch (e) { console.warn('runway build failed', e); return false; }
    const old = this.rwySurf.get(a.i);
    if (old) for (const p of old.prims) this.viewer.scene.primitives.remove(p);
    for (const p of built.prims) this.viewer.scene.primitives.add(p);
    this.rwySurf.set(a.i, built);
    this.ensureLights(a, true);
    this.applyNightTint();
    return true;
  }
  addAirport3D(a, elements) {
    let res;
    try {
      res = buildAirport3D(a, this.aptGeoid[a.i], elements, { sampleTile: (la, lo) => this.sampleTile(la, lo), buildings: this.buildingsEnabled !== false, flatH: this.mode === 'lite' ? LITE_H : undefined, quality: this.quality });
    } catch (e) { console.warn('airport 3D build failed', e); return; }
    this.aptPlane[a.i] = res.plane;
    for (const p of res.prims) this.viewer.scene.primitives.add(p);
    this.ap3d.set(a.i, res);
    this.buildRunways(a); // re-level the runways (and their lights) onto the shared airport plane
    try { this.apLights.get(a.i)?.buildNet(res.detail, res.frame); } catch (e) { console.warn('taxiway lights failed', e); }
    try { res.gates = new AirportGates(C(), this.viewer.scene, a, res.detail, res.frame, { quality: this.quality }); res.gates.populate(); } catch (e) { console.warn('gates failed', e); }
    this.applyNightTint();
    this.applyClipping();
    // Google has no real 3D buildings here: add OpenStreetMap 3D buildings for the surrounding city too
    if (!res.google3D && this.buildingsEnabled !== false) { this.ensureOsmBuildings(); this.alignOsmBuildings(a, res); }
    else if (res.google3D) this.removeOsmBuildings();
    this.onAirport3D?.(a, res);
  }
  dropAirport(id) {
    for (const m of [this.rwySurf, this.ap3d]) { const v = m?.get(id); if (v) { for (const p of v.prims) this.viewer.scene.primitives.remove(p); v.gates?.destroy(); m.delete(id); } }
    if (this.aptPlane) delete this.aptPlane[id];
    const L = this.apLights?.get(id); if (L) { L.destroy(); this.apLights.delete(id); }
  }
  // a free gate stand for "Start at gate" (waits for the OpenStreetMap airport data)
  async pickGate(a, span, maxMs = 25000) {
    const t0 = performance.now();
    while (!this.ap3d?.has(a.i) && performance.now() - t0 < maxMs) await new Promise((r) => setTimeout(r, 250));
    return this.ap3d?.get(a.i)?.gates?.pick(span) || null;
  }
  // full airport lighting (runways, approach, PAPI; taxiways once OpenStreetMap data arrives)
  ensureLights(a, rebuild = false) {
    this.apLights = this.apLights || new Map();
    let L = this.apLights.get(a.i);
    if (L && !rebuild) return L;
    const g = this.aptGeoid?.[a.i]; if (g === undefined) return null;
    try {
      if (!L) { L = new AirportLights(C(), this.viewer.scene, a, { quality: this.quality }); this.apLights.set(a.i, L); }
      L.opts.geoid = g; L.opts.plane = this.aptPlane?.[a.i] || (this.mode === 'lite' ? () => LITE_H : null);
      L.buildRunways();
      L.setDay(this.sunK ?? 1, this.weather);
      while (this.apLights.size > 4) { const k = this.apLights.keys().next().value; if (k === a.i) break; this.apLights.get(k).destroy(); this.apLights.delete(k); }
    } catch (e) { console.warn('airport lights failed', e); return null; }
    return L;
  }
  async ensureOsmBuildings() {
    const Cesium = C();
    if (this.osmBuildings || this._osmLoading || this.mode !== 'photoreal') return;
    this._osmLoading = true;
    try {
      const ts = await Cesium.createOsmBuildingsAsync({
        style: new Cesium.Cesium3DTileStyle({
          color: { conditions: [
            ["${feature['building']} === 'house' || ${feature['building']} === 'residential' || ${feature['building']} === 'apartments'", "color('#e2ddd2')"],
            ["${feature['building']} === 'commercial' || ${feature['building']} === 'office' || ${feature['building']} === 'retail'", "color('#c9ced3')"],
            ["${feature['building']} === 'industrial' || ${feature['building']} === 'warehouse'", "color('#cfcac0')"],
            ['true', "color('#d8d4cb')"],
          ] },
        }),
      });
      ts.maximumScreenSpaceError = 20;
      ts.shadows = Cesium.ShadowMode.ENABLED;
      if (this.osmMatrix) ts.modelMatrix = this.osmMatrix;
      this.osmBuildings = this.viewer.scene.primitives.add(ts);
      this.applyClipping(); this.applyNightTint();
    } catch (e) { console.warn('OSM buildings unavailable', e); }
    this._osmLoading = false;
  }
  // OSM buildings stand on Cesium World Terrain; lift/lower them onto Google's ground around this airport
  async alignOsmBuildings(a, res) {
    const Cesium = C();
    try {
      const lat = a.la * Math.PI / 180, lon = a.lo * Math.PI / 180;
      const [p] = await Cesium.sampleTerrainMostDetailed(this.viewer.scene.terrainProvider, [new Cesium.Cartographic(lon, lat)]);
      if (!isFinite(p.height)) return;
      const off = res.plane(lat, lon) - p.height;
      if (Math.abs(off) > 150) return;
      const n = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(Cesium.Cartesian3.fromRadians(lon, lat, 0), new Cesium.Cartesian3());
      this.osmMatrix = Cesium.Matrix4.fromTranslation(Cesium.Cartesian3.multiplyByScalar(n, off, new Cesium.Cartesian3()));
      if (this.osmBuildings) this.osmBuildings.modelMatrix = this.osmMatrix;
    } catch (e) { /* keep default placement */ }
  }
  removeOsmBuildings() {
    if (this.osmBuildings) { this.viewer.scene.primitives.remove(this.osmBuildings); this.osmBuildings = null; }
  }
  airportSurfaceHeight(lat, lon) {
    for (const v of (this.ap3d || new Map()).values()) { const h = v.surfaceHeight(lat, lon); if (h !== undefined) return h; }
    return undefined;
  }
  // flat airport surfaces use unlit-looking image materials: scale them with daylight so paint doesn't glow at night
  // Google's photogrammetry has daylight baked in, so the whole scene (tiles, OSM buildings, our airport
  // surfaces) is scaled with the real sun elevation: bright by day, dusk tones, moonlit night.
  dayFactor() { const k = this.sunK ?? 1; return 0.1 + 0.9 * k; }
  nightShader() {
    const Cesium = C();
    if (!this._nightShader) {
      this._nightShader = new Cesium.CustomShader({
        uniforms: { u_day: { type: Cesium.UniformType.FLOAT, value: 1 } },
        fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          // cool, desaturated moonlight at night
          float d = u_day;
          vec3 c = material.diffuse;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          vec3 night = mix(vec3(l), c, 0.45) * vec3(0.82, 0.9, 1.15);
          material.diffuse = mix(night, c, smoothstep(0.1, 0.6, d)) * d;
          material.emissive *= d;
        }`,
      });
    }
    return this._nightShader;
  }
  applyNightTint() {
    const Cesium = C();
    const v = this.dayFactor();
    const sh = this.nightShader(); sh.setUniform('u_day', v);
    if (this.tileset && this.tileset.customShader !== sh) this.tileset.customShader = sh;
    if (this.osmBuildings && this.osmBuildings.customShader !== sh) this.osmBuildings.customShader = sh;
    for (const e of (this.ap3d || new Map()).values()) if (e.tint && e._tinted !== v) { if (e.tint(v)) e._tinted = v; }
    for (const L of (this.apLights || new Map()).values()) L.setDay(this.sunK ?? 1, this.weather);
    for (const e of (this.ap3d || new Map()).values()) e.gates?.tint(this.sunK ?? 1);
    for (const m of [this.rwySurf, this.ap3d]) if (m) for (const e of m.values()) for (const mat of e.mats || []) {
      const b = mat._base || Cesium.Color.WHITE;
      mat.uniforms.color = new Cesium.Color(b.red * v, b.green * v * 0.98, b.blue * v * 0.96, b.alpha);
    }
  }
  clearRunwaySurfaces() {
    for (const id of [...(this.rwySurf || new Map()).keys(), ...(this.ap3d || new Map()).keys()]) this.dropAirport(id);
    this.rwySurf = new Map(); this.ap3d = new Map();
    this.applyClipping();
  }
  applyClipping() {
    const Cesium = C();
    if (!this.tileset) return;
    const polys = []; for (const m of [this.rwySurf, this.ap3d]) if (m) for (const v of m.values()) polys.push(...v.clips);
    this.tileset.clippingPolygons = polys.length ? new Cesium.ClippingPolygonCollection({ polygons: polys }) : undefined;
    if (this.osmBuildings) {
      const boxes = [];
      for (const v of (this.ap3d || new Map()).values()) if (v.bboxRing) boxes.push(new Cesium.ClippingPolygon({ positions: v.bboxRing }));
      this.osmBuildings.clippingPolygons = boxes.length ? new Cesium.ClippingPolygonCollection({ polygons: boxes }) : undefined;
    }
  }
  runwayHeight(lat, lon) {
    const R = 6371008.8, D = Math.PI / 180;
    for (const a of this.gAirports || []) {
      if (Math.abs(a.la * D - lat) > 0.08) continue;
      const gd = this.aptGeoid ? this.aptGeoid[a.i] : undefined; if (gd === undefined) continue;
      for (const r of a.r) {
        const la1 = r[1] * D, lo1 = r[2] * D, la2 = r[5] * D, lo2 = r[6] * D;
        const cl = Math.cos(la1);
        const ex = (lo2 - lo1) * cl * R, ey = (la2 - la1) * R, L = Math.hypot(ex, ey) || 1;
        const dx = (lon - lo1) * cl * R, dy = (lat - la1) * R;
        const along = (dx * ex + dy * ey) / L, cross = (dx * ey - dy * ex) / L;
        if (along > -60 && along < L + 60 && Math.abs(cross) < (r[9] * 0.3048) / 2 + 35) {
          const pl = this.aptPlane?.[a.i];
          if (pl) return pl(lat, lon);
          const t = Math.max(0, Math.min(1, along / L));
          return (r[3] + (r[7] - r[3]) * t) * 0.3048 + gd;
        }
      }
    }
    return undefined;
  }
  // nearest airport geoid offset (ellipsoid - MSL) for altitude display
  localGeoid(lat, lon) {
    let best, bd = 1e9; const D = Math.PI / 180;
    for (const a of this.gAirports || []) { const g = this.aptGeoid?.[a.i]; if (g === undefined) continue; const d = Math.hypot(a.la * D - lat, (a.lo * D - lon) * Math.cos(lat)); if (d < bd) { bd = d; best = g; } }
    return best;
  }
  groundFast(lat, lon) {
    const rh = this.runwayHeight(lat, lon);
    if (rh !== undefined) return rh;
    const sh = this.airportSurfaceHeight(lat, lon);
    if (sh !== undefined) return sh;
    if (this.mode === 'lite') return 0;
    const Cesium = C();
    const now = performance.now();
    if (!this._terrBusy && (!this._terrT || now - this._terrT > 400)) {
      this._terrBusy = true; this._terrT = now;
      const tp = this.viewer.scene.terrainProvider;
      Cesium.sampleTerrainMostDetailed(tp, [new Cesium.Cartographic(lon, lat)]).then(([p]) => { if (isFinite(p.height)) this._terr = { lat, lon, h: p.height }; }).catch(() => {}).finally(() => { this._terrBusy = false; });
    }
    const t = this._terr;
    if (t && Math.hypot(t.lat - lat, (t.lon - lon) * Math.cos(lat)) * 6371000 < 3000) return t.h;
    return undefined;
  }

  async waitForScenery(maxMs = 25000, onProgress = () => {}) {
    const scene = this.viewer.scene;
    const t0 = performance.now();
    let stable = 0;
    return new Promise((resolve) => {
      const check = () => {
        const loaded = this.tileset ? this.tileset.tilesLoaded : scene.globe.tilesLoaded;
        stable = loaded ? stable + 1 : 0;
        const el = performance.now() - t0;
        onProgress(Math.min(0.99, el / maxMs));
        if (stable > 20 || el > maxMs) { scene.postRender.removeEventListener(check); resolve(); }
      };
      scene.postRender.addEventListener(check);
    });
  }

  // ------------------------------------------------------------------ time & weather
  setTimeOfDay(localHour, lonR) {
    const Cesium = C();
    const now = new Date();
    const utcHour = localHour - (lonR * R2D) / 15;
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
    d.setTime(d.getTime() + utcHour * 3600 * 1000);
    this.viewer.clock.currentTime = Cesium.JulianDate.fromDate(d);
  }

  setWeather(preset) {
    this.weather = preset;
    const scene = this.viewer.scene;
    // Keep weather haze, but avoid turning the city skyline into a low-contrast blur at cruise altitude.
    const fog = { clear: 0.8e-5, few: 1.2e-5, scattered: 1.8e-5, broken: 3.0e-5, overcast: 5.0e-5, storm: 8.0e-5 }[preset] || 1.8e-5;
    scene.fog.density = fog;
    this.cloudCfg = {
      clear: { n: 0 }, few: { n: 22, base: 1400, top: 2200, size: 1.3 }, scattered: { n: 45, base: 1500, top: 2600, size: 1.6 },
      broken: { n: 80, base: 1200, top: 2600, size: 2.0 }, overcast: { n: 120, base: 900, top: 1800, size: 2.4, dark: true }, storm: { n: 130, base: 700, top: 2400, size: 2.7, dark: true },
    }[preset] || { n: 0 };
    const cq = { high: 1, medium: 0.6, low: 0.35 }[this.quality] ?? 0.6;
    if (this.cloudCfg.n) this.cloudCfg.n = Math.max(8, Math.round(this.cloudCfg.n * cq));
    this.cloudCollection.removeAll();
    this.clouds = [];
    this.cloudsCenter = null;
  }

  // live weather (js/weather.js): explicit cloud layers [{ n, base, top, size, dark }], heights in metres above the ellipsoid
  setCloudLayers(layers, fogDensity) {
    this.weather = 'live';
    if (fogDensity) this.viewer.scene.fog.density = fogDensity;
    const cq = { high: 1, medium: 0.6, low: 0.35 }[this.quality] ?? 0.6;
    const L = layers.map((l) => ({ ...l, n: Math.max(4, Math.round(l.n * cq)) }));
    this.cloudCfg = { n: L.reduce((a, l) => a + l.n, 0), layers: L };
    this.cloudCollection.removeAll();
    this.clouds = [];
    this.cloudsCenter = null;
  }

  updateClouds(latR, lonR, alt) {
    const Cesium = C();
    const cfg = this.cloudCfg; if (!cfg || !cfg.n) return;
    const k = this.sunK ?? 1;
    if (this.clouds.length && Math.abs((this._cloudK ?? -1) - k) > 0.02) {
      this._cloudK = k;
      for (const cl of this.clouds) cl.c.brightness = cl.b * (0.08 + 0.92 * k);
    }
    const R = 26000;
    const center = { lat: latR, lon: lonR };
    const toPos = (dx, dy, h) => Cesium.Cartesian3.fromRadians(lonR + dx / (6378137 * Math.cos(latR)), latR + dy / 6378137, h);
    if (!this.clouds.length) {
      for (let i = 0; i < cfg.n; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
        this.spawnCloud(cfg, latR + (Math.sin(a) * r) / 6378137, lonR + (Math.cos(a) * r) / (6378137 * Math.cos(latR)));
      }
      return;
    }
    // recycle far clouds to the opposite side
    for (const cl of this.clouds) {
      const dy = (cl.lat - latR) * 6378137, dx = (cl.lon - lonR) * 6378137 * Math.cos(latR);
      if (dx * dx + dy * dy > R * R * 1.1) {
        const a = Math.atan2(dy, dx) + Math.PI + (Math.random() - 0.5) * 1.2;
        const r = R * (0.85 + Math.random() * 0.15);
        cl.lat = latR + (Math.sin(a) * r) / 6378137; cl.lon = lonR + (Math.cos(a) * r) / (6378137 * Math.cos(latR));
        cl.c.position = Cesium.Cartesian3.fromRadians(cl.lon, cl.lat, cl.h);
      }
    }
  }

  spawnCloud(cfg, lat, lon) {
    const Cesium = C();
    if (cfg.layers) { let r = Math.random() * cfg.n; cfg = cfg.layers.find((l) => (r -= l.n) < 0) || cfg.layers[0]; }
    const h = cfg.base + Math.random() * (cfg.top - cfg.base) * 0.4 + (this.cloudBaseOffset || 0);
    const s = (700 + Math.random() * 1100) * cfg.size;
    const c = this.cloudCollection.add({
      position: Cesium.Cartesian3.fromRadians(lon, lat, h),
      scale: new Cesium.Cartesian2(s, s * (0.3 + Math.random() * 0.2)),
      maximumSize: new Cesium.Cartesian3(50, 14 + Math.random() * 8, 12 + Math.random() * 6),
      slice: 0.3 + Math.random() * 0.25,
      brightness: cfg.dark ? 0.7 + Math.random() * 0.15 : 1.0,
    });
    this.clouds.push({ c, lat, lon, h, b: c.brightness });
    this._cloudK = -1;
  }

  // ------------------------------------------------------------------ aircraft
  async loadAircraft(glb, physics) {
    const Cesium = C();
    if (this.model) { this.viewer.scene.primitives.remove(this.model); this.model = null; }
    const url = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    const model = await Cesium.Model.fromGltfAsync({
      url, upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X, shadows: Cesium.ShadowMode.ENABLED,
      incrementallyLoadTextures: false, backFaceCulling: true,
    });
    this.viewer.scene.primitives.add(model);
    await new Promise((res) => { if (model.ready) res(); else { const r = model.readyEvent.addEventListener(() => { r(); res(); }); } });
    this.model = model; this._modelK = undefined; this._sunT = 0; // new model: re-apply lighting on the next frame
    this.physics = physics;
    this.nodes = { props: [] };
    const anim = physics.anim || { surfaces: [], gear: [] };
    this.surfaces = anim.surfaces.map((a) => ({ ...a, n: model.getNode(a.node) })).filter((a) => a.n);
    this.gearLegs = anim.gear.map((a) => ({ ...a, n: model.getNode(a.node) })).filter((a) => a.n);
    this.flexSets = anim.flexSets || []; this.flexM = this.flexSets.map(() => null); this._flexF = 0; this._flexV = 0;
    this.flexNodes = (anim.flex || []).map((a) => ({ ...a, n: model.getNode(a.node) })).filter((a) => a.n);
    // wingtip lights ride on the flex set that moves each tip light the most
    const tipSet = (p) => {
      if (!p) return null;
      let best = null, bd = 1e-3;
      this.flexSets.forEach((set, j) => {
        const A = set.m[2], B = set.m[set.m.length - 1];
        // the outer section of this wing lifts the light most (a set of the other wing pushes it down)
        const z = (m) => m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
        const d = z(B) - z(A); if (d > bd) { bd = d; best = j; }
      });
      return best;
    };
    this.flexTip = { L: tipSet(physics.lights?.navLeft), R: tipSet(physics.lights?.navRight) };
    // swing wings (F-14): each wingtip light rides on the sweep part that carries it furthest when fully swept
    const sweepPart = (p) => {
      if (!p) return null;
      let best = null, bd = 0.5;
      for (const gl of this.gearLegs) {
        if (gl.driver !== 'sweep') continue;
        const m = gl.m[gl.m.length - 1], q = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
        const d = p[0] - q[0]; if (d > bd) { bd = d; best = gl; } // sweeping back moves this wing's tip aft (the other wing's parts push it forward)
      }
      return best;
    };
    this.sweepTip = { L: sweepPart(physics.lights?.navLeft), R: sweepPart(physics.lights?.navRight) };
    // detailed-model fans: each driven by the engine nearest to it sideways
    this.fans = (anim.fans || []).map((a) => {
      let best = 0; physics.engines.forEach((e, i) => { if (Math.abs(e.y - a.c[1]) < Math.abs(physics.engines[best].y - a.c[1])) best = i; });
      return { ...a, eng: best, angle: Math.random() * 6, n: model.getNode(a.node) };
    }).filter((a) => a.n);
    for (const e of physics.engines) {
      const n = model.getNode(e.node);
      if (n) this.nodes.props.push({ node: n, e, angle: Math.random() * 6 });
    }
    // nav lights
    this.points.removeAll();
    const mk = (color, size) => this.points.add({ position: Cesium.Cartesian3.ZERO, color, pixelSize: size, scaleByDistance: new Cesium.NearFarScalar(50, 1.6, 8000, 0.6), disableDepthTestDistance: 0 });
    this.lights = {
      navL: mk(Cesium.Color.RED, 5), navR: mk(Cesium.Color.LIME, 5), tail: mk(Cesium.Color.WHITE, 4),
      strobeL: mk(Cesium.Color.WHITE, 9), strobeR: mk(Cesium.Color.WHITE, 9), beaconT: mk(Cesium.Color.RED, 7), beaconB: mk(Cesium.Color.RED, 7),
      // switchable lights driven by js/sim/systems.js (landing, taxi, logo)
      landing: mk(Cesium.Color.fromCssColorString('#fffbe8'), 12), taxi: mk(Cesium.Color.fromCssColorString('#fff4d6'), 8), logo: mk(Cesium.Color.fromCssColorString('#f4f6ff').withAlpha(0.8), 7),
    };
    URL.revokeObjectURL(url);
    return model;
  }
  // optional 3D cockpit interior (shown only in cockpit view)
  async loadCockpit(spec) {
    const Cesium = C();
    if (this.cockpit) { this.viewer.scene.primitives.remove(this.cockpit); this.cockpit = null; }
    this.ckMeta = null;
    if (!spec) return null;
    try {
      const base = new URL('../', import.meta.url);
      const meta = await (await fetch(new URL(spec.meta, base))).json();
      // per-aircraft placement of a shared flight deck (e.g. 737NG deck in the 737 MAX) and display size
      const off = spec.offset || [0, 0, 0], add = (p) => [p[0] + off[0], p[1] + off[1], p[2] + off[2]];
      meta.eye = add(meta.eye); if (spec.pitchDeg != null) meta.pitchDeg = spec.pitchDeg;
      const [sx, sy] = spec.screenScale || [1, 1];
      for (const k of Object.keys(meta.screens || {})) {
        const q = meta.screens[k].map(add);
        const c = [0, 1, 2].map((i) => (q[0][i] + q[1][i] + q[2][i] + q[3][i]) / 4);
        const top = [0, 1, 2].map((i) => (q[0][i] + q[1][i]) / 2 - c[i]), right = [0, 1, 2].map((i) => (q[1][i] + q[2][i]) / 2 - c[i]);
        meta.screens[k] = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => [0, 1, 2].map((i) => c[i] + a * right[i] * sx + b * top[i] * sy));
      }
      meta.offset = off;
      const model = await Cesium.Model.fromGltfAsync({
        url: new URL(spec.glb, base).href, upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X,
        shadows: Cesium.ShadowMode.DISABLED, backFaceCulling: false,
      });
      model.show = false;
      this.viewer.scene.primitives.add(model);
      await new Promise((res) => { if (model.ready) res(); else { const r = model.readyEvent.addEventListener(() => { r(); res(); }); } });
      this.cockpit = model; this.ckMeta = meta;
      return meta;
    } catch (e) { console.warn('3D cockpit unavailable', e); return null; }
  }
  // screen-space corners (TL, TR, BR, BL) of a 3D cockpit display, or null if off-screen/behind
  screenQuad(key) {
    const Cesium = C();
    const q = this.ckMeta?.screens?.[key]; const f = this.lastFrame;
    if (!q || !f) return null;
    const cam = this.viewer.camera, out = [];
    for (const p of q) {
      const w = this.modelPoint(f, p);
      const d = Cesium.Cartesian3.subtract(w, cam.positionWC, new Cesium.Cartesian3());
      if (Cesium.Cartesian3.dot(d, cam.directionWC) < 0.02) return null;
      const c = this.viewer.scene.cartesianToCanvasCoordinates(w);
      if (!c) return null;
      out.push([c.x, c.y]);
    }
    return out;
  }

  // body (x fwd, y right, z down) -> ECEF helpers
  frame(fm) {
    const Cesium = C();
    const pos = Cesium.Cartesian3.fromRadians(fm.lon, fm.lat, fm.h);
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(pos);
    const E = Cesium.Matrix4.getColumn(enu, 0, new Cesium.Cartesian4()), N = Cesium.Matrix4.getColumn(enu, 1, new Cesium.Cartesian4()), U = Cesium.Matrix4.getColumn(enu, 2, new Cesium.Cartesian4());
    const nedToFixed = (v) => new Cesium.Cartesian3(N.x * v[0] + E.x * v[1] - U.x * v[2], N.y * v[0] + E.y * v[1] - U.y * v[2], N.z * v[0] + E.z * v[1] - U.z * v[2]);
    const bodyToFixed = (b) => nedToFixed(qrot(fm.q, b));
    return { pos, E, N, U, nedToFixed, bodyToFixed };
  }
  modelPoint(f, p) { // model coords (x fwd, y left, z up) -> ECEF
    const Cesium = C();
    const d = f.bodyToFixed([p[0], -p[1], -p[2]]);
    return Cesium.Cartesian3.add(f.pos, d, new Cesium.Cartesian3());
  }

  // rotate a node about a hinge line through p0 along axis, plus an optional translation (model coords)
  hingeMatrix(p0, axis, angle, t = [0, 0, 0]) {
    const Cesium = C();
    const R = Cesium.Matrix3.fromQuaternion(Cesium.Quaternion.fromAxisAngle(Cesium.Cartesian3.normalize(new Cesium.Cartesian3(...axis), new Cesium.Cartesian3()), angle));
    const p = new Cesium.Cartesian3(...p0);
    const rp = Cesium.Matrix3.multiplyByVector(R, p, new Cesium.Cartesian3());
    return Cesium.Matrix4.fromRotationTranslation(R, new Cesium.Cartesian3(p.x - rp.x + t[0], p.y - rp.y + t[1], p.z - rp.z + t[2]));
  }
  // wing flex: lift / weight through a light spring (wings settle, bounce on touchdown and in gusts); baked poses -0.5..2.5
  updateFlex(fm, dt) {
    if (!this.flexSets || !this.flexSets.length) return;
    const a = fm.air, L = a && !fm.onGround ? a.CL * a.qbar * fm.ac.wingArea : a ? Math.max(0, a.CL * a.qbar * fm.ac.wingArea) : 0;
    const target = clamp(L / (fm.mass * 9.80665), -0.5, 2.5);
    if (dt > 0) { const w = 7, z = 0.22; this._flexV += (w * w * (target - this._flexF) - 2 * z * w * this._flexV) * dt; this._flexF += this._flexV * dt; }
    const f = clamp(this._flexF, -0.5, 2.5), k = (f + 0.5) / 0.25, i = Math.min(11, Math.floor(k)), t = k - i;
    if (this._flexLast !== undefined && Math.abs(f - this._flexLast) < 2e-4) return; // unchanged: parts keep their matrices
    this._flexLast = f; this.flexVer = (this.flexVer || 0) + 1;
    this.flexSets.forEach((set, j) => {
      const A = set.m[i], B = set.m[i + 1], arr = set._arr || (set._arr = new Array(16));
      for (let q = 0; q < 16; q++) arr[q] = A[q] + (B[q] - A[q]) * t;
      this.flexM[j] = C().Matrix4.fromArray(arr, 0, set._mat || (set._mat = new (C().Matrix4)()));
    });
    for (const fn of this.flexNodes) fn.n.matrix = this.flexM[fn.flex];
  }
  withFlex(a, M) { // a part carried by a flexing wing section: flex pose outside its own motion
    if (a.flex == null || !this.flexM || !this.flexM[a.flex]) return M;
    return C().Matrix4.multiply(this.flexM[a.flex], M, a._fm || (a._fm = new (C().Matrix4)()));
  }
  animateParts(fm, dt = 0) {
    const s = fm.surf || { de: 0, da: 0, dr: 0 };
    const D = Math.PI / 180;
    for (const a of this.surfaces) {
      const axis = [a.p1[0] - a.p0[0], a.p1[1] - a.p0[1], a.p1[2] - a.p0[2]];
      let teDown = 0, t = [0, 0, 0];
      // maximum angles: the model's own (FlightGear tables) when exported, else generic airliner values
      if (a.type === 'aileron') teDown = (a.side > 0 ? 1 : -1) * s.da * (a.maxDeg || 20) * D;
      else if (a.type === 'elevator') teDown = -s.de * (a.maxDeg || 25) * D;
      else if (a.type === 'flap') {
        teDown = fm.flap * (a.maxDeg || 35) * D;
        t = a.slide ? [a.slide[0] * fm.flap, a.slide[1] * fm.flap, a.slide[2] * fm.flap] : [-fm.flap * (a.chord || 1) * 0.6, 0, -fm.flap * (a.chord || 1) * 0.12];
      } else if (a.type === 'spoiler') teDown = -(fm.spoiler * (a.maxDeg || 45) + Math.max(0, (a.side > 0 ? -1 : 1) * s.da - 0.3) * 25) * D;
      else if (a.type === 'speedbrake') teDown = -fm.spoiler * (a.maxDeg || 45) * D; // centre-line brake: no roll assist
      else if (a.type === 'slat') teDown = -Math.min(1, fm.flap * 3) * (a.maxDeg || 20) * D; // leading edge droops with the first flap stage
      const ang = a.type === 'rudder' ? s.dr * (a.maxDeg || 25) * D : a.side > 0 ? -teDown : teDown;
      // skip parts whose inputs did not change since the last frame (most of the time in cruise): less work and garbage
      const fv = a.flex != null ? this.flexVer : 0;
      if (a._ang === ang && a._t0 === t[0] && a._t1 === t[1] && a._t2 === t[2] && a._fv === fv) continue;
      a._ang = ang; a._t0 = t[0]; a._t1 = t[1]; a._t2 = t[2]; a._fv = fv;
      a.n.matrix = this.withFlex(a, this.hingeMatrix(a.p0, axis, ang, a.type === 'rudder' ? [0, 0, 0] : t));
    }
    const k = 1 - fm.gearPos; // 0 = down, 1 = retracted
    // oleo travel from the physics: a leg hangs lower when unloaded and rises as its strut compresses
    // (model z up; fixed-gear legs are part of the body and do not move)
    const fixed = fm.ac.geo.fixedGear;
    const legDz = (name) => {
      const g = fm.gear.find((x) => x.name === name);
      return g && g.ext != null && !fixed ? clamp((g.d || 0) - g.ext, -0.15, 0.12) : 0;
    };
    const dzN = legDz('nose'), dzL = legDz('left'), dzR = legDz('right'), dzB = (dzL + dzR) / 2;
    const ID = this._identity || (this._identity = C().Matrix4.clone(C().Matrix4.IDENTITY));
    const gp = clamp(fm.gearPos, 0, 1);
    let rev = 0; for (const e of fm.engines || []) rev = Math.max(rev, e.reverse || 0);
    const wdt = Math.min(0.1, dt || 0); // 0 while paused: animations hold
    // wing sweep schedule (F-14): 20 deg up to M0.4, 68 deg from M0.9, about 7 deg/s
    const sweepDeg = 20 + 48 * clamp(((fm.out?.mach || 0) - 0.4) / 0.5, 0, 1);
    const cur = (this._sweepX ?? 20 / 68) * 68;
    this._sweepX = (cur + clamp(sweepDeg - cur, -7 * wdt, 7 * wdt)) / 68;
    for (const gl of this.gearLegs) {
      if (gl.kind === 'sampled') { // baked FlightGear sequence: gear (doors, legs, bogies; relative to gear-down), reversers,
        // F-14 wing sweep (FlightGear sweep / 68 deg) or exhaust nozzles (open in afterburner and at idle)
        let x = gp;
        if (gl.driver === 'reverser') x = rev;
        else if (gl.driver === 'sweep') x = this._sweepX;
        else if (gl.driver === 'nozzle') { const e = fm.engines[gl.eng] || fm.engines[0]; x = e ? (e.ab > 0.02 ? 0.55 + 0.45 * e.ab : clamp((85 - e.n1) / 40, 0.1, 0.5)) : 0; }
        const dz = gl.gear === 'gearN' ? dzN : gl.gear === 'gearL' ? dzL : gl.gear === 'gearR' ? dzR : 0;
        if (gl.hideUp) gl.n.show = fm.gearPos > 0.5;
        else if (gl.gear && gl.driver !== 'reverser') { gl.n.show = gp > 0.01; if (!gl.n.show) continue; }
        const st = gl.steer && fm.onGround ? fm.steerAngle || 0 : 0, spinning = gl.spin && (fm.onGround || (gl._w || 0) > 0.05);
        const fv = gl.flex != null ? this.flexVer : 0;
        if (!spinning && gl._x === x && gl._dz === dz && gl._st === st && gl._fv === fv) continue; // unchanged since last frame
        gl._x = x; gl._dz = dz; gl._st = st; gl._fv = fv;
        const arr = gl._arr || (gl._arr = new Array(16));
        if (gl.m) {
          const f = x * (gl.m.length - 1), i = Math.min(gl.m.length - 2, Math.floor(f)), w = f - i, A = gl.m[i], B = gl.m[i + 1];
          for (let j = 0; j < 16; j++) arr[j] = A[j] + (B[j] - A[j]) * w;
        } else { for (let j = 0; j < 16; j++) arr[j] = j % 5 === 0 ? 1 : 0; }
        if (gl.driver !== 'reverser') arr[14] += dz * gp; // oleo travel only while the leg is down
        let M = C().Matrix4.fromArray(arr, 0, gl._mat || (gl._mat = new (C().Matrix4)()));
        // nose-wheel steering and wheel rolling, in the gear-down pose, under the retraction
        if (gl.steer && fm.onGround && fm.steerAngle) M = C().Matrix4.multiply(M, this.hingeMatrix(gl.steer.c, gl.steer.v, -fm.steerAngle), gl._m2 || (gl._m2 = new (C().Matrix4)()));
        if (gl.spin) {
          const gs = (fm.out?.gs || 0) * 0.514444;
          gl._w = fm.onGround ? gs / gl.spin.r : (gl._w || 0) * Math.exp(-wdt / 2.5); // rad/s; spins down after lift-off
          gl._a = ((gl._a || 0) + gl._w * wdt) % (Math.PI * 2);
          if (gl._a) M = C().Matrix4.multiply(M, this.hingeMatrix(gl.spin.c, gl.spin.v, gl._a), gl._m3 || (gl._m3 = new (C().Matrix4)()));
        }
        gl.n.matrix = this.withFlex(gl, M); // Cesium skips unchanged matrices
        continue;
      }
      if (gl.kind === 'static') { // parts of an animated gear that do not move with the retraction (bays, fixed fittings)
        gl.n.show = gp > 0.01 || !!fm.ac.geo.fixedGear;
        const dz = gl.node === 'gearN' ? dzN : gl.node === 'gearL' ? dzL : dzR;
        if (dz !== gl._dz) { gl.n.matrix = dz ? C().Matrix4.fromTranslation(new (C().Cartesian3)(0, 0, dz)) : ID; gl._dz = dz; }
        continue;
      }
      if (gl.kind === 'hide') {
        gl.n.show = fm.gearPos > 0.5;
        const dz = gl.node === 'gearN' ? dzN : gl.node === 'gearL' ? dzL : gl.node === 'gearR' ? dzR : dzB;
        if (gl.n.show && (dz || gl._dz)) { gl.n.matrix = dz ? C().Matrix4.fromTranslation(new (C().Cartesian3)(0, 0, dz)) : ID; gl._dz = dz; }
        continue;
      }
      gl.n.show = fm.gearPos > 0.03;
      if (!gl.n.show) continue;
      const ang = k * 88 * D;
      if (gl.kind === 'nose') gl.n.matrix = this.hingeMatrix(gl.pivot, [0, 1, 0], -ang, [0, 0, dzN]);
      else if (gl.kind === 'mainL') gl.n.matrix = this.hingeMatrix(gl.pivot, [1, 0, 0], -ang, [0, 0, dzL]);
      else if (gl.kind === 'mainR') gl.n.matrix = this.hingeMatrix(gl.pivot, [1, 0, 0], ang, [0, 0, dzR]);
      else gl.n.matrix = this.hingeMatrix(gl.pivot, [0, 1, 0], ang, [0, 0, dzB]);
    }
  }

  updateAircraft(fm, dt, visible = true) {
    const Cesium = C();
    if (!this.model) return;
    const f = this.frame(fm);
    this.lastFrame = f;
    const X = f.bodyToFixed([1, 0, 0]), Y = f.bodyToFixed([0, -1, 0]), Z = f.bodyToFixed([0, 0, -1]);
    const m = new Cesium.Matrix4(X.x, Y.x, Z.x, f.pos.x, X.y, Y.y, Z.y, f.pos.y, X.z, Y.z, Z.z, f.pos.z, 0, 0, 0, 1);
    this.model.modelMatrix = m;
    // dim the aircraft at night: scale the model's light by the real sun elevation
    const nowMs = performance.now();
    if (!this._sunT || nowMs - this._sunT > 1000) {
      this._sunT = nowMs;
      const time = this.viewer.clock.currentTime;
      const sunI = Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time);
      const mtx = Cesium.Transforms.computeIcrfToFixedMatrix(time) || Cesium.Transforms.computeTemeToPseudoFixedMatrix(time);
      const sunF = Cesium.Matrix3.multiplyByVector(mtx, sunI, new Cesium.Cartesian3());
      const toSun = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(sunF, f.pos, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      const sinElev = Cesium.Cartesian3.dot(toSun, Cesium.Cartesian3.normalize(new Cesium.Cartesian3(f.U.x, f.U.y, f.U.z), new Cesium.Cartesian3()));
      const t = clamp((sinElev + 0.1) / 0.22, 0, 1);
      const k = 0.12 + 0.88 * t * t * (3 - 2 * t);
      this.sunK = k;
      this.applyNightTint();
      if (this._modelK === undefined || Math.abs(this._modelK - k) > 0.005) {
        this._modelK = k;
        this.model.lightColor = new Cesium.Cartesian3(k * 2.0, k * 1.95, k * 1.85);
        this.model.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(k, k);
      }
    }
    this.model.show = visible;
    if (this.cockpit) {
      const o = this.ckMeta.offset;
      this.cockpit.modelMatrix = o && (o[0] || o[1] || o[2]) ? Cesium.Matrix4.multiplyByTranslation(m, new Cesium.Cartesian3(o[0], o[1], o[2]), new Cesium.Matrix4()) : m;
      this.cockpit.show = !visible;
      // under the glareshield a flight deck is lit mostly by sky light: keep direct sun soft so the
      // baked ambient occlusion (contact shadows in every recess) carries the shading
      if (this.sunK != null && this._ckK !== this.sunK) {
        this._ckK = this.sunK;
        const k = Math.max(0.3, this.sunK);
        this.cockpit.lightColor = new Cesium.Cartesian3(k * 0.75, k * 0.73, k * 0.7);
        this.cockpit.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(Math.max(0.45, k) * 1.0, Math.max(0.3, k) * 0.6);
      }
    }
    this.updateFlex(fm, dt);
    this.animateParts(fm, dt);
    updateFlames(this, fm); // afterburner plumes (military types)
    // spin fans / props
    fm.engines.forEach((e, i) => {
      const pn = this.nodes.props[i]; if (!pn) return;
      const rpm = pn.e.type === 'prop' ? (e.running ? 1000 + 200 * (e.n1 - e.idle) / (100 - e.idle) * 5 : 0) : e.n1 * 40;
      pn.angle = (pn.angle + (rpm / 60) * 2 * Math.PI * dt) % (Math.PI * 2);
      const vis = pn.e.type === 'prop' && rpm > 600 ? (pn.angle * 0.13) % (Math.PI * 2) : pn.angle; // reduce strobing
      const rot = Cesium.Matrix3.fromRotationX(vis);
      pn.node.matrix = Cesium.Matrix4.fromRotationTranslation(rot, new Cesium.Cartesian3(pn.e.x, pn.e.y, pn.e.z));
    });
    for (const fn of this.fans || []) {
      const e = fm.engines[fn.eng]; if (!e) continue;
      fn.angle = (fn.angle + (e.n1 * 40 / 60) * 2 * Math.PI * dt) % (Math.PI * 2);
      fn.n.matrix = this.withFlex(fn, this.hingeMatrix(fn.c, fn.v, -fn.angle));
    }
    // lights
    const L = this.physics.lights, t = performance.now() / 1000;
    const flexP = (p) => { // a wingtip light on a flexing wing
      const j = p === L.navLeft ? this.flexTip?.L : p === L.navRight ? this.flexTip?.R : null;
      const sw = p === L.navLeft ? this.sweepTip?.L : p === L.navRight ? this.sweepTip?.R : null;
      const M = sw && sw._mat ? sw._mat : j != null && this.flexM ? this.flexM[j] : null; if (!M) return p;
      const q = Cesium.Matrix4.multiplyByPoint(M, new Cesium.Cartesian3(p[0], p[1], p[2]), new Cesium.Cartesian3());
      return [q.x, q.y, q.z];
    };
    const set = (pt, p, on = true) => { pt.position = this.modelPoint(f, flexP(p)); pt.show = on && visible !== 'nolights'; };
    const S = fm.systems, sw = (k) => !S || S.lightOn(k);
    set(this.lights.navL, L.navLeft, sw('nav')); set(this.lights.navR, L.navRight, sw('nav')); set(this.lights.tail, L.tail, sw('nav'));
    const strobe = t % 1.2 < 0.07;
    set(this.lights.strobeL, L.navLeft, strobe && (S ? sw('strobe') : !fm.onGround)); set(this.lights.strobeR, L.navRight, strobe && (S ? sw('strobe') : !fm.onGround));
    const beacon = t % 1.0 < 0.12;
    set(this.lights.beaconT, L.beaconTop, beacon && sw('beacon')); set(this.lights.beaconB, L.beaconBot, beacon && sw('beacon'));
    if (this.lights.landing) {
      const ng = this.physics.gear[0], vt = fm.ac.geo.vt || { h: 2 };
      set(this.lights.landing, L.landing, !!S && sw('landing'));
      set(this.lights.taxi, [ng.x + 0.3, 0, ng.z + 0.9], !!S && sw('taxi') && fm.gearPos > 0.9);
      set(this.lights.logo, [L.tail[0] + fm.ac.length * 0.07, 0, L.tail[2] + vt.h * 0.45], !!S && sw('logo'));
    }
  }

  // ------------------------------------------------------------------ runway lights / PAPI
  setRunwayLights(rwy, geoid) {
    const Cesium = C();
    this.rwyPoints.removeAll(); this.papi = null;
    if (!rwy) return;
    // airports with full lighting (built with the flat runways) need no simple runway lights
    const apt = (this.gAirports || []).find((x) => x.i === rwy.airport);
    if (this.apLights?.has(rwy.airport) || (apt && this.aptGeoid?.[apt.i] !== undefined && this.ensureLights(apt))) return;
    const pts = [];
    const brg = rwy.heading, perp = brg + Math.PI / 2;
    const off = (lat, lon, b, d) => {
      const dl = d / 6371008.8;
      const la2 = Math.asin(Math.sin(lat) * Math.cos(dl) + Math.cos(lat) * Math.sin(dl) * Math.cos(b));
      const lo2 = lon + Math.atan2(Math.sin(b) * Math.sin(dl) * Math.cos(lat), Math.cos(dl) - Math.sin(lat) * Math.sin(la2));
      return [la2, lo2];
    };
    const elev = (t) => lerp(rwy.elevM, rwy.endElevM, t) + geoid + 0.6;
    const add = (lat, lon, h, color, size = 4) => this.rwyPoints.add({ position: Cesium.Cartesian3.fromRadians(lon, lat, h), color, pixelSize: size, scaleByDistance: new Cesium.NearFarScalar(100, 1.5, 12000, 0.5) });
    const hw = rwy.width / 2 + 1.5;
    for (let d = 0; d <= rwy.length; d += 60) {
      const t = d / rwy.length;
      const [la, lo] = off(rwy.lat, rwy.lon, brg, d);
      const color = t > 0.9 ? Cesium.Color.ORANGE : Cesium.Color.fromCssColorString('#fff6d8');
      for (const s of [-1, 1]) { const [a, b] = off(la, lo, perp, s * hw); add(a, b, elev(t), color); }
    }
    // threshold & end bars
    for (let k = -6; k <= 6; k++) {
      const [a, b] = off(rwy.lat, rwy.lon, perp, (k / 6) * hw);
      add(a, b, elev(0), Cesium.Color.LIME, 5);
      const [ea, eb] = off(rwy.endLat, rwy.endLon, perp, (k / 6) * hw);
      add(ea, eb, elev(1), Cesium.Color.RED, 5);
    }
    // approach lighting (ALSF-style), 900 m
    for (let d = 30; d <= 900; d += 30) {
      const [la, lo] = off(rwy.lat, rwy.lon, brg + Math.PI, d);
      for (let k = -2; k <= 2; k++) { const [a, b] = off(la, lo, perp, k * 1.2); add(a, b, rwy.elevM + geoid + 1.5, Cesium.Color.fromCssColorString('#ffffff'), 4); }
    }
    // PAPI at aim point, left side
    const [pla, plo] = off(rwy.lat, rwy.lon, brg, rwy.aim);
    this.papi = [];
    for (let k = 0; k < 4; k++) {
      const [a, b] = off(pla, plo, perp, -(hw + 15 + k * 9));
      const h = elev(rwy.aim / rwy.length) + 0.4;
      this.papi.push({ pt: add(a, b, h, Cesium.Color.WHITE, 7), lat: a, lon: b, h, th: [3.5, 3.17, 2.83, 2.5][k] });
    }
    this.papiRwy = rwy;
  }
  updatePapi(fm) {
    if (!this.papi) return;
    const Cesium = C();
    for (const p of this.papi) {
      const dx = (fm.lat - p.lat) * 6371008.8, dy = (fm.lon - p.lon) * 6371008.8 * Math.cos(fm.lat);
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(fm.h - p.h, dist) * R2D;
      p.pt.color = ang > p.th ? Cesium.Color.WHITE : Cesium.Color.RED;
    }
  }

  // ------------------------------------------------------------------ cameras
  updateCamera(fm, dt) {
    const Cesium = C();
    const cam = this.viewer.camera;
    const f = this.lastFrame || this.frame(fm);
    const c = this.cam;
    const L = fm.ac.length;
    const fovH = clamp(c.fov / c.zoom, 8, 110) * D2R;
    const aspect = this.viewer.canvas.clientWidth / Math.max(1, this.viewer.canvas.clientHeight);
    cam.frustum.fov = aspect >= 1 ? fovH : 2 * Math.atan(Math.tan(fovH / 2) / aspect);
    if (c.mode === 'cockpit') {
      cam.frustum.near = 0.1;
      const eye = this.ckMeta ? this.ckMeta.eye : this.physics.eye;
      const pos = this.modelPoint(f, eye);
      const t = performance.now() / 1000, a = c.shakeAmp || 0;
      const shY = a * (Math.sin(t * 37) * 0.6 + Math.sin(t * 23.3) * 0.4), shP = a * (Math.sin(t * 41.7) * 0.6 + Math.sin(t * 17.1) * 0.4);
      const cy = Math.cos(c.lookYaw + shY), sy = Math.sin(c.lookYaw + shY), cp = Math.cos(c.lookPitch + shP), sp = Math.sin(c.lookPitch + shP);
      const dirB = [cp * cy, cp * sy, -sp];
      const dir = f.bodyToFixed(dirB), up = f.bodyToFixed([-sp * cy, -sp * sy, -cp]);
      cam.setView({ destination: pos, orientation: { direction: dir, up } });
      return;
    }
    cam.frustum.near = 0.5;
    const e = quatToEuler(fm.q);
    const enuDir = (yaw, pitch) => { // yaw from north clockwise, pitch up
      const n = Math.cos(pitch) * Math.cos(yaw), ea = Math.cos(pitch) * Math.sin(yaw), u = Math.sin(pitch);
      return new Cesium.Cartesian3(f.N.x * n + f.E.x * ea + f.U.x * u, f.N.y * n + f.E.y * ea + f.U.y * u, f.N.z * n + f.E.z * ea + f.U.z * u);
    };
    const target = Cesium.Cartesian3.clone(f.pos);
    let camPos;
    if (c.mode === 'chase') {
      if (c.chaseYaw == null) c.chaseYaw = e.yaw;
      c.chaseYaw += wrapPi(e.yaw - c.chaseYaw) * Math.min(1, dt * 2.5);
      c.chasePitch = lerp(c.chasePitch ?? e.pitch, e.pitch, Math.min(1, dt * 2));
      const dist = (L * 1.25 + 14) / c.zoom;
      const back = enuDir(c.chaseYaw + Math.PI + c.lookYaw, -c.chasePitch * 0.6 + 0.16 + c.lookPitch);
      camPos = Cesium.Cartesian3.add(target, Cesium.Cartesian3.multiplyByScalar(back, dist, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      const tt = performance.now() / 1000, sa = (c.shakeAmp || 0) * dist;
      const aim = Cesium.Cartesian3.add(target, Cesium.Cartesian3.multiplyByScalar(f.U, L * 0.12 + sa * Math.sin(tt * 31), new Cesium.Cartesian3()), new Cesium.Cartesian3());
      Cesium.Cartesian3.add(aim, Cesium.Cartesian3.multiplyByScalar(f.E, sa * Math.sin(tt * 27.3) * 0.7, new Cesium.Cartesian3()), aim);
      this.lookAt(camPos, aim, f);
    } else if (c.mode === 'orbit') {
      if (c.orbitDist == null) c.orbitDist = L * 1.6 + 10;
      const dir = enuDir(e.yaw + c.orbitYaw, c.orbitPitch);
      camPos = Cesium.Cartesian3.add(target, Cesium.Cartesian3.multiplyByScalar(dir, c.orbitDist / c.zoom, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      this.lookAt(camPos, target, f);
    } else if (c.mode === 'tower') {
      // fly-by camera: placed ahead of the aircraft, re-positioned when it passes
      const need = !c.towerPos || Cesium.Cartesian3.distance(c.towerPos, target) > Math.max(1500, L * 40);
      if (need) {
        const ahead = Math.max(250, (fm.out.gs * 0.514) * 8);
        const fwd = enuDir(e.yaw, 0), side = enuDir(e.yaw + Math.PI / 2, 0);
        const p = Cesium.Cartesian3.add(target, Cesium.Cartesian3.multiplyByScalar(fwd, ahead, new Cesium.Cartesian3()), new Cesium.Cartesian3());
        Cesium.Cartesian3.add(p, Cesium.Cartesian3.multiplyByScalar(side, L * 1.2 + 25, new Cesium.Cartesian3()), p);
        const carto = Cesium.Cartographic.fromCartesian(p);
        const gh = this.groundFast(carto.latitude, carto.longitude);
        carto.height = Math.max(carto.height - 8, (gh ?? fm.groundH) + 3);
        c.towerPos = Cesium.Cartographic.toCartesian(carto);
      }
      camPos = c.towerPos;
      const d = Cesium.Cartesian3.distance(camPos, target);
      cam.frustum.fov = clamp(2 * Math.atan((L * 1.8) / d) * (1 / c.zoom), 3 * D2R, 70 * D2R);
      this.lookAt(camPos, target, f);
    }
    // keep chase/orbit camera above ground
    if (c.mode !== 'tower' && camPos) {
      const carto = Cesium.Cartographic.fromCartesian(cam.position);
      const gh = fm.groundH + 1.5;
      if (carto.height < gh) { carto.height = gh; const p = Cesium.Cartographic.toCartesian(carto); this.lookAt(p, target, f); }
    }
  }
  lookAt(pos, target, f) {
    const Cesium = C();
    const dir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(target, pos, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const right = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(dir, f.U, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const up = Cesium.Cartesian3.cross(right, dir, new Cesium.Cartesian3());
    this.viewer.camera.setView({ destination: pos, orientation: { direction: dir, up } });
  }
  resetCamera() { this.cam.chaseYaw = null; this.cam.towerPos = null; this.cam.lookYaw = 0; this.cam.lookPitch = 0; this.cam.zoom = 1; }

  // Menu background: slow orbit over a location
  menuOrbit(latD, lonD) {
    const Cesium = C();
    const cam = this.viewer.camera;
    this.viewer.scene.screenSpaceCameraController.enableInputs = false;
    this.setTimeOfDay(11, lonD * Math.PI / 180); this.sunK = 1; this.applyNightTint();
    let a = 0;
    if (this._menuCb) this.viewer.scene.preUpdate.removeEventListener(this._menuCb);
    this._menuCb = () => {
      a += 0.0006;
      const center = Cesium.Cartesian3.fromDegrees(lonD, latD, 0);
      cam.lookAt(center, new Cesium.HeadingPitchRange(a, -0.35, 9000));
    };
    this.viewer.scene.preUpdate.addEventListener(this._menuCb);
  }
  stopMenuOrbit() {
    const Cesium = C();
    if (this._menuCb) this.viewer.scene.preUpdate.removeEventListener(this._menuCb);
    this._menuCb = null;
    this.viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  }
}
