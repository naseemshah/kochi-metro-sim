import './style.css';
import type {
  CameraMode,
  GameMode,
  Notch,
  RouteScope,
  StationData,
  StationScore,
  TrackData,
  TrainsetInfo,
  WeatherMode,
} from './types';
import { TrackSpline } from './sim/spline';
import {
  FIXED_DT,
  createInitialPhysicsState,
  setDoorCommand,
  stepPhysics,
  toggleDirection,
  type PhysicsState,
} from './sim/physics';
import { CbtcController } from './sim/cbtc';
import { AtoController } from './sim/ato';
import { buildRunSummary, scoreStationStop } from './sim/scoring';
import { createSceneRig } from './world/scene';
import { buildViaduct } from './world/viaduct';
import { buildStations } from './world/stations';
import { buildTrain } from './world/train';
import { buildScenery, type OsmCorridorData } from './world/scenery';
import { loadGeoLayers } from './world/geoLayers';
import { fetchKochiLiveWeather, type LiveWeatherInfo } from './world/weatherApi';
import { SoundEngine } from './audio/soundEngine';
import type { AnnouncementLangMode } from './audio/announcements';
import { HudController } from './ui/hud';
import { LaunchOverlay, type LaunchConfig } from './ui/launchOverlay';
import { SettingsDrawer } from './ui/settingsDrawer';

const STORAGE_BEST_KEY = 'kochi_metro_best_pct_v1';
const STORAGE_PREFS_KEY = 'kochi_metro_prefs_v1';

interface SavedPrefs {
  trainsetId?: string;
  weather?: WeatherMode;
  paMode?: AnnouncementLangMode;
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;

  // Reuse the static inline #boot-loader already painted in index.html (zero initial flicker!)
  const loaderEl = document.getElementById('boot-loader');
  const bootLabel = document.getElementById('boot-label');
  if (bootLabel) bootLabel.textContent = 'Loading track, DEM & real-world scenery…';

  const [trackRes, stationsRes, trainsetsRes, osmRes, geoLayers] = await Promise.all([
    fetch('/data/track_blue_line.json'),
    fetch('/data/stations.json'),
    fetch('/data/trainsets.json'),
    fetch('/data/osm_corridor.json').catch(() => null),
    loadGeoLayers(),
  ]);
  const trackData = (await trackRes.json()) as TrackData;
  const allStations = (await stationsRes.json()) as StationData[];
  const trainsets = (await trainsetsRes.json()) as TrainsetInfo[];
  const osmData = osmRes && osmRes.ok ? ((await osmRes.json()) as OsmCorridorData) : null;

  const spline = new TrackSpline(trackData);

  // Saved prefs
  let prefs: SavedPrefs = {};
  try {
    prefs = JSON.parse(localStorage.getItem(STORAGE_PREFS_KEY) || '{}') as SavedPrefs;
  } catch {
    prefs = {};
  }
  const defaultTrainset =
    trainsets.find((t) => t.id === prefs.trainsetId) ??
    trainsets.find((t) => t.default) ??
    trainsets[0];

  // Runtime state
  let currentTrainset: TrainsetInfo = defaultTrainset;
  let currentWeather: WeatherMode = prefs.weather ?? 'day';
  let currentMode: GameMode = 'drive';
  let currentRouteScope: RouteScope = 'demo';
  let cameraMode: CameraMode = 'chase';
  let inLaunch = true;
  let runFinished = false;

  // Active station list (Demo = Aluva -> Kalamassery Town, 6 stations; Full = all 25 stations)
  let activeStations: StationData[] = allStations.slice(0, 6);
  let targetStationIdx = 1; // Aluva is index 0, first target is Pulinchodu (index 1)
  let scoredStationIndices = new Set<number>();
  let stationScores: StationScore[] = [];
  let segAtpStartCount = 0;
  let segEbStartCount = 0;
  let manualNotch: Notch = 0;
  let announcedApproachIdx = -1;
  let dwellCountdown: number | null = null;
  let dwellElapsed = 0;
  let signalClearTimer = 0; // Realistic 1.4s RED -> GREEN starter signal release delay after doors close!
  let awaitingSignalGreen = false;
  let elapsedRenderSec = 0;

  // Core simulation engines
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const sound = new SoundEngine();
  sound.langMode = prefs.paMode ?? 'trilingual';
  let sim: PhysicsState = createInitialPhysicsState(allStations[0].s);

  // 3D World
  const rig = createSceneRig(canvas);
  if (geoLayers) {
    rig.attachTerrain(geoLayers, spline);
  }
  const viaduct = buildViaduct(spline, allStations);
  const stations3d = buildStations(spline, allStations);
  const train3d = buildTrain(currentTrainset);
  const scenery = buildScenery(spline, osmData, geoLayers);
  rig.camera.add(train3d.cabObject);
  rig.scene.add(rig.camera, viaduct.group, stations3d.group, scenery.group, train3d.group);

  let liveWeather: LiveWeatherInfo | null = null;
  let userOverrodeWeather = false;

  function savePrefs(): void {
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          trainsetId: currentTrainset.id,
          weather: currentWeather,
          paMode: sound.langMode,
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  function applyWeatherAll(w: WeatherMode, fromLive = false): void {
    if (!fromLive) userOverrodeWeather = true;
    currentWeather = w;
    rig.applyWeather(w);
    viaduct.setWeather(w);
    stations3d.setWeather(w);
    train3d.setWeather(w);
    scenery.setWeather(w);
    settings.syncState(currentWeather, cameraMode, currentTrainset.id);
    savePrefs();
  }

  function getDwellSec(): number {
    return currentRouteScope === 'demo' ? 10 : 30;
  }

  function resetRun(mode: GameMode, routeScope: RouteScope): void {
    currentMode = mode;
    currentRouteScope = routeScope;
    activeStations = routeScope === 'demo' ? allStations.slice(0, 6) : allStations.slice();
    sim = createInitialPhysicsState(activeStations[0].s);
    targetStationIdx = 1;
    scoredStationIndices.clear();
    stationScores = [];
    cbtc.reset();
    ato.reset();
    segAtpStartCount = 0;
    segEbStartCount = 0;
    manualNotch = 0;
    announcedApproachIdx = -1;
    dwellCountdown = null;
    dwellElapsed = 0;
    signalClearTimer = 0;
    awaitingSignalGreen = false;
    runFinished = false;
    cameraMode = mode === 'ato' ? 'chase' : 'cab';
    hud.hideRunSummary();
    settings.syncState(currentWeather, cameraMode, currentTrainset.id);
    sound.clearPaQueue();
    sound.unlock();
    sound.triggerAnnouncement('welcome', activeStations[activeStations.length - 1], 'right');
  }

  function cycleCamera(): void {
    const order: CameraMode[] = ['cab', 'chase', 'trackside'];
    cameraMode = order[(order.indexOf(cameraMode) + 1) % order.length];
    settings.syncState(currentWeather, cameraMode, currentTrainset.id);
  }

  function closeDoorsAndAdvance(st: StationData): void {
    // Stamp actual departure time on the scored station record
    const rec = stationScores.find((r) => r.stationIndex === st.index);
    if (rec && rec.departureSec === undefined) {
      rec.departureSec = Math.round(sim.elapsedSec);
    }
    setDoorCommand(sim, false);
    sound.triggerAnnouncement('doors_closing', undefined, 'right', true);
    // Hold starter signal RED until doors fully shut + 1.4s route clearance!
    awaitingSignalGreen = true;
    signalClearTimer = 1.4;
    if (
      targetStationIdx < activeStations.length - 1 &&
      scoredStationIndices.has(st.index)
    ) {
      targetStationIdx += 1;
      sim.peakAbsJerkMs3 = 0;
      segAtpStartCount = cbtc.interventionCount;
      segEbStartCount = sim.ebCount;
      dwellCountdown = null;
      dwellElapsed = 0;
      const nextSt = activeStations[targetStationIdx];
      // Strict FIFO queue: plays doors_closing cleanly to completion, then 0.55s pause, then next station!
      if (!inLaunch && !runFinished) {
        sound.triggerAnnouncement('next', nextSt, 'right');
      }
    }
  }

  function toggleDoorsAction(): void {
    sound.unlock();
    if (sim.doorTarget === 0) {
      if (setDoorCommand(sim, true)) {
        const st = activeStations[targetStationIdx];
        if (st && Math.abs(sim.s - st.s) <= 45 && !scoredStationIndices.has(st.index)) {
          recordStationStop(st);
          sound.triggerAnnouncement('doors_open', st, 'right', true);
        } else {
          sound.playDoorBeep(true);
        }
      }
    } else {
      closeDoorsAndAdvance(activeStations[targetStationIdx]);
    }
  }

  function recordStationStop(st: StationData): void {
    scoredStationIndices.add(st.index);
    const sc = scoreStationStop({
      station: st,
      stopPosM: sim.s,
      arrivalSec: sim.elapsedSec,
      peakAbsJerkMs3: sim.peakAbsJerkMs3,
      atpInterventionsThisSeg: Math.max(0, cbtc.interventionCount - segAtpStartCount),
      ebCountThisSeg: Math.max(0, sim.ebCount - segEbStartCount),
    });
    stationScores.push(sc);
    sound.playArrivalChime();
    hud.showStopToast(sc);
    dwellElapsed = 0;
    dwellCountdown = getDwellSec();

    if (st.index === activeStations[activeStations.length - 1].index) {
      runFinished = true;
      const summary = buildRunSummary(
        stationScores,
        sim.elapsedSec,
        cbtc.interventionCount,
        sim.ebCount,
        currentMode,
        currentRouteScope,
        currentTrainset.name,
        currentWeather
      );
      let bestPct = summary.pct;
      try {
        const key = `${STORAGE_BEST_KEY}_${currentRouteScope}`;
        const prev = Number(localStorage.getItem(key) || '0');
        if (summary.pct > prev) localStorage.setItem(key, String(summary.pct));
        else bestPct = prev;
      } catch {
        // ignore storage errors
      }
      window.setTimeout(() => {
        if (runFinished && !inLaunch) {
          hud.showRunSummary(summary, bestPct);
        }
      }, 2400);
    }
  }

  // UI Controllers
  const settings = new SettingsDrawer(uiRoot, trainsets, {
    onChangeWeather: (w) => applyWeatherAll(w),
    onChangeTrainset: (t) => {
      currentTrainset = t;
      train3d.setTrainset(t);
      settings.syncState(currentWeather, cameraMode, t.id);
      savePrefs();
    },
    onChangeCamera: (c) => {
      cameraMode = c;
      settings.syncState(currentWeather, cameraMode, currentTrainset.id);
    },
    onChangeAnnouncementMode: (m) => {
      sound.langMode = m;
      if (m === 'off') hud.showPaCaption(null);
      savePrefs();
    },
    onRestart: () => resetRun(currentMode, currentRouteScope),
    onBackToLaunch: () => {
      inLaunch = true;
      hud.setVisible(false);
      hud.hideRunSummary();
      launch.setVisible(true);
      cameraMode = 'chase';
      sim = createInitialPhysicsState(allStations[0].s);
    },
  });

  const hud = new HudController(uiRoot, {
    onSelectNotch: (n) => {
      sound.unlock();
      if (currentMode === 'ato') currentMode = 'drive';
      manualNotch = n;
      sound.playNotchClick();
    },
    onToggleDirection: () => {
      sound.unlock();
      if (currentMode === 'ato') currentMode = 'drive';
      if (toggleDirection(sim)) {
        manualNotch = 0;
        sound.playNotchClick();
      }
    },
    onToggleAto: () => {
      sound.unlock();
      currentMode = currentMode === 'ato' ? 'drive' : 'ato';
      if (currentMode === 'ato') {
        ato.reset();
      } else {
        manualNotch = sim.notch;
      }
    },
    onToggleDoors: () => toggleDoorsAction(),
    onHorn: () => sound.playHorn(),
    onEmergencyBrake: () => {
      sound.unlock();
      currentMode = 'drive';
      manualNotch = -4;
      sound.playNotchClick();
    },
    onCycleCamera: () => cycleCamera(),
    onToggleMute: () => {
      sound.unlock();
      sound.setMuted(!sound.isMuted);
    },
    onOpenSettings: () => settings.open(),
    onRestart: () => resetRun(currentMode, currentRouteScope),
    onBackToLaunch: () => {
      inLaunch = true;
      hud.setVisible(false);
      hud.hideRunSummary();
      launch.setVisible(true);
      cameraMode = 'chase';
      sim = createInitialPhysicsState(allStations[0].s);
    },
  });

  const launch = new LaunchOverlay(
    uiRoot,
    trainsets,
    {
      trainset: currentTrainset,
      weather: currentWeather,
      mode: 'drive',
      routeScope: 'demo',
    },
    {
      onChangeTrainset: (info) => {
        currentTrainset = info;
        train3d.setTrainset(info);
        savePrefs();
      },
      onChangeWeather: (w) => applyWeatherAll(w),
      onStart: (cfg: LaunchConfig) => {
        currentTrainset = cfg.trainset;
        train3d.setTrainset(cfg.trainset);
        applyWeatherAll(cfg.weather);
        inLaunch = false;
        launch.setVisible(false);
        hud.setVisible(true);
        resetRun(cfg.mode, cfg.routeScope);
      },
    }
  );

  applyWeatherAll(currentWeather);
  sound.onCaption = (payload) => hud.showPaCaption(payload);

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (inLaunch) return;
    if (
      e.repeat &&
      (e.code === 'KeyE' ||
        e.code === 'KeyR' ||
        e.code === 'KeyH' ||
        e.code === 'KeyC' ||
        e.code === 'KeyA' ||
        e.code === 'KeyM')
    ) {
      return;
    }
    switch (e.code) {
      case 'ArrowUp':
      case 'KeyW':
        e.preventDefault();
        sound.unlock();
        if (currentMode === 'ato') currentMode = 'drive';
        manualNotch = Math.min(3, manualNotch + 1) as Notch;
        sound.playNotchClick();
        break;
      case 'ArrowDown':
      case 'KeyS':
        e.preventDefault();
        sound.unlock();
        if (currentMode === 'ato') currentMode = 'drive';
        manualNotch = Math.max(-4, manualNotch - 1) as Notch;
        sound.playNotchClick();
        break;
      case 'Space':
        e.preventDefault();
        sound.unlock();
        currentMode = 'drive';
        manualNotch = -4;
        sound.playNotchClick();
        break;
      case 'KeyX':
        sound.unlock();
        if (currentMode === 'ato') currentMode = 'drive';
        manualNotch = 0;
        sound.playNotchClick();
        break;
      case 'KeyE':
        toggleDoorsAction();
        break;
      case 'KeyR':
        sound.unlock();
        if (currentMode === 'ato') currentMode = 'drive';
        if (toggleDirection(sim)) {
          manualNotch = 0;
          sound.playNotchClick();
        }
        break;
      case 'KeyH':
        sound.playHorn();
        break;
      case 'KeyC':
        cycleCamera();
        break;
      case 'KeyA':
        currentMode = currentMode === 'ato' ? 'drive' : 'ato';
        if (currentMode === 'ato') ato.reset();
        else manualNotch = sim.notch;
        break;
      case 'KeyM':
        sound.setMuted(!sound.isMuted);
        break;
      case 'Escape':
        settings.toggle();
        break;
    }
  });

  window.addEventListener('resize', () => rig.resize());

  // Pre-warm scenery chunks around Aluva (and ?s= target) so first frame is 100% populated!
  for (let i = 0; i < 6; i++) {
    scenery.update(sim.s, 0, 0);
  }

  // Optional URL query params for quick direct launch (?start=1&cam=cab&weather=night&s=1875&doors=1)
  const qp = new URLSearchParams(window.location.search);
  const explicitWeather = qp.get('weather');
  if (explicitWeather === 'night' || explicitWeather === 'monsoon' || explicitWeather === 'day') {
    applyWeatherAll(explicitWeather as WeatherMode);
  }
  if (qp.get('start') === '1') {
    inLaunch = false;
    launch.setVisible(false);
    hud.setVisible(true);
    resetRun(qp.get('ato') === '1' ? 'ato' : 'drive', qp.get('route') === 'full' ? 'full' : 'demo');
    const qs = Number(qp.get('s'));
    if (Number.isFinite(qs) && qs > 0) {
      sim.s = Math.min(spline.totalLengthM - 5, qs);
      // Match targetStationIdx to the nearest upcoming station ahead of jumped position
      const nextAhead = activeStations.findIndex((st) => st.s >= sim.s - 20);
      if (nextAhead > 0) targetStationIdx = nextAhead;
      for (let i = 0; i < 8; i++) scenery.update(sim.s, 0, 0);
    }
    const qcam = qp.get('cam');
    if (qcam === 'cab' || qcam === 'chase' || qcam === 'trackside') {
      cameraMode = qcam;
    }
    if (qp.get('doors') === '1') {
      sim.doorsOpen = true;
      sim.doorProgress = 1;
      sim.doorTarget = 1;
    }
  }

  // Position initial camera & compile shaders + render 2 warm frames BEFORE fading loader (zero flicker!)
  const bootLead = spline.sampleAt(sim.s);
  const bootMid = spline.sampleAt(Math.max(0, sim.s - 33));
  if (inLaunch) {
    rig.camera.position.set(bootMid.x + Math.sin(0.55) * 54, bootMid.y + 18, bootMid.z - Math.cos(0.55) * 45.9);
    rig.camera.lookAt(bootMid.x, bootMid.y + 2.5, bootMid.z + 6);
  } else {
    rig.updateCamera(cameraMode, 0.016, bootLead, bootMid, sim.speedMs, 0);
  }
  rig.updateEnvironment(0.016, rig.camera.position, 0);
  train3d.update(
    {
      s: sim.s,
      speedMs: sim.speedMs,
      permittedKmh: 80,
      notch: sim.notch,
      doorsOpen: sim.doorsOpen,
      doorProgress: sim.doorProgress,
      atpWarning: false,
      atoActive: (currentMode as GameMode) === 'ato',
      cameraMode: inLaunch ? 'chase' : cameraMode,
      nextStation: activeStations[targetStationIdx] ?? allStations[0],
      upcomingStations: activeStations.slice(targetStationIdx, targetStationIdx + 6),
      distToNextM: Math.max(0, (activeStations[targetStationIdx]?.s ?? sim.s) - sim.s),
      boardingPct: null,
      dwellRemainingSec: null,
      weather: currentWeather,
      elapsedSec: 0,
      runElapsedSec: 0,
    },
    spline
  );
  rig.renderer.compile(rig.scene, rig.camera);
  rig.renderer.render(rig.scene, rig.camera);
  rig.renderer.render(rig.scene, rig.camera);

  // Smooth fade-out once GPU scene is 100% live behind the curtain
  if (loaderEl) {
    requestAnimationFrame(() => {
      loaderEl.classList.add('loader-hidden');
      window.setTimeout(() => loaderEl.remove(), 520);
    });
  }

  // Non-blocking Open-Meteo.com live weather sync (unless user explicitly locked ?weather=)
  if (!explicitWeather) {
    void fetchKochiLiveWeather().then((info) => {
      if (!info) return;
      liveWeather = info;
      hud.setLiveWeather(info);
      if (!userOverrodeWeather) {
        currentWeather = info.suggestedMode;
        rig.applyLiveWeather(info);
        viaduct.setWeather(currentWeather);
        stations3d.setWeather(currentWeather);
        train3d.setWeather(currentWeather);
        scenery.setWeather(currentWeather);
        settings.syncState(currentWeather, cameraMode, currentTrainset.id);
      }
    });
  }
  void liveWeather;

  // Fixed-timestep 60 Hz simulation loop
  let lastFrameMs = performance.now();
  let accumulator = 0;
  let lastHudUpdate = 0;

  function frame(nowMs: number): void {
    requestAnimationFrame(frame);
    const frameDt = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
    lastFrameMs = nowMs;
    elapsedRenderSec += frameDt;

    const targetSt = activeStations[targetStationIdx] ?? activeStations[activeStations.length - 1];
    const isFinalSt = targetStationIdx >= activeStations.length - 1;
    let latestCbtc = cbtc.update(sim.s, sim.speedMs, targetSt.s, spline, currentWeather === 'monsoon');

    if (!inLaunch && !runFinished) {
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        const st = activeStations[targetStationIdx];
        const pose = spline.sampleAt(sim.s);
        latestCbtc = cbtc.update(sim.s, sim.speedMs, st.s, spline, currentWeather === 'monsoon');

        let commandNotch: Notch = manualNotch;
        if (currentMode === 'ato') {
          sim.direction = 1;
          const atoOut = ato.update(
            FIXED_DT,
            sim,
            latestCbtc,
            st.index,
            st.s,
            getDwellSec(),
            targetStationIdx >= activeStations.length - 1
          );
          commandNotch = atoOut.notch;
          if (atoOut.requestDoorsOpen && sim.doorTarget === 0) {
            if (setDoorCommand(sim, true)) {
              if (Math.abs(sim.s - st.s) <= 45 && !scoredStationIndices.has(st.index)) {
                recordStationStop(st);
                sound.triggerAnnouncement('doors_open', st, 'right', true);
              } else {
                sound.playDoorBeep(true);
              }
            }
          }
          if (atoOut.requestDoorsClose && sim.doorTarget === 1) {
            closeDoorsAndAdvance(st);
          }
        }

        // Approaching station chime / announcement (~240m out)
        const distToSt = st.s - sim.s;
        if (distToSt < 240 && distToSt > 120 && announcedApproachIdx !== st.index) {
          announcedApproachIdx = st.index;
          sound.triggerAnnouncement('arriving', st, 'right');
        }

        // Track boarding % & auto-close doors cleanly once boarding reaches 100%!
        if (sim.doorsOpen && scoredStationIndices.has(st.index) && !runFinished) {
          dwellElapsed += FIXED_DT;
          const dwellTotal = getDwellSec();
          dwellCountdown = Math.max(0, dwellTotal - dwellElapsed);
          const pct = (dwellElapsed / Math.max(1, dwellTotal - 2)) * 100;
          if (pct >= 100 && sim.doorTarget === 1) {
            closeDoorsAndAdvance(st);
          }
        } else {
          dwellCountdown = null;
        }

        // Starter signal aspect release: wait until doors are shut, then count 1.4s -> GREEN!
        if (awaitingSignalGreen && !sim.doorsOpen && sim.doorTarget === 0) {
          signalClearTimer -= FIXED_DT;
          if (signalClearTimer <= 0) {
            awaitingSignalGreen = false;
            signalClearTimer = 0;
            sound.playNotchClick();
          }
        }

        // Traction interlock: hold train until doors shut AND starter signal turns GREEN!
        const signalHold = awaitingSignalGreen || sim.doorsOpen;
        const effectiveNotch: Notch = signalHold && commandNotch > 0 ? 0 : commandNotch;

        stepPhysics(
          sim,
          {
            notch: effectiveNotch,
            grade: pose.grade,
            atpIntervention: latestCbtc.interventionActive,
            monsoon: currentWeather === 'monsoon',
            maxS: spline.totalLengthM,
          },
          FIXED_DT
        );

        accumulator -= FIXED_DT;
      }
    }

    // Update 3D world & audio
    const leadPose = spline.sampleAt(sim.s);
    const midPose = spline.sampleAt(Math.max(0, sim.s - 33));
    const curTarget = activeStations[targetStationIdx] ?? activeStations[activeStations.length - 1];
    const distToStopM = curTarget.s - sim.s;

    const holdRedSignal = sim.doorsOpen || awaitingSignalGreen;
    viaduct.updateSignals(sim.s, targetStationIdx, activeStations, holdRedSignal, scoredStationIndices);
    stations3d.updateLights(sim.s, currentWeather);
    stations3d.updatePassengers(elapsedRenderSec, sim.doorsOpen, sim.s);

    const dwellSecTotal = getDwellSec();
    const boardingPct =
      sim.doorsOpen && scoredStationIndices.has(curTarget.index)
        ? Math.min(100, (dwellElapsed / Math.max(1, dwellSecTotal - 2)) * 100)
        : null;

    const trainUpdatePayload = {
      s: sim.s,
      speedMs: sim.speedMs,
      permittedKmh: latestCbtc.permittedSpeedKmh,
      notch: sim.notch,
      doorsOpen: sim.doorsOpen,
      doorProgress: sim.doorProgress,
      atpWarning: latestCbtc.overspeedWarning || latestCbtc.interventionActive,
      atoActive: (currentMode as GameMode) === 'ato',
      cameraMode: inLaunch ? ('chase' as CameraMode) : cameraMode,
      nextStation: inLaunch ? allStations[0] : curTarget,
      upcomingStations: activeStations.slice(targetStationIdx, targetStationIdx + 6),
      distToNextM: Math.max(0, distToStopM),
      boardingPct,
      dwellRemainingSec: dwellCountdown,
      weather: currentWeather,
      elapsedSec: elapsedRenderSec,
      runElapsedSec: sim.elapsedSec,
    };

    train3d.update(trainUpdatePayload, spline);

    scenery.update(sim.s, frameDt, elapsedRenderSec);

    if (inLaunch) {
      // Gentle scenic orbit over the Aluva station & parked Alstom Metropolis
      const orbitAngle = Math.sin(elapsedRenderSec * 0.16) * 0.35 + 0.55;
      const dist = 54;
      rig.camera.position.set(
        midPose.x + Math.sin(orbitAngle) * dist,
        midPose.y + 18 + Math.sin(elapsedRenderSec * 0.25) * 1.5,
        midPose.z - Math.cos(orbitAngle) * dist * 0.85
      );
      rig.camera.lookAt(midPose.x, midPose.y + 2.5, midPose.z + 6);
    } else {
      rig.updateCamera(cameraMode, frameDt, leadPose, midPose, sim.speedMs, elapsedRenderSec);
    }

    rig.updateEnvironment(frameDt, rig.camera.position, elapsedRenderSec);
    // Render real live 3D platform CCTV feed into the right cab screen when at a station!
    if (!inLaunch) {
      train3d.renderLiveCctv(rig.renderer, rig.scene, trainUpdatePayload, spline);
    }
    rig.renderer.render(rig.scene, rig.camera);

    sound.update(
      sim.speedMs,
      sim.accelMs2,
      currentWeather === 'monsoon',
      !inLaunch && (latestCbtc.overspeedWarning || latestCbtc.interventionActive)
    );

    // Update HUD at ~20 Hz to keep DOM ultra-light
    if (!inLaunch && nowMs - lastHudUpdate > 50) {
      lastHudUpdate = nowMs;
      const startS = activeStations[0].s;
      const endS = activeStations[activeStations.length - 1].s;
      const routeProgress = Math.max(0, Math.min(1, (sim.s - startS) / Math.max(1, endS - startS)));
      const scoreTotal = stationScores.reduce((acc, s) => acc + s.totalPts, 0);
      const lastScoredDelta =
        stationScores.length > 0 ? stationScores[stationScores.length - 1].scheduleDeltaSec : 0;
      const liveDelta =
        sim.elapsedSec > curTarget.schedSec ? sim.elapsedSec - curTarget.schedSec : lastScoredDelta;

      hud.update({
        speedKmh: sim.speedMs * 3.6,
        permittedKmh: sim.direction === -1 ? 25 : latestCbtc.permittedSpeedKmh,
        staticLimitKmh: latestCbtc.staticLimitKmh,
        overspeedWarning: latestCbtc.overspeedWarning,
        interventionActive: latestCbtc.interventionActive,
        direction: sim.direction,
        nextRestriction: latestCbtc.nextRestriction,
        notch: sim.notch,
        atoEnabled: currentMode === 'ato',
        doorsOpen: sim.doorsOpen,
        canOpenDoors: sim.speedMs <= 0.25 && Math.abs(distToStopM) <= 45,
        trainS: sim.s,
        nextStation: curTarget,
        stations: activeStations,
        distToStopM,
        routeProgress,
        stationIdx: targetStationIdx,
        totalStations: activeStations.length,
        scoreTotal,
        scheduleDeltaSec: liveDelta,
        runElapsedSec: sim.elapsedSec,
        signalState: holdRedSignal ? 'red' : 'green',
        cameraMode,
        muted: sound.isMuted,
        gradePct: leadPose.grade * 100,
        weather: currentWeather,
        mode: currentMode,
        dwellRemainingSec: dwellCountdown,
        boardingPct,
        stoppedCleanly:
          sim.speedMs < 0.2 && Math.abs(distToStopM) <= 25 && !scoredStationIndices.has(curTarget.index),
        spline,
        osmData,
      });
    }
    void isFinalSt;
  }

  requestAnimationFrame(frame);
}

void bootstrap();
