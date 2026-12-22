import {
  FacingDirection,
  MobileSpec,
  SecondaryPath,
  ShotType,
  TerrainSampler,
  TrajectoryPoint,
  TrajectoryResult,
  Vec2,
  WindState,
} from '../types/gunbound';

/**
 * Constantes globais de calibração do motor balístico (escala 1 SD = 800 px).
 * - GRAVITY_SCALE: converte a constante de gravidade do mobile em px/s²
 * - WIND_SCALE: converte (windStrength * windEffect) em aceleração px/s²
 */
export const SCREEN_WIDTH_SD = 800;
export const GRAVITY_SCALE = 10.0;
export const WIND_SCALE = 8.2;
const TIME_STEP = 0.015; // 15ms por passo para curva ultra-suave e colisão precisa
const MAX_FLIGHT_TIME = 14.0;

export interface SimulationInput {
  origin: Vec2;
  mobile: MobileSpec;
  shotType: ShotType;
  angleDeg: number; // -90 to 90 relative to facing direction
  power: number; // 0.00 to 4.00 bars
  facing: FacingDirection;
  wind: WindState;
  terrain: TerrainSampler;
  ignoreTerrain?: boolean;
  targetHint?: Vec2 | null;
}

function getWindAcceleration(wind: WindState, windEffect: number): Vec2 {
  const rad = (wind.angleDeg * Math.PI) / 180;
  // Wind angle: 0 = right (+x), 90 = up (-y on canvas), 180 = left (-x), 270 = down (+y on canvas)
  const ax = Math.cos(rad) * wind.strength * windEffect * WIND_SCALE;
  const ay = -Math.sin(rad) * wind.strength * windEffect * WIND_SCALE;
  return { x: ax, y: ay };
}

function simulateSingleBallistic(
  origin: Vec2,
  angleDeg: number,
  facing: FacingDirection,
  speed: number,
  gravityAcc: number,
  windAcc: Vec2,
  terrain: TerrainSampler,
  options?: {
    undergroundOnHit?: boolean;
    bounceCount?: number;
    ignoreTerrain?: boolean;
    targetHint?: Vec2 | null;
    hitRadius?: number;
  }
): {
  points: TrajectoryPoint[];
  impact: Vec2 | null;
  impactType: 'terrain' | 'out_of_bounds' | 'sky_timeout';
  flightTime: number;
} {
  const rad = (angleDeg * Math.PI) / 180;
  const dir = facing === 'right' ? 1 : -1;

  let x = origin.x;
  let y = origin.y;
  let vx = Math.cos(rad) * speed * dir;
  let vy = -Math.sin(rad) * speed;

  const points: TrajectoryPoint[] = [{ x, y, vx, vy, t: 0, underground: false }];

  let t = 0;
  let underground = false;
  let enteredUnderground = false;
  let remainingBounces = options?.bounceCount ?? 0;

  while (t < MAX_FLIGHT_TIME) {
    t += TIME_STEP;

    const currentGravity = underground ? -gravityAcc * 0.92 : gravityAcc;
    const currentWindX = underground ? 0 : windAcc.x;
    const currentWindY = underground ? 0 : windAcc.y;

    vx += currentWindX * TIME_STEP;
    vy += (currentGravity + currentWindY) * TIME_STEP;

    // Sub-stepping for pixel-accurate collision
    const subSteps = 3;
    const subDt = TIME_STEP / subSteps;
    let collided = false;

    for (let s = 0; s < subSteps; s++) {
      x += vx * subDt;
      y += vy * subDt;

      // Out of bounds horizontally or fell below map bottom
      if (x < -400 || x > terrain.width + 400 || y > terrain.height + 120) {
        points.push({ x, y, vx, vy, t, underground });
        return {
          points,
          impact: null,
          impactType: 'out_of_bounds',
          flightTime: t,
        };
      }

      // When terrain collision is disabled, check direct pass through targetHint
      if (options?.ignoreTerrain) {
        if (options.targetHint && t > 0.08) {
          const d = Math.hypot(x - options.targetHint.x, y - options.targetHint.y);
          if (d <= (options.hitRadius ?? 12)) {
            points.push({ x, y, vx, vy, t, underground: false });
            return {
              points,
              impact: { x, y },
              impactType: 'terrain',
              flightTime: t,
            };
          }
        }
        continue;
      }

      // Skip immediate collision right at the muzzle (first 0.06s)
      if (t > 0.06 && y >= 0 && y < terrain.height && x >= 0 && x < terrain.width) {
        const solid = terrain.isSolid(x, y);

        if (options?.undergroundOnHit) {
          if (!enteredUnderground && solid) {
            // Nak T2 enters the ground!
            enteredUnderground = true;
            underground = true;
            vx *= 0.62;
            vy *= 0.45;
          } else if (underground && !solid) {
            // Exited ground into open air -> explodes at exit!
            points.push({ x, y, vx, vy, t, underground: false });
            return {
              points,
              impact: { x, y },
              impactType: 'terrain',
              flightTime: t,
            };
          }
        } else if (solid) {
          if (remainingBounces > 0) {
            remainingBounces--;
            // Estimate surface normal simply by probing neighbors
            const leftSolid = terrain.isSolid(x - 4, y);
            const rightSolid = terrain.isSolid(x + 4, y);
            if (leftSolid && !rightSolid) {
              vx = Math.abs(vx) * 0.55 + 35;
              vy = -Math.abs(vy) * 0.42;
            } else if (!leftSolid && rightSolid) {
              vx = -Math.abs(vx) * 0.55 - 35;
              vy = -Math.abs(vy) * 0.42;
            } else {
              vx *= 0.62;
              vy = -Math.abs(vy) * 0.45;
            }
            y -= 3;
          } else {
            collided = true;
            break;
          }
        }
      }
    }

    points.push({ x, y, vx, vy, t, underground });

    if (collided) {
      return {
        points,
        impact: { x, y },
        impactType: 'terrain',
        flightTime: t,
      };
    }
  }

  return {
    points,
    impact: null,
    impactType: 'sky_timeout',
    flightTime: t,
  };
}

export function simulateTrajectory(input: SimulationInput): TrajectoryResult {
  const {
    origin,
    mobile,
    shotType,
    angleDeg,
    power,
    facing,
    wind,
    terrain,
    ignoreTerrain = false,
    targetHint = null,
  } = input;
  const shot = mobile.shots[shotType];

  const speed = Math.max(0.05, power) * shot.powerScale;
  const gravityAcc = shot.gravity * GRAVITY_SCALE;
  const windAcc = getWindAcceleration(wind, shot.windEffect);

  const main = simulateSingleBallistic(origin, angleDeg, facing, speed, gravityAcc, windAcc, terrain, {
    undergroundOnHit: !ignoreTerrain && shot.specialBehavior === 'nak_underground',
    bounceCount: !ignoreTerrain && shot.specialBehavior === 'grub_bounce' ? 2 : 0,
    ignoreTerrain,
    targetHint,
    hitRadius: 10,
  });

  // Compute flight metrics
  let minY = origin.y;
  for (const p of main.points) {
    if (p.y < minY) minY = p.y;
  }
  const maxHeight = Math.max(0, origin.y - minY);

  const endPoint = main.impact ?? main.points[main.points.length - 1];
  const horizontalDistance = endPoint ? endPoint.x - origin.x : 0;
  const screenDistance = Math.abs(horizontalDistance) / SCREEN_WIDTH_SD;

  // Detect backshot (projectile ended behind launch facing direction)
  const dir = facing === 'right' ? 1 : -1;
  const backshotDetected =
    main.points.length > 5 &&
    Math.sign(horizontalDistance) !== 0 &&
    Math.sign(horizontalDistance) !== dir;

  // Find split point for SS shots (Armor SS, Turtle SS, Boomer SS, Dragon SS)
  let splitPoint: TrajectoryPoint | null = null;
  if (shot.splitTimeSec && main.flightTime >= shot.splitTimeSec) {
    splitPoint =
      main.points.find((p) => p.t >= shot.splitTimeSec!) ?? null;
  }

  // Secondary paths for spread / fork / spin / split behaviors
  const secondaryPaths: SecondaryPath[] = [];

  if (
    (shot.specialBehavior === 'spread_3' || shot.specialBehavior === 'bigfoot_barrage') &&
    shot.spreadAngleDeg
  ) {
    const offsets = [-shot.spreadAngleDeg, shot.spreadAngleDeg];
    offsets.forEach((delta, idx) => {
      const sub = simulateSingleBallistic(
        origin,
        angleDeg + delta,
        facing,
        speed * (idx === 0 ? 0.97 : 1.03),
        gravityAcc,
        windAcc,
        terrain
      );
      secondaryPaths.push({
        label: idx === 0 ? 'Limite Inferior' : 'Limite Superior',
        color: mobile.accentColor,
        dashed: true,
        points: sub.points,
        impact: sub.impact,
      });
    });
  } else if (shot.specialBehavior === 'turtle_fork') {
    // Two oscillating strands around the main path (converging every ~1.0s)
    const strandA: TrajectoryPoint[] = [];
    const strandB: TrajectoryPoint[] = [];
    for (const p of main.points) {
      const speedMag = Math.hypot(p.vx, p.vy) || 1;
      const nx = -p.vy / speedMag;
      const ny = p.vx / speedMag;
      const amp = Math.sin(p.t * Math.PI * 1.05) * 22;
      strandA.push({ ...p, x: p.x + nx * amp, y: p.y + ny * amp });
      strandB.push({ ...p, x: p.x - nx * amp, y: p.y - ny * amp });
    }
    secondaryPaths.push(
      { label: 'Jato A', color: '#6ee7b7', dashed: true, points: strandA, impact: null },
      { label: 'Jato B', color: '#34d399', dashed: true, points: strandB, impact: null }
    );
  } else if (shot.specialBehavior === 'trico_spin') {
    // 2 orbiting cabbages around the center projectile (~1.25 rev/sec)
    const orbitA: TrajectoryPoint[] = [];
    const orbitB: TrajectoryPoint[] = [];
    for (const p of main.points) {
      const angle = p.t * Math.PI * 2.4;
      const r = Math.min(26, p.t * 40);
      orbitA.push({ ...p, x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r });
      orbitB.push({
        ...p,
        x: p.x + Math.cos(angle + Math.PI) * r,
        y: p.y + Math.sin(angle + Math.PI) * r,
      });
    }
    secondaryPaths.push(
      { label: 'Repolho 2', color: '#86efac', dashed: true, points: orbitA, impact: null },
      { label: 'Repolho 3', color: '#4ade80', dashed: true, points: orbitB, impact: null }
    );
  } else if (shot.specialBehavior === 'ss_split' && splitPoint && mobile.id === 'turtle') {
    // Turtle SS splits into 6 diverging water jets at splitTimeSec
    const splitDeltas = [-10, -5, 5, 10];
    const baseAngle = Math.atan2(-splitPoint.vy, splitPoint.vx * dir) * (180 / Math.PI);
    const baseSpeed = Math.hypot(splitPoint.vx, splitPoint.vy);
    for (const delta of splitDeltas) {
      const sub = simulateSingleBallistic(
        { x: splitPoint.x, y: splitPoint.y },
        baseAngle + delta,
        facing,
        baseSpeed * 1.05,
        gravityAcc,
        windAcc,
        terrain
      );
      secondaryPaths.push({
        label: 'SS Sub-jato',
        color: '#34d399',
        dashed: true,
        points: sub.points,
        impact: sub.impact,
      });
    }
  }

  // Satellite / Sky strike point for A.Sate, Knight, Aduka T2/SS
  let satellitePoint: Vec2 | null = null;
  if (
    main.impact &&
    (shot.specialBehavior === 'asate_laser' ||
      shot.specialBehavior === 'knight_sword' ||
      shot.specialBehavior === 'aduka_thor')
  ) {
    satellitePoint = {
      x: main.impact.x + (shot.specialBehavior === 'asate_laser' ? -40 * dir : 0),
      y: 28,
    };
  }

  return {
    points: main.points,
    impact: main.impact,
    impactType: main.impactType,
    flightTime: main.flightTime,
    maxHeight,
    horizontalDistance,
    screenDistance,
    splitPoint,
    secondaryPaths,
    backshotDetected,
    satellitePoint,
  };
}
