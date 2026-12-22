import { MapDefinition, MapSide, TerrainSampler } from '../types/gunbound';

export interface BuiltMapAssets {
  backgroundCanvas: HTMLCanvasElement;
  terrainCanvas: HTMLCanvasElement;
  sampler: TerrainSampler;
  isOriginalAsset?: boolean;
}

const imageLoadCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(src: string): Promise<HTMLImageElement> {
  const existing = imageLoadCache.get(src);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
  imageLoadCache.set(src, promise);
  return promise;
}

const classicMapCache = new Map<string, BuiltMapAssets>();

/**
 * Carrega o mapa original:
 * - Lado A: foreground.png + background.png extraídos do XFS original
 * - Lado B: mask_b.png (formato real e distinto do Lado B original!) texturizado com o tema do mapa + background.png
 */
export async function loadOriginalMapAssets(
  map: MapDefinition,
  side: MapSide
): Promise<BuiltMapAssets> {
  const cacheKey = `${map.id}_${side}`;
  const cached = classicMapCache.get(cacheKey);
  if (cached) return cached;

  const bgSrc = `/assets/maps/${map.xfsPrefix}/background.png`;

  // Authentic Side B with its own distinct terrain geometry (mask_b.png) + original colored texture (fg_b.jpg)
  if (side === 'B' && map.sideB) {
    const maskBSrc = `/assets/maps/${map.xfsPrefix}/mask_b.png`;
    const fgBSrc = `/assets/maps/${map.xfsPrefix}/fg_b.jpg`;
    const [maskImg, fgBImg, bgImg] = await Promise.all([
      loadImage(maskBSrc),
      loadImage(fgBSrc),
      loadImage(bgSrc),
    ]);

    const width = map.sideB.width;
    const height = map.sideB.height;
    const bottomPad = map.sideB.bottomPadding ?? 30;
    const dstX = map.sideB.offsetX;
    const dstY = Math.max(40, height - maskImg.height - bottomPad);

    // Background canvas (original sky/world background)
    const backgroundCanvas = document.createElement('canvas');
    backgroundCanvas.width = width;
    backgroundCanvas.height = height;
    const bctx = backgroundCanvas.getContext('2d')!;
    const bgScale = Math.max(width / bgImg.width, height / bgImg.height);
    const bgW = bgImg.width * bgScale;
    const bgH = bgImg.height * bgScale;
    bctx.drawImage(bgImg, (width - bgW) / 2, height - bgH, bgW, bgH);

    // Composite authentic colored fg_b.jpg clipped precisely by mask_b.png alpha channel
    const terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = width;
    terrainCanvas.height = height;
    const tctx = terrainCanvas.getContext('2d', { willReadFrequently: true })!;

    tctx.drawImage(maskImg, dstX, dstY, maskImg.width, maskImg.height);
    tctx.globalCompositeOperation = 'source-in';
    tctx.drawImage(fgBImg, dstX, dstY, maskImg.width, maskImg.height);
    tctx.globalCompositeOperation = 'source-over';

    const sampler = createTerrainSamplerFromCanvas(terrainCanvas);
    const built: BuiltMapAssets = {
      backgroundCanvas,
      terrainCanvas,
      sampler,
      isOriginalAsset: true,
    };
    classicMapCache.set(cacheKey, built);
    return built;
  }

  // Side A (or Cave which shares the same layout)
  const fgSrc = `/assets/maps/${map.xfsPrefix}/foreground.png`;
  const [fgImg, bgImg] = await Promise.all([loadImage(fgSrc), loadImage(bgSrc)]);

  const width = map.width;
  const height = map.height;

  const bottomPadding = map.cropBottom < map.worldHeight - 40 ? 60 : 0;
  const srcBottom = Math.min(fgImg.height, map.cropBottom + bottomPadding);
  const srcTop = Math.max(0, srcBottom - height);
  const srcHeight = srcBottom - srcTop;
  const dstY = height - srcHeight;

  const backgroundCanvas = document.createElement('canvas');
  backgroundCanvas.width = width;
  backgroundCanvas.height = height;
  const bctx = backgroundCanvas.getContext('2d')!;
  const bgScale = Math.max(width / bgImg.width, height / bgImg.height);
  const bgW = bgImg.width * bgScale;
  const bgH = bgImg.height * bgScale;
  bctx.drawImage(bgImg, (width - bgW) / 2, height - bgH, bgW, bgH);

  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = width;
  terrainCanvas.height = height;
  const tctx = terrainCanvas.getContext('2d', { willReadFrequently: true })!;
  tctx.drawImage(
    fgImg,
    0,
    srcTop,
    fgImg.width,
    srcHeight,
    0,
    dstY,
    width,
    srcHeight
  );

  const sampler = createTerrainSamplerFromCanvas(terrainCanvas);
  const built: BuiltMapAssets = {
    backgroundCanvas,
    terrainCanvas,
    sampler,
    isOriginalAsset: true,
  };
  classicMapCache.set(cacheKey, built);
  return built;
}

/**
 * Desenha uma ilha/terreno orgânico dado um array de pontos superiores e inferiores.
 */
function drawIsland(
  ctx: CanvasRenderingContext2D,
  topPoints: [number, number][],
  bottomPoints: [number, number][]
) {
  ctx.beginPath();
  ctx.moveTo(topPoints[0][0], topPoints[0][1]);
  for (let i = 1; i < topPoints.length; i++) {
    const prev = topPoints[i - 1];
    const curr = topPoints[i];
    const cx = (prev[0] + curr[0]) / 2;
    const cy = (prev[1] + curr[1]) / 2;
    ctx.quadraticCurveTo(prev[0], prev[1], cx, cy);
  }
  const lastTop = topPoints[topPoints.length - 1];
  ctx.lineTo(lastTop[0], lastTop[1]);

  for (let i = bottomPoints.length - 1; i >= 0; i--) {
    ctx.lineTo(bottomPoints[i][0], bottomPoints[i][1]);
  }
  ctx.closePath();
  ctx.fill();
}

function drawRoundedPlatform(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 16
) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
}

function drawMapMask(ctx: CanvasRenderingContext2D, mapId: string, side: MapSide, w: number, h: number) {
  ctx.fillStyle = '#ffffff';

  switch (mapId) {
    case 'miramo': {
      if (side === 'A') {
        // Colinas clássicas + ponte central
        drawIsland(
          ctx,
          [
            [70, 560],
            [180, 480],
            [340, 465],
            [520, 520],
            [680, 565],
            [760, 565],
          ],
          [
            [90, 740],
            [420, 760],
            [740, 720],
          ]
        );
        // Ponte central
        drawRoundedPlatform(ctx, 730, 550, 340, 38, 12);
        // Lado direito
        drawIsland(
          ctx,
          [
            [1040, 565],
            [1150, 515],
            [1320, 460],
            [1510, 480],
            [1680, 540],
            [1730, 575],
          ],
          [
            [1060, 725],
            [1380, 760],
            [1710, 735],
          ]
        );
      } else {
        // Lado B: Duas colinas mais altas com vale fundo e 2 pontes sobrepostas
        drawIsland(
          ctx,
          [
            [60, 500],
            [200, 410],
            [380, 430],
            [540, 500],
            [640, 580],
          ],
          [
            [80, 730],
            [340, 750],
            [610, 710],
          ]
        );
        drawRoundedPlatform(ctx, 600, 470, 600, 32, 10);
        drawRoundedPlatform(ctx, 720, 610, 360, 48, 14);
        drawIsland(
          ctx,
          [
            [1160, 580],
            [1280, 495],
            [1440, 420],
            [1610, 415],
            [1740, 500],
          ],
          [
            [1190, 710],
            [1460, 750],
            [1720, 730],
          ]
        );
      }
      break;
    }

    case 'metamine': {
      if (side === 'A') {
        // Plataforma superior larga + piso inferior (caverna central)
        drawRoundedPlatform(ctx, 110, 340, 540, 70, 20);
        drawRoundedPlatform(ctx, 1150, 340, 540, 70, 20);
        drawRoundedPlatform(ctx, 610, 380, 580, 46, 14);
        // Pilares de sustentação
        drawRoundedPlatform(ctx, 210, 400, 95, 210, 12);
        drawRoundedPlatform(ctx, 1495, 400, 95, 210, 12);
        // Chão da mina
        drawIsland(
          ctx,
          [
            [140, 600],
            [450, 580],
            [900, 620],
            [1350, 580],
            [1660, 600],
          ],
          [
            [160, 760],
            [900, 775],
            [1640, 760],
          ]
        );
      } else {
        // Lado B: Três níveis escalonados com túneis abertos
        drawRoundedPlatform(ctx, 130, 310, 430, 56, 16);
        drawRoundedPlatform(ctx, 1240, 310, 430, 56, 16);
        drawRoundedPlatform(ctx, 640, 430, 520, 52, 16);
        drawRoundedPlatform(ctx, 240, 560, 420, 65, 18);
        drawRoundedPlatform(ctx, 1140, 560, 420, 65, 18);
        drawRoundedPlatform(ctx, 760, 640, 280, 65, 18);
      }
      break;
    }

    case 'nirvana': {
      if (side === 'A') {
        // 3 grandes ilhas flutuantes
        drawIsland(
          ctx,
          [
            [100, 470],
            [240, 430],
            [410, 440],
            [530, 480],
          ],
          [
            [160, 610],
            [320, 670],
            [470, 600],
          ]
        );
        drawIsland(
          ctx,
          [
            [660, 410],
            [820, 375],
            [980, 375],
            [1140, 410],
          ],
          [
            [740, 560],
            [900, 635],
            [1060, 560],
          ]
        );
        drawIsland(
          ctx,
          [
            [1270, 480],
            [1390, 440],
            [1560, 430],
            [1700, 470],
          ],
          [
            [1330, 600],
            [1480, 670],
            [1640, 610],
          ]
        );
      } else {
        // Lado B: 5 ilhas menores em diferentes alturas
        const islands = [
          { x: 110, y: 470, w: 280, h: 110 },
          { x: 460, y: 360, w: 230, h: 90 },
          { x: 770, y: 500, w: 260, h: 105 },
          { x: 1110, y: 360, w: 230, h: 90 },
          { x: 1410, y: 470, w: 280, h: 110 },
        ];
        for (const isl of islands) {
          drawIsland(
            ctx,
            [
              [isl.x, isl.y + 15],
              [isl.x + isl.w * 0.3, isl.y],
              [isl.x + isl.w * 0.7, isl.y],
              [isl.x + isl.w, isl.y + 15],
            ],
            [
              [isl.x + isl.w * 0.2, isl.y + isl.h * 0.75],
              [isl.x + isl.w * 0.5, isl.y + isl.h],
              [isl.x + isl.w * 0.8, isl.y + isl.h * 0.75],
            ]
          );
        }
      }
      break;
    }

    case 'seaofhero': {
      if (side === 'A') {
        // Duas ilhas gêmeas + pequena ilhota central
        drawIsland(
          ctx,
          [
            [90, 560],
            [220, 475],
            [390, 465],
            [560, 505],
            [680, 575],
          ],
          [
            [110, 740],
            [380, 760],
            [660, 740],
          ]
        );
        drawIsland(
          ctx,
          [
            [790, 565],
            [900, 520],
            [1010, 565],
          ],
          [
            [820, 730],
            [900, 750],
            [980, 730],
          ]
        );
        drawIsland(
          ctx,
          [
            [1120, 575],
            [1240, 505],
            [1410, 465],
            [1580, 475],
            [1710, 560],
          ],
          [
            [1140, 740],
            [1420, 760],
            [1690, 740],
          ]
        );
      } else {
        // Lado B: Arquipélago estreito com 4 ilhotas
        const coords = [
          [110, 480, 340],
          [530, 530, 290],
          [980, 530, 290],
          [1350, 480, 340],
        ];
        for (const [x, y, cw] of coords) {
          drawIsland(
            ctx,
            [
              [x, y + 40],
              [x + cw * 0.25, y],
              [x + cw * 0.75, y],
              [x + cw, y + 40],
            ],
            [
              [x + 30, 740],
              [x + cw / 2, 760],
              [x + cw - 30, 740],
            ]
          );
        }
      }
      break;
    }

    case 'adiumroot': {
      if (side === 'A') {
        // Grande arco de raízes superiores + cavidade interna
        drawIsland(
          ctx,
          [
            [100, 420],
            [350, 360],
            [650, 390],
            [900, 430],
            [1150, 390],
            [1450, 360],
            [1700, 420],
          ],
          [
            [160, 510],
            [420, 470],
            [900, 520],
            [1380, 470],
            [1640, 510],
          ]
        );
        // Raízes inferiores conectando
        drawRoundedPlatform(ctx, 260, 460, 80, 170, 20);
        drawRoundedPlatform(ctx, 1460, 460, 80, 170, 20);
        drawIsland(
          ctx,
          [
            [240, 620],
            [600, 595],
            [900, 645],
            [1200, 595],
            [1560, 620],
          ],
          [
            [300, 740],
            [900, 760],
            [1500, 740],
          ]
        );
      } else {
        // Lado B: Teia de raízes em 2 níveis
        drawRoundedPlatform(ctx, 120, 360, 450, 55, 22);
        drawRoundedPlatform(ctx, 1230, 360, 450, 55, 22);
        drawRoundedPlatform(ctx, 640, 420, 520, 48, 20);
        drawRoundedPlatform(ctx, 340, 570, 420, 58, 22);
        drawRoundedPlatform(ctx, 1040, 570, 420, 58, 22);
      }
      break;
    }

    case 'dragon': {
      if (side === 'A') {
        // Espinha dorsal do dragão com picos íngremes
        drawIsland(
          ctx,
          [
            [90, 540],
            [220, 460],
            [350, 480],
            [520, 360],
            [680, 500],
            [900, 330],
            [1120, 500],
            [1280, 360],
            [1450, 480],
            [1580, 460],
            [1710, 540],
          ],
          [
            [160, 700],
            [520, 720],
            [900, 660],
            [1280, 720],
            [1640, 700],
          ]
        );
      } else {
        // Lado B: Asas finas e crista central elevada
        drawIsland(
          ctx,
          [
            [90, 420],
            [280, 375],
            [490, 445],
            [620, 495],
          ],
          [
            [140, 500],
            [350, 475],
            [570, 550],
          ]
        );
        drawIsland(
          ctx,
          [
            [700, 520],
            [900, 365],
            [1100, 520],
          ],
          [
            [750, 670],
            [900, 710],
            [1050, 670],
          ]
        );
        drawIsland(
          ctx,
          [
            [1180, 495],
            [1310, 445],
            [1520, 375],
            [1710, 420],
          ],
          [
            [1230, 550],
            [1450, 475],
            [1660, 500],
          ]
        );
      }
      break;
    }

    case 'cozytower': {
      if (side === 'A') {
        // 3 torres empilhadas
        const towers = [210, 770, 1330];
        for (const tx of towers) {
          drawRoundedPlatform(ctx, tx, 340, 260, 44, 10);
          drawRoundedPlatform(ctx, tx + 25, 485, 210, 44, 10);
          drawRoundedPlatform(ctx, tx - 15, 620, 290, 70, 12);
          // Coluna central da torre
          drawRoundedPlatform(ctx, tx + 100, 370, 60, 270, 8);
        }
      } else {
        // Lado B: Torres duplas altas com pontes finas no meio
        drawRoundedPlatform(ctx, 160, 290, 310, 44, 10);
        drawRoundedPlatform(ctx, 160, 470, 310, 48, 10);
        drawRoundedPlatform(ctx, 140, 640, 350, 68, 12);
        drawRoundedPlatform(ctx, 285, 320, 60, 340, 8);

        drawRoundedPlatform(ctx, 560, 410, 680, 34, 10);
        drawRoundedPlatform(ctx, 680, 590, 440, 40, 10);

        drawRoundedPlatform(ctx, 1330, 290, 310, 44, 10);
        drawRoundedPlatform(ctx, 1330, 470, 310, 48, 10);
        drawRoundedPlatform(ctx, 1310, 640, 350, 68, 12);
        drawRoundedPlatform(ctx, 1455, 320, 60, 340, 8);
      }
      break;
    }

    case 'dummyslope': {
      if (side === 'A') {
        // Vale em V suave e longo
        drawIsland(
          ctx,
          [
            [60, 320],
            [280, 405],
            [560, 505],
            [900, 590],
            [1240, 505],
            [1520, 405],
            [1740, 320],
          ],
          [
            [60, 770],
            [900, 770],
            [1740, 770],
          ]
        );
      } else {
        // Lado B: Grande montanha central simétrica
        drawIsland(
          ctx,
          [
            [60, 570],
            [320, 515],
            [620, 415],
            [900, 310],
            [1180, 415],
            [1480, 515],
            [1740, 570],
          ],
          [
            [60, 770],
            [900, 770],
            [1740, 770],
          ]
        );
      }
      break;
    }

    case 'stardust': {
      if (side === 'A') {
        // Pontes finíssimas suspensas
        drawRoundedPlatform(ctx, 130, 430, 390, 36, 14);
        drawRoundedPlatform(ctx, 640, 370, 520, 32, 14);
        drawRoundedPlatform(ctx, 1280, 430, 390, 36, 14);
        drawRoundedPlatform(ctx, 440, 570, 920, 28, 12);
      } else {
        // Lado B: Degraus estreitos em arco
        drawRoundedPlatform(ctx, 120, 490, 270, 32, 12);
        drawRoundedPlatform(ctx, 450, 410, 250, 30, 12);
        drawRoundedPlatform(ctx, 775, 340, 250, 30, 12);
        drawRoundedPlatform(ctx, 1100, 410, 250, 30, 12);
        drawRoundedPlatform(ctx, 1410, 490, 270, 32, 12);
      }
      break;
    }

    case 'metropolis': {
      if (side === 'A') {
        // Prédios em degraus urbanos
        const buildings: [number, number, number, number][] = [
          [90, 470, 190, 310],
          [280, 410, 220, 370],
          [500, 520, 180, 260],
          [680, 440, 210, 340],
          [910, 440, 210, 340],
          [1120, 520, 180, 260],
          [1300, 410, 220, 370],
          [1520, 470, 190, 310],
        ];
        for (const [bx, by, bw, bh] of buildings) {
          drawRoundedPlatform(ctx, bx, by, bw, bh, 6);
        }
      } else {
        // Lado B: Arranha-céus altos com becos abertos (bunge)
        const towers: [number, number, number, number][] = [
          [110, 370, 230, 410],
          [420, 460, 210, 320],
          [750, 330, 300, 450],
          [1170, 460, 210, 320],
          [1460, 370, 230, 410],
        ];
        for (const [bx, by, bw, bh] of towers) {
          drawRoundedPlatform(ctx, bx, by, bw, bh, 6);
        }
      }
      break;
    }

    default: {
      drawRoundedPlatform(ctx, 100, h - 220, w - 200, 160, 24);
    }
  }
}

function buildBackgroundCanvas(map: MapDefinition): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, map.height);
  grad.addColorStop(0, map.theme.skyTop);
  grad.addColorStop(0.55, map.theme.skyMid);
  grad.addColorStop(1, map.theme.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, map.width, map.height);

  // Subtle decorative stars
  if (map.theme.hasStars) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    for (let i = 0; i < 140; i++) {
      const sx = ((i * 263) % map.width);
      const sy = ((i * 137) % (map.height - 100));
      const r = (i % 3 === 0) ? 2 : 1.1;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle stylized clouds
  if (map.theme.hasClouds) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    for (let i = 0; i < 9; i++) {
      const cx = 120 + i * 210;
      const cy = 90 + ((i * 53) % 150);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 85, 26, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 42, cy - 10, 56, 22, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - 42, cy - 4, 48, 18, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Water band for Sea of Hero
  if (map.theme.hasWater && map.theme.waterColor) {
    ctx.fillStyle = map.theme.waterColor;
    ctx.fillRect(0, map.height - 105, map.width, 105);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, map.height - 105);
    ctx.lineTo(map.width, map.height - 105);
    ctx.stroke();
  }

  return canvas;
}

export function createTerrainSamplerFromCanvas(canvas: HTMLCanvasElement): TerrainSampler {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const isSolid = (x: number, y: number): boolean => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return false;
    const alpha = imgData[(iy * width + ix) * 4 + 3];
    return alpha > 30;
  };

  const findGroundY = (x: number, startY = 0): number | null => {
    const ix = Math.max(0, Math.min(width - 1, Math.round(x)));
    const sy = Math.max(0, Math.min(height - 1, Math.round(startY)));
    // Search downwards from startY for the first air-to-solid transition
    for (let y = sy; y < height; y++) {
      if (imgData[(y * width + ix) * 4 + 3] > 30) {
        return y;
      }
    }
    // If startY was below ground, search from top
    for (let y = 0; y < sy; y++) {
      if (imgData[(y * width + ix) * 4 + 3] > 30) {
        return y;
      }
    }
    return null;
  };

  return { width, height, isSolid, findGroundY };
}

export function buildClassicMapAssets(map: MapDefinition, side: MapSide): BuiltMapAssets {
  const backgroundCanvas = buildBackgroundCanvas(map);

  // Step 1: Create silhouette mask
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = map.width;
  maskCanvas.height = map.height;
  const mctx = maskCanvas.getContext('2d')!;
  drawMapMask(mctx, map.id, side, map.width, map.height);

  // Step 2: Paint textured terrain inside silhouette
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = map.width;
  terrainCanvas.height = map.height;
  const tctx = terrainCanvas.getContext('2d')!;

  // Draw mask first
  tctx.drawImage(maskCanvas, 0, 0);
  tctx.globalCompositeOperation = 'source-in';

  // Vertical earth gradient
  const dirtGrad = tctx.createLinearGradient(0, 260, 0, map.height);
  dirtGrad.addColorStop(0, map.theme.dirtColor);
  dirtGrad.addColorStop(1, map.theme.deepDirtColor);
  tctx.fillStyle = dirtGrad;
  tctx.fillRect(0, 0, map.width, map.height);

  // Subtle strata lines for depth
  tctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
  tctx.lineWidth = 4;
  for (let y = 260; y < map.height; y += 28) {
    tctx.beginPath();
    tctx.moveTo(0, y);
    for (let x = 0; x <= map.width; x += 120) {
      tctx.lineTo(x, y + Math.sin(x * 0.01 + y) * 6);
    }
    tctx.stroke();
  }

  // Highlight top surface crust by scanning mask columns
  const maskData = mctx.getImageData(0, 0, map.width, map.height).data;
  tctx.globalCompositeOperation = 'source-atop';
  tctx.fillStyle = map.theme.surfaceColor;
  for (let x = 0; x < map.width; x += 2) {
    let inAir = true;
    for (let y = 0; y < map.height; y++) {
      const solid = maskData[(y * map.width + x) * 4 + 3] > 30;
      if (solid && inAir) {
        // Top crust
        tctx.fillStyle = map.theme.surfaceHighlight;
        tctx.fillRect(x, y, 2, 4);
        tctx.fillStyle = map.theme.surfaceColor;
        tctx.fillRect(x, y + 4, 2, 10);
        inAir = false;
      } else if (!solid) {
        inAir = true;
      }
    }
  }

  tctx.globalCompositeOperation = 'source-over';

  const sampler = createTerrainSamplerFromCanvas(terrainCanvas);
  return { backgroundCanvas, terrainCanvas, sampler };
}

/**
 * Carrega uma imagem enviada pelo usuário (PNG transparente, JPG ou BMP) como mapa jogável.
 * Se a imagem não tiver transparência (ex: JPG/BMP com fundo preto/sólido), remove automaticamente
 * a cor do canto superior esquerdo para criar a máscara de colisão!
 */
export function buildCustomImageMapAssets(
  img: HTMLImageElement,
  chromaKeyBlack: boolean
): BuiltMapAssets {
  const width = 1800;
  const height = 800;

  const backgroundCanvas = document.createElement('canvas');
  backgroundCanvas.width = width;
  backgroundCanvas.height = height;
  const bctx = backgroundCanvas.getContext('2d')!;
  const grad = bctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  bctx.fillStyle = grad;
  bctx.fillRect(0, 0, width, height);

  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = width;
  terrainCanvas.height = height;
  const tctx = terrainCanvas.getContext('2d', { willReadFrequently: true })!;

  // Fit image maintaining aspect ratio, anchored to bottom
  const scale = Math.min(width / img.width, height / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = (width - dw) / 2;
  const dy = height - dh;
  tctx.drawImage(img, dx, dy, dw, dh);

  if (chromaKeyBlack) {
    const imageData = tctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    // Detect corner background color (top-left pixel of drawn image)
    const sx = Math.max(0, Math.min(width - 1, Math.round(dx + 2)));
    const sy = Math.max(0, Math.min(height - 1, Math.round(dy + 2)));
    const baseIdx = (sy * width + sx) * 4;
    const br = data[baseIdx];
    const bg = data[baseIdx + 1];
    const bb = data[baseIdx + 2];
    const ba = data[baseIdx + 3];

    // Only apply chroma key if the image appears opaque at the corner
    if (ba > 200) {
      const threshold = 32;
      for (let i = 0; i < data.length; i += 4) {
        const dr = Math.abs(data[i] - br);
        const dg = Math.abs(data[i + 1] - bg);
        const db = Math.abs(data[i + 2] - bb);
        if (dr < threshold && dg < threshold && db < threshold) {
          data[i + 3] = 0;
        }
      }
      tctx.putImageData(imageData, 0, 0);
    }
  }

  const sampler = createTerrainSamplerFromCanvas(terrainCanvas);
  return { backgroundCanvas, terrainCanvas, sampler };
}
