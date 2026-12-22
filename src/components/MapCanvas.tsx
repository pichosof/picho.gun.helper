import React, { useEffect, useRef, useState } from 'react';
import {
  FacingDirection,
  MobileSpec,
  ShotType,
  TrajectoryResult,
  Vec2,
} from '../types/gunbound';
import { BuiltMapAssets } from '../engine/terrain';
import { SCREEN_WIDTH_SD } from '../engine/physics';

interface MapCanvasProps {
  mapAssets: BuiltMapAssets;
  mobile: MobileSpec;
  shotType: ShotType;
  mobilePos: Vec2;
  targetPos: Vec2 | null;
  facing: FacingDirection;
  angleDeg: number;
  trajectory: TrajectoryResult;
  showSdGrid: boolean;
  showTimeMarks: boolean;
  terrainCollision: boolean;
  interactionMode: 'move_mobile' | 'set_target';
  fireTrigger: number;
  onMoveMobile: (pos: Vec2) => void;
  onSetTarget: (pos: Vec2 | null) => void;
}

export const MapCanvas: React.FC<MapCanvasProps> = ({
  mapAssets,
  mobile,
  shotType,
  mobilePos,
  targetPos,
  facing,
  angleDeg,
  trajectory,
  showSdGrid,
  showTimeMarks,
  terrainCollision,
  interactionMode,
  fireTrigger,
  onMoveMobile,
  onSetTarget,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draggingMode, setDraggingMode] = useState<'none' | 'mobile' | 'target'>('none');
  const [animTime, setAnimTime] = useState<number | null>(null);
  const [mobileSprite, setMobileSprite] = useState<HTMLImageElement | null>(null);

  // Load real GunBound classic mobile sprite
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (active) setMobileSprite(img);
    };
    img.onerror = () => {
      if (active) setMobileSprite(null);
    };
    img.src = `/assets/mobiles/${mobile.id}.png`;
    return () => {
      active = false;
    };
  }, [mobile.id]);

  // Trigger projectile animation when fireTrigger increments
  useEffect(() => {
    if (fireTrigger === 0) return;
    let rafId = 0;
    const startTs = performance.now();
    const totalDurationMs = Math.max(400, trajectory.flightTime * 1000);

    const step = (now: number) => {
      const elapsedSec = (now - startTs) / 1000;
      if (elapsedSec <= trajectory.flightTime + 0.35) {
        setAnimTime(elapsedSec);
        rafId = requestAnimationFrame(step);
      } else {
        setAnimTime(null);
      }
    };

    if (totalDurationMs > 0) {
      rafId = requestAnimationFrame(step);
    }
    return () => cancelAnimationFrame(rafId);
  }, [fireTrigger, trajectory.flightTime]);

  // Convert screen pointer coordinates to map (1800x800) coordinates
  const toMapCoords = (clientX: number, clientY: number): Vec2 | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = ((clientX - rect.left) / rect.width) * mapAssets.sampler.width;
    const my = ((clientY - rect.top) / rect.height) * mapAssets.sampler.height;
    return {
      x: Math.max(20, Math.min(mapAssets.sampler.width - 20, mx)),
      y: Math.max(20, Math.min(mapAssets.sampler.height - 20, my)),
    };
  };

  const placePoint = (pos: Vec2): Vec2 => {
    if (!terrainCollision) {
      return { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
    const groundY = mapAssets.sampler.findGroundY(pos.x, Math.max(0, pos.y - 30));
    if (groundY !== null) {
      return { x: Math.round(pos.x), y: Math.max(20, groundY - 14) };
    }
    return { x: Math.round(pos.x), y: Math.round(pos.y) };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = toMapCoords(e.clientX, e.clientY);
    if (!coords) return;

    // Right click always places target
    if (e.button === 2) {
      onSetTarget(placePoint(coords));
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    if (interactionMode === 'set_target') {
      setDraggingMode('target');
      onSetTarget(placePoint(coords));
    } else {
      setDraggingMode('mobile');
      onMoveMobile(placePoint(coords));
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingMode === 'none') return;
    const coords = toMapCoords(e.clientX, e.clientY);
    if (!coords) return;
    if (draggingMode === 'target') {
      onSetTarget(placePoint(coords));
    } else {
      onMoveMobile(placePoint(coords));
    }
  };

  const handlePointerUp = () => {
    setDraggingMode('none');
  };

  // Main Render Effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = mapAssets.sampler.width;
    const h = mapAssets.sampler.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    // 1. Background & Terrain
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(mapAssets.backgroundCanvas, 0, 0);
    ctx.drawImage(mapAssets.terrainCanvas, 0, 0);

    // 2. Screen Distance (SD) Ruler Grid (1 SD = 800px)
    if (showSdGrid) {
      const stepPx = SCREEN_WIDTH_SD / 4; // 0.25 SD = 200px
      ctx.save();
      ctx.font = 'bold 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';

      for (let mult = -8; mult <= 8; mult++) {
        if (mult === 0) continue;
        const gx = mobilePos.x + mult * stepPx;
        if (gx < 0 || gx > w) continue;
        const isFullSd = mult % 4 === 0;
        const isHalfSd = mult % 2 === 0;

        ctx.strokeStyle = isFullSd
          ? 'rgba(56, 189, 248, 0.55)'
          : isHalfSd
            ? 'rgba(56, 189, 248, 0.30)'
            : 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = isFullSd ? 2 : 1;
        ctx.setLineDash(isFullSd ? [] : [6, 6]);

        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();

        const sdVal = Math.abs(mult) * 0.25;
        ctx.fillStyle = isFullSd ? '#38bdf8' : 'rgba(226, 232, 240, 0.7)';
        ctx.fillText(`${sdVal.toFixed(2).replace(/\.00$/, '')} SD`, gx, h - 14);
      }
      ctx.restore();
    }

    // 3. Draw Secondary Trajectories (spread / fork / spin / split)
    for (const sec of trajectory.secondaryPaths) {
      if (sec.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = sec.color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2;
      if (sec.dashed) ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(sec.points[0].x, sec.points[0].y);
      for (let i = 1; i < sec.points.length; i++) {
        ctx.lineTo(sec.points[i].x, sec.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. Draw Main Trajectory Parabola
    if (trajectory.points.length >= 2) {
      ctx.save();
      const shotColor =
        shotType === 'SS' ? '#fbbf24' : shotType === 'T2' ? '#38bdf8' : '#4ade80';

      // Soft outer glow
      ctx.strokeStyle = shotColor;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(trajectory.points[0].x, trajectory.points[0].y);
      for (let i = 1; i < trajectory.points.length; i++) {
        ctx.lineTo(trajectory.points[i].x, trajectory.points[i].y);
      }
      ctx.stroke();

      // Core trajectory line (distinguish underground Nak T2 segment!)
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 3;
      for (let i = 1; i < trajectory.points.length; i++) {
        const prev = trajectory.points[i - 1];
        const curr = trajectory.points[i];
        ctx.beginPath();
        ctx.strokeStyle = curr.underground ? '#f87171' : shotColor;
        ctx.setLineDash(curr.underground ? [8, 5] : []);
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Time ticks every 0.5s
      if (showTimeMarks) {
        let nextTick = 0.5;
        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        for (const p of trajectory.points) {
          if (p.t >= nextTick) {
            ctx.fillStyle = '#070b14';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = shotColor;
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = '#f8fafc';
            ctx.fillText(`${nextTick.toFixed(1)}s`, p.x, p.y - 10);
            nextTick += 0.5;
          }
        }
      }

      // Split point marker (Armor SS, Turtle SS, Boomer SS, Dragon SS)
      if (trajectory.splitPoint) {
        const sp = trajectory.splitPoint;
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = 'bold 13px "Chakra Petch", sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.fillText(`ABERTURA SS (${sp.t.toFixed(1)}s)`, sp.x, sp.y - 15);
      }

      ctx.restore();
    }

    // 5. Satellite / Sky Strike beam (A.Sate, Aduka T2/SS, Knight)
    if (trajectory.satellitePoint && trajectory.impact) {
      const sat = trajectory.satellitePoint;
      const imp = trajectory.impact;
      ctx.save();
      ctx.strokeStyle =
        mobile.id === 'knight'
          ? 'rgba(251, 191, 36, 0.8)'
          : mobile.id === 'aduka'
            ? 'rgba(45, 212, 191, 0.8)'
            : 'rgba(244, 114, 182, 0.8)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.moveTo(sat.x, sat.y);
      ctx.lineTo(imp.x, imp.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Satellite / Thor icon
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sat.x, sat.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 11px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        mobile.id === 'knight' ? 'SWRD' : mobile.id === 'aduka' ? 'THOR' : 'SAT',
        sat.x,
        sat.y + 4
      );
      ctx.restore();
    }

    // 6. Impact Marker & Explosion Blast Radius
    if (trajectory.impact) {
      const imp = trajectory.impact;
      const blastR = mobile.shots[shotType].explosionRadius;
      ctx.save();

      // Explosion radius circle
      ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, blastR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crosshair
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(imp.x - 10, imp.y);
      ctx.lineTo(imp.x + 10, imp.y);
      ctx.moveTo(imp.x, imp.y - 10);
      ctx.lineTo(imp.x, imp.y + 10);
      ctx.stroke();

      // Label
      ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
      ctx.fillRect(imp.x - 52, imp.y + blastR + 6, 104, 22);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1;
      ctx.strokeRect(imp.x - 52, imp.y + blastR + 6, 104, 22);
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `IMPACTO (${Math.round(imp.x)},${Math.round(imp.y)})`,
        imp.x,
        imp.y + blastR + 21
      );
      ctx.restore();
    }

    // 7. Target Marker (optional right-click target)
    if (targetPos) {
      ctx.save();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(targetPos.x, targetPos.y, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(targetPos.x, targetPos.y, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(targetPos.x - 24, targetPos.y);
      ctx.lineTo(targetPos.x + 24, targetPos.y);
      ctx.moveTo(targetPos.x, targetPos.y - 24);
      ctx.lineTo(targetPos.x, targetPos.y + 24);
      ctx.stroke();

      const dxPx = Math.abs(targetPos.x - mobilePos.x);
      const sdDist = dxPx / SCREEN_WIDTH_SD;
      ctx.fillStyle = 'rgba(136, 19, 55, 0.9)';
      ctx.fillRect(targetPos.x - 58, targetPos.y - 44, 116, 20);
      ctx.fillStyle = '#ffe4e6';
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`ALVO: ${sdDist.toFixed(2)} SD`, targetPos.x, targetPos.y - 30);
      ctx.restore();
    }

    // 8. Draw Mobile (Tank) + True Angle Arc + Cannon
    ctx.save();
    const dir = facing === 'right' ? 1 : -1;

    // True Angle green sector around mobile
    const minRad = (mobile.trueAngleMin * Math.PI) / 180;
    const maxRad = (mobile.trueAngleMax * Math.PI) / 180;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.18)';
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mobilePos.x, mobilePos.y);
    if (facing === 'right') {
      ctx.arc(mobilePos.x, mobilePos.y, 54, -maxRad, -minRad, false);
    } else {
      ctx.arc(mobilePos.x, mobilePos.y, 54, Math.PI + minRad, Math.PI + maxRad, false);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cannon aiming line
    const aimRad = (angleDeg * Math.PI) / 180;
    const cx = mobilePos.x + Math.cos(aimRad) * 44 * dir;
    const cy = mobilePos.y - Math.sin(aimRad) * 44;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mobilePos.x, mobilePos.y);
    ctx.lineTo(cx, cy);
    ctx.stroke();

    // Mobile sprite (real GunBound classic sprite, with fallback box)
    if (mobileSprite && mobileSprite.complete && mobileSprite.naturalWidth > 0) {
      ctx.save();
      ctx.translate(mobilePos.x, mobilePos.y + 4);
      // Classic GunBound tank sprites face left by default; flip horizontally when facing right
      if (facing === 'right') {
        ctx.scale(-1, 1);
      }
      const scale = 0.85;
      const dw = mobileSprite.naturalWidth * scale;
      const dh = mobileSprite.naturalHeight * scale;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
      ctx.shadowBlur = 8;
      ctx.drawImage(mobileSprite, -dw / 2, -dh * 0.72, dw, dh);
      ctx.restore();
    } else {
      ctx.fillStyle = mobile.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(mobilePos.x - 18, mobilePos.y - 12, 36, 22, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(mobilePos.x - 20, mobilePos.y + 6, 40, 8, 4);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mobile.shortName, mobilePos.x, mobilePos.y + 3);
    }
    ctx.restore();

    // 9. Animated Projectile (when user clicks ATIRAR / Space)
    if (animTime !== null && trajectory.points.length > 1) {
      let currentPt = trajectory.points[trajectory.points.length - 1];
      for (const p of trajectory.points) {
        if (p.t >= animTime) {
          currentPt = p;
          break;
        }
      }
      ctx.save();
      if (animTime <= trajectory.flightTime) {
        // Flying projectile
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = shotType === 'SS' ? '#f59e0b' : '#38bdf8';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(currentPt.x, currentPt.y, shotType === 'SS' ? 9 : 6.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (trajectory.impact) {
        // Explosion flash at impact
        const flashProgress = (animTime - trajectory.flightTime) / 0.35;
        const r = mobile.shots[shotType].explosionRadius * (0.4 + flashProgress * 0.9);
        ctx.fillStyle = `rgba(251, 191, 36, ${Math.max(0, 1 - flashProgress)})`;
        ctx.beginPath();
        ctx.arc(trajectory.impact.x, trajectory.impact.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }, [
    mapAssets,
    mobile,
    shotType,
    mobilePos,
    targetPos,
    facing,
    angleDeg,
    trajectory,
    showSdGrid,
    showTimeMarks,
    animTime,
    mobileSprite,
  ]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 8,
      }}
    >
      <canvas
        ref={canvasRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          width: 'auto',
          height: 'auto',
          aspectRatio: `${mapAssets.sampler.width} / ${mapAssets.sampler.height}`,
          borderRadius: 8,
          border: '1px solid #1e2d4a',
          boxShadow: '0 10px 36px rgba(0,0,0,0.65)',
          cursor: interactionMode === 'set_target' ? 'crosshair' : 'grab',
          touchAction: 'none',
        }}
      />
    </div>
  );
};
