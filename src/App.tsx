import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Grid,
  MapPin,
  Menu,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { MOBILES, getMobileById } from './data/mobiles';
import { MAPS, getMapById } from './data/maps';
import {
  BuiltMapAssets,
  buildClassicMapAssets,
  buildCustomImageMapAssets,
  loadOriginalMapAssets,
} from './engine/terrain';
import { simulateTrajectory, SCREEN_WIDTH_SD } from './engine/physics';
import { solveShotToTarget, ShotSolution, SolverResult } from './engine/solver';
import {
  FacingDirection,
  MapSide,
  ShotType,
  Vec2,
  WindState,
} from './types/gunbound';
import { MapCanvas } from './components/MapCanvas';
import { WindCompass } from './components/WindCompass';

export function App() {
  const [mapId, setMapId] = useState<string>('miramo');
  const [mapSide, setMapSide] = useState<MapSide>('A');
  const [customMapName, setCustomMapName] = useState<string | null>(null);
  const [customMapAssets, setCustomMapAssets] = useState<BuiltMapAssets | null>(null);

  const [mobileId, setMobileId] = useState<string>('armor');
  const [shotType, setShotType] = useState<ShotType>('T2');
  const [facing, setFacing] = useState<FacingDirection>('right');
  const [angleDeg, setAngleDeg] = useState<number>(70);
  const [power, setPower] = useState<number>(2.4);
  const [wind, setWind] = useState<WindState>({ strength: 6, angleDeg: 0 });

  const [mobilePos, setMobilePos] = useState<Vec2>({ x: 340, y: 450 });
  const [targetPos, setTargetPos] = useState<Vec2 | null>({ x: 1140, y: 450 });

  const [showSdGrid, setShowSdGrid] = useState<boolean>(true);
  const [showTimeMarks, setShowTimeMarks] = useState<boolean>(true);
  const [terrainCollision, setTerrainCollision] = useState<boolean>(false);
  const [interactionMode, setInteractionMode] = useState<'move_mobile' | 'set_target'>('move_mobile');
  const [inverseMode, setInverseMode] = useState<boolean>(true);
  const [solverResult, setSolverResult] = useState<SolverResult | null>(null);
  const [selectedSolutionId, setSelectedSolutionId] = useState<string | null>(null);
  const [fireTrigger, setFireTrigger] = useState<number>(0);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [draggingPower, setDraggingPower] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentMap = useMemo(() => getMapById(mapId), [mapId]);
  const currentMobile = useMemo(() => getMobileById(mobileId), [mobileId]);
  const currentShot = currentMobile.shots[shotType];

  // Fallback procedural map while original PNG loads
  const fallbackClassicMap = useMemo(
    () => buildClassicMapAssets(currentMap, mapSide),
    [currentMap, mapSide]
  );

  const [originalMapAssets, setOriginalMapAssets] = useState<BuiltMapAssets | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadOriginalMapAssets(currentMap, mapSide)
      .then((assets) => {
        if (!cancelled) setOriginalMapAssets(assets);
      })
      .catch(() => {
        if (!cancelled) setOriginalMapAssets(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentMap, mapSide]);

  const activeMapAssets = customMapAssets ?? originalMapAssets ?? fallbackClassicMap;

  // Snap mobile and target to valid ground when changing map or side
  useEffect(() => {
    const spawn = mapSide === 'A' ? currentMap.defaultSpawnA : currentMap.defaultSpawnB;
    const gY = activeMapAssets.sampler.findGroundY(spawn.x, 0);
    setMobilePos({ x: spawn.x, y: gY !== null ? Math.max(20, gY - 14) : spawn.y });

    const targetX = Math.min(activeMapAssets.sampler.width - 220, spawn.x + SCREEN_WIDTH_SD);
    const tY = activeMapAssets.sampler.findGroundY(targetX, 0);
    setTargetPos({ x: targetX, y: tY !== null ? Math.max(20, tY - 14) : 450 });
  }, [currentMap, mapSide, activeMapAssets]);

  // Apply a calculated solution directly to the HUD controls
  const applySolution = (sol: ShotSolution) => {
    setFacing(sol.facing);
    setAngleDeg(sol.angleDeg);
    setPower(sol.power);
    setSelectedSolutionId(sol.id);
  };

  // Run inverse ballistic solver for a given target (or current targetPos)
  const runInverseSolver = (overrideTarget?: Vec2 | null) => {
    const tgt = overrideTarget !== undefined ? overrideTarget : targetPos;
    if (!tgt) {
      setSolverResult(null);
      setSelectedSolutionId(null);
      return;
    }
    const res = solveShotToTarget({
      origin: mobilePos,
      target: tgt,
      mobile: currentMobile,
      shotType,
      wind,
      terrain: activeMapAssets.sampler,
      ignoreTerrain: !terrainCollision,
    });
    setSolverResult(res);
    if (res.best) {
      applySolution(res.best);
    } else {
      setSelectedSolutionId(null);
    }
  };

  // Auto-recalculate when Inverse Mode is active and target/mobile/wind/shot/map changes
  useEffect(() => {
    if (!inverseMode || !targetPos) return;
    runInverseSolver(targetPos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inverseMode, mobilePos, targetPos, currentMobile, shotType, wind, activeMapAssets, terrainCollision]);

  const handleSetTarget = (pos: Vec2 | null) => {
    setTargetPos(pos);
    if (pos && inverseMode) {
      runInverseSolver(pos);
    }
  };

  // Run real-time ballistic simulation
  const trajectory = useMemo(
    () =>
      simulateTrajectory({
        origin: mobilePos,
        mobile: currentMobile,
        shotType,
        angleDeg,
        power,
        facing,
        wind,
        terrain: activeMapAssets.sampler,
        ignoreTerrain: !terrainCollision,
        targetHint: !terrainCollision ? targetPos : null,
      }),
    [mobilePos, currentMobile, shotType, angleDeg, power, facing, wind, activeMapAssets, terrainCollision, targetPos]
  );

  // Distance from impact to optional target
  const errorToTargetPx = useMemo(() => {
    if (!targetPos || !trajectory.impact) return null;
    return Math.round(
      Math.hypot(trajectory.impact.x - targetPos.x, trajectory.impact.y - targetPos.y)
    );
  }, [targetPos, trajectory.impact]);

  // Keyboard shortcuts (classic GunBound feel!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAngleDeg((a) => Math.min(90, a + 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAngleDeg((a) => Math.max(-45, a - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setFacing('right');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setFacing('left');
      } else if (e.key === '1') {
        setShotType('T1');
      } else if (e.key === '2') {
        setShotType('T2');
      } else if (e.key === '3') {
        setShotType('SS');
      } else if (e.key === ' ') {
        e.preventDefault();
        setFireTrigger((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleImportMap = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const assets = buildCustomImageMapAssets(img, true);
        setCustomMapAssets(assets);
        setCustomMapName(file.name);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updatePowerFromPointer = (clientX: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setPower(Number(Math.max(0.1, ratio * 4).toFixed(2)));
  };

  const inTrueAngle =
    angleDeg >= currentMobile.trueAngleMin && angleDeg <= currentMobile.trueAngleMax;

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="top-bar">
        <div className="brand">
          <button
            className="btn sidebar-toggle-btn"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Abrir/fechar painel de carrinhos, tiros e Modo Inverso"
          >
            {sidebarOpen ? <X size={16} /> : <Menu size={16} />}
            <span>{currentMobile.shortName} · {shotType}</span>
          </button>
          <div className="brand-badge font-display">PG</div>
          <div>
            <div className="brand-title">picho.gun.helper</div>
            <div className="brand-sub">Simulador Balístico · GunBound Clássico</div>
          </div>
        </div>

        <div className="top-controls">
          {/* Map Selector */}
          <select
            className="select-field"
            value={customMapName ? '__custom__' : mapId}
            onChange={(e) => {
              if (e.target.value !== '__custom__') {
                setCustomMapAssets(null);
                setCustomMapName(null);
                setMapId(e.target.value);
              }
            }}
          >
            {customMapName && (
              <option value="__custom__">Mapa Importado: {customMapName}</option>
            )}
            {MAPS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (Bunge: {m.bungeRisk})
              </option>
            ))}
          </select>

          {/* Side A / Side B */}
          <div className="segmented" title="Escolher variação do mapa">
            <button
              className={!customMapName && mapSide === 'A' ? 'active' : ''}
              onClick={() => {
                setCustomMapAssets(null);
                setCustomMapName(null);
                setMapSide('A');
              }}
            >
              Lado A
            </button>
            <button
              className={!customMapName && mapSide === 'B' ? 'active' : ''}
              onClick={() => {
                setCustomMapAssets(null);
                setCustomMapName(null);
                setMapSide('B');
              }}
            >
              Lado B
            </button>
          </div>

          {/* Import custom PNG/JPG/BMP */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/bmp,image/webp"
            style={{ display: 'none' }}
            onChange={handleImportMap}
          />
          <button
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            title="Importar mapa original extraído em PNG, JPG ou BMP"
          >
            <Upload size={14} />
            Importar Mapa
          </button>

          {/* Interaction Mode */}
          <div className="segmented">
            <button
              className={interactionMode === 'move_mobile' ? 'active-gold' : ''}
              onClick={() => setInteractionMode('move_mobile')}
              title="Clicar ou arrastar no mapa move o carrinho"
            >
              <MapPin size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
              Carrinho
            </button>
            <button
              className={interactionMode === 'set_target' ? 'active-gold' : ''}
              onClick={() => setInteractionMode('set_target')}
              title="Clicar no mapa posiciona a mira do alvo"
            >
              <Target size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
              Alvo
            </button>
          </div>

          {/* Inverse Mode Toggle */}
          <button
            className={`btn ${inverseMode ? 'btn-inverse-active' : ''}`}
            onClick={() => {
              const next = !inverseMode;
              setInverseMode(next);
              if (next && targetPos) {
                runInverseSolver(targetPos);
              }
            }}
            title="Modo Inverso: calcula automaticamente o ângulo e força mais fáceis e seguros ao clicar no alvo"
          >
            <Sparkles size={14} />
            Modo Inverso: {inverseMode ? 'ON' : 'OFF'}
          </button>

          {/* Terrain Collision Toggle */}
          <button
            className={`btn ${terrainCollision ? 'btn-active' : ''}`}
            onClick={() => setTerrainCollision((v) => !v)}
            title="Desligado por padrão para posicionar carrinho e alvo livremente em buracos/terreno destruído"
          >
            Colisão: {terrainCollision ? 'ON' : 'OFF'}
          </button>

          {/* Toggles */}
          <button
            className={`btn ${showSdGrid ? 'btn-active' : ''}`}
            onClick={() => setShowSdGrid((v) => !v)}
            title="Mostrar régua de telas (1 SD = 800px)"
          >
            <Grid size={14} />
            Régua SD
          </button>
          <button
            className={`btn ${showTimeMarks ? 'btn-active' : ''}`}
            onClick={() => setShowTimeMarks((v) => !v)}
            title="Mostrar marcações de tempo a cada 0.5s"
          >
            <Timer size={14} />
            Tempo
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="workspace">
        {sidebarOpen && (
          <div
            className="sidebar-backdrop"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        {/* Left Sidebar */}
        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-mobile-header">
            <span className="font-display" style={{ fontWeight: 700, fontSize: 14 }}>
              Carrinhos &amp; Modo Inverso
            </span>
            <button className="btn" onClick={() => setSidebarOpen(false)}>
              <X size={14} /> Fechar
            </button>
          </div>
          {/* Inverse Mode Recommendations Panel */}
          <section className={`panel-card ${inverseMode ? 'panel-card-inverse' : ''}`}>
            <div className="panel-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#fbbf24' }}>
                <Sparkles size={13} />
                Modo Inverso (Auto-Mira)
              </span>
              <button
                className="mini-btn"
                onClick={() => runInverseSolver()}
                title="Recalcular melhor tiro para o alvo atual"
              >
                Calcular
              </button>
            </div>

            {!targetPos ? (
              <div className="shot-desc" style={{ marginTop: 2 }}>
                Clique com o <strong>botão direito</strong> no mapa (ou use o modo <strong>Alvo</strong>) para marcar onde quer acertar.
              </div>
            ) : solverResult?.alternatives && solverResult.alternatives.length > 0 ? (
              <div className="solution-list">
                {solverResult.alternatives.map((sol) => (
                  <button
                    key={sol.id}
                    className={`solution-card ${selectedSolutionId === sol.id ? 'active' : ''}`}
                    onClick={() => applySolution(sol)}
                  >
                    <div className="solution-card-head">
                      <span className="solution-label">{sol.label}</span>
                      <span className="solution-metrics font-mono">
                        {sol.angleDeg}° · {sol.power.toFixed(2)}b
                      </span>
                    </div>
                    <div className="solution-reason">{sol.reason}</div>
                    <div className="solution-sub font-mono">
                      Voo: {sol.flightTime.toFixed(2)}s · Margem ±0.05b: ±{sol.sensitivityPx}px
                    </div>
                  </button>
                ))}
              </div>
            ) : solverResult?.blockedReason ? (
              <div className="solution-blocked">{solverResult.blockedReason}</div>
            ) : (
              <div className="shot-desc" style={{ marginTop: 2 }}>
                Ative o <strong>Modo Inverso</strong> ou clique em <strong>Calcular</strong> para encontrar o tiro mais seguro.
              </div>
            )}
          </section>

          {/* Mobile Picker */}
          <section className="panel-card">
            <div className="panel-title">
              <span>Carrinhos (16 Clássicos)</span>
              <span style={{ color: currentMobile.accentColor }}>{currentMobile.name}</span>
            </div>
            <div className="mobile-grid">
              {MOBILES.map((m) => (
                <button
                  key={m.id}
                  className={`mobile-btn ${m.id === mobileId ? 'selected' : ''}`}
                  onClick={() => setMobileId(m.id)}
                  title={`${m.name} (${m.category} · ${m.weightClass})`}
                >
                  <img
                    src={`/assets/mobiles/${m.id}.png`}
                    alt={m.name}
                    className="mobile-sprite-thumb"
                    loading="lazy"
                  />
                  <span className="mobile-tiny">{m.name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Shot Type Selector */}
          <section className="panel-card">
            <div className="panel-title">
              <span>Tipo de Tiro</span>
              <span className="font-mono" style={{ color: '#94a3b8' }}>
                Teclas 1 · 2 · 3
              </span>
            </div>
            <div className="shot-selector">
              {(['T1', 'T2', 'SS'] as ShotType[]).map((st) => (
                <button
                  key={st}
                  className={`shot-btn ${shotType === st ? `active-${st}` : ''}`}
                  onClick={() => setShotType(st)}
                >
                  {st}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 8, fontWeight: 600, fontSize: 12.5, color: '#f8fafc' }}>
              {currentShot.name}
            </div>
            <div className="shot-desc">{currentShot.description}</div>

            <div className="stat-pills">
              <div className="stat-pill">
                <span className="stat-pill-label">Gravidade (g)</span>
                <span className="stat-pill-value">{currentShot.gravity.toFixed(1)}</span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">Fator Vento</span>
                <span className="stat-pill-value" style={{ color: '#38bdf8' }}>
                  ×{currentShot.windEffect.toFixed(3)}
                </span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">Dano Médio</span>
                <span className="stat-pill-value" style={{ color: '#fbbf24' }}>
                  {currentShot.damage}
                </span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">Delay / Raio</span>
                <span className="stat-pill-value">
                  {currentShot.delay} · {currentShot.explosionRadius}px
                </span>
              </div>
            </div>
          </section>

          {/* Mobile Stats */}
          <section className="panel-card">
            <div className="panel-title">
              <span>Status · {currentMobile.name}</span>
              <span style={{ color: '#38bdf8' }}>{currentMobile.category}</span>
            </div>
            <div className="stat-pills">
              <div className="stat-pill">
                <span className="stat-pill-label">HP / Shield</span>
                <span className="stat-pill-value">
                  {currentMobile.stats.hp}
                  {currentMobile.stats.shield > 0 ? ` + ${currentMobile.stats.shield}` : ''}
                </span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">Peso ao Vento</span>
                <span className="stat-pill-value">{currentMobile.weightClass}</span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">True Angle</span>
                <span
                  className="stat-pill-value"
                  style={{ color: inTrueAngle ? '#4ade80' : '#f87171' }}
                >
                  {currentMobile.trueAngleMin}° – {currentMobile.trueAngleMax}°
                </span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-label">Bunge / Mobilidade</span>
                <span className="stat-pill-value">
                  {currentMobile.stats.bunge}/10 · {currentMobile.stats.mobility}/10
                </span>
              </div>
            </div>
          </section>
        </aside>

        {/* Right Stage: Canvas + Classic HUD */}
        <main className="stage-column">
          <div className="canvas-wrapper">
            {/* Telemetry Overlay */}
            <div className="canvas-overlay-top">
              <div className="telemetry-strip">
                <div className="telemetry-chip">
                  <span>Alcance:</span>
                  <strong>{trajectory.screenDistance.toFixed(2)} SD</strong>
                  <span style={{ color: '#94a3b8' }}>
                    ({Math.abs(Math.round(trajectory.horizontalDistance))} px)
                  </span>
                </div>
                <div className="telemetry-chip">
                  <span>Tempo de Voo:</span>
                  <strong>{trajectory.flightTime.toFixed(2)}s</strong>
                </div>
                <div className="telemetry-chip">
                  <span>Altura Máx:</span>
                  <strong>{Math.round(trajectory.maxHeight)} px</strong>
                </div>
                {errorToTargetPx !== null && (
                  <div
                    className="telemetry-chip"
                    style={{
                      borderColor:
                        errorToTargetPx <= currentShot.explosionRadius
                          ? '#22c55e'
                          : 'rgba(244, 63, 94, 0.7)',
                    }}
                  >
                    <Crosshair size={13} />
                    <span>Dist. ao Alvo:</span>
                    <strong
                      style={{
                        color:
                          errorToTargetPx <= currentShot.explosionRadius
                            ? '#4ade80'
                            : '#fb7185',
                      }}
                    >
                      {errorToTargetPx <= currentShot.explosionRadius
                        ? `ACERTO! (${errorToTargetPx}px)`
                        : `${errorToTargetPx}px`}
                    </strong>
                  </div>
                )}
                {trajectory.backshotDetected && (
                  <div className="telemetry-chip warn">
                    <span>⚡ BACKSHOT DETECTADO</span>
                  </div>
                )}
              </div>
            </div>

            <MapCanvas
              mapAssets={activeMapAssets}
              mobile={currentMobile}
              shotType={shotType}
              mobilePos={mobilePos}
              targetPos={targetPos}
              facing={facing}
              angleDeg={angleDeg}
              trajectory={trajectory}
              showSdGrid={showSdGrid}
              showTimeMarks={showTimeMarks}
              terrainCollision={terrainCollision}
              interactionMode={interactionMode}
              fireTrigger={fireTrigger}
              onMoveMobile={setMobilePos}
              onSetTarget={handleSetTarget}
            />

            <div className="canvas-hint">
              Clique/arraste para mover o carrinho · Botão direito marca o Alvo {inverseMode ? '(calcula tiro automaticamente!)' : ''} · Teclas ↑/↓ ângulo · Espaço atira
            </div>
          </div>

          {/* Bottom Classic HUD */}
          <section className="hud-bar">
            {/* Wind Compass */}
            <WindCompass wind={wind} onChange={setWind} />

            {/* Angle & Facing */}
            <div className="hud-section">
              <div className="hud-label-row">
                <span>Ângulo de Disparo</span>
                <div className="quick-row">
                  <button
                    className="mini-btn touch-step-btn"
                    onClick={() => setAngleDeg((a) => Math.max(-45, a - 1))}
                    title="Diminuir 1°"
                  >
                    -1°
                  </button>
                  <span className="hud-value-big">{angleDeg}°</span>
                  <button
                    className="mini-btn touch-step-btn"
                    onClick={() => setAngleDeg((a) => Math.min(90, a + 1))}
                    title="Aumentar 1°"
                  >
                    +1°
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={-45}
                max={90}
                step={1}
                value={angleDeg}
                onChange={(e) => setAngleDeg(Number(e.target.value))}
              />
              <div className="quick-row" style={{ justifyContent: 'space-between' }}>
                <div className="quick-row">
                  <button
                    className={`mini-btn ${facing === 'left' ? 'active' : ''}`}
                    onClick={() => setFacing('left')}
                  >
                    ← Esq
                  </button>
                  <button
                    className={`mini-btn ${facing === 'right' ? 'active' : ''}`}
                    onClick={() => setFacing('right')}
                  >
                    Dir →
                  </button>
                </div>
                <div className="quick-row">
                  {[30, 50, 70, 80].map((preset) => (
                    <button
                      key={preset}
                      className={`mini-btn ${angleDeg === preset ? 'active' : ''}`}
                      onClick={() => setAngleDeg(preset)}
                    >
                      {preset}°
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Classic 4-Bar Power Gauge */}
            <div className="hud-section hud-power-section">
              <div className="hud-label-row">
                <span>Barra de Força (0.00 – 4.00)</span>
                <div className="quick-row">
                  <button
                    className="mini-btn touch-step-btn"
                    onClick={() => setPower((p) => Number(Math.max(0.1, p - 0.05).toFixed(2)))}
                    title="Diminuir 0.05 barra"
                  >
                    -0.05
                  </button>
                  <span className="hud-value-big" style={{ color: '#4ade80' }}>
                    {power.toFixed(2)}b
                  </span>
                  <button
                    className="mini-btn touch-step-btn"
                    onClick={() => setPower((p) => Number(Math.min(4.0, p + 0.05).toFixed(2)))}
                    title="Aumentar 0.05 barra"
                  >
                    +0.05
                  </button>
                </div>
              </div>

              <div
                className="power-gauge-track"
                style={{ touchAction: 'none' }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDraggingPower(true);
                  updatePowerFromPointer(e.clientX, e.currentTarget);
                }}
                onPointerMove={(e) => {
                  if (draggingPower) {
                    updatePowerFromPointer(e.clientX, e.currentTarget);
                  }
                }}
                onPointerUp={() => setDraggingPower(false)}
                title="Toque ou arraste diretamente na barra para definir a força"
              >
                <div
                  className="power-gauge-fill"
                  style={{ width: `${(power / 4) * 100}%` }}
                />
                <div className="power-gauge-ticks">
                  <span>1.0</span>
                  <span>2.0</span>
                  <span>3.0</span>
                  <span>FULL</span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="range"
                  min={0.1}
                  max={4.0}
                  step={0.01}
                  value={power}
                  onChange={(e) => setPower(Number(e.target.value))}
                />
                <div className="quick-row">
                  {[1.0, 2.0, 2.4, 3.0, 4.0].map((p) => (
                    <button
                      key={p}
                      className={`mini-btn ${Math.abs(power - p) < 0.01 ? 'active' : ''}`}
                      onClick={() => setPower(p)}
                    >
                      {p === 4.0 ? 'FULL' : p.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Fire & Reset Actions */}
            <div className="hud-section" style={{ alignItems: 'stretch' }}>
              <button
                className="btn btn-primary"
                style={{ justifyContent: 'center', padding: '10px 12px', fontSize: 14 }}
                onClick={() => setFireTrigger((n) => n + 1)}
              >
                <Flame size={16} />
                ATIRAR
              </button>
              <button
                className="btn"
                style={{ justifyContent: 'center' }}
                onClick={() => {
                  setWind({ strength: 0, angleDeg: 0 });
                  setAngleDeg(70);
                  setPower(2.4);
                }}
                title="Resetar vento, ângulo (70°) e força (2.40)"
              >
                <RotateCcw size={13} />
                Resetar (70°)
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
