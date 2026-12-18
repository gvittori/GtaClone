import * as THREE from 'three';
import { mulberry32 } from './math';
import { VehicleArchetype, VehicleArchetypes } from './types';

export interface AtlasUV {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface GameTextureBundle {
  cityAtlas: THREE.CanvasTexture;
  getAtlasUV: (col: number, row: number) => AtlasUV;
  getRoadStripUV: (stripIdx: number) => AtlasUV;
  landmarkAtlas: THREE.CanvasTexture;
  vehicleAtlas: THREE.CanvasTexture;
  vehicleAtlasUVs: Map<string, [number, number, number, number]>;
  treeTexture: THREE.CanvasTexture;
  treeShadowTexture: THREE.CanvasTexture;
  pedAtlas: THREE.CanvasTexture;
  particleAtlas: THREE.CanvasTexture;
  sirenGlowTexture: THREE.CanvasTexture;
  decalAtlas: THREE.CanvasTexture;
  payphoneTexture: THREE.CanvasTexture;
  doorTexture: THREE.CanvasTexture;
  vehicleDoorColors: Map<string, number>;
  weaponIconUrls: string[];
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  _maxAniso: number,
  pixelated = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (pixelated) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapNearestFilter;
  } else {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapNearestFilter;
  }
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

// Helper to draw pixel noise speckled texture
function addNoise(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rand: () => number,
  density: number,
  lightAlpha: number,
  darkAlpha: number,
  size = 2
) {
  const count = Math.floor((w * h * density) / (size * size));
  for (let i = 0; i < count; i++) {
    const nx = x + Math.floor(rand() * (w / size)) * size;
    const ny = y + Math.floor(rand() * (h / size)) * size;
    ctx.fillStyle =
      rand() < 0.5 ? `rgba(255,255,255,${lightAlpha})` : `rgba(0,0,0,${darkAlpha})`;
    ctx.fillRect(nx, ny, size, size);
  }
}

function drawTileInCell(
  atlasCtx: CanvasRenderingContext2D,
  cellCol: number,
  cellRow: number,
  drawFn: (ctx: CanvasRenderingContext2D, size: number) => void,
  transparent = false
) {
  const cellSize = 128;
  const pad = 4;
  const inner = cellSize - pad * 2; // 120x120 usable tile
  const [tmp, tctx] = makeCanvas(inner, inner);
  drawFn(tctx, inner);

  const dx = cellCol * cellSize;
  const dy = cellRow * cellSize;
  if (transparent) {
    atlasCtx.clearRect(dx, dy, cellSize, cellSize);
  }
  // Draw inner tile
  atlasCtx.drawImage(tmp, dx + pad, dy + pad);
  // Extrude 4px border on all sides to prevent mipmap bleeding
  atlasCtx.drawImage(tmp, 0, 0, inner, 1, dx + pad, dy, inner, pad); // top
  atlasCtx.drawImage(tmp, 0, inner - 1, inner, 1, dx + pad, dy + pad + inner, inner, pad); // bottom
  atlasCtx.drawImage(tmp, 0, 0, 1, inner, dx, dy + pad, pad, inner); // left
  atlasCtx.drawImage(tmp, inner - 1, 0, 1, inner, dx + pad + inner, dy + pad, pad, inner); // right
  // Corners
  atlasCtx.drawImage(tmp, 0, 0, 1, 1, dx, dy, pad, pad);
  atlasCtx.drawImage(tmp, inner - 1, 0, 1, 1, dx + pad + inner, dy, pad, pad);
  atlasCtx.drawImage(tmp, 0, inner - 1, 1, 1, dx, dy + pad + inner, pad, pad);
  atlasCtx.drawImage(tmp, inner - 1, inner - 1, 1, 1, dx + pad + inner, dy + pad + inner, pad, pad);
}

function buildCityAtlas(maxAniso: number): {
  texture: THREE.CanvasTexture;
  getUV: (col: number, row: number) => AtlasUV;
  getRoadStripUV: (stripIdx: number) => AtlasUV;
} {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#1a1a20';
  ctx.fillRect(0, 0, size, size);

  const rand = mulberry32(199708);

  // (0,0) Sidewalk 2x2 Olive-Tan Sandstone Pavers (matches screenshot 1 & 2)
  const drawSidewalk = (sctx: CanvasRenderingContext2D, s: number, gritty: boolean) => {
    sctx.fillStyle = '#9b9b76';
    sctx.fillRect(0, 0, s, s);
    const half = s / 2;
    for (let pr = 0; pr < 2; pr++) {
      for (let pc = 0; pc < 2; pc++) {
        const px = pc * half;
        const py = pr * half;
        const shade = (pr + pc) % 2 === 0 ? '#a4a47e' : '#969671';
        sctx.fillStyle = shade;
        sctx.fillRect(px + 2, py + 2, half - 4, half - 4);

        // Weathered mineral blotches inside slab
        for (let b = 0; b < 5; b++) {
          sctx.fillStyle = rand() < 0.5 ? 'rgba(220,222,188,0.16)' : 'rgba(65,65,45,0.15)';
          sctx.fillRect(
            px + 6 + rand() * (half - 18),
            py + 6 + rand() * (half - 18),
            6 + rand() * 10,
            6 + rand() * 10
          );
        }

        // Top-left bright bevel highlight
        sctx.fillStyle = '#ccccaa';
        sctx.fillRect(px + 1, py + 1, half - 3, 2);
        sctx.fillRect(px + 1, py + 1, 2, half - 3);

        // Bottom-right dark bevel shadow
        sctx.fillStyle = '#575840';
        sctx.fillRect(px + 2, py + half - 3, half - 3, 2);
        sctx.fillRect(px + half - 3, py + 2, 2, half - 3);

        // Dark mortar seam
        sctx.strokeStyle = '#2b2c20';
        sctx.lineWidth = 2;
        sctx.strokeRect(px, py, half, half);
      }
    }
    addNoise(sctx, 0, 0, s, s, rand, gritty ? 0.24 : 0.16, 0.08, 0.1, 2);
    if (gritty) {
      // Hairline crack
      sctx.strokeStyle = 'rgba(30,30,22,0.55)';
      sctx.lineWidth = 1.5;
      sctx.beginPath();
      sctx.moveTo(14, 18);
      sctx.lineTo(30, 32);
      sctx.lineTo(42, 28);
      sctx.stroke();
    }
  };

  drawTileInCell(ctx, 0, 0, (c, s) => drawSidewalk(c, s, false));
  drawTileInCell(ctx, 1, 0, (c, s) => drawSidewalk(c, s, true));

  // (2,0) Park Grass
  drawTileInCell(ctx, 2, 0, (c, s) => {
    c.fillStyle = '#335920';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 24; i++) {
      c.fillStyle = rand() < 0.5 ? 'rgba(110,165,45,0.22)' : 'rgba(20,38,12,0.25)';
      c.beginPath();
      c.arc(rand() * s, rand() * s, 5 + rand() * 10, 0, Math.PI * 2);
      c.fill();
    }
    addNoise(c, 0, 0, s, s, rand, 0.22, 0.08, 0.1, 2);
  });

  // (3,0) Park Path
  drawTileInCell(ctx, 3, 0, (c, s) => {
    c.fillStyle = '#8b8269';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#4e4838';
    c.lineWidth = 2;
    c.strokeRect(2, 2, s - 4, s - 4);
    addNoise(c, 0, 0, s, s, rand, 0.26, 0.09, 0.12, 2);
  });

  // (4,0) Harbor Water
  drawTileInCell(ctx, 4, 0, (c, s) => {
    c.fillStyle = '#1b4764';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 14; i++) {
      c.fillStyle = rand() < 0.5 ? 'rgba(120,200,245,0.16)' : 'rgba(8,22,36,0.22)';
      c.fillRect(rand() * (s - 22), rand() * (s - 4), 14 + rand() * 16, 3);
    }
  });

  // (5,0) Plaza Stone
  drawTileInCell(ctx, 5, 0, (c, s) => {
    c.fillStyle = '#7c7e7a';
    c.fillRect(0, 0, s, s);
    const step = s / 4;
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 4; col++) {
        c.fillStyle = (r + col) % 2 === 0 ? '#8c8f88' : '#737672';
        c.fillRect(col * step + 1, r * step + 1, step - 2, step - 2);
      }
    }
    addNoise(c, 0, 0, s, s, rand, 0.14, 0.06, 0.08, 2);
  });

  // (6,0) Road Straight Horizontal (GTA1 purple-slate domed crown + white curbs + mustard center dashes)
  drawTileInCell(ctx, 6, 0, (c, s) => {
    const grad = c.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0.0, '#191926');
    grad.addColorStop(0.08, '#36354d');
    grad.addColorStop(0.28, '#5a5978');
    grad.addColorStop(0.5, '#767596');
    grad.addColorStop(0.72, '#5a5978');
    grad.addColorStop(0.92, '#36354d');
    grad.addColorStop(1.0, '#191926');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);

    // Subtle sidewalk curb lip on top & bottom edges (8px each side so roads sit recessed)
    c.fillStyle = '#d8dce4';
    c.fillRect(0, 0, s, 5);
    c.fillStyle = '#8b909c';
    c.fillRect(0, 5, s, 3);
    c.fillStyle = '#151520';
    c.fillRect(0, 8, s, 2);

    c.fillStyle = '#d8dce4';
    c.fillRect(0, s - 5, s, 5);
    c.fillStyle = '#8b909c';
    c.fillRect(0, s - 8, s, 3);
    c.fillStyle = '#151520';
    c.fillRect(0, s - 10, s, 2);

    addNoise(c, 0, 10, s, s - 20, rand, 0.15, 0.04, 0.06, 2);

    // Mustard-gold dashed center markings
    c.fillStyle = '#e8ba28';
    c.fillRect(8, s * 0.5 - 2.5, s * 0.34, 5);
    c.fillRect(s * 0.58, s * 0.5 - 2.5, s * 0.34, 5);
  });

  // (7,0) Road Intersection (4-way cross with radial slate-purple crown & subtle yellow stop bars)
  drawTileInCell(ctx, 7, 0, (c, s) => {
    const grad = c.createRadialGradient(s * 0.5, s * 0.5, 4, s * 0.5, s * 0.5, s * 0.72);
    grad.addColorStop(0.0, '#787798');
    grad.addColorStop(0.55, '#595876');
    grad.addColorStop(0.85, '#3b3a54');
    grad.addColorStop(1.0, '#222232');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);
    addNoise(c, 0, 0, s, s, rand, 0.14, 0.04, 0.06, 2);

    // 4 crisp corner curb dots
    const corners = [
      [0, 0],
      [s - 8, 0],
      [0, s - 8],
      [s - 8, s - 8],
    ];
    for (const [cx, cy] of corners) {
      c.fillStyle = '#d8dce4';
      c.fillRect(cx, cy, 8, 8);
      c.fillStyle = '#5a5e6b';
      c.fillRect(cx + (cx === 0 ? 5 : 0), cy + (cy === 0 ? 5 : 0), 3, 3);
    }

    // Yellow stop-line accents like screenshot 2
    c.fillStyle = 'rgba(232, 186, 40, 0.9)';
    c.fillRect(0, s * 0.5 - 2.5, 16, 5);
    c.fillRect(s - 16, s * 0.5 - 2.5, 16, 5);
    c.fillRect(s * 0.5 - 2.5, 0, 5, 16);
    c.fillRect(s * 0.5 - 2.5, s - 16, 5, 16);
  });

  // (0,1) Road T-Junction (open East, West, South; closed North curb)
  drawTileInCell(ctx, 0, 1, (c, s) => {
    const grad = c.createRadialGradient(s * 0.5, s * 0.62, 6, s * 0.5, s * 0.5, s * 0.72);
    grad.addColorStop(0.0, '#787798');
    grad.addColorStop(0.55, '#595876');
    grad.addColorStop(0.9, '#323148');
    grad.addColorStop(1.0, '#1c1c29');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);
    addNoise(c, 0, 0, s, s, rand, 0.14, 0.04, 0.06, 2);

    // North continuous white curb
    c.fillStyle = '#d8dce4';
    c.fillRect(0, 0, s, 5);
    c.fillStyle = '#8b909c';
    c.fillRect(0, 5, s, 3);
    c.fillStyle = '#151520';
    c.fillRect(0, 8, s, 2);

    // SW & SE corner curb blocks
    c.fillStyle = '#d8dce4';
    c.fillRect(0, s - 8, 8, 8);
    c.fillRect(s - 8, s - 8, 8, 8);

    // Yellow bar
    c.fillStyle = 'rgba(232, 186, 40, 0.9)';
    c.fillRect(10, s * 0.5 - 2.5, s * 0.25, 5);
    c.fillRect(s - 10 - s * 0.25, s * 0.5 - 2.5, s * 0.25, 5);
  });

  // (1,1) Road Curve (connects South + East — arc center at bottom-right (s, s))
  drawTileInCell(ctx, 1, 1, (c, s) => {
    // Fill corner spandrel with sidewalk first!
    drawSidewalk(c, s, false);

    // Swept road arc around (s, s)
    c.save();
    c.beginPath();
    c.moveTo(s, s);
    c.arc(s, s, s, Math.PI, Math.PI * 1.5);
    c.closePath();
    c.clip();

    const grad = c.createRadialGradient(s, s, 4, s, s, s);
    grad.addColorStop(0.0, '#191926');
    grad.addColorStop(0.14, '#36354d');
    grad.addColorStop(0.45, '#767596');
    grad.addColorStop(0.78, '#464561');
    grad.addColorStop(0.91, '#1a1a26');
    grad.addColorStop(0.94, '#8b909c');
    grad.addColorStop(0.97, '#e2e5ec');
    grad.addColorStop(1.0, '#626570');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);

    addNoise(c, 0, 0, s, s, rand, 0.14, 0.04, 0.06, 2);

    // Inner corner white curb dot at (s,s)
    c.fillStyle = '#d8dce4';
    c.beginPath();
    c.arc(s, s, 9, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#6b707d';
    c.lineWidth = 2;
    c.stroke();

    c.restore();
  });

  // (2,1) Storm Drain Grate with Oil Stain (used as road-edge detail)
  drawTileInCell(ctx, 2, 1, (c, s) => {
    c.clearRect(0, 0, s, s);
    // Oil stain streaking downwards
    const oGrad = c.createLinearGradient(0, 12, 0, s - 8);
    oGrad.addColorStop(0, 'rgba(10, 10, 14, 0.85)');
    oGrad.addColorStop(0.5, 'rgba(18, 18, 22, 0.42)');
    oGrad.addColorStop(1, 'rgba(18, 18, 22, 0)');
    c.fillStyle = oGrad;
    c.fillRect(s * 0.24, 14, s * 0.52, s - 24);
    // Metal grate
    c.fillStyle = '#18191e';
    c.fillRect(s * 0.28, 6, s * 0.44, 20);
    c.strokeStyle = '#5c606b';
    c.lineWidth = 2;
    c.strokeRect(s * 0.28, 6, s * 0.44, 20);
    c.fillStyle = '#4e525c';
    for (let x = s * 0.33; x < s * 0.69; x += 6) {
      c.fillRect(x, 8, 2.5, 16);
    }
  });

  // (3,1) Bridge Road Horizontal (Steel/Stone bridge parapets & sidewalk strips over river)
  drawTileInCell(ctx, 3, 1, (c, s) => {
    const grad = c.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0.0, '#1e2028');
    grad.addColorStop(0.14, '#41405a');
    grad.addColorStop(0.5, '#6c6b8c');
    grad.addColorStop(0.86, '#41405a');
    grad.addColorStop(1.0, '#1e2028');
    c.fillStyle = grad;
    c.fillRect(0, 0, s, s);

    // Bridge steel girder side walls + pedestrian walkways
    c.fillStyle = '#525866';
    c.fillRect(0, 0, s, 14);
    c.fillRect(0, s - 14, s, 14);
    c.fillStyle = '#8d96a6';
    c.fillRect(0, 0, s, 4);
    c.fillRect(0, s - 4, s, 4);
    c.fillStyle = '#181a20';
    c.fillRect(0, 12, s, 2);
    c.fillRect(0, s - 14, s, 2);

    // Steel truss rivets
    c.fillStyle = '#2b303a';
    for (let gx = 4; gx < s; gx += 18) {
      c.fillRect(gx, 4, 4, 6);
      c.fillRect(gx, s - 10, 4, 6);
    }

    addNoise(c, 0, 14, s, s - 28, rand, 0.14, 0.04, 0.06, 2);

    // Mustard-gold center dashes
    c.fillStyle = '#e8ba28';
    c.fillRect(8, s * 0.5 - 2.5, s * 0.34, 5);
    c.fillRect(s * 0.58, s * 0.5 - 2.5, s * 0.34, 5);
  });

  // (4,1) Seamless Dark Slate Road Asphalt (modular base for 1..6-lane roads & intersections)
  drawTileInCell(ctx, 4, 1, (c, s) => {
    c.fillStyle = '#545372';
    c.fillRect(0, 0, s, s);
    addNoise(c, 0, 0, s, s, rand, 0.22, 0.045, 0.075, 2);
  });

  // (5,1) Liberty City Railway Track Bed (gravel ballast + wooden ties + steel rails)
  drawTileInCell(ctx, 5, 1, (c, s) => {
    c.fillStyle = '#4e483d';
    c.fillRect(0, 0, s, s);
    addNoise(c, 0, 0, s, s, rand, 0.3, 0.08, 0.12, 2);
    // Cross-ties
    c.fillStyle = '#2a1c12';
    for (let x = 6; x < s; x += 20) {
      c.fillRect(x, 12, 10, s - 24);
    }
    // Twin steel rails
    c.fillStyle = '#9ca3af';
    c.fillRect(0, 26, s, 6);
    c.fillRect(0, s - 32, s, 6);
    c.fillStyle = '#e5e7eb';
    c.fillRect(0, 27, s, 2);
    c.fillRect(0, s - 31, s, 2);
  });

  // (6,1) 4 Stacked Horizontal Modular Road Strips (transparent background, alphaTest cutout):
  // Band 0 (y 0..30): Concrete curb edge
  // Band 1 (y 30..60): Steel bridge parapet girder
  // Band 2 (y 60..90): Dashed white lane divider (3+ lanes)
  // Band 3 (y 90..120): Double solid yellow highway median (4+ lanes)
  drawTileInCell(
    ctx,
    6,
    1,
    (c, s) => {
      c.clearRect(0, 0, s, s);
      // Band 0 (top y=0..30): Concrete curb
      c.fillStyle = '#d8dce4';
      c.fillRect(0, 2, s, 10);
      c.fillStyle = '#8b909c';
      c.fillRect(0, 12, s, 6);
      c.fillStyle = '#151520';
      c.fillRect(0, 18, s, 5);

      // Band 1 (y=30..60): Steel bridge parapet
      c.fillStyle = '#8d96a6';
      c.fillRect(0, 32, s, 6);
      c.fillStyle = '#525866';
      c.fillRect(0, 38, s, 12);
      c.fillStyle = '#181a20';
      c.fillRect(0, 50, s, 4);
      c.fillStyle = '#2b303a';
      for (let gx = 6; gx < s; gx += 20) {
        c.fillRect(gx, 40, 5, 8);
      }

      // Band 2 (y=60..90): Dashed white lane line centered at y=75
      c.fillStyle = '#e5e7eb';
      c.fillRect(10, 72, 36, 6);
      c.fillRect(72, 72, 36, 6);

      // Band 3 (y=90..120): Double solid yellow center median centered at y=105
      c.fillStyle = '#eab308';
      c.fillRect(0, 99, s, 4.5);
      c.fillRect(0, 106.5, s, 4.5);
    },
    true
  );

  // (7,1) 2 Stacked Horizontal Road Strips (transparent background):
  // Band 0 (y 0..60): Mustard-gold dashed 2-lane center line
  // Band 1 (y 60..120): White stop/crosswalk bar
  drawTileInCell(
    ctx,
    7,
    1,
    (c, s) => {
      c.clearRect(0, 0, s, s);
      // Top band (center y=30): Yellow dashed center line
      c.fillStyle = '#e8ba28';
      c.fillRect(10, 26, 38, 8);
      c.fillRect(72, 26, 38, 8);

      // Bottom band (center y=90): Crosswalk / stop bar
      c.fillStyle = 'rgba(241, 245, 249, 0.9)';
      for (let y = 68; y < 112; y += 14) {
        c.fillRect(12, y, s - 24, 7);
      }
    },
    true
  );

  // BUILDING WALL FACADES (Row 2)
  // (0,2) Golden Brick & Blue Reflective Windows + Ground Iron Security Bars (exact screenshot 1!)
  drawTileInCell(ctx, 0, 2, (c, s) => {
    c.fillStyle = '#694b16';
    c.fillRect(0, 0, s, s);
    // Brick horizontal mortar lines
    for (let y = 0; y < s; y += 6) {
      c.fillStyle = 'rgba(20,12,4,0.42)';
      c.fillRect(0, y, s, 1.5);
      const offset = (y / 6) % 2 === 0 ? 0 : 8;
      for (let x = offset; x < s; x += 16) {
        c.fillRect(x, y, 1.5, 6);
      }
    }
    // 2 bays x 2 stories of stone-framed reflective blue windows
    for (let story = 0; story < 2; story++) {
      for (let bay = 0; bay < 2; bay++) {
        const wx = 8 + bay * (s * 0.5);
        const wy = 8 + story * (s * 0.5);
        const ww = s * 0.5 - 16;
        const wh = s * 0.5 - 16;

        // Outer dark recess
        c.fillStyle = '#1f1708';
        c.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        // Silver-grey bevel window frame
        c.fillStyle = '#9aa1ab';
        c.fillRect(wx, wy, ww, wh);
        c.fillStyle = '#4f555e';
        c.fillRect(wx + 2, wy + 2, ww - 2, wh - 2);

        // Cyan-blue reflective glass gradient
        const g = c.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#8dd0f2');
        g.addColorStop(0.45, '#4689ad');
        g.addColorStop(1, '#1a364a');
        c.fillStyle = g;
        c.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

        // Window mullion & iron security grate on lower story
        c.fillStyle = '#2b3038';
        c.fillRect(wx + ww * 0.5 - 1, wy + 4, 2, wh - 8);
        if (story === 1 && bay === 1) {
          c.fillStyle = '#d4d8df';
          for (let bx = wx + 7; bx < wx + ww - 5; bx += 6) {
            c.fillRect(bx, wy + 4, 2, wh - 8);
          }
          c.fillRect(wx + 4, wy + wh * 0.5, ww - 8, 2);
        }
      }
    }
    addNoise(c, 0, 0, s, s, rand, 0.08, 0.04, 0.08, 2);
  });

  // (1,2) Red Terracotta Brick Midrise
  drawTileInCell(ctx, 1, 2, (c, s) => {
    c.fillStyle = '#733528';
    c.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 6) {
      c.fillStyle = 'rgba(20,6,4,0.45)';
      c.fillRect(0, y, s, 1.5);
    }
    for (let story = 0; story < 2; story++) {
      for (let bay = 0; bay < 2; bay++) {
        const wx = 9 + bay * (s * 0.5);
        const wy = 9 + story * (s * 0.5);
        const ww = s * 0.5 - 18;
        const wh = s * 0.5 - 18;
        c.fillStyle = '#a89f91';
        c.fillRect(wx - 2, wy - 3, ww + 4, 4);
        c.fillStyle = '#262b33';
        c.fillRect(wx, wy, ww, wh);
        const g = c.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#5ea1c9');
        g.addColorStop(1, '#192a38');
        c.fillStyle = g;
        c.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      }
    }
    addNoise(c, 0, 0, s, s, rand, 0.08, 0.04, 0.08, 2);
  });

  // (2,2) Steel & Slate Office Skyscraper
  drawTileInCell(ctx, 2, 2, (c, s) => {
    c.fillStyle = '#474f5c';
    c.fillRect(0, 0, s, s);
    for (let story = 0; story < 3; story++) {
      const wy = 6 + story * (s / 3);
      const wh = s / 3 - 10;
      for (let bay = 0; bay < 3; bay++) {
        const wx = 5 + bay * (s / 3);
        const ww = s / 3 - 10;
        const g = c.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#8ec7de');
        g.addColorStop(0.5, '#3b6d85');
        g.addColorStop(1, '#172d3b');
        c.fillStyle = g;
        c.fillRect(wx, wy, ww, wh);
        c.strokeStyle = '#758091';
        c.lineWidth = 1.5;
        c.strokeRect(wx, wy, ww, wh);
      }
    }
    addNoise(c, 0, 0, s, s, rand, 0.06, 0.03, 0.06, 2);
  });

  // (3,2) Industrial Corrugated & Rust Wall
  drawTileInCell(ctx, 3, 2, (c, s) => {
    c.fillStyle = '#4e5457';
    c.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 6) {
      c.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.22)';
      c.fillRect(x, 0, 3, s);
    }
    // Rust drips & barred vents
    c.fillStyle = 'rgba(115, 55, 25, 0.45)';
    c.fillRect(10, 0, 18, 22);
    c.fillRect(72, 30, 22, 28);
    c.fillStyle = '#1f2326';
    c.fillRect(16, 18, 34, 18);
    c.fillRect(68, 18, 34, 18);
    c.fillStyle = '#687075';
    for (let gx = 20; gx < 48; gx += 6) c.fillRect(gx, 20, 2, 14);
    for (let gx = 72; gx < 100; gx += 6) c.fillRect(gx, 20, 2, 14);
  });

  // BUILDING ROOFTOPS (Row 3)
  // (0,3) Industrial Blue Pipework + Grate Roof (exact match to screenshot 2 bottom-left!)
  drawTileInCell(ctx, 0, 3, (c, s) => {
    c.fillStyle = '#5c5b56';
    c.fillRect(0, 0, s, s);
    // Parapet frame
    c.strokeStyle = '#383834';
    c.lineWidth = 6;
    c.strokeRect(3, 3, s - 6, s - 6);
    c.strokeStyle = '#7d7c75';
    c.lineWidth = 2;
    c.strokeRect(6, 6, s - 12, s - 12);

    // Dark recessed steel grating pit
    c.fillStyle = '#1e2024';
    c.fillRect(16, 16, 40, 44);
    c.strokeStyle = '#4c5059';
    c.lineWidth = 2;
    for (let gx = 20; gx < 54; gx += 6) {
      c.beginPath();
      c.moveTo(gx, 16);
      c.lineTo(gx, 60);
      c.stroke();
    }

    // Metallic royal-blue industrial pipes with specular sheen & dark drop shadows
    const drawPipe = (x1: number, y1: number, x2: number, y2: number, r: number) => {
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.lineWidth = r + 4;
      c.beginPath();
      c.moveTo(x1 + 3, y1 + 3);
      c.lineTo(x2 + 3, y2 + 3);
      c.stroke();

      c.strokeStyle = '#2d488f';
      c.lineWidth = r;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();

      c.strokeStyle = '#7ea6ff';
      c.lineWidth = Math.max(2, r * 0.35);
      c.beginPath();
      c.moveTo(x1 - 1, y1 - 1);
      c.lineTo(x2 - 1, y2 - 1);
      c.stroke();
    };
    drawPipe(14, 38, 102, 38, 10);
    drawPipe(68, 14, 68, 104, 10);
    drawPipe(28, 78, 100, 78, 8);

    // Circular valve wheel
    c.fillStyle = '#8b95a6';
    c.beginPath();
    c.arc(28, 38, 10, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#222630';
    c.lineWidth = 2;
    c.stroke();
    c.beginPath();
    c.moveTo(20, 38);
    c.lineTo(36, 38);
    c.moveTo(28, 30);
    c.lineTo(28, 46);
    c.stroke();

    // Rust stains
    c.fillStyle = 'rgba(130, 56, 22, 0.38)';
    c.fillRect(60, 10, 18, 14);
    addNoise(c, 6, 6, s - 12, s - 12, rand, 0.14, 0.05, 0.08, 2);
  });

  // (1,3) Commercial Tar & HVAC Fan Roof
  drawTileInCell(ctx, 1, 3, (c, s) => {
    c.fillStyle = '#47494d';
    c.fillRect(0, 0, s, s);
    for (let y = 8; y < s - 8; y += 16) {
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(6, y, s - 12, 2);
    }
    c.strokeStyle = '#6f737a';
    c.lineWidth = 5;
    c.strokeRect(3, 3, s - 6, s - 6);
    // Two HVAC units
    for (const [ax, ay] of [[18, 18], [68, 66]]) {
      c.fillStyle = 'rgba(0,0,0,0.45)';
      c.fillRect(ax + 4, ay + 4, 34, 34);
      c.fillStyle = '#8b9099';
      c.fillRect(ax, ay, 34, 34);
      c.strokeStyle = '#383b40';
      c.lineWidth = 2;
      c.strokeRect(ax, ay, 34, 34);
      c.fillStyle = '#24272b';
      c.beginPath();
      c.arc(ax + 17, ay + 17, 11, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#adb3bd';
      c.beginPath();
      c.moveTo(ax + 8, ay + 17);
      c.lineTo(ax + 26, ay + 17);
      c.moveTo(ax + 17, ay + 8);
      c.lineTo(ax + 17, ay + 26);
      c.stroke();
    }
    addNoise(c, 6, 6, s - 12, s - 12, rand, 0.14, 0.04, 0.06, 2);
  });

  // (2,3) Brick Skylight & Gravel Roof
  drawTileInCell(ctx, 2, 3, (c, s) => {
    c.fillStyle = '#574f48';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#827160';
    c.lineWidth = 6;
    c.strokeRect(3, 3, s - 6, s - 6);
    // Skylight box
    c.fillStyle = 'rgba(0,0,0,0.42)';
    c.fillRect(28, 28, 68, 68);
    const g = c.createLinearGradient(24, 24, 92, 92);
    g.addColorStop(0, '#78c3e8');
    g.addColorStop(0.5, '#356d8c');
    g.addColorStop(1, '#1a384a');
    c.fillStyle = g;
    c.fillRect(24, 24, 68, 68);
    c.strokeStyle = '#a3a8b0';
    c.lineWidth = 3;
    c.strokeRect(24, 24, 68, 68);
    c.beginPath();
    c.moveTo(58, 24);
    c.lineTo(58, 92);
    c.moveTo(24, 58);
    c.lineTo(92, 58);
    c.stroke();
    addNoise(c, 6, 6, s - 12, s - 12, rand, 0.14, 0.05, 0.07, 2);
  });

  // (3,3) Helipad Roof
  drawTileInCell(ctx, 3, 3, (c, s) => {
    c.fillStyle = '#3c4147';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#686e75';
    c.lineWidth = 5;
    c.strokeRect(3, 3, s - 6, s - 6);
    c.strokeStyle = '#e5b828';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.34, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#e5b828';
    c.fillRect(s * 0.37, s * 0.3, 6, s * 0.4);
    c.fillRect(s * 0.63 - 6, s * 0.3, 6, s * 0.4);
    c.fillRect(s * 0.37, s * 0.5 - 3, s * 0.26, 6);
  });

  // BLADE SIGNS (Row 4)
  const drawSign = (
    cellCol: number,
    bg: string,
    border: string,
    text: string,
    textColor: string,
    arrowColor: string
  ) => {
    drawTileInCell(ctx, cellCol, 4, (c, s) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, s, s);
      c.strokeStyle = border;
      c.lineWidth = 6;
      c.strokeRect(3, 3, s - 6, s - 6);

      // Yellow arrow pointing to building
      c.fillStyle = arrowColor;
      c.beginPath();
      c.moveTo(14, s * 0.5);
      c.lineTo(36, s * 0.25);
      c.lineTo(36, s * 0.4);
      c.lineTo(54, s * 0.4);
      c.lineTo(54, s * 0.6);
      c.lineTo(36, s * 0.6);
      c.lineTo(36, s * 0.75);
      c.closePath();
      c.fill();

      c.fillStyle = textColor;
      c.font = '900 32px Impact, Arial Black, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, s * 0.68, s * 0.53);
    });
  };

  drawSign(0, '#0c402c', '#d4d88c', 'BAR', '#dc2626', '#facc15');
  drawSign(1, '#541212', '#facc15', 'DINER', '#fde047', '#f97316');
  drawSign(2, '#1e1b4b', '#818cf8', 'CLUB', '#f472b6', '#38bdf8');
  drawSign(3, '#143828', '#a7f3d0', 'BANK', '#facc15', '#34d399');

  const texture = configureTexture(canvas, maxAniso, true);
  const getUV = (col: number, row: number): AtlasUV => {
    const cell = 128;
    const pad = 4.5;
    const u0 = (col * cell + pad) / size;
    const u1 = ((col + 1) * cell - pad) / size;
    // Canvas Y=0 is top; Three.js texture flipY=true maps v=1 to top
    const v1 = 1 - (row * cell + pad) / size;
    const v0 = 1 - ((row + 1) * cell - pad) / size;
    return { u0, v0, u1, v1 };
  };

  const getRoadStripUV = (stripIdx: number): AtlasUV => {
    const cell = 128;
    const pad = 4.5;
    if (stripIdx <= 3) {
      const col = 6;
      const row = 1;
      const bandTop = row * cell + 4 + stripIdx * 30 + 2;
      const bandBot = row * cell + 4 + (stripIdx + 1) * 30 - 2;
      return {
        u0: (col * cell + pad) / size,
        u1: ((col + 1) * cell - pad) / size,
        v1: 1 - bandTop / size,
        v0: 1 - bandBot / size,
      };
    }
    const band = stripIdx - 4;
    const col = 7;
    const row = 1;
    const bandTop = row * cell + 4 + band * 60 + 4;
    const bandBot = row * cell + 4 + (band + 1) * 60 - 4;
    return {
      u0: (col * cell + pad) / size,
      u1: ((col + 1) * cell - pad) / size,
      v1: 1 - bandTop / size,
      v0: 1 - bandBot / size,
    };
  };

  return { texture, getUV, getRoadStripUV };
}

function buildVehicleSpriteCanvas(
  arch: VehicleArchetype,
  isWreck = false
): HTMLCanvasElement {
  const isBus = arch.style === 'bus';
  const w = isBus ? 256 : 160;
  const h = 88;
  const [canvas, ctx] = makeCanvas(w, h);
  const pad = 6;
  const bw = w - pad * 2;
  const bh = h - pad * 2;

  ctx.clearRect(0, 0, w, h);

  const primary = isWreck ? '#222225' : arch.primaryColor;
  const secondary = isWreck ? '#141416' : arch.secondaryColor;
  const roof = isWreck ? '#2c2926' : arch.roofColor;

  // Rounded hull path
  const roundRect = (x: number, y: number, rw: number, rh: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, rw, rh, r);
  };

  // Base metallic chassis + dark pixel outline
  const hullGrad = ctx.createLinearGradient(0, pad, 0, pad + bh);
  hullGrad.addColorStop(0, secondary);
  hullGrad.addColorStop(0.28, primary);
  hullGrad.addColorStop(0.5, '#ffffff');
  hullGrad.addColorStop(0.72, primary);
  hullGrad.addColorStop(1, secondary);

  ctx.fillStyle = hullGrad;
  roundRect(pad, pad, bw, bh, isBus ? 8 : 11);
  ctx.fill();

  // Mix primary hue back over center specular band so it's metallic rather than pure white
  ctx.globalAlpha = isWreck ? 0.85 : 0.65;
  ctx.fillStyle = primary;
  roundRect(pad + 2, pad + 2, bw - 4, bh - 4, isBus ? 6 : 9);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Crisp dark border (GTA1 car outline)
  ctx.strokeStyle = '#0d0e12';
  ctx.lineWidth = 3.5;
  roundRect(pad, pad, bw, bh, isBus ? 8 : 11);
  ctx.stroke();

  // Subtle fender creases & hood lines
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad + 10, pad + 10);
  ctx.lineTo(pad + bw - 12, pad + 10);
  ctx.moveTo(pad + 10, pad + bh - 10);
  ctx.lineTo(pad + bw - 12, pad + bh - 10);
  ctx.stroke();

  // Bright longitudinal metallic crease
  ctx.fillStyle = isWreck ? 'rgba(120,90,60,0.2)' : 'rgba(255,255,255,0.28)';
  ctx.fillRect(pad + 14, pad + bh * 0.5 - 3, bw - 28, 6);

  if (arch.style === 'police' && !isWreck) {
    // White doors/cabin middle + blue hood & trunk (like screenshot 2!)
    ctx.fillStyle = '#e8edf5';
    ctx.fillRect(pad + bw * 0.28, pad + 3, bw * 0.44, bh - 6);
    ctx.strokeStyle = '#182442';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad + bw * 0.28, pad + 3, bw * 0.44, bh - 6);

    // POLICE stencil on hood & trunk
    ctx.fillStyle = '#d4dbe8';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.translate(pad + bw * 0.85, pad + bh * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('POLICE', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(pad + bw * 0.14, pad + bh * 0.5);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('POLICE', 0, 0);
    ctx.restore();
  }

  if (isBus) {
    // Bus panoramic windshield & 4 dark roof vents (exact match to screenshot 2!)
    ctx.fillStyle = '#141a24';
    ctx.fillRect(pad + bw - 22, pad + 8, 13, bh - 16);
    ctx.fillStyle = '#4e6f8c';
    ctx.fillRect(pad + bw - 19, pad + 11, 5, bh - 22);

    // Ribbed roof seams & 4 AC hatches
    ctx.fillStyle = roof;
    ctx.fillRect(pad + 14, pad + 9, bw - 42, bh - 18);
    ctx.strokeStyle = '#3c4b5e';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad + 14, pad + 9, bw - 42, bh - 18);

    const hatchCount = 4;
    for (let i = 0; i < hatchCount; i++) {
      const hx = pad + 26 + i * ((bw - 66) / hatchCount);
      ctx.fillStyle = '#202630';
      ctx.fillRect(hx, pad + bh * 0.5 - 11, 20, 22);
      c.fillRect?.(0, 0, 0, 0);
      ctx.strokeStyle = '#6f829c';
      ctx.lineWidth = 2;
      ctx.strokeRect(hx, pad + bh * 0.5 - 11, 20, 22);
    }
  } else {
    // Front & rear glass + cabin roof
    const cabX = pad + bw * 0.24;
    const cabW = bw * 0.48;
    const cabY = pad + 9;
    const cabH = bh - 18;

    // Front angled windshield
    ctx.fillStyle = '#141a22';
    ctx.beginPath();
    ctx.moveTo(cabX + cabW - 14, cabY);
    ctx.lineTo(cabX + cabW + 12, cabY + 4);
    ctx.lineTo(cabX + cabW + 12, cabY + cabH - 4);
    ctx.lineTo(cabX + cabW - 14, cabY + cabH);
    ctx.closePath();
    ctx.fill();

    // Windshield glass glare
    ctx.fillStyle = isWreck ? 'rgba(80,40,20,0.35)' : 'rgba(130, 195, 235, 0.45)';
    ctx.beginPath();
    ctx.moveTo(cabX + cabW - 9, cabY + 4);
    ctx.lineTo(cabX + cabW + 6, cabY + 7);
    ctx.lineTo(cabX + cabW + 6, cabY + cabH * 0.5);
    ctx.lineTo(cabX + cabW - 9, cabY + cabH * 0.42);
    ctx.closePath();
    ctx.fill();

    // Rear glass / louvers
    ctx.fillStyle = '#141921';
    ctx.fillRect(cabX - 6, cabY + 3, 14, cabH - 6);
    if (arch.style === 'fastback' || arch.style === 'supercar') {
      ctx.fillStyle = secondary;
      for (let lx = cabX - 4; lx < cabX + 7; lx += 4) {
        ctx.fillRect(lx, cabY + 5, 2, cabH - 10);
      }
    }

    if (arch.style === 'convertible') {
      // Open cockpit interior + rollbar (like mint car in screenshot 1!)
      ctx.fillStyle = '#1d2228';
      ctx.fillRect(cabX + 6, cabY + 4, cabW - 20, cabH - 8);
      ctx.fillStyle = '#474f5c';
      ctx.fillRect(cabX + 10, cabY + 8, 12, cabH - 16);
    } else {
      // Roof cap with bright metallic highlight
      const rGrad = ctx.createLinearGradient(0, cabY, 0, cabY + cabH);
      rGrad.addColorStop(0, secondary);
      rGrad.addColorStop(0.5, roof);
      rGrad.addColorStop(1, secondary);
      ctx.fillStyle = rGrad;
      ctx.fillRect(cabX + 6, cabY + 3, cabW - 18, cabH - 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cabX + 6, cabY + 3, cabW - 18, cabH - 6);
    }

    // Taxi yellow roof sign or Police lightbar
    if (arch.style === 'taxi' && !isWreck) {
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(cabX + cabW * 0.3, pad + bh * 0.5 - 9, 10, 18);
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cabX + cabW * 0.3, pad + bh * 0.5 - 9, 10, 18);
    } else if (arch.style === 'police' && !isWreck) {
      const lx = cabX + cabW * 0.28;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(lx, pad + bh * 0.5 - 16, 9, 15);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(lx, pad + bh * 0.5 + 1, 9, 15);
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(lx, pad + bh * 0.5 - 16, 9, 32);
    }
  }

  // Headlights & Taillights
  if (!isWreck) {
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(pad + bw - 5, pad + 8, 4, 11);
    ctx.fillRect(pad + bw - 5, pad + bh - 19, 4, 11);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(pad + 1, pad + 8, 4, 11);
    ctx.fillRect(pad + 1, pad + bh - 19, 4, 11);
  } else {
    // Burned scorch mottling
    const rand = mulberry32(4242);
    addNoise(ctx, pad, pad, bw, bh, rand, 0.35, 0.08, 0.35, 3);
  }

  return canvas;
}

// Placeholder symbol reference fix avoided cleanly above
const c = { fillRect: undefined as unknown as ((a: number, b: number, c: number, d: number) => void) | undefined };

function buildTreeTextures(maxAniso: number): {
  canopy: THREE.CanvasTexture;
  shadow: THREE.CanvasTexture;
} {
  // Lush layered mossy pixel tree canopy (exact match to screenshot 2!)
  const s = 128;
  const [canvas, ctx] = makeCanvas(s, s);
  const rand = mulberry32(7731);

  ctx.clearRect(0, 0, s, s);

  const clusters = [
    [64, 64, 48],
    [40, 48, 28],
    [88, 50, 27],
    [42, 82, 28],
    [84, 84, 26],
    [62, 36, 26],
    [64, 92, 25],
  ];

  // Outer dark deep-green shadow silhouette
  for (const [cx, cy, r] of clusters) {
    ctx.fillStyle = '#19300a';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mid mossy foliage body
  for (const [cx, cy, r] of clusters) {
    ctx.fillStyle = '#386314';
    ctx.beginPath();
    ctx.arc(cx - 2, cy - 2, r * 0.84, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top-left sunlit olive/lime foliage puffs
  for (let i = 0; i < 42; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 34;
    const fx = 58 + Math.cos(angle) * dist;
    const fy = 56 + Math.sin(angle) * dist;
    const fr = 6 + rand() * 10;
    const topLeftBias = (64 - fx + (64 - fy)) * 0.01;
    ctx.fillStyle =
      topLeftBias > 0.1
        ? rand() < 0.5
          ? '#8bc42b'
          : '#a8d93b'
        : rand() < 0.5
          ? '#52871c'
          : '#6ba623';
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Leaf pixel dither
  addNoise(ctx, 18, 18, s - 36, s - 36, rand, 0.18, 0.1, 0.14, 2);

  // Soft dark ground shadow
  const [scan, sctx] = makeCanvas(64, 64);
  const g = sctx.createRadialGradient(32, 32, 6, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  g.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = g;
  sctx.fillRect(0, 0, 64, 64);

  return {
    canopy: configureTexture(canvas, maxAniso, false),
    shadow: configureTexture(scan, maxAniso, false),
  };
}

function buildParticleAtlas(maxAniso: number): THREE.CanvasTexture {
  // 4x4 grid of 128x128 sprites in 512x512:
  // 0..7: 8-frame pre-rendered volumetric GTA cauliflower fireball sequence
  // 8: volumetric mini fire billow, 9: volumetric smoke puff, 10: spark, 11: blood, 12: debris, 13: shockwave ring
  const cellSize = 128;
  const [canvas, ctx] = makeCanvas(512, 512);
  const rand = mulberry32(9911);
  ctx.clearRect(0, 0, 512, 512);

  const drawCell = (cellIdx: number, fn: (cx: number, cy: number) => void) => {
    const col = cellIdx & 3;
    const row = cellIdx >> 2;
    ctx.save();
    ctx.translate(col * cellSize, row * cellSize);
    ctx.beginPath();
    ctx.rect(0, 0, cellSize, cellSize);
    ctx.clip();
    fn(cellSize * 0.5, cellSize * 0.5);
    ctx.restore();
  };

  // Pre-generate organic cauliflower lobe layout + soot pocket coordinates
  interface LobeSpec {
    ang: number;
    distFrac: number;
    rBase: number;
    phase: number;
  }
  const outerLobes: LobeSpec[] = [];
  for (let i = 0; i < 26; i++) {
    outerLobes.push({
      ang: (i / 26) * Math.PI * 2 + (rand() - 0.5) * 0.22,
      distFrac: 0.48 + rand() * 0.34,
      rBase: 14 + rand() * 11,
      phase: rand() * Math.PI * 2,
    });
  }
  const innerPockets: LobeSpec[] = [];
  for (let i = 0; i < 22; i++) {
    innerPockets.push({
      ang: rand() * Math.PI * 2,
      distFrac: 0.1 + rand() * 0.68,
      rBase: 8 + rand() * 10,
      phase: rand() * Math.PI * 2,
    });
  }

  // Paint 8 animated volumetric explosion frames (0..7)
  for (let frame = 0; frame < 8; frame++) {
    const t = frame / 7; // 0.0 -> 1.0
    drawCell(frame, (cx, cy) => {
      // Expansion envelope: bursts out fast, stays full & billowing through smoke stage
      const mainR =
        frame === 0 ? 28 : frame === 1 ? 41 : frame === 2 ? 48 : frame === 3 ? 50 : frame === 4 ? 51 : 52;
      const fireAmt = Math.max(0, 1 - Math.max(0, t - 0.32) / 0.62);
      const smokeMix = Math.min(1, Math.max(0, (t - 0.18) / 0.72));
      const frameAlpha = frame <= 4 ? 1.0 : frame === 5 ? 0.94 : frame === 6 ? 0.78 : 0.46;

      ctx.globalAlpha = frameAlpha;

      // 1. Warm outer pyroclastic glow halo around cauliflower edge
      if (fireAmt > 0.08) {
        const halo = ctx.createRadialGradient(cx, cy, mainR * 0.45, cx, cy, mainR * 1.24);
        halo.addColorStop(0, `rgba(255, 130, 12, ${0.55 * fireAmt})`);
        halo.addColorStop(0.65, `rgba(234, 88, 12, ${0.28 * fireAmt})`);
        halo.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, mainR * 1.24, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Cauliflower silhouette base — dark smoke crown + fiery orange rim lobes
      for (let i = 0; i < outerLobes.length; i++) {
        const l = outerLobes[i];
        const ang = l.ang + frame * 0.06 * (i % 2 === 0 ? 1 : -1);
        const wobble = 1 + Math.sin(l.phase + frame * 0.9) * 0.12;
        const dist = mainR * l.distFrac * wobble;
        const lx = cx + Math.cos(ang) * dist;
        const ly = cy + Math.sin(ang) * dist;
        const lr = l.rBase * (0.7 + 0.38 * Math.min(1, frame / 3));

        const g = ctx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr);
        if (smokeMix > 0.65) {
          g.addColorStop(0, i % 3 === 0 ? 'rgba(92, 42, 16, 0.92)' : 'rgba(38, 32, 30, 0.9)');
          g.addColorStop(0.65, 'rgba(42, 36, 34, 0.72)');
          g.addColorStop(1, 'rgba(30, 26, 24, 0)');
        } else {
          // Dark smoky upper-left crown vs fiery amber perimeter (matching screenshot)
          const isCrownSmoke = frame >= 2 && ly < cy - mainR * 0.25 && i % 2 === 0;
          if (isCrownSmoke) {
            g.addColorStop(0, 'rgba(84, 30, 10, 0.95)');
            g.addColorStop(0.6, 'rgba(46, 17, 7, 0.85)');
            g.addColorStop(1, 'rgba(46, 17, 7, 0)');
          } else {
            g.addColorStop(0, frame <= 1 ? '#ffb703' : '#ff7b00');
            g.addColorStop(0.65, '#ea580c');
            g.addColorStop(1, 'rgba(234, 88, 12, 0)');
          }
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Incandescent yellow-white glowing core & golden billows
      if (fireAmt > 0.05) {
        const coreR = mainR * (0.86 - smokeMix * 0.36);
        const cg = ctx.createRadialGradient(cx + 2, cy + 3, coreR * 0.08, cx, cy, coreR);
        if (frame <= 2) {
          cg.addColorStop(0, 'rgba(255, 254, 232, 1)');
          cg.addColorStop(0.42, 'rgba(254, 240, 118, 0.98)');
          cg.addColorStop(0.76, 'rgba(255, 146, 18, 0.92)');
          cg.addColorStop(1, 'rgba(234, 88, 12, 0)');
        } else {
          cg.addColorStop(0, `rgba(255, 246, 150, ${0.95 * fireAmt})`);
          cg.addColorStop(0.48, `rgba(255, 152, 22, ${0.88 * fireAmt})`);
          cg.addColorStop(1, 'rgba(194, 65, 12, 0)');
        }
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();

        // Bright golden-white cauliflower hot-spots
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2 + frame * 0.25;
          const dist = mainR * (0.2 + (i % 3) * 0.16);
          const hx = cx + Math.cos(ang) * dist;
          const hy = cy + Math.sin(ang) * dist;
          const hr = (12 + (i % 4) * 3) * (1 - smokeMix * 0.45);
          const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, hr);
          hg.addColorStop(0, `rgba(255, 253, 214, ${0.88 * fireAmt})`);
          hg.addColorStop(0.55, `rgba(253, 210, 56, ${0.65 * fireAmt})`);
          hg.addColorStop(1, 'rgba(251, 146, 60, 0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(hx, hy, hr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Churning volumetric burnt-umber & mahogany soot pockets nested inside the fireball
      const activePockets = frame === 0 ? 5 : frame === 1 ? 13 : 22;
      for (let i = 0; i < activePockets; i++) {
        const p = innerPockets[i];
        const ang = p.ang + frame * 0.14;
        const spreadBoost = 1 + smokeMix * 0.28;
        const dist = mainR * p.distFrac * spreadBoost;
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist;
        const pr = p.rBase * (0.72 + smokeMix * 0.68);

        const pg = ctx.createRadialGradient(px - pr * 0.18, py - pr * 0.18, pr * 0.08, px, py, pr);
        if (smokeMix < 0.45) {
          // Warm dark burnt-orange & mahogany bubbles glowing from within
          pg.addColorStop(0, i % 3 === 0 ? 'rgba(66, 20, 6, 0.85)' : 'rgba(116, 36, 8, 0.78)');
          pg.addColorStop(0.6, 'rgba(176, 64, 10, 0.55)');
          pg.addColorStop(1, 'rgba(234, 88, 12, 0)');
        } else {
          // Transition to deep smoky charcoal/umber soot billows
          pg.addColorStop(0, i % 2 === 0 ? 'rgba(32, 26, 24, 0.92)' : 'rgba(68, 30, 14, 0.86)');
          pg.addColorStop(0.65, 'rgba(48, 38, 34, 0.62)');
          pg.addColorStop(1, 'rgba(32, 28, 28, 0)');
        }
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
  }

  // Cell 8 (0,2): Volumetric Mini Fire Billow (burning hoods & flamethrower)
  drawCell(8, (cx, cy) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const dist = 16 + (i % 3) * 8;
      const lx = cx + Math.cos(a) * dist;
      const ly = cy + Math.sin(a) * dist;
      const lr = 20 + (i % 2) * 6;
      const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
      lg.addColorStop(0, '#ff9100');
      lg.addColorStop(0.6, '#ea580c');
      lg.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    const fg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 38);
    fg.addColorStop(0, '#fffde7');
    fg.addColorStop(0.45, '#fde047');
    fg.addColorStop(0.8, '#f97316');
    fg.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      const a = i * 1.25;
      const sx = cx + Math.cos(a) * 16;
      const sy = cy + Math.sin(a) * 16;
      const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, 12);
      sg.addColorStop(0, 'rgba(90, 28, 6, 0.72)');
      sg.addColorStop(1, 'rgba(90, 28, 6, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Cell 9 (1,2): Volumetric Layered Smoke Puff
  drawCell(9, (cx, cy) => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const dist = i === 0 ? 0 : 18 + (i % 2) * 6;
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      const sr = i === 0 ? 40 : 28;
      const g = ctx.createRadialGradient(sx - 4, sy - 4, 3, sx, sy, sr);
      g.addColorStop(0, 'rgba(54, 56, 62, 0.92)');
      g.addColorStop(0.55, 'rgba(42, 44, 48, 0.65)');
      g.addColorStop(1, 'rgba(42, 44, 48, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Cell 10 (2,2): Bright White-Gold Spark Star
  drawCell(10, (cx, cy) => {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 48);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.35, 'rgba(253, 224, 71, 0.88)');
    g.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

  // Cell 11 (3,2): Blood Droplet / Burst
  drawCell(11, (cx, cy) => {
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(cx - 8, cy - 8, 20, 0, Math.PI * 2);
    ctx.fill();
  });

  // Cell 12 (0,3): Crate / Debris Splinter Chunk
  drawCell(12, () => {
    ctx.fillStyle = '#d6bfa9';
    ctx.fillRect(28, 28, 72, 72);
    ctx.strokeStyle = '#181410';
    ctx.lineWidth = 8;
    ctx.strokeRect(28, 28, 72, 72);
    ctx.beginPath();
    ctx.moveTo(28, 28);
    ctx.lineTo(100, 100);
    ctx.moveTo(100, 28);
    ctx.lineTo(28, 100);
    ctx.stroke();
  });

  // Cell 13 (1,3): Warm Blast Shockwave Ring
  drawCell(13, (cx, cy) => {
    const rg = ctx.createRadialGradient(cx, cy, 34, cx, cy, 58);
    rg.addColorStop(0, 'rgba(254, 240, 138, 0)');
    rg.addColorStop(0.55, 'rgba(255, 210, 90, 0.72)');
    rg.addColorStop(0.85, 'rgba(249, 115, 22, 0.45)');
    rg.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fill();
  });

  return configureTexture(canvas, maxAniso, false);
}

function buildDecalAtlas(maxAniso: number): THREE.CanvasTexture {
  // 4x1 grid of 64x64 decals (256x64): 0=Skid mark, 1=Blood splat, 2=Explosion scorch crater, 3=Trash bin
  const [canvas, ctx] = makeCanvas(256, 64);
  const rand = mulberry32(3133);
  ctx.clearRect(0, 0, 256, 64);

  // 0: Dual Tire Skid Marks
  ctx.fillStyle = 'rgba(12, 12, 15, 0.85)';
  ctx.fillRect(4, 12, 56, 9);
  ctx.fillRect(4, 43, 56, 9);
  addNoise(ctx, 4, 12, 56, 9, rand, 0.35, 0.12, 0.25, 2);
  addNoise(ctx, 4, 43, 56, 9, rand, 0.35, 0.12, 0.25, 2);

  // 1: Blood Splat (pixel crimson pool)
  ctx.save();
  ctx.translate(64 + 32, 32);
  ctx.fillStyle = 'rgba(125, 14, 14, 0.88)';
  ctx.beginPath();
  ctx.ellipse(2, 0, 22, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(175, 22, 22, 0.72)';
  ctx.beginPath();
  ctx.arc(-14, -6, 6, 0, Math.PI * 2);
  ctx.arc(16, 7, 5, 0, Math.PI * 2);
  ctx.arc(8, -11, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2: Scorch Crater
  const cg = ctx.createRadialGradient(128 + 32, 32, 4, 128 + 32, 32, 30);
  cg.addColorStop(0, 'rgba(8, 8, 10, 0.94)');
  cg.addColorStop(0.55, 'rgba(22, 20, 18, 0.7)');
  cg.addColorStop(1, 'rgba(22, 20, 18, 0)');
  ctx.fillStyle = cg;
  ctx.fillRect(128, 0, 64, 64);

  // 3: Sidewalk Trash Bin (from screenshot 1!)
  ctx.save();
  ctx.translate(192 + 32, 32);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(4, 4, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5c6066';
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#202226';
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9aa0a8';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  return configureTexture(canvas, maxAniso, false);
}

function buildPedAtlas(maxAniso: number): THREE.CanvasTexture {
  // 4x4 grid of 64x64 top-down character sprites (256x256)
  // Row 0: Walk A, Walk B, Cop A, Cop B
  // Row 1: Player Walk A, Player Walk B, Player Armed, Player Punch
  // Row 2: Civ Mid-Fall/Getup, Civ Lying Flat, Cop Mid-Fall/Getup, Cop Lying Flat
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  const drawPerson = (
    col: number,
    row: number,
    opts: {
      shirt: string;
      skin: string;
      hair: string;
      isCop?: boolean;
      stride?: number;
      gun?: boolean;
      punch?: boolean;
    }
  ) => {
    ctx.save();
    ctx.translate(col * 64 + 32, row * 64 + 32);
    const s = opts.stride || 0;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(3, 4, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Feet
    ctx.fillStyle = '#18181b';
    ctx.fillRect(-3 + s * 6, -12, 8, 5);
    ctx.fillRect(-3 - s * 6, 7, 8, 5);

    // Arms
    ctx.fillStyle = opts.skin;
    ctx.fillRect(opts.punch ? 8 : 1 + s * 4, -14, opts.punch ? 14 : 9, 5);
    ctx.fillRect(1 - s * 4, 9, 9, 5);

    // Shoulders
    ctx.fillStyle = opts.shirt;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Gun if armed
    if (opts.gun) {
      ctx.fillStyle = '#27272a';
      ctx.fillRect(8, -2, 14, 4);
      ctx.fillStyle = '#71717a';
      ctx.fillRect(12, -1.5, 10, 2);
    }

    // Head
    ctx.fillStyle = opts.skin;
    ctx.beginPath();
    ctx.arc(2, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (opts.isCop) {
      ctx.fillStyle = '#1d4ed8';
      ctx.beginPath();
      ctx.arc(1, 0, 7.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(4, -6, 6, 12);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(3, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = opts.hair;
      ctx.beginPath();
      ctx.arc(-1, 0, 6.2, Math.PI * 0.45, Math.PI * 1.55);
      ctx.fill();
    }

    ctx.restore();
  };

  const drawFallenPerson = (
    col: number,
    row: number,
    opts: { shirt: string; pants: string; skin: string; hair: string; isCop?: boolean; flat: boolean }
  ) => {
    ctx.save();
    ctx.translate(col * 64 + 32, row * 64 + 32);

    if (!opts.flat) {
      // Mid-fall / crouched getting-up pose: braced arms, bent torso, wide stance
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.beginPath();
      ctx.ellipse(2, 3, 15, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bent legs back
      ctx.fillStyle = opts.pants;
      ctx.fillRect(-13, -8, 10, 5);
      ctx.fillRect(-13, 3, 10, 5);

      // Braced outstretched arms forward
      ctx.fillStyle = opts.skin;
      ctx.fillRect(4, -15, 11, 4.5);
      ctx.fillRect(4, 10.5, 11, 4.5);

      // Hunched torso
      ctx.fillStyle = opts.shirt;
      ctx.beginPath();
      ctx.ellipse(-1, 0, 10, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Head tilted forward
      ctx.fillStyle = opts.skin;
      ctx.beginPath();
      ctx.arc(6, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (opts.isCop) {
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(5, 0, 7.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(7, 0, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = opts.hair;
        ctx.beginPath();
        ctx.arc(3, 0, 5.8, Math.PI * 0.45, Math.PI * 1.55);
        ctx.fill();
      }
    } else {
      // Sprawled flat on the ground along -X (legs) to +X (head)
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 2, 24, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Outstretched legs & shoes
      ctx.fillStyle = opts.pants;
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-21, -7, 13, 5);
      ctx.strokeRect(-21, -7, 13, 5);
      ctx.fillRect(-20, 2, 12, 5);
      ctx.strokeRect(-20, 2, 12, 5);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(-25, -7.5, 4.5, 5.5);
      ctx.fillRect(-24, 2, 4.5, 5.5);

      // Splayed arms flung out
      ctx.fillStyle = opts.shirt;
      ctx.beginPath();
      ctx.roundRect(-2, -17, 7, 10, 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(1, 7, 7, 10, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = opts.skin;
      ctx.fillRect(-1, -21, 5, 5);
      ctx.fillRect(2, 16, 5, 5);

      // Torso lying flat
      ctx.fillStyle = opts.shirt;
      ctx.beginPath();
      ctx.ellipse(1, 0, 11, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();

      // Head resting sideways
      ctx.fillStyle = opts.skin;
      ctx.beginPath();
      ctx.arc(15, 0, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.stroke();

      if (opts.isCop) {
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(14, 0, 7.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(16, 0, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = opts.hair;
        ctx.beginPath();
        ctx.arc(13, -1, 6, Math.PI * 0.4, Math.PI * 1.6);
        ctx.fill();
      }
    }

    ctx.restore();
  };

  // Row 0: Walk frame A, Walk frame B, Cop A, Cop B
  drawPerson(0, 0, { shirt: '#ffffff', skin: '#f1c27d', hair: '#3b2414', stride: 1 });
  drawPerson(1, 0, { shirt: '#ffffff', skin: '#f1c27d', hair: '#3b2414', stride: -1 });
  drawPerson(2, 0, { shirt: '#1e3a8a', skin: '#f1c27d', hair: '#111827', isCop: true, stride: 0.8, gun: true });
  drawPerson(3, 0, { shirt: '#1e3a8a', skin: '#f1c27d', hair: '#111827', isCop: true, stride: -0.8, gun: true });

  // Row 1: Player Idle/Walk, Player Armed, Player Punch
  drawPerson(0, 1, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: 0.9 });
  drawPerson(1, 1, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: -0.9 });
  drawPerson(2, 1, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: 0.2, gun: true });
  drawPerson(3, 1, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: 0.2, punch: true });

  // Row 2: Fallen & Getting-up poses (Civ crouch/tumble, Civ flat, Cop crouch/tumble, Cop flat)
  drawFallenPerson(0, 2, { shirt: '#ffffff', pants: '#3f3f46', skin: '#f1c27d', hair: '#3b2414', flat: false });
  drawFallenPerson(1, 2, { shirt: '#ffffff', pants: '#3f3f46', skin: '#f1c27d', hair: '#3b2414', flat: true });
  drawFallenPerson(2, 2, { shirt: '#1e3a8a', pants: '#172554', skin: '#f1c27d', hair: '#111827', isCop: true, flat: false });
  drawFallenPerson(3, 2, { shirt: '#1e3a8a', pants: '#172554', skin: '#f1c27d', hair: '#111827', isCop: true, flat: true });

  // Row 3: Player Armed Walk A, Player Armed Walk B
  drawPerson(0, 3, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: 0.9, gun: true });
  drawPerson(1, 3, { shirt: '#eab308', skin: '#f1c27d', hair: '#451a03', stride: -0.9, gun: true });

  return configureTexture(canvas, maxAniso, false);
}

function buildSirenGlowTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return configureTexture(canvas, maxAniso, false);
}

function buildPayphoneTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(16, 16, 36, 36);
  // Retro blue/yellow phone booth top
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(12, 12, 36, 36);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 32, 32);
  // Handset icon
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(22, 22, 20, 7);
  ctx.fillRect(22, 22, 7, 13);
  ctx.fillRect(35, 22, 7, 13);
  return configureTexture(canvas, maxAniso, false);
}

function buildDoorTexture(maxAniso: number): THREE.CanvasTexture {
  // Top-down car door texture: hinge at right edge (+X), rear latch at left edge (-X).
  // Designed to be tinted by each car's sampled paint color via material.color!
  const w = 64;
  const h = 24;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  // Dark crisp outer border around door blade
  ctx.fillStyle = '#0d0e12';
  ctx.beginPath();
  ctx.roundRect(1, 5, w - 2, h - 10, 4);
  ctx.fill();

  // Inner metallic painted panel (neutral white/greyscale so vertex/material color tints cleanly)
  const g = ctx.createLinearGradient(0, 6, 0, h - 6);
  g.addColorStop(0.0, '#b8bcc4');
  g.addColorStop(0.35, '#ffffff');
  g.addColorStop(0.75, '#d4d8e0');
  g.addColorStop(1.0, '#888e99');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(3, 7, w - 6, h - 14, 2.5);
  ctx.fill();

  // Subtle dark window-frame sill strip along one edge
  ctx.fillStyle = 'rgba(18, 22, 30, 0.45)';
  ctx.fillRect(5, 8, w - 12, 3);

  // Chrome door handle near rear latch
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(9, h * 0.5 - 1.5, 9, 3);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(10, h * 0.5 + 1.5, 7, 1);

  return configureTexture(canvas, maxAniso, false);
}

function buildLandmarkAtlas(maxAniso: number): THREE.CanvasTexture {
  // 5x1 grid of 64x64 legend icons (320x64):
  // 0: Hospital (+), 1: Spray Shop, 2: Bomb Shop, 3: Police Station, 4: Docks
  const [canvas, ctx] = makeCanvas(320, 64);
  ctx.clearRect(0, 0, 320, 64);

  const drawBadge = (idx: number, bg: string, border: string, drawFn: (cx: number, cy: number) => void) => {
    const ox = idx * 64;
    ctx.save();
    ctx.translate(ox, 0);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(4, 4, 56, 56, 8);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.stroke();
    drawFn(32, 32);
    ctx.restore();
  };

  // 0: Hospital (+) — iconic GTA red cross on white pad
  drawBadge(0, '#f8fafc', '#b91c1c', (cx, cy) => {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 7, cy - 18, 14, 36);
    ctx.fillRect(cx - 18, cy - 7, 36, 14);
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 7, cy - 18, 14, 36);
  });

  // 1: Spray Shop — emerald/lime paint spray icon
  drawBadge(1, '#14532d', '#4ade80', (cx, cy) => {
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(cx - 9, cy - 6, 18, 22);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(cx - 9, cy - 1, 18, 12);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(cx - 4, cy - 13, 8, 7);
    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.moveTo(cx + 5, cy - 11);
    ctx.lineTo(cx + 20, cy - 20);
    ctx.lineTo(cx + 20, cy - 2);
    ctx.closePath();
    ctx.fill();
  });

  // 2: Bomb Shop — dark charcoal & amber 8-ball bomb
  drawBadge(2, '#1c1917', '#f59e0b', (cx, cy) => {
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(cx + 10, cy - 15, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 2, cy - 8);
    ctx.lineTo(cx + 9, cy - 14);
    ctx.stroke();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(cx - 2, cy + 4, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', cx - 2, cy + 5);
  });

  // 3: Police Station — blue precinct shield & gold star
  drawBadge(3, '#1e3a8a', '#93c5fd', (cx, cy) => {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 17);
    ctx.lineTo(cx + 14, cy - 11);
    ctx.lineTo(cx + 12, cy + 6);
    ctx.lineTo(cx, cy + 17);
    ctx.lineTo(cx - 12, cy + 6);
    ctx.lineTo(cx - 14, cy - 11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1e3a8a';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PD', cx, cy + 1);
  });

  // 4: Docks — maritime cyan anchor
  drawBadge(4, '#0c4a6e', '#38bdf8', (cx, cy) => {
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy - 12, 5, 0, Math.PI * 2);
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx, cy + 14);
    ctx.moveTo(cx - 10, cy - 2);
    ctx.lineTo(cx + 10, cy - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + 4, 12, 0.25, Math.PI - 0.25);
    ctx.stroke();
  });

  return configureTexture(canvas, maxAniso, false);
}

function buildWeaponIcons(): string[] {
  const makeIcon = (draw: (ctx: CanvasRenderingContext2D) => void): string => {
    const [canvas, ctx] = makeCanvas(72, 40);
    ctx.clearRect(0, 0, 72, 40);
    draw(ctx);
    return canvas.toDataURL();
  };

  // 0: Fists
  const fists = makeIcon((ctx) => {
    ctx.fillStyle = '#f1c27d';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(18, 8, 34, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d49a52';
    ctx.fillRect(22, 10, 6, 12);
    ctx.fillRect(30, 10, 6, 12);
    ctx.fillRect(38, 10, 6, 12);
    ctx.fillRect(46, 10, 5, 11);
  });

  // 1: Pistol (like screenshot 2 top-left!)
  const pistol = makeIcon((ctx) => {
    ctx.fillStyle = '#525866';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(10, 8, 50, 11);
    ctx.strokeRect(10, 8, 50, 11);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(12, 10, 46, 3);
    // Grip
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath();
    ctx.moveTo(14, 19);
    ctx.lineTo(28, 19);
    ctx.lineTo(23, 36);
    ctx.lineTo(9, 36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Trigger guard
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(27, 19, 8, 7);
  });

  // 2: Machine Gun
  const smg = makeIcon((ctx) => {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(8, 10, 54, 10);
    ctx.strokeRect(8, 10, 54, 10);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(10, 12, 48, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(30, 20, 8, 16);
    ctx.strokeRect(30, 20, 8, 16);
    ctx.fillRect(12, 20, 8, 13);
    ctx.strokeRect(12, 20, 8, 13);
  });

  // 3: Rocket Launcher
  const rocket = makeIcon((ctx) => {
    ctx.fillStyle = '#3f6212';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(6, 11, 56, 14);
    ctx.strokeRect(6, 11, 56, 14);
    ctx.fillStyle = '#84cc16';
    ctx.fillRect(8, 13, 52, 4);
    // Warhead tip
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(62, 10);
    ctx.lineTo(70, 18);
    ctx.lineTo(62, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(26, 25, 7, 11);
    ctx.fillRect(42, 25, 7, 11);
  });

  // 4: Flamethrower fallback
  const flamethrower = makeIcon((ctx) => {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(8, 10, 52, 10);
    ctx.strokeRect(8, 10, 52, 10);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(22, 20, 12, 16);
    ctx.strokeRect(22, 20, 12, 16);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(62, 12, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  return [fists, pistol, smg, rocket, flamethrower];
}

export function loadWeaponIconsFromSheet(
  fistsFallbackUrl: string,
  onLoaded: (urls: string[]) => void
) {
  const img = new Image();
  img.onload = () => {
    const cellW = Math.floor(img.width / 2);
    const cellH = Math.floor(img.height / 4);
    if (cellW <= 0 || cellH <= 0) return;

    const extractCell = (col: number, row: number): string => {
      const [c, ctx] = makeCanvas(cellW, cellH);
      ctx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, cellW, cellH);
      const imgData = ctx.getImageData(0, 0, cellW, cellH);
      const d = imgData.data;

      let minX = cellW;
      let minY = cellH;
      let maxX = -1;
      let maxY = -1;

      for (let py = 0; py < cellH; py++) {
        for (let px = 0; px < cellW; px++) {
          const i = (py * cellW + px) * 4;
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          // Remove pure chroma-key blue background & suppress edge blue spill
          if (b > 135 && b > r * 1.45 && b > g * 1.45 && r < 110 && g < 110) {
            d[i + 3] = 0;
          } else {
            if (b > Math.max(r, g) + 35 && r < 120) {
              d[i + 2] = Math.max(r, g);
            }
            if (d[i + 3] > 20) {
              if (px < minX) minX = px;
              if (py < minY) minY = py;
              if (px > maxX) maxX = px;
              if (py > maxY) maxY = py;
            }
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);

      if (maxX <= minX || maxY <= minY) return c.toDataURL();

      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;
      const [outC, outCtx] = makeCanvas(cropW + 4, cropH + 4);
      outCtx.imageSmoothingEnabled = false;
      outCtx.drawImage(c, minX, minY, cropW, cropH, 2, 2, cropW, cropH);
      return outC.toDataURL();
    };

    onLoaded([
      fistsFallbackUrl,
      extractCell(0, 0), // Pistol
      extractCell(0, 1), // Machine Gun
      extractCell(0, 2), // Rocket Launcher
      extractCell(0, 3), // Flamethrower
    ]);
  };
  img.src = '/assets/aistudio/image_1f2aac61.png';
}

interface SpriteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CARS1_SPRITES: Record<string, SpriteRect> = {
  sports: { x: 721, y: 552, w: 37, h: 59 },   // Mint/Teal Sports Coupe
  super: { x: 419, y: 553, w: 33, h: 58 },    // Hot-Pink Supercar
  fastback: { x: 385, y: 149, w: 37, h: 54 }, // Silver Coupe
  muscle: { x: 418, y: 6, w: 33, h: 62 },     // Olive Classic Muscle
  taxi: { x: 644, y: 209, w: 32, h: 63 },     // Yellow Liberty Cab
  police: { x: 341, y: 7, w: 33, h: 60 },     // White & Blue Police Cruiser
  van: { x: 601, y: 207, w: 31, h: 64 },      // Blue Cargo Van
  bus: { x: 16, y: 353, w: 37, h: 122 },      // Blue & Silver Transit Bus
};

function loadVehiclesFromSheet(
  vehicleAtlas: THREE.CanvasTexture,
  cellAssignments: Map<string, { col: number; row: number }>,
  vehicleDoorColors: Map<string, number>
) {
  const img = new Image();
  img.onload = () => {
    const atlasCanvas = vehicleAtlas.image as HTMLCanvasElement;
    const dctx = atlasCanvas.getContext('2d');
    if (!dctx) return;

    const cellW = 256;
    const cellH = 128;
    const pad = 4;
    const innerW = cellW - pad * 2;
    const innerH = cellH - pad * 2;

    for (const [archId, rect] of Object.entries(CARS1_SPRITES)) {
      const slot = cellAssignments.get(archId);
      if (!slot) continue;

      const [cropCanvas, cropCtx] = makeCanvas(rect.w, rect.h);
      cropCtx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      const imgData = cropCtx.getImageData(0, 0, rect.w, rect.h);
      const d = imgData.data;

      // Edge-seeded flood fill to remove #000000 sheet background while keeping dark car windshields & tires opaque
      const total = rect.w * rect.h;
      const visited = new Uint8Array(total);
      const queue: number[] = [];
      const isBg = (idx: number) => {
        const p = idx * 4;
        return d[p] < 24 && d[p + 1] < 24 && d[p + 2] < 24;
      };

      for (let x = 0; x < rect.w; x++) {
        const top = x;
        const bot = (rect.h - 1) * rect.w + x;
        if (isBg(top) && !visited[top]) {
          visited[top] = 1;
          queue.push(top);
        }
        if (isBg(bot) && !visited[bot]) {
          visited[bot] = 1;
          queue.push(bot);
        }
      }
      for (let y = 0; y < rect.h; y++) {
        const left = y * rect.w;
        const right = y * rect.w + rect.w - 1;
        if (isBg(left) && !visited[left]) {
          visited[left] = 1;
          queue.push(left);
        }
        if (isBg(right) && !visited[right]) {
          visited[right] = 1;
          queue.push(right);
        }
      }

      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        d[cur * 4 + 3] = 0;
        const cx = cur % rect.w;
        const cy = (cur - cx) / rect.w;
        if (cx > 0) {
          const n = cur - 1;
          if (!visited[n] && isBg(n)) {
            visited[n] = 1;
            queue.push(n);
          }
        }
        if (cx < rect.w - 1) {
          const n = cur + 1;
          if (!visited[n] && isBg(n)) {
            visited[n] = 1;
            queue.push(n);
          }
        }
        if (cy > 0) {
          const n = cur - rect.w;
          if (!visited[n] && isBg(n)) {
            visited[n] = 1;
            queue.push(n);
          }
        }
        if (cy < rect.h - 1) {
          const n = cur + rect.w;
          if (!visited[n] && isBg(n)) {
            visited[n] = 1;
            queue.push(n);
          }
        }
      }

      cropCtx.putImageData(imgData, 0, 0);

      // Draw rotated -90deg CCW onto vehicleAtlas cell so front (+Y in sheet) faces +X (angle = 0)
      const ox = slot.col * cellW;
      const oy = slot.row * cellH;
      dctx.clearRect(ox, oy, cellW, cellH);
      dctx.save();
      dctx.imageSmoothingEnabled = false;
      dctx.translate(ox + cellW * 0.5, oy + cellH * 0.5);
      dctx.rotate(-Math.PI * 0.5);
      dctx.drawImage(cropCanvas, -innerH * 0.5, -innerW * 0.5, innerH, innerW);
      dctx.restore();

      // Sample exact painted side-door color near center-side of the drawn car sprite
      const sampleX = ox + Math.floor(cellW * 0.5);
      const cellPixels = dctx.getImageData(sampleX - 4, oy, 9, Math.floor(cellH * 0.4)).data;
      let pickedColor: number | null = null;
      for (let sy = 4; sy < Math.floor(cellH * 0.4); sy++) {
        const pi = (sy * 9 + 4) * 4;
        const a = cellPixels[pi + 3];
        const r = cellPixels[pi];
        const g = cellPixels[pi + 1];
        const b = cellPixels[pi + 2];
        if (a > 210 && r + g + b > 75) {
          pickedColor = (r << 16) | (g << 8) | b;
          break;
        }
      }
      if (pickedColor !== null) {
        vehicleDoorColors.set(archId, pickedColor);
      }
    }

    vehicleAtlas.magFilter = THREE.NearestFilter;
    vehicleAtlas.needsUpdate = true;
  };
  img.src = '/assets/aistudio/cars1_e2621cfa.png';
}

export function createGameTextureBundle(maxAniso: number): GameTextureBundle {
  const atlas = buildCityAtlas(maxAniso);

  // Pack all vehicles + wreck into a single 1024x384 (4x3 of 256x128 cells) GPU atlas
  const atlasW = 1024;
  const atlasH = 384;
  const cellW = 256;
  const cellH = 128;
  const pad = 4;
  const [vCanvas, vCtx] = makeCanvas(atlasW, atlasH);
  vCtx.clearRect(0, 0, atlasW, atlasH);

  const vehicleAtlasUVs = new Map<string, [number, number, number, number]>();
  const cellAssignments = new Map<string, { col: number; row: number }>();
  const vehicleDoorColors = new Map<string, number>();

  const archList = Object.values(VehicleArchetypes);
  let cellIdx = 0;
  const registerCell = (key: string, spriteCanvas: HTMLCanvasElement) => {
    const col = cellIdx & 3;
    const row = cellIdx >> 2;
    cellIdx++;
    const ox = col * cellW;
    const oy = row * cellH;
    vCtx.drawImage(spriteCanvas, ox + pad, oy + pad, cellW - pad * 2, cellH - pad * 2);
    cellAssignments.set(key, { col, row });

    const u0 = (ox + pad) / atlasW;
    const uw = (cellW - pad * 2) / atlasW;
    // Canvas Y=0 is top; Three.js flipY=true maps bottom=0, top=1
    const v0 = 1 - (oy + cellH - pad) / atlasH;
    const vh = (cellH - pad * 2) / atlasH;
    vehicleAtlasUVs.set(key, [u0, v0, uw, vh]);
  };

  for (const arch of archList) {
    registerCell(arch.id, buildVehicleSpriteCanvas(arch, false));
    const baseHex = arch.style === 'police' ? '#e8edf5' : arch.primaryColor;
    vehicleDoorColors.set(arch.id, parseInt(baseHex.slice(1), 16));
  }
  registerCell('wreck', buildVehicleSpriteCanvas(archList[0], true));
  vehicleDoorColors.set('wreck', 0x222225);

  const vehicleAtlas = configureTexture(vCanvas, maxAniso, false);
  loadVehiclesFromSheet(vehicleAtlas, cellAssignments, vehicleDoorColors);

  const trees = buildTreeTextures(maxAniso);

  return {
    cityAtlas: atlas.texture,
    getAtlasUV: atlas.getUV,
    getRoadStripUV: atlas.getRoadStripUV,
    landmarkAtlas: buildLandmarkAtlas(maxAniso),
    vehicleAtlas,
    vehicleAtlasUVs,
    treeTexture: trees.canopy,
    treeShadowTexture: trees.shadow,
    pedAtlas: buildPedAtlas(maxAniso),
    particleAtlas: buildParticleAtlas(maxAniso),
    sirenGlowTexture: buildSirenGlowTexture(maxAniso),
    decalAtlas: buildDecalAtlas(maxAniso),
    payphoneTexture: buildPayphoneTexture(maxAniso),
    doorTexture: buildDoorTexture(maxAniso),
    vehicleDoorColors,
    weaponIconUrls: buildWeaponIcons(),
  };
}
