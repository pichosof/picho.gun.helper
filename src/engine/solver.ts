import {
  FacingDirection,
  MobileSpec,
  ShotType,
  TerrainSampler,
  TrajectoryResult,
  Vec2,
  WindState,
} from '../types/gunbound';
import { simulateTrajectory } from './physics';

export interface ShotSolution {
  id: string;
  label: string;
  facing: FacingDirection;
  angleDeg: number;
  power: number;
  errorPx: number;
  flightTime: number;
  inTrueAngle: boolean;
  ssOpens: boolean;
  sensitivityPx: number; // How many px impact shifts if power varies by +-0.05 bars
  score: number;
  reason: string;
  trajectory: TrajectoryResult;
}

export interface SolverInput {
  origin: Vec2;
  target: Vec2;
  mobile: MobileSpec;
  shotType: ShotType;
  wind: WindState;
  terrain: TerrainSampler;
  ignoreTerrain?: boolean;
}

export interface SolverResult {
  best: ShotSolution | null;
  alternatives: ShotSolution[];
  blockedReason?: string;
}

/**
 * Avalia se um disparo com (facing, angleDeg, power) acerta perto do alvo.
 */
function evaluateShot(
  origin: Vec2,
  target: Vec2,
  mobile: MobileSpec,
  shotType: ShotType,
  facing: FacingDirection,
  angleDeg: number,
  power: number,
  wind: WindState,
  terrain: TerrainSampler,
  ignoreTerrain: boolean
): { traj: TrajectoryResult; dist: number; hitTime: number } {
  const traj = simulateTrajectory({
    origin,
    mobile,
    shotType,
    angleDeg,
    power,
    facing,
    wind,
    terrain,
    ignoreTerrain,
    targetHint: ignoreTerrain ? target : null,
  });

  if (ignoreTerrain) {
    // Find closest point along the free parabola to the target (after leaving muzzle)
    let minDist = Infinity;
    let bestTime = traj.flightTime;
    for (const p of traj.points) {
      if (p.t < 0.08) continue;
      const d = Math.hypot(p.x - target.x, p.y - target.y);
      if (d < minDist) {
        minDist = d;
        bestTime = p.t;
      }
    }
    return { traj, dist: minDist, hitTime: bestTime };
  }

  if (!traj.impact) {
    const last = traj.points[traj.points.length - 1] ?? origin;
    const dist = Math.hypot(last.x - target.x, last.y - target.y);
    return { traj, dist: dist + 500, hitTime: traj.flightTime };
  }

  const dist = Math.hypot(traj.impact.x - target.x, traj.impact.y - target.y);
  return { traj, dist, hitTime: traj.flightTime };
}

/**
 * Para um dado (facing, angleDeg), busca a melhor força (0.20..4.00) que acerta o alvo,
 * usando varredura grossa + refinamento fino para lidar corretamente com obstáculos de terreno.
 */
function findBestPowerForAngle(
  origin: Vec2,
  target: Vec2,
  mobile: MobileSpec,
  shotType: ShotType,
  facing: FacingDirection,
  angleDeg: number,
  wind: WindState,
  terrain: TerrainSampler,
  ignoreTerrain: boolean
): { power: number; dist: number; hitTime: number; traj: TrajectoryResult } | null {
  // Coarse scan every 0.16 bars so we don't get fooled by hills/walls blocking intermediate powers
  let bestP = -1;
  let bestDist = Infinity;
  let bestHitTime = 0;
  let bestTraj: TrajectoryResult | null = null;

  for (let p = 0.2; p <= 4.001; p += 0.16) {
    const res = evaluateShot(origin, target, mobile, shotType, facing, angleDeg, p, wind, terrain, ignoreTerrain);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestP = p;
      bestHitTime = res.hitTime;
      bestTraj = res.traj;
    }
  }

  if (bestP < 0 || bestDist > 160 || !bestTraj) return null;

  // Medium refinement around bestP (+-0.16, step 0.03)
  let low = Math.max(0.15, bestP - 0.16);
  let high = Math.min(4.0, bestP + 0.16);
  for (let p = low; p <= high + 0.001; p += 0.03) {
    const res = evaluateShot(origin, target, mobile, shotType, facing, angleDeg, p, wind, terrain, ignoreTerrain);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestP = p;
      bestHitTime = res.hitTime;
      bestTraj = res.traj;
    }
  }

  // Fine refinement around bestP (+-0.03, step 0.01)
  low = Math.max(0.15, bestP - 0.03);
  high = Math.min(4.0, bestP + 0.03);
  for (let p = low; p <= high + 0.0001; p += 0.01) {
    const roundedP = Math.round(p * 100) / 100;
    const res = evaluateShot(
      origin,
      target,
      mobile,
      shotType,
      facing,
      angleDeg,
      roundedP,
      wind,
      terrain,
      ignoreTerrain
    );
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestP = roundedP;
      bestHitTime = res.hitTime;
      bestTraj = res.traj;
    }
  }

  return { power: Math.round(bestP * 100) / 100, dist: bestDist, hitTime: bestHitTime, traj: bestTraj };
}

/**
 * Calcula o modo mais fácil, seguro e eficiente para acertar o alvo.
 */
export function solveShotToTarget(input: SolverInput): SolverResult {
  const { origin, target, mobile, shotType, wind, terrain, ignoreTerrain = false } = input;
  const shot = mobile.shots[shotType];

  const primaryFacing: FacingDirection = target.x >= origin.x ? 'right' : 'left';
  const secondaryFacing: FacingDirection = primaryFacing === 'right' ? 'left' : 'right';

  // Build candidate angles: prioritize classic round angles + sweep across full usable range
  const angleSet = new Set<number>();
  const classicAngles = [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 82, 85];
  for (const a of classicAngles) angleSet.add(a);
  for (let a = -15; a <= 87; a += 3) angleSet.add(a);

  // Ensure true angle bounds and midpoint are included
  angleSet.add(mobile.trueAngleMin);
  angleSet.add(mobile.trueAngleMax);
  angleSet.add(Math.round((mobile.trueAngleMin + mobile.trueAngleMax) / 2));

  const candidateAngles = Array.from(angleSet).sort((a, b) => a - b);
  const hitThreshold = Math.max(16, shot.explosionRadius * 0.85);

  const validSolutions: ShotSolution[] = [];

  const testFacing = (facing: FacingDirection, isBackshotFacing: boolean) => {
    for (const angleDeg of candidateAngles) {
      // For opposite facing (backshot), only high angles make sense
      if (isBackshotFacing && angleDeg < 55) continue;

      const found = findBestPowerForAngle(
        origin,
        target,
        mobile,
        shotType,
        facing,
        angleDeg,
        wind,
        terrain,
        ignoreTerrain
      );

      if (!found || (!ignoreTerrain && !found.traj.impact) || found.dist > hitThreshold) continue;

      // Measure sensitivity: how much does impact shift if player misses power by +-0.05 bars?
      const pMinus = Math.max(0.15, found.power - 0.05);
      const pPlus = Math.min(4.0, found.power + 0.05);
      const rMinus = evaluateShot(origin, target, mobile, shotType, facing, angleDeg, pMinus, wind, terrain, ignoreTerrain);
      const rPlus = evaluateShot(origin, target, mobile, shotType, facing, angleDeg, pPlus, wind, terrain, ignoreTerrain);
      const sensitivityPx = Math.round((rMinus.dist + rPlus.dist) / 2);

      const inTrueAngle =
        angleDeg >= mobile.trueAngleMin && angleDeg <= mobile.trueAngleMax;
      const needsSplit = Boolean(shot.splitTimeSec);
      const ssOpens = needsSplit
        ? found.hitTime >= (shot.splitTimeSec ?? 0) + 0.12
        : true;

      // Compute composite score (higher = easier, safer, more efficient)
      let score = 100;

      // 1. Accuracy (0px error is best)
      score -= found.dist * 1.6;

      // 2. True Angle (HUGE bonus — no need to walk/tilt the mobile)
      if (inTrueAngle) {
        score += 32;
      } else {
        const outsideBy =
          angleDeg < mobile.trueAngleMin
            ? mobile.trueAngleMin - angleDeg
            : angleDeg - mobile.trueAngleMax;
        score -= Math.min(35, outsideBy * 0.9);
      }

      // 3. Comfort of Power Bar (1.40 - 3.35 bars is easiest to hit accurately)
      if (found.power >= 1.4 && found.power <= 3.35) {
        score += 18;
      } else if (found.power > 3.75 || found.power < 0.7) {
        score -= 16;
      }

      // 4. Safety / Low sensitivity to bar error (smaller shift on +-0.05 bar = safer!)
      score -= Math.min(35, sensitivityPx * 0.35);

      // 5. Classic round angles are easier to memorize & execute
      if (angleDeg % 5 === 0) score += 6;
      if (angleDeg === 70 || angleDeg === 60 || angleDeg === 50 || angleDeg === 45) score += 4;

      // 6. SS Efficiency: if SS needs flight time to open (Armor SS, Turtle SS, etc.), strongly reward opening
      if (needsSplit) {
        if (ssOpens) {
          score += 40;
        } else {
          score -= 45;
        }
      }

      // 7. Slightly prefer moderate angles over extreme 87° sky shots unless needed
      if (angleDeg > 82 && !needsSplit) {
        score -= (angleDeg - 82) * 3;
      }

      // 8. Backshot penalty unless it's Boomer (or primary direction was blocked)
      if (isBackshotFacing) {
        score += mobile.id === 'boomer' ? -5 : -30;
      }

      const reasons: string[] = [];
      if (inTrueAngle) reasons.push('True Angle');
      if (needsSplit && ssOpens) reasons.push('SS abre no ar');
      if (found.power >= 1.4 && found.power <= 3.35) reasons.push('Força confortável');
      if (sensitivityPx <= 28) reasons.push('Alta margem de segurança');
      if (isBackshotFacing) reasons.push('Backshot');
      if (reasons.length === 0) reasons.push('Trajetória limpa');

      validSolutions.push({
        id: `${facing}_${angleDeg}_${found.power}`,
        label: '',
        facing,
        angleDeg,
        power: found.power,
        errorPx: Math.round(found.dist),
        flightTime: found.hitTime,
        inTrueAngle,
        ssOpens,
        sensitivityPx,
        score,
        reason: reasons.join(' · '),
        trajectory: found.traj,
      });
    }
  };

  testFacing(primaryFacing, false);
  // Also check backshot if wind is significant or no primary solutions found
  if (validSolutions.length === 0 || (mobile.id === 'boomer' && wind.strength >= 5)) {
    testFacing(secondaryFacing, true);
  }

  if (validSolutions.length === 0) {
    return {
      best: null,
      alternatives: [],
      blockedReason:
        'Nenhum tiro direto alcançou o alvo (pode estar bloqueado pelo terreno ou fora do alcance com esse vento).',
    };
  }

  validSolutions.sort((a, b) => b.score - a.score);

  const best: ShotSolution = {
    ...validSolutions[0],
    label: '★ Mais Seguro & Fácil',
  };

  // Pick up to 2 distinct tactical alternatives (e.g., High Angle / Sky and Low / Direct)
  const alternatives: ShotSolution[] = [best];

  // Alternative: High angle (at least 12° higher than best)
  const highAlt = validSolutions.find(
    (s) => s.angleDeg >= best.angleDeg + 12 && s.id !== best.id
  );
  if (highAlt) {
    alternatives.push({
      ...highAlt,
      label: highAlt.ssOpens && shot.splitTimeSec ? '🎯 Tiro Alto (SS)' : '🎯 Tiro Alto (Sky)',
    });
  }

  // Alternative: Low / Fast direct shot (at least 12° lower than best)
  const lowAlt = validSolutions.find(
    (s) =>
      s.angleDeg <= best.angleDeg - 12 &&
      s.id !== best.id &&
      s.id !== highAlt?.id
  );
  if (lowAlt) {
    alternatives.push({
      ...lowAlt,
      label: '⚡ Tiro Direto / Rápido',
    });
  }

  return {
    best,
    alternatives,
  };
}
