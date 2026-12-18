export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface OBBEntity {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export interface CircleCollision {
  x: number;
  y: number;
  nx: number;
  ny: number;
  pen: number;
}

export interface OBBCollision {
  nx: number;
  ny: number;
  pen: number;
  contactX: number;
  contactY: number;
}

export const Physics = {
  resolveCircleAABB(
    cx: number,
    cy: number,
    r: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number
  ): CircleCollision | null {
    const nearX = clamp(cx, rx, rx + rw);
    const nearY = clamp(cy, ry, ry + rh);
    const dx = cx - nearX;
    const dy = cy - nearY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= r * r) return null;

    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;
      const pen = r - dist;
      return { x: cx + nx * pen, y: cy + ny * pen, nx, ny, pen };
    }

    const left = cx - rx;
    const right = rx + rw - cx;
    const top = cy - ry;
    const bottom = ry + rh - cy;
    const minEdge = Math.min(left, right, top, bottom);
    if (minEdge === left) return { x: rx - r, y: cy, nx: -1, ny: 0, pen: left + r };
    if (minEdge === right) return { x: rx + rw + r, y: cy, nx: 1, ny: 0, pen: right + r };
    if (minEdge === top) return { x: cx, y: ry - r, nx: 0, ny: -1, pen: top + r };
    return { x: cx, y: ry + rh + r, nx: 0, ny: 1, pen: bottom + r };
  },

  resolveCircleOBB(cx: number, cy: number, r: number, obb: OBBEntity): CircleCollision | null {
    const cos = Math.cos(obb.angle);
    const sin = Math.sin(obb.angle);
    const dx = cx - obb.x;
    const dy = cy - obb.y;

    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;

    const hw = obb.length * 0.5;
    const hh = obb.width * 0.5;
    const nearX = clamp(lx, -hw, hw);
    const nearY = clamp(ly, -hh, hh);

    const ldx = lx - nearX;
    const ldy = ly - nearY;
    const distSq = ldx * ldx + ldy * ldy;
    if (distSq >= r * r) return null;

    let lnx = 0;
    let lny = 0;
    let pen = 0;

    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      lnx = ldx / dist;
      lny = ldy / dist;
      pen = r - dist;
    } else {
      const left = lx + hw;
      const right = hw - lx;
      const top = ly + hh;
      const bottom = hh - ly;
      const m = Math.min(left, right, top, bottom);
      if (m === left) { lnx = -1; pen = left + r; }
      else if (m === right) { lnx = 1; pen = right + r; }
      else if (m === top) { lny = -1; pen = top + r; }
      else { lny = 1; pen = bottom + r; }
    }

    const nx = lnx * cos - lny * sin;
    const ny = lnx * sin + lny * cos;
    return { x: cx + nx * pen, y: cy + ny * pen, nx, ny, pen };
  },

  getOBBCorners(x: number, y: number, length: number, width: number, angle: number) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hl = length * 0.5;
    const hw = width * 0.5;
    const fx = cos * hl;
    const fy = sin * hl;
    const rx = -sin * hw;
    const ry = cos * hw;
    return [
      { x: x + fx - rx, y: y + fy - ry },
      { x: x + fx + rx, y: y + fy + ry },
      { x: x - fx + rx, y: y - fy + ry },
      { x: x - fx - rx, y: y - fy - ry },
    ];
  },

  resolveOBBAABB(obb: OBBEntity, rx: number, ry: number, rw: number, rh: number): OBBCollision | null {
    const acx = rx + rw * 0.5;
    const acy = ry + rh * 0.5;
    const ahw = rw * 0.5;
    const ahh = rh * 0.5;

    const cos = Math.cos(obb.angle);
    const sin = Math.sin(obb.angle);
    const hl = obb.length * 0.5;
    const hw = obb.width * 0.5;

    const axes = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: cos, y: sin },
      { x: -sin, y: cos },
    ];

    const diffX = obb.x - acx;
    const diffY = obb.y - acy;

    let minOverlap = Infinity;
    let bestAxisX = 0;
    let bestAxisY = 0;

    for (let i = 0; i < 4; i++) {
      const ax = axes[i].x;
      const ay = axes[i].y;

      const rOBB = Math.abs(ax * cos + ay * sin) * hl + Math.abs(-ax * sin + ay * cos) * hw;
      const rAABB = Math.abs(ax) * ahw + Math.abs(ay) * ahh;
      const dist = Math.abs(diffX * ax + diffY * ay);
      const overlap = rOBB + rAABB - dist;
      if (overlap <= 0) return null;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        const sign = diffX * ax + diffY * ay < 0 ? -1 : 1;
        bestAxisX = ax * sign;
        bestAxisY = ay * sign;
      }
    }

    return {
      nx: bestAxisX,
      ny: bestAxisY,
      pen: minOverlap,
      contactX: obb.x - bestAxisX * (hw * 0.8),
      contactY: obb.y - bestAxisY * (hw * 0.8),
    };
  },

  resolveOBBOBB(a: OBBEntity, b: OBBEntity): OBBCollision | null {
    const acos = Math.cos(a.angle);
    const asin = Math.sin(a.angle);
    const bcos = Math.cos(b.angle);
    const bsin = Math.sin(b.angle);

    const ahl = a.length * 0.5;
    const ahw = a.width * 0.5;
    const bhl = b.length * 0.5;
    const bhw = b.width * 0.5;

    const axes = [
      { x: acos, y: asin },
      { x: -asin, y: acos },
      { x: bcos, y: bsin },
      { x: -bsin, y: bcos },
    ];

    const diffX = a.x - b.x;
    const diffY = a.y - b.y;

    let minOverlap = Infinity;
    let bestAxisX = 0;
    let bestAxisY = 0;

    for (let i = 0; i < 4; i++) {
      const ax = axes[i].x;
      const ay = axes[i].y;

      const rA = Math.abs(ax * acos + ay * asin) * ahl + Math.abs(-ax * asin + ay * acos) * ahw;
      const rB = Math.abs(ax * bcos + ay * bsin) * bhl + Math.abs(-ax * bsin + ay * bcos) * bhw;
      const dist = Math.abs(diffX * ax + diffY * ay);
      const overlap = rA + rB - dist;
      if (overlap <= 0) return null;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        const sign = diffX * ax + diffY * ay < 0 ? -1 : 1;
        bestAxisX = ax * sign;
        bestAxisY = ay * sign;
      }
    }

    return {
      nx: bestAxisX,
      ny: bestAxisY,
      pen: minOverlap,
      contactX: (a.x + b.x) * 0.5,
      contactY: (a.y + b.y) * 0.5,
    };
  },
};

export function distToSegmentSquared(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) {
    const rx = px - x1;
    const ry = py - y1;
    return rx * rx + ry * ry;
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const rx = px - projX;
  const ry = py - projY;
  return rx * rx + ry * ry;
}
