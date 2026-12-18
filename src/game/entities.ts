import { CityMap } from './cityMap';
import { clamp, lerp, normalizeAngle, Physics } from './math';
import { SoundFX } from './audio';
import {
  Config,
  Decal,
  DIR_VECS,
  Particle,
  TileType,
  VehicleArchetype,
  VehicleArchetypes,
  WeaponDef,
  Weapons,
} from './types';

export class InputManager {
  keys = new Set<string>();
  justPressed = new Set<string>();
  canvasClickRequested = false;
  mouseLeftDown = false;
  wheelStep = 0;

  constructor() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('blur', this._onBlur);
  }

  private _onKeyDown = (e: KeyboardEvent) => {
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'NumpadEnter'].includes(
        e.code
      )
    ) {
      e.preventDefault();
    }
    if (!this.keys.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.keys.add(e.code);
  };

  private _onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private _onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
  };

  private _onBlur = () => {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseLeftDown = false;
    this.canvasClickRequested = false;
  };

  bindCanvas(canvas: HTMLCanvasElement) {
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.canvasClickRequested = true;
        this.mouseLeftDown = true;
      }
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (Math.abs(e.deltaY) > 2) {
          this.wheelStep += e.deltaY > 0 ? 1 : -1;
        }
      },
      { passive: false }
    );
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('blur', this._onBlur);
  }

  isDown(code: string) {
    return this.keys.has(code);
  }

  consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  consumeWheelStep(): number {
    const s = this.wheelStep;
    this.wheelStep = 0;
    return s;
  }

  clearFramePresses() {
    this.justPressed.clear();
    this.canvasClickRequested = false;
  }

  getTankThrottle(): number {
    let t = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) t += 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) t -= 1;
    return t;
  }

  getTankSteer(): number {
    let s = 0;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) s -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) s += 1;
    return s;
  }

  isSprintDown(): boolean {
    return this.isDown('ShiftLeft') || this.isDown('ShiftRight');
  }

  isHandbrakeDown(): boolean {
    return this.isDown('Space');
  }

  isFireDown(): boolean {
    return (
      this.mouseLeftDown ||
      this.isDown('ControlLeft') ||
      this.isDown('ControlRight') ||
      this.isDown('KeyJ')
    );
  }

  consumeInteract(): boolean {
    return this.consumePress('KeyF') || this.consumePress('Enter') || this.consumePress('NumpadEnter');
  }

  consumeShoot(): boolean {
    const clicked = this.canvasClickRequested;
    this.canvasClickRequested = false;
    return (
      clicked ||
      this.consumePress('ControlLeft') ||
      this.consumePress('ControlRight') ||
      this.consumePress('KeyJ')
    );
  }

  consumeHorn(): boolean {
    return this.consumePress('KeyH');
  }

  consumeBomb(): boolean {
    return this.consumePress('KeyB');
  }
}

export class ParticleSystem {
  particles: Particle[] = [];
  private maxParticles = 320;

  spawn(p: Particle) {
    if (this.particles.length >= this.maxParticles) {
      this.particles[0] = this.particles[this.particles.length - 1];
      this.particles.pop();
    }
    this.particles.push(p);
  }

  emitSparks(x: number, y: number, nx: number, ny: number, count = 8, speedScale = 1) {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const ang = baseAngle + (Math.random() - 0.5) * 1.4;
      const spd = (80 + Math.random() * 190) * speedScale;
      this.spawn({
        kind: 'spark',
        x,
        y,
        z: 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 40 + Math.random() * 60,
        size: 6 + Math.random() * 5,
        endSize: 1,
        life: 0.18 + Math.random() * 0.2,
        maxLife: 0.38,
        rot: Math.random() * Math.PI * 2,
        vRot: 0,
        color: Math.random() < 0.5 ? 0xfef08a : 0xfb923c,
        spriteIndex: 10,
      });
    }
  }

  emitBloodBurst(x: number, y: number, vx: number, vy: number) {
    const baseAng = Math.atan2(vy, vx);
    for (let i = 0; i < 7; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 2.2;
      const spd = 40 + Math.random() * 125;
      this.spawn({
        kind: 'blood',
        x,
        y,
        z: 5,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 20,
        size: 8 + Math.random() * 5,
        endSize: 3,
        life: 0.24 + Math.random() * 0.16,
        maxLife: 0.4,
        rot: Math.random() * Math.PI * 2,
        vRot: 0,
        color: 0xdc2626,
        spriteIndex: 11,
      });
    }
  }

  emitSmoke(x: number, y: number, vx = 0, vy = 0, size = 18, z = 12) {
    this.spawn({
      kind: 'smoke',
      x,
      y,
      z,
      vx: vx + (Math.random() - 0.5) * 20,
      vy: vy + (Math.random() - 0.5) * 20,
      vz: 28 + Math.random() * 22,
      size,
      endSize: size * 2.3,
      life: 0.5 + Math.random() * 0.32,
      maxLife: 0.82,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 2,
      color: 0xffffff,
      spriteIndex: 9,
    });
  }

  emitFire(x: number, y: number, z = 10, size = 24) {
    this.spawn({
      kind: 'fire',
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 14,
      z,
      vx: (Math.random() - 0.5) * 26,
      vy: (Math.random() - 0.5) * 26,
      vz: 36 + Math.random() * 28,
      size,
      endSize: size * 0.65,
      life: 0.24 + Math.random() * 0.16,
      maxLife: 0.4,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 6,
      color: 0xffffff,
      spriteIndex: 8,
    });
  }

  emitExplosion(x: number, y: number, radius = 135) {
    // 1. Expanding warm blast ring (short flash)
    this.spawn({
      kind: 'ring',
      x,
      y,
      z: 6,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 28,
      endSize: radius * 1.7,
      life: 0.24,
      maxLife: 0.24,
      rot: 0,
      vRot: 0,
      color: 0xffffff,
      spriteIndex: 13,
    });

    // 2. Primary volumetric billowing GTA cauliflower fireball (8-frame animated atlas)
    const mainLife = 0.82;
    this.spawn({
      kind: 'fire',
      x,
      y,
      z: 18,
      vx: 0,
      vy: 0,
      vz: 14,
      size: radius * 0.62,
      endSize: radius * 1.52,
      life: mainLife,
      maxLife: mainLife,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.9,
      color: 0xffffff,
      spriteIndex: 0,
      animFrames: 8,
    });

    // 3. Three secondary churning volumetric cauliflower lobes around the core
    const baseAng = Math.random() * Math.PI * 2;
    for (let i = 0; i < 3; i++) {
      const ang = baseAng + i * ((Math.PI * 2) / 3) + (Math.random() - 0.5) * 0.4;
      const spd = 42 + Math.random() * 48;
      const lobeLife = 0.66 + Math.random() * 0.2;
      this.spawn({
        kind: 'fire',
        x: x + Math.cos(ang) * 14,
        y: y + Math.sin(ang) * 14,
        z: 15 + i * 2,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 18 + Math.random() * 14,
        size: radius * 0.42,
        endSize: radius * 0.96,
        life: lobeLife,
        maxLife: lobeLife,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 1.6,
        color: 0xffffff,
        spriteIndex: 0,
        animFrames: 8,
      });
    }

    // 4. Flying crate & metal debris chunks (lightweight count for zero fillrate lag)
    for (let i = 0; i < 5; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * 210;
      this.spawn({
        kind: 'debris',
        x,
        y,
        z: 12,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 90 + Math.random() * 95,
        size: 12 + Math.random() * 7,
        endSize: 10,
        life: 0.5 + Math.random() * 0.3,
        maxLife: 0.8,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        color: 0xffffff,
        spriteIndex: 12,
      });
    }

    // 5. Incandescent sparks
    this.emitSparks(x, y, 1, 0, 5, 1.45);
  }

  updateFixed(dt: number) {
    const arr = this.particles;
    for (let i = arr.length - 1; i >= 0; i--) {
      const p = arr[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(2, p.z + p.vz * dt);
      if (p.kind === 'debris') {
        p.vz -= 260 * dt;
        const drag = Math.exp(-2.8 * dt);
        p.vx *= drag;
        p.vy *= drag;
      } else {
        const drag = Math.exp(-4.5 * dt);
        p.vx *= drag;
        p.vy *= drag;
      }
      p.rot += p.vRot * dt;
      p.life -= dt;
      if (p.life <= 0) {
        const last = arr.length - 1;
        if (i !== last) arr[i] = arr[last];
        arr.pop();
      }
    }
  }
}

export class DecalBuffer {
  decals: Decal[] = [];
  private maxDecals = 900;
  dirty = false;

  add(d: Decal) {
    if (this.decals.length >= this.maxDecals) {
      this.decals.shift();
    }
    this.decals.push(d);
    this.dirty = true;
  }

  clear() {
    this.decals.length = 0;
    this.dirty = true;
  }
}

export interface PopupItem {
  x: number;
  y: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export class FloatingPopupSystem {
  items: PopupItem[] = [];

  spawn(x: number, y: number, text: string, color = '#facc15', scale = 1.0) {
    this.items.push({ x, y, text, color, scale, life: 1.05, maxLife: 1.05 });
  }

  updateFixed(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i];
      p.y -= 28 * dt;
      p.life -= dt;
      if (p.life <= 0) this.items.splice(i, 1);
    }
  }
}

export class Vehicle {
  id: number;
  archetype: VehicleArchetype;
  name: string;
  category: string;
  length: number;
  width: number;
  height: number;
  mass: number;
  x: number;
  y: number;
  angle: number;
  vx = 0;
  vy = 0;
  angularVel = 0;
  driver: Player | null = null;
  isSkidding = false;
  prevRearX: number | null = null;
  prevRearY: number | null = null;

  maxHp: number;
  hp: number;
  burnTimer = 2.0;
  wrecked = false;
  lastDamagedByPlayer = false;
  smokeTimer = 0;
  fireTimer = 0;

  // AI & Door State
  isAI = false;
  isPoliceAI = false;
  policeCrewExited = false;
  hasDriver = false;
  isBeingStolen = false;
  doorSide: -1 | 1 = -1;
  doorOpen = 0;
  doorExitTimer = 0;
  isMissionTarget = false;
  aiDir = 0;
  aiTileC = 0;
  aiTileR = 0;
  aiTargetX = 0;
  aiTargetY = 0;
  aiCruiseSpeed = 195;
  aiSwerveDir = 0;
  aiSwerveTimer = 0;
  aiBlockedTime = 0;
  aiReverseTimer = 0;
  aiHonkCooldown = 0;
  aiWaypointTimer = 0;
  honkTimer = 0;
  tintR = 1;
  tintG = 1;
  tintB = 1;
  hasBomb = false;

  constructor(id: number, archetype: VehicleArchetype, x: number, y: number, angle: number) {
    this.id = id;
    this.archetype = archetype;
    this.name = archetype.name;
    this.category = archetype.category;
    this.length = archetype.length;
    this.width = archetype.width;
    this.height = archetype.height;
    this.mass = archetype.mass;
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.maxHp = Math.round(105 * Math.sqrt(archetype.mass));
    this.hp = this.maxHp;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }

  applyArchetype(arch: VehicleArchetype) {
    this.archetype = arch;
    this.name = arch.name;
    this.category = arch.category;
    this.length = arch.length;
    this.width = arch.width;
    this.height = arch.height;
    this.mass = arch.mass;
  }

  resetHealth() {
    this.maxHp = Math.round(105 * Math.sqrt(this.archetype.mass));
    this.hp = this.maxHp;
    this.burnTimer = 2.0;
    this.wrecked = false;
    this.lastDamagedByPlayer = false;
    this.policeCrewExited = false;
    this.hasDriver = false;
    this.isBeingStolen = false;
    this.doorOpen = 0;
    this.doorExitTimer = 0;
    this.tintR = 1;
    this.tintG = 1;
    this.tintB = 1;
    this.hasBomb = false;
  }

  applyDamage(amount: number, byPlayer = false) {
    if (this.wrecked || amount <= 0) return;
    this.hp = Math.max(0, this.hp - amount);
    if (byPlayer) this.lastDamagedByPlayer = true;
  }

  configureAI(c: number, r: number, dir: number, cityMap: CityMap) {
    this.isAI = true;
    this.isPoliceAI = false;
    this.isMissionTarget = false;
    this.driver = null;
    this.resetHealth();
    this.hasDriver = true;
    const prefMask = cityMap.getPreferredDirMask(c, r);
    if ((prefMask & (1 << dir)) === 0) {
      for (let d = 0; d < 4; d++) {
        if (prefMask & (1 << d)) {
          dir = d;
          break;
        }
      }
    }
    this.aiDir = dir;
    this.aiTileC = c;
    this.aiTileR = r;
    const dv = DIR_VECS[dir];
    const ts = cityMap.tileSize;
    this.x = (c + 0.5) * ts - dv.dy * Config.LANE_OFFSET;
    this.y = (r + 0.5) * ts + dv.dx * Config.LANE_OFFSET;
    this.angle = dv.angle;
    this.aiCruiseSpeed = Math.min(this.archetype.maxSpeed * 0.48, 136 + Math.random() * 52);
    this.vx = dv.dx * this.aiCruiseSpeed * 0.65;
    this.vy = dv.dy * this.aiCruiseSpeed * 0.65;
    this.prevRearX = null;
    this.prevRearY = null;
    this._advanceAIWaypoint(cityMap);
  }

  configurePoliceChase(c: number, r: number, dir: number, cityMap: CityMap) {
    this.applyArchetype(VehicleArchetypes.POLICE);
    this.configureAI(c, r, dir, cityMap);
    this.isPoliceAI = true;
    this.hasDriver = true;
    this.aiCruiseSpeed = this.archetype.maxSpeed * 0.96;
  }

  private _snapAIToCurrentTile(cityMap: CityMap) {
    const ts = cityMap.tileSize;
    const curC = clamp(Math.floor(this.x / ts), 1, cityMap.cols - 2);
    const curR = clamp(Math.floor(this.y / ts), 1, cityMap.rows - 2);
    const prefMask = cityMap.getPreferredDirMask(curC, curR);
    let bestDir = this.aiDir;
    let bestScore = -Infinity;
    for (let d = 0; d < 4; d++) {
      const dv = DIR_VECS[d];
      if (!cityMap.isRoadTile(curC + dv.dx, curR + dv.dy)) continue;
      let align = Math.cos(this.angle) * dv.dx + Math.sin(this.angle) * dv.dy;
      if (prefMask & (1 << d)) align += 0.65;
      if (align > bestScore) {
        bestScore = align;
        bestDir = d;
      }
    }
    this.aiTileC = curC;
    this.aiTileR = curR;
    this.aiDir = bestDir;
    this._advanceAIWaypoint(cityMap);
  }

  private _advanceAIWaypoint(cityMap: CityMap) {
    const dv = DIR_VECS[this.aiDir];
    let nc = this.aiTileC + dv.dx;
    let nr = this.aiTileR + dv.dy;
    const ts = cityMap.tileSize;

    if (!cityMap.isRoadTile(nc, nr)) {
      nc = clamp(Math.floor(this.x / ts), 1, cityMap.cols - 2);
      nr = clamp(Math.floor(this.y / ts), 1, cityMap.rows - 2);
    }

    const validNext: number[] = [];
    const preferredNext: number[] = [];
    const revDir = (this.aiDir + 2) % 4;
    for (let d = 0; d < 4; d++) {
      if (d === revDir) continue;
      const v = DIR_VECS[d];
      const tc = nc + v.dx;
      const tr = nr + v.dy;
      if (cityMap.isRoadTile(tc, tr)) {
        validNext.push(d);
        if (cityMap.getPreferredDirMask(tc, tr) & (1 << d)) {
          preferredNext.push(d);
        }
      }
    }

    const pool = preferredNext.length > 0 ? preferredNext : validNext;
    let nextDir = this.aiDir;
    if (pool.length > 0) {
      if (pool.includes(this.aiDir) && (pool.length === 1 || Math.random() < 0.78)) {
        nextDir = this.aiDir;
      } else {
        nextDir = pool[Math.floor(Math.random() * pool.length)];
      }
    } else {
      nextDir = revDir;
    }

    this.aiTileC = nc;
    this.aiTileR = nr;
    this.aiDir = nextDir;
    this.aiWaypointTimer = 0;
    const ndv = DIR_VECS[nextDir];
    this.aiTargetX = (nc + 0.5) * ts - ndv.dy * Config.LANE_OFFSET;
    this.aiTargetY = (nr + 0.5) * ts + ndv.dx * Config.LANE_OFFSET;
  }

  private _advancePoliceWaypoint(cityMap: CityMap, px: number, py: number) {
    const ts = cityMap.tileSize;
    const curC = clamp(Math.floor(this.x / ts), 1, cityMap.cols - 2);
    const curR = clamp(Math.floor(this.y / ts), 1, cityMap.rows - 2);

    let bestDir = this.aiDir;
    let bestScore = Infinity;

    for (let d = 0; d < 4; d++) {
      const dv = DIR_VECS[d];
      const nc = curC + dv.dx;
      const nr = curR + dv.dy;
      if (!cityMap.isRoadTile(nc, nr)) continue;

      const wx = (nc + 0.5) * ts;
      const wy = (nr + 0.5) * ts;
      let score = Math.hypot(wx - px, wy - py);
      if (d === (this.aiDir + 2) % 4) score += 110;
      if (score < bestScore) {
        bestScore = score;
        bestDir = d;
      }
    }

    this.aiDir = bestDir;
    this.aiWaypointTimer = 0;
    const dv = DIR_VECS[bestDir];
    this.aiTileC = curC + dv.dx;
    this.aiTileR = curR + dv.dy;
    this.aiTargetX = (this.aiTileC + 0.5) * ts - dv.dy * (Config.LANE_OFFSET * 0.45);
    this.aiTargetY = (this.aiTileR + 0.5) * ts + dv.dx * (Config.LANE_OFFSET * 0.45);
  }

  private _computePoliceControls(
    dt: number,
    cityMap: CityMap,
    player: Player,
    wantedLevel: number
  ): { throttle: number; steer: number; handbrake: boolean } {
    if (this.policeCrewExited) {
      return { throttle: 0, steer: 0, handbrake: true };
    }

    const px = player.activeX;
    const py = player.activeY;
    const directDist = Math.hypot(px - this.x, py - this.y);
    const maxWanted = wantedLevel >= 4;

    if (this.aiReverseTimer > 0) {
      this.aiReverseTimer -= dt;
      return { throttle: -1, steer: this.aiSwerveDir || 1, handbrake: false };
    }

    if (this.speed < 24 && (maxWanted || directDist > 135)) {
      this.aiBlockedTime += dt;
      if (this.aiBlockedTime > 0.75) {
        this.aiBlockedTime = 0;
        this.aiReverseTimer = 0.55;
        this.aiSwerveDir = Math.random() < 0.5 ? -1 : 1;
        return { throttle: -1, steer: this.aiSwerveDir, handbrake: false };
      }
    } else {
      this.aiBlockedTime = Math.max(0, this.aiBlockedTime - dt * 1.5);
    }

    const useDirect = directDist < 260;
    let tx = px + (player.vehicle && maxWanted ? player.vehicle.vx * 0.28 : 0);
    let ty = py + (player.vehicle && maxWanted ? player.vehicle.vy * 0.28 : 0);

    if (!useDirect) {
      this.aiWaypointTimer += dt;
      const dWp = Math.hypot(this.aiTargetX - this.x, this.aiTargetY - this.y);
      const dv = DIR_VECS[this.aiDir];
      const passed = (this.x - this.aiTargetX) * dv.dx + (this.y - this.aiTargetY) * dv.dy > 4;
      if (dWp < 28 || (passed && dWp < 58) || this.aiWaypointTimer > 1.8) {
        this._advancePoliceWaypoint(cityMap, px, py);
      }
      tx = this.aiTargetX;
      ty = this.aiTargetY;
    }

    const desiredAngle = Math.atan2(ty - this.y, tx - this.x);
    const diff = normalizeAngle(desiredAngle - this.angle);
    const steer = directDist < 110 && !maxWanted ? clamp(diff * 1.4, -0.6, 0.6) : clamp(diff * 2.2, -1, 1);

    // At max wanted level (4), cops aggressively intercept / ram
    if (maxWanted) {
      const handbrake = Math.abs(diff) > 1.25 && this.speed > 170;
      const throttle = Math.abs(diff) > 2.2 ? -0.4 : Math.abs(diff) > 0.9 ? 0.55 : 1;
      return { throttle, steer, handbrake };
    }

    // Below max wanted level, gradually slow down as they approach the player and stop nearby to exit
    if (directDist < 105) {
      // Stopped close enough without smashing into the player
      const fx = Math.cos(this.angle);
      const fy = Math.sin(this.angle);
      const fwdSpd = this.vx * fx + this.vy * fy;
      if (Math.abs(fwdSpd) > 18) {
        return { throttle: fwdSpd > 0 ? -0.9 : 0.4, steer, handbrake: true };
      }
      return { throttle: 0, steer: 0, handbrake: true };
    }

    if (directDist < 260) {
      const desiredCap = clamp((directDist - 95) * 1.85, 0, this.archetype.maxSpeed * 0.65);
      if (this.speed > desiredCap + 18) {
        return { throttle: -0.75, steer, handbrake: this.speed > 210 && directDist < 165 };
      }
      if (this.speed > desiredCap) {
        return { throttle: 0, steer, handbrake: false };
      }
      const gentleThrottle = directDist < 155 ? 0.42 : 0.72;
      return { throttle: Math.abs(diff) > 1.1 ? 0.35 : gentleThrottle, steer, handbrake: false };
    }

    const handbrake = Math.abs(diff) > 1.25 && this.speed > 170;
    const throttle = Math.abs(diff) > 2.2 ? -0.4 : Math.abs(diff) > 0.9 ? 0.55 : 1;
    return { throttle, steer, handbrake };
  }

  private _computeAIControls(
    dt: number,
    cityMap: CityMap,
    vehicles: Vehicle[],
    peds: Pedestrian[],
    player: Player,
    sfx: SoundFX,
    camX: number,
    camY: number
  ): { throttle: number; steer: number; handbrake: boolean } {
    const dxT = this.aiTargetX - this.x;
    const dyT = this.aiTargetY - this.y;
    const distSq = dxT * dxT + dyT * dyT;
    const dv = DIR_VECS[this.aiDir];
    // Advance when close OR once past the waypoint plane along lane heading (prevents orbiting!)
    const passedPlane = (this.x - this.aiTargetX) * dv.dx + (this.y - this.aiTargetY) * dv.dy > 4;
    this.aiWaypointTimer += dt;

    if (distSq < 28 * 28 || (passedPlane && distSq < 56 * 56)) {
      this._advanceAIWaypoint(cityMap);
    } else if (this.aiWaypointTimer > 1.8) {
      this._snapAIToCurrentTile(cityMap);
    }

    const desiredAngle = Math.atan2(this.aiTargetY - this.y, this.aiTargetX - this.x);
    const angleDiff = normalizeAngle(desiredAngle - this.angle);
    let steer = clamp(angleDiff * 2.1, -1, 1);
    let throttle = Math.abs(angleDiff) > 0.72 ? 0.34 : 0.72;

    const fx = Math.cos(this.angle);
    const fy = Math.sin(this.angle);
    const rx = -fy;
    const ry = fx;

    let blocked = false;
    let blockedByPed = false;
    let minGap = 999;

    for (let i = 0; i < vehicles.length; i++) {
      const other = vehicles[i];
      if (other === this) continue;
      const ox = other.x - this.x;
      const oy = other.y - this.y;
      if (ox * ox + oy * oy > 130 * 130) continue;

      const fwd = ox * fx + oy * fy;
      const lat = ox * rx + oy * ry;
      const safeRange = this.length * 0.5 + other.length * 0.5 + 48;
      if (fwd > 0 && fwd < safeRange && Math.abs(lat) < (this.width + other.width) * 0.58) {
        blocked = true;
        if (fwd < minGap) minGap = fwd;
      }
    }

    if (!player.vehicle) {
      const px = player.x - this.x;
      const py = player.y - this.y;
      const fwd = px * fx + py * fy;
      const lat = px * rx + py * ry;
      if (fwd > 0 && fwd < 75 && Math.abs(lat) < this.width * 0.7) {
        blocked = true;
        blockedByPed = true;
        if (fwd < minGap) minGap = fwd;
      }
    }

    let nearestNpcDist = Infinity;
    for (let i = 0; i < peds.length; i++) {
      const ped = peds[i];
      if (!ped.alive) continue;
      const ox = ped.x - this.x;
      const oy = ped.y - this.y;
      const d = Math.hypot(ox, oy);
      if (d < nearestNpcDist) nearestNpcDist = d;
      const fwd = ox * fx + oy * fy;
      const lat = ox * rx + oy * ry;
      if (fwd > 0 && fwd < 58 && Math.abs(lat) < this.width * 0.65) {
        blocked = true;
        blockedByPed = true;
        if (fwd < minGap) minGap = fwd;
        break;
      }
    }

    if (this.aiHonkCooldown > 0) this.aiHonkCooldown -= dt;
    if (this.aiSwerveTimer > 0) {
      this.aiSwerveTimer -= dt;
      steer = clamp(steer + this.aiSwerveDir * 0.52, -1, 1);
    }

    if (blocked) {
      throttle = minGap < this.length * 0.8 + 16 ? -0.35 : 0;
      this.aiBlockedTime += dt;
      if (this.aiBlockedTime > 0.6) {
        this.honkTimer = 0.35;
        if (this.aiHonkCooldown <= 0) {
          this.aiHonkCooldown = 3.6;
          // Only play horn if an NPC / player is nearby and the car is near the viewport
          const dToCam = Math.hypot(this.x - camX, this.y - camY);
          const hasNpcNearby = blockedByPed || nearestNpcDist < 58;
          if (dToCam < 200 && hasNpcNearby) {
            const vType = this.archetype.id === 'bus' ? 'bus' : this.archetype.id === 'van' ? 'truck' : this.archetype.id === 'super' ? 'porsche' : 'car';
            sfx.playHorn(0.38, vType);
          }
        }
        if (this.aiSwerveTimer <= 0 && this.aiBlockedTime > 1.2) {
          this.aiSwerveDir = Math.random() < 0.5 ? -1 : 1;
          this.aiSwerveTimer = 0.65;
          this.aiBlockedTime = 0;
        }
      }
    } else {
      this.aiBlockedTime = Math.max(0, this.aiBlockedTime - dt * 2);
      if (this.speed > this.aiCruiseSpeed) throttle = 0;
    }

    return { throttle, steer, handbrake: false };
  }

  updateFixed(
    dt: number,
    input: InputManager,
    cityMap: CityMap,
    vehicles: Vehicle[],
    peds: Pedestrian[],
    player: Player,
    sfx: SoundFX,
    camX: number,
    camY: number,
    particles: ParticleSystem,
    decals: DecalBuffer,
    wantedLevel = 0
  ) {
    if (this.honkTimer > 0) this.honkTimer -= dt;

    if (!this.isBeingStolen && this.doorExitTimer > 0) {
      this.doorExitTimer = Math.max(0, this.doorExitTimer - dt);
      this.doorOpen = Math.sin((this.doorExitTimer / 0.36) * Math.PI);
    }

    if (this.wrecked) {
      this.doorOpen = 0;
      this.isBeingStolen = false;
      this.vx *= Math.exp(-5.0 * dt);
      this.vy *= Math.exp(-5.0 * dt);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.isSkidding = false;
      this.prevRearX = null;
      this.prevRearY = null;
      return;
    }

    // Smoke when damaged (<50% HP), fire + 2s countdown at 0 HP
    if (this.hp < this.maxHp * 0.5) {
      this.smokeTimer += dt;
      const rate = this.hp <= 0 ? 0.045 : 0.11;
      if (this.smokeTimer >= rate) {
        this.smokeTimer = 0;
        const hoodX = this.x + Math.cos(this.angle) * (this.length * 0.28);
        const hoodY = this.y + Math.sin(this.angle) * (this.length * 0.28);
        particles.emitSmoke(hoodX, hoodY, this.vx * 0.15, this.vy * 0.15, 16, 12);
      }
    }

    if (this.hp <= 0) {
      this.burnTimer -= dt;
      this.fireTimer += dt;
      if (this.fireTimer >= 0.055) {
        this.fireTimer = 0;
        const hoodX = this.x + Math.cos(this.angle) * (this.length * 0.22);
        const hoodY = this.y + Math.sin(this.angle) * (this.length * 0.22);
        particles.emitFire(hoodX, hoodY, 12, 22);
      }
    }

    let throttle = 0;
    let steer = 0;
    let handbrake = false;

    if (this.isBeingStolen) {
      handbrake = true;
    } else if (this.driver) {
      throttle = input.getTankThrottle();
      steer = input.getTankSteer();
      handbrake = input.isHandbrakeDown();
    } else if (this.isPoliceAI) {
      const ai = this._computePoliceControls(dt, cityMap, player, wantedLevel);
      throttle = ai.throttle;
      steer = ai.steer;
      handbrake = ai.handbrake;
    } else if (this.isAI) {
      const ai = this._computeAIControls(dt, cityMap, vehicles, peds, player, sfx, camX, camY);
      throttle = ai.throttle;
      steer = ai.steer;
      handbrake = ai.handbrake;
    }

    const fx = Math.cos(this.angle);
    const fy = Math.sin(this.angle);
    const rx = -fy;
    const ry = fx;

    let forwardVel = this.vx * fx + this.vy * fy;
    let lateralVel = this.vx * rx + this.vy * ry;

    const a = this.archetype;
    if (this.isBeingStolen) {
      forwardVel *= Math.exp(-9.5 * dt);
      this.angularVel *= Math.exp(-12 * dt);
    } else if (this.driver || this.isAI || this.isPoliceAI) {
      if (throttle > 0) {
        forwardVel += (forwardVel < -10 ? a.brakeDecel : a.accel) * throttle * dt;
      } else if (throttle < 0) {
        forwardVel += (forwardVel > 10 ? a.brakeDecel : a.accel * 0.65) * throttle * dt;
      } else {
        forwardVel *= Math.exp(-a.drag * 1.45 * dt);
      }

      if (handbrake) {
        forwardVel *= Math.exp(-2.8 * dt);
      }
      forwardVel = clamp(forwardVel, -a.reverseSpeed, a.maxSpeed);

      const speedFactor = clamp(Math.abs(forwardVel) / 105, 0, 1);
      const reverseDir = forwardVel >= -5 ? 1 : -1;
      const steerMult = handbrake ? 1.32 : 1.0;
      const targetAngVel = steer * a.turnRate * steerMult * speedFactor * reverseDir;
      this.angularVel = lerp(this.angularVel, targetAngVel, clamp(13 * dt, 0, 1));
      this.angle = normalizeAngle(this.angle + this.angularVel * dt);
    } else {
      forwardVel *= Math.exp(-3.4 * dt);
      this.angularVel *= Math.exp(-9 * dt);
    }

    const grip = handbrake ? a.driftGrip : a.lateralGrip;
    lateralVel *= Math.exp(-grip * dt);

    const nfx = Math.cos(this.angle);
    const nfy = Math.sin(this.angle);
    const nrx = -nfy;
    const nry = nfx;

    this.vx = nfx * forwardVel + nrx * lateralVel;
    this.vy = nfy * forwardVel + nry * lateralVel;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this.x = clamp(this.x, 30, cityMap.worldWidth - 30);
    this.y = clamp(this.y, 30, cityMap.worldHeight - 30);

    const rearX = this.x - nfx * (this.length * 0.34);
    const rearY = this.y - nfy * (this.length * 0.34);

    const speed = Math.hypot(this.vx, this.vy);
    const skidding =
      (handbrake && speed > 75) || (Math.abs(lateralVel) > 65 && speed > 105);
    this.isSkidding = skidding;

    if (skidding && this.prevRearX !== null && this.prevRearY !== null) {
      const segLen = Math.hypot(rearX - this.prevRearX, rearY - this.prevRearY);
      if (segLen > 3.5 && segLen < 45) {
        decals.add({
          kind: 'skid',
          x: (rearX + this.prevRearX) * 0.5,
          y: (rearY + this.prevRearY) * 0.5,
          angle: this.angle,
          w: Math.max(8, segLen + 3),
          h: this.width * 0.72,
          alpha: 0.82,
        });
        this.prevRearX = rearX;
        this.prevRearY = rearY;
      }
    } else {
      this.prevRearX = skidding ? rearX : null;
      this.prevRearY = skidding ? rearY : null;
    }
  }
}

export class Pedestrian {
  id: number;
  x = 0;
  y = 0;
  angle = 0;
  radius = 7;
  alive = true;
  hp = 35;
  isCop = false;
  exitingVehicle = false;
  isMissionTarget = false;
  shootCooldown = 0;

  shirtColor = '#ef4444';
  shirtR = 0.94;
  shirtG = 0.27;
  shirtB = 0.27;
  hairColor = '#2b1d0e';
  skinColor = '#f1c27d';
  troupeStyle: 'krishna' | 'elvis' | null = null;
  troupeId = 0;

  walkCycle = Math.random() * 10;
  panicTimer = 0;
  panicAngle = 0;
  knockdownTimer = 0;
  knockdownDuration = 1.45;
  knockdownVx = 0;
  knockdownVy = 0;
  fallProgress = 0;
  baseSpeed = 34 + Math.random() * 10;
  tileC = 0;
  tileR = 0;
  dir = 0;
  targetX = 0;
  targetY = 0;
  leader: Pedestrian | null = null;

  constructor(id: number) {
    this.id = id;
  }

  private _syncShirtRgb() {
    const hex = parseInt(this.shirtColor.slice(1), 16);
    if (!Number.isNaN(hex)) {
      this.shirtR = ((hex >> 16) & 255) / 255;
      this.shirtG = ((hex >> 8) & 255) / 255;
      this.shirtB = (hex & 255) / 255;
    }
  }

  spawnAtTile(
    c: number,
    r: number,
    cityMap: CityMap,
    style: 'krishna' | 'elvis' | null = null,
    troupeId = 0,
    leader: Pedestrian | null = null
  ) {
    this.alive = true;
    this.hp = 35;
    this.isCop = false;
    this.exitingVehicle = false;
    this.knockdownTimer = 0;
    this.fallProgress = 0;
    this.isMissionTarget = false;
    this.shootCooldown = 0;
    this.panicTimer = 0;
    this.troupeStyle = style;
    this.troupeId = troupeId;
    this.leader = leader;

    const shirts = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0d9488', '#e2e8f0'];
    const hairs = ['#1c1917', '#451a03', '#713f12', '#d4d4d8', '#991b1b'];
    const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524'];

    if (style === 'krishna') {
      this.shirtColor = '#f97316';
      this.hairColor = '#f59e0b';
      this.skinColor = '#f1c27d';
      this.baseSpeed = 38;
    } else if (style === 'elvis') {
      this.shirtColor = '#f8fafc';
      this.hairColor = '#09090b';
      this.skinColor = '#f1c27d';
      this.baseSpeed = 40;
    } else {
      this.shirtColor = shirts[Math.floor(Math.random() * shirts.length)];
      this.hairColor = hairs[Math.floor(Math.random() * hairs.length)];
      this.skinColor = skins[Math.floor(Math.random() * skins.length)];
      this.baseSpeed = 30 + Math.random() * 12;
    }
    this._syncShirtRgb();

    const ts = cityMap.tileSize;
    this.tileC = c;
    this.tileR = r;
    this.x = (c + 0.3 + Math.random() * 0.4) * ts;
    this.y = (r + 0.3 + Math.random() * 0.4) * ts;

    const dirs = this._getValidWalkDirs(c, r, cityMap, true);
    this.dir = dirs.length > 0 ? dirs[Math.floor(Math.random() * dirs.length)] : Math.floor(Math.random() * 4);
    this.angle = DIR_VECS[this.dir].angle;
    this._pickNextWaypoint(cityMap);
  }

  spawnAsCop(x: number, y: number, angle: number, cityMap: CityMap) {
    this.alive = true;
    this.isCop = true;
    this.exitingVehicle = false;
    this.knockdownTimer = 0;
    this.fallProgress = 0;
    this.isMissionTarget = false;
    this.hp = 60;
    this.shootCooldown = 0.65;
    this.troupeStyle = null;
    this.troupeId = 0;
    this.leader = null;
    this.shirtColor = '#1e3a8a';
    this._syncShirtRgb();
    this.hairColor = '#0f172a';
    this.skinColor = '#f1c27d';
    this.baseSpeed = 72;
    this.panicTimer = 0;
    this.x = clamp(x, 24, cityMap.worldWidth - 24);
    this.y = clamp(y, 24, cityMap.worldHeight - 24);
    this.angle = angle;
  }

  spawnFromVehicle(x: number, y: number, angle: number, isCop: boolean, cityMap: CityMap) {
    if (isCop) {
      this.spawnAsCop(x, y, angle, cityMap);
      this.exitingVehicle = true;
      return;
    }
    this.alive = true;
    this.isCop = false;
    this.exitingVehicle = true;
    this.knockdownTimer = 0;
    this.fallProgress = 0;
    this.isMissionTarget = false;
    this.hp = 35;
    this.shootCooldown = 0;
    this.panicTimer = 0;
    this.troupeStyle = null;
    this.troupeId = 0;
    this.leader = null;
    const shirts = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0d9488', '#e2e8f0'];
    const hairs = ['#1c1917', '#451a03', '#713f12', '#d4d4d8', '#991b1b'];
    const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524'];
    this.shirtColor = shirts[Math.floor(Math.random() * shirts.length)];
    this._syncShirtRgb();
    this.hairColor = hairs[Math.floor(Math.random() * hairs.length)];
    this.skinColor = skins[Math.floor(Math.random() * skins.length)];
    this.baseSpeed = 32 + Math.random() * 10;
    this.x = clamp(x, 20, cityMap.worldWidth - 20);
    this.y = clamp(y, 20, cityMap.worldHeight - 20);
    this.angle = angle;
    const ts = cityMap.tileSize;
    this.tileC = clamp(Math.floor(this.x / ts), 1, cityMap.cols - 2);
    this.tileR = clamp(Math.floor(this.y / ts), 1, cityMap.rows - 2);
    this.dir = Math.floor(Math.random() * 4);
    this._pickNextWaypoint(cityMap);
  }

  triggerKnockdown(
    duration = 1.45,
    vx = 0,
    vy = 0,
    panicThreatX?: number,
    panicThreatY?: number
  ) {
    this.exitingVehicle = false;
    this.knockdownDuration = duration;
    this.knockdownTimer = duration;
    this.knockdownVx = vx;
    this.knockdownVy = vy;
    this.fallProgress = 0.05;
    if (!this.isCop && panicThreatX !== undefined && panicThreatY !== undefined) {
      this.panicTimer = 4.2;
      this.panicAngle =
        Math.atan2(this.y - panicThreatY, this.x - panicThreatX) + (Math.random() - 0.5) * 0.45;
    }
  }

  spawnAsTarget(c: number, r: number, cityMap: CityMap) {
    this.spawnAtTile(c, r, cityMap);
    this.exitingVehicle = false;
    this.isMissionTarget = true;
    this.hp = 120;
    this.shirtColor = '#dc2626';
    this._syncShirtRgb();
    this.baseSpeed = 48;
  }

  panicFrom(threatX: number, threatY: number, duration = 4.0) {
    if (!this.alive || this.isCop) return;
    this.panicTimer = Math.max(this.panicTimer, duration);
    this.panicAngle = Math.atan2(this.y - threatY, this.x - threatX) + (Math.random() - 0.5) * 0.45;
  }

  private _getValidWalkDirs(c: number, r: number, cityMap: CityMap, preferSidewalk: boolean): number[] {
    const out: number[] = [];
    for (let d = 0; d < 4; d++) {
      const dv = DIR_VECS[d];
      const nc = c + dv.dx;
      const nr = r + dv.dy;
      if (nc <= 0 || nr <= 0 || nc >= cityMap.cols - 1 || nr >= cityMap.rows - 1) continue;
      if (preferSidewalk ? cityMap.isWalkableSidewalk(nc, nr) : cityMap.isWalkableSidewalk(nc, nr) || cityMap.isRoadTile(nc, nr)) {
        out.push(d);
      }
    }
    return out;
  }

  private _pickNextWaypoint(cityMap: CityMap) {
    let dirs = this._getValidWalkDirs(this.tileC, this.tileR, cityMap, true);
    if (dirs.length === 0) dirs = this._getValidWalkDirs(this.tileC, this.tileR, cityMap, false);
    const reverse = (this.dir + 2) % 4;
    const forwardDirs = dirs.filter((d) => d !== reverse);
    const pool = forwardDirs.length > 0 ? forwardDirs : dirs;
    if (pool.length > 0) {
      this.dir = pool.includes(this.dir) && Math.random() < 0.72 ? this.dir : pool[Math.floor(Math.random() * pool.length)];
    }
    const dv = DIR_VECS[this.dir];
    this.tileC = clamp(this.tileC + dv.dx, 1, cityMap.cols - 2);
    this.tileR = clamp(this.tileR + dv.dy, 1, cityMap.rows - 2);
    const ts = cityMap.tileSize;
    this.targetX = (this.tileC + 0.28 + Math.random() * 0.44) * ts;
    this.targetY = (this.tileR + 0.28 + Math.random() * 0.44) * ts;
  }

  updateFixed(
    dt: number,
    cityMap: CityMap,
    player: Player,
    wantedLevel: number,
    onCopShoot: (cop: Pedestrian) => void
  ) {
    if (!this.alive || this.exitingVehicle) return;

    if (this.knockdownTimer > 0) {
      this.knockdownTimer = Math.max(0, this.knockdownTimer - dt);
      const elapsed = this.knockdownDuration - this.knockdownTimer;

      if (Math.abs(this.knockdownVx) > 0.5 || Math.abs(this.knockdownVy) > 0.5) {
        const nx = this.x + this.knockdownVx * dt;
        const ny = this.y + this.knockdownVy * dt;
        if (!cityMap.isPointBlockedForPed(nx, this.y, this.radius)) this.x = nx;
        if (!cityMap.isPointBlockedForPed(this.x, ny, this.radius)) this.y = ny;
        const damp = Math.exp(-7.5 * dt);
        this.knockdownVx *= damp;
        this.knockdownVy *= damp;
      }

      // 0..0.22s falling down -> ~1s down on the ground -> 0.28s getting back up
      const fallEnd = 0.22;
      const getUpStart = this.knockdownDuration - 0.28;
      if (elapsed < fallEnd) {
        this.fallProgress = clamp(elapsed / fallEnd, 0, 1);
      } else if (elapsed < getUpStart) {
        this.fallProgress = 1;
      } else {
        this.fallProgress = clamp((this.knockdownDuration - elapsed) / 0.28, 0, 1);
      }

      if (this.knockdownTimer <= 0) {
        this.fallProgress = 0;
      }
      return;
    }

    if (this.isCop) {
      const px = player.activeX;
      const py = player.activeY;
      const dx = px - this.x;
      const dy = py - this.y;
      const d = Math.hypot(dx, dy);
      this.angle = Math.atan2(dy, dx);

      if (d > 18) {
        const spd = d > 130 ? 84 : 70;
        const nx = this.x + Math.cos(this.angle) * spd * dt;
        const ny = this.y + Math.sin(this.angle) * spd * dt;
        if (!cityMap.isPointBlockedForPed(nx, this.y, this.radius)) this.x = nx;
        if (!cityMap.isPointBlockedForPed(this.x, ny, this.radius)) this.y = ny;
        this.walkCycle += dt * 9;
      }

      if (wantedLevel >= 2 && !player.vehicle && d < 250 && d > 32) {
        this.shootCooldown -= dt;
        if (this.shootCooldown <= 0) {
          this.shootCooldown = Math.max(0.55, 1.35 - wantedLevel * 0.18);
          onCopShoot(this);
        }
      }
      return;
    }

    let moveSpeed = this.baseSpeed;
    if (this.panicTimer > 0) {
      this.panicTimer -= dt;
      moveSpeed = 76;
      this.angle = this.panicAngle;
      const nx = this.x + Math.cos(this.angle) * moveSpeed * dt;
      const ny = this.y + Math.sin(this.angle) * moveSpeed * dt;
      if (!cityMap.isPointBlockedForPed(nx, ny, this.radius)) {
        this.x = nx;
        this.y = ny;
      } else {
        this.panicAngle += (Math.random() < 0.5 ? 1 : -1) * 1.3;
      }
      this.walkCycle += dt * 9.5;
      return;
    }

    if (this.leader && this.leader.alive && this.leader.panicTimer <= 0) {
      const fx = this.leader.x - Math.cos(this.leader.angle) * 16;
      const fy = this.leader.y - Math.sin(this.leader.angle) * 16;
      const dx = fx - this.x;
      const dy = fy - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 3) {
        this.angle = Math.atan2(dy, dx);
        const spd = clamp(dist * 3.2, 24, 56);
        this.x += (dx / dist) * spd * dt;
        this.y += (dy / dist) * spd * dt;
        this.walkCycle += dt * 5.8;
      }
      return;
    }

    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) {
      this._pickNextWaypoint(cityMap);
    } else {
      this.angle = Math.atan2(dy, dx);
      const nx = this.x + (dx / dist) * moveSpeed * dt;
      const ny = this.y + (dy / dist) * moveSpeed * dt;
      if (!cityMap.isPointBlockedForPed(nx, ny, this.radius)) {
        this.x = nx;
        this.y = ny;
      } else {
        this._pickNextWaypoint(cityMap);
      }
    }
    this.walkCycle += dt * (this.troupeStyle ? 7.2 : 5.8);
  }
}

export interface CarjackAnim {
  vehicle: Vehicle;
  side: -1 | 1;
  elapsed: number;
  duration: number;
  hadNpc: boolean;
  wasAI: boolean;
  wasPoliceAI: boolean;
  startX: number;
  startY: number;
  startAngle: number;
  npcPed: Pedestrian | null;
  npcSpawned: boolean;
  npcReleased: boolean;
  doorOpenSfxPlayed: boolean;
  doorCloseSfxPlayed: boolean;
  onSpawnNpc?: (v: Vehicle, x: number, y: number, angle: number, isCop: boolean) => Pedestrian;
  onComplete?: (v: Vehicle, wasAI: boolean, wasPoliceAI: boolean) => void;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Player {
  x: number;
  y: number;
  angle = -Math.PI * 0.5;
  radius = 8.5;
  walkSpeed = 104;
  sprintSpeed = 172;
  turnRate = 4.6;
  vx = 0;
  vy = 0;
  walkCycle = 0;
  isSprinting = false;
  vehicle: Vehicle | null = null;
  nearestVehicle: Vehicle | null = null;
  carjack: CarjackAnim | null = null;
  enterRenderScale = 1;

  maxHealth = 100;
  health = 100;
  armor = 50;
  weaponIndex = 1; // Start with Pistol ready like screenshot 2!
  ammo: number[] = [-1, 99, 99, 20, 99];
  fireCooldown = 0;
  punchTimer = 0;
  muzzleTimer = 0;
  weaponShowTimer = 0;
  downState: 'BUSTED' | 'WASTED' | null = null;
  downTimer = 0;
  bustProgress = 0;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  get weapon(): WeaponDef {
    return Weapons[this.weaponIndex];
  }

  get activeX(): number {
    return this.vehicle ? this.vehicle.x : this.x;
  }

  get activeY(): number {
    return this.vehicle ? this.vehicle.y : this.y;
  }

  get activeVx(): number {
    return this.vehicle ? this.vehicle.vx : this.vx;
  }

  get activeVy(): number {
    return this.vehicle ? this.vehicle.vy : this.vy;
  }

  get speed(): number {
    return Math.hypot(this.activeVx, this.activeVy);
  }

  cancelCarjack() {
    const cj = this.carjack;
    if (!cj) return;
    cj.vehicle.isBeingStolen = false;
    cj.vehicle.doorOpen = 0;
    if (cj.npcPed) {
      cj.npcPed.exitingVehicle = false;
    }
    this.enterRenderScale = 1;
    this.carjack = null;
  }

  private _findNearestVehicle(vehicles: Vehicle[]): Vehicle | null {
    let best: Vehicle | null = null;
    let bestDistSq = 46 * 46;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.wrecked) continue;
      const dx = v.x - this.x;
      const dy = v.y - this.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = v;
      }
    }
    return best;
  }

  tryToggleVehicle(
    cityMap: CityMap,
    vehicles: Vehicle[],
    sfx?: SoundFX,
    onSpawnNpc?: (v: Vehicle, x: number, y: number, angle: number, isCop: boolean) => Pedestrian,
    onHijack?: (v: Vehicle, wasAI: boolean, wasPoliceAI: boolean) => void
  ): boolean {
    if (this.downState || this.carjack) return false;
    if (this.vehicle) {
      const v = this.vehicle;
      const sideOffset = v.width * 0.5 + this.radius + 7;
      const candidates = [v.angle - Math.PI * 0.5, v.angle + Math.PI * 0.5, v.angle + Math.PI];

      let exitX = v.x + Math.cos(candidates[0]) * sideOffset;
      let exitY = v.y + Math.sin(candidates[0]) * sideOffset;
      let exitSide: -1 | 1 = -1;
      for (let i = 0; i < candidates.length; i++) {
        const cx = v.x + Math.cos(candidates[i]) * sideOffset;
        const cy = v.y + Math.sin(candidates[i]) * sideOffset;
        if (!cityMap.isPointBlockedForPed(cx, cy, this.radius)) {
          exitX = cx;
          exitY = cy;
          exitSide = i === 1 ? 1 : -1;
          break;
        }
      }

      v.driver = null;
      v.hasDriver = false;
      v.doorSide = exitSide;
      v.doorExitTimer = 0.36;
      sfx?.playDoorClose();
      this.vehicle = null;
      this.enterRenderScale = 1;
      this.x = clamp(exitX, 20, cityMap.worldWidth - 20);
      this.y = clamp(exitY, 20, cityMap.worldHeight - 20);
      this.angle = v.angle;
      this.vx = 0;
      this.vy = 0;
      this._resolveFootCollisions(cityMap, vehicles);
      return true;
    }

    const nearest = this._findNearestVehicle(vehicles);
    if (!nearest) return false;

    const wasAI = nearest.isAI;
    const wasPoliceAI = nearest.isPoliceAI;
    const hadNpc = nearest.hasDriver || wasAI || (wasPoliceAI && !nearest.policeCrewExited);

    // Choose nearest unblocked side door (-1 = left/driver, +1 = right/passenger)
    const rx = -Math.sin(nearest.angle);
    const ry = Math.cos(nearest.angle);
    const lat = (this.x - nearest.x) * rx + (this.y - nearest.y) * ry;
    let side: -1 | 1 = lat > 3 ? 1 : -1;
    const checkOffset = nearest.width * 0.5 + this.radius + 8;
    if (
      cityMap.isPointBlockedForPed(
        nearest.x + rx * side * checkOffset,
        nearest.y + ry * side * checkOffset,
        this.radius
      )
    ) {
      const altSide: -1 | 1 = side === -1 ? 1 : -1;
      if (
        !cityMap.isPointBlockedForPed(
          nearest.x + rx * altSide * checkOffset,
          nearest.y + ry * altSide * checkOffset,
          this.radius
        )
      ) {
        side = altSide;
      }
    }

    nearest.isAI = false;
    nearest.isPoliceAI = false;
    nearest.isBeingStolen = true;
    nearest.doorSide = side;
    nearest.doorOpen = 0;
    nearest.doorExitTimer = 0;

    this.nearestVehicle = null;
    this.vx = 0;
    this.vy = 0;
    this.enterRenderScale = 1;
    this.carjack = {
      vehicle: nearest,
      side,
      elapsed: 0,
      duration: 1.0,
      hadNpc,
      wasAI,
      wasPoliceAI,
      startX: this.x,
      startY: this.y,
      startAngle: this.angle,
      npcPed: null,
      npcSpawned: false,
      npcReleased: false,
      doorOpenSfxPlayed: false,
      doorCloseSfxPlayed: false,
      onSpawnNpc,
      onComplete: onHijack,
    };
    return true;
  }

  private _updateCarjackFixed(dt: number, cityMap: CityMap, sfx: SoundFX) {
    const cj = this.carjack;
    if (!cj) return;
    const v = cj.vehicle;
    if (v.wrecked || this.downState) {
      this.cancelCarjack();
      return;
    }

    cj.elapsed += dt;
    const t = clamp(cj.elapsed / cj.duration, 0, 1);

    const fx = Math.cos(v.angle);
    const fy = Math.sin(v.angle);
    const rx = -fy;
    const ry = fx;
    const side = cj.side;

    const toWorld = (lx: number, lz: number): [number, number] => [
      v.x + fx * lx + rx * lz,
      v.y + fy * lx + ry * lz,
    ];

    if (!cj.doorOpenSfxPlayed) {
      cj.doorOpenSfxPlayed = true;
      sfx.playDoorOpen();
    }

    const doorCloseStart = cj.hadNpc ? 0.79 : 0.72;
    if (!cj.doorCloseSfxPlayed && t >= doorCloseStart + 0.12) {
      cj.doorCloseSfxPlayed = true;
      sfx.playDoorClose();
    }

    // 1. Vehicle door open -> hold open -> door close
    if (t < 0.22) {
      v.doorOpen = smoothstep01(0, 0.22, t);
    } else if (t < doorCloseStart) {
      v.doorOpen = 1;
    } else {
      v.doorOpen = 1 - smoothstep01(doorCloseStart, 1.0, t);
    }

    const halfW = v.width * 0.5;
    const halfL = v.length * 0.5;
    const [waitX, waitY] = toWorld(cj.hadNpc ? halfL * 0.34 : halfL * 0.08, side * (halfW + 10));
    const [sillX, sillY] = toWorld(halfL * 0.04, side * (halfW + 3));
    const [seatX, seatY] = toWorld(halfL * 0.04, side * (halfW * 0.28));

    // 2. NPC driver gets pulled out of the open door (0.14 -> 0.44), then falls down onto ground
    if (cj.hadNpc) {
      if (!cj.npcSpawned && t >= 0.14) {
        cj.npcSpawned = true;
        if (cj.onSpawnNpc) {
          const exitOutAngle = normalizeAngle(v.angle + side * Math.PI * 0.5);
          cj.npcPed = cj.onSpawnNpc(v, seatX, seatY, exitOutAngle, cj.wasPoliceAI || !!v.archetype.isPolice);
        }
      }

      if (cj.npcPed && cj.npcPed.alive && !cj.npcReleased) {
        const ped = cj.npcPed;
        const u = smoothstep01(0.14, 0.44, t);
        const [stepOutX, stepOutY] = toWorld(-halfL * 0.08, side * (halfW + 12));

        const nx = lerp(seatX, stepOutX, u);
        const ny = lerp(seatY, stepOutY, u);
        if (!cityMap.isPointBlockedForPed(nx, ny, ped.radius)) {
          ped.x = nx;
          ped.y = ny;
        }
        ped.angle = normalizeAngle(v.angle + side * (Math.PI * 0.5 + u * 0.45));
        ped.walkCycle += dt * 13;

        if (t >= 0.44) {
          cj.npcReleased = true;
          const pushAng = normalizeAngle(v.angle + side * Math.PI * 0.58);
          ped.triggerKnockdown(
            1.45,
            Math.cos(pushAng) * 62,
            Math.sin(pushAng) * 62,
            v.x,
            v.y
          );
          sfx.playPunch();
        }
      }
    }

    // 3. Player approaches doorway, waits for NPC (if any), and gets inside the car
    const enterStart = cj.hadNpc ? 0.45 : 0.22;
    const enterMid = cj.hadNpc ? 0.64 : 0.48;
    const enterEnd = cj.hadNpc ? 0.80 : 0.72;

    if (t < 0.24) {
      const k = smoothstep01(0, 0.24, t);
      this.x = lerp(cj.startX, waitX, k);
      this.y = lerp(cj.startY, waitY, k);
      const lookAngle = Math.atan2(sillY - this.y, sillX - this.x);
      const diff = normalizeAngle(lookAngle - this.angle);
      this.angle = normalizeAngle(this.angle + diff * clamp(14 * dt, 0, 1));
      this.walkCycle += dt * 11;
      this.enterRenderScale = 1;
    } else if (t < enterStart) {
      this.x = waitX;
      this.y = waitY;
      const lookAngle = Math.atan2(sillY - this.y, sillX - this.x);
      const diff = normalizeAngle(lookAngle - this.angle);
      this.angle = normalizeAngle(this.angle + diff * clamp(12 * dt, 0, 1));
      this.walkCycle = 0;
      this.enterRenderScale = 1;
    } else if (t < enterMid) {
      const k = smoothstep01(enterStart, enterMid, t);
      this.x = lerp(waitX, sillX, k);
      this.y = lerp(waitY, sillY, k);
      const lookAngle = Math.atan2(seatY - this.y, seatX - this.x);
      const diff = normalizeAngle(lookAngle - this.angle);
      this.angle = normalizeAngle(this.angle + diff * clamp(16 * dt, 0, 1));
      this.walkCycle += dt * 12;
      this.enterRenderScale = 1;
    } else if (t < enterEnd) {
      const k = smoothstep01(enterMid, enterEnd, t);
      this.x = lerp(sillX, v.x, k);
      this.y = lerp(sillY, v.y, k);
      const diff = normalizeAngle(v.angle - this.angle);
      this.angle = normalizeAngle(this.angle + diff * clamp(14 * dt, 0, 1));
      this.walkCycle += dt * 8;
      this.enterRenderScale = 1 - smoothstep01(enterMid + (enterEnd - enterMid) * 0.25, enterEnd, t);
    } else {
      this.x = v.x;
      this.y = v.y;
      this.angle = v.angle;
      this.walkCycle = 0;
      this.enterRenderScale = 0;
    }

    // 4. Animation finished: hand over control to driver
    if (t >= 1) {
      v.doorOpen = 0;
      v.isBeingStolen = false;
      v.hasDriver = false;
      v.driver = this;
      this.vehicle = v;
      this.x = v.x;
      this.y = v.y;
      this.angle = v.angle;
      this.enterRenderScale = 1;
      const doneCb = cj.onComplete;
      const wasAI = cj.wasAI;
      const wasPoliceAI = cj.wasPoliceAI;
      this.carjack = null;
      if (doneCb) doneCb(v, wasAI, wasPoliceAI);
    }
  }

  private _resolveFootCollisions(cityMap: CityMap, vehicles: Vehicle[]) {
    const buildings = cityMap.queryBuildingsInAABB(
      this.x - this.radius - 4,
      this.y - this.radius - 4,
      this.x + this.radius + 4,
      this.y + this.radius + 4
    );
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const hit = Physics.resolveCircleAABB(this.x, this.y, this.radius, b.x, b.y, b.w, b.h);
      if (hit) {
        this.x = hit.x;
        this.y = hit.y;
      }
    }

    const ts = cityMap.tileSize;
    const c0 = Math.floor((this.x - this.radius) / ts);
    const c1 = Math.floor((this.x + this.radius) / ts);
    const r0 = Math.floor((this.y - this.radius) / ts);
    const r1 = Math.floor((this.y + this.radius) / ts);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (cityMap.getTile(c, r) === TileType.WATER) {
          const hit = Physics.resolveCircleAABB(this.x, this.y, this.radius, c * ts, r * ts, ts, ts);
          if (hit) {
            this.x = hit.x;
            this.y = hit.y;
          }
        }
      }
    }

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (Math.abs(this.x - v.x) > 60 || Math.abs(this.y - v.y) > 60) continue;
      const hit = Physics.resolveCircleOBB(this.x, this.y, this.radius, v);
      if (hit) {
        this.x = hit.x;
        this.y = hit.y;
      }
    }
  }

  updateFixed(dt: number, input: InputManager, cityMap: CityMap, vehicles: Vehicle[], sfx: SoundFX) {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.punchTimer > 0) this.punchTimer -= dt;
    if (this.muzzleTimer > 0) this.muzzleTimer -= dt;
    if (this.weaponShowTimer > 0) this.weaponShowTimer -= dt;

    if (this.downState) {
      if (this.carjack) this.cancelCarjack();
      this.vx = 0;
      this.vy = 0;
      return;
    }

    if (this.carjack) {
      this.vx = 0;
      this.vy = 0;
      this.isSprinting = false;
      this.nearestVehicle = null;
      this._updateCarjackFixed(dt, cityMap, sfx);
      return;
    }

    if (this.vehicle) {
      this.x = this.vehicle.x;
      this.y = this.vehicle.y;
      this.angle = this.vehicle.angle;
      this.isSprinting = false;
      this.nearestVehicle = null;
      this.enterRenderScale = 1;
      return;
    }

    const throttle = input.getTankThrottle();
    const steer = input.getTankSteer();
    this.isSprinting = input.isSprintDown() && throttle > 0;

    if (steer !== 0) {
      this.angle = normalizeAngle(this.angle + steer * this.turnRate * dt);
    }

    const speedMag =
      throttle > 0
        ? this.isSprinting
          ? this.sprintSpeed
          : this.walkSpeed
        : throttle < 0
          ? this.walkSpeed * 0.65
          : 0;

    this.vx = Math.cos(this.angle) * speedMag * Math.sign(throttle);
    this.vy = Math.sin(this.angle) * speedMag * Math.sign(throttle);

    this.x = clamp(this.x + this.vx * dt, 20, cityMap.worldWidth - 20);
    this.y = clamp(this.y + this.vy * dt, 20, cityMap.worldHeight - 20);

    if (speedMag > 1) {
      this.walkCycle += dt * (this.isSprinting ? 13 : 8.5);
    } else {
      this.walkCycle = 0;
    }

    this._resolveFootCollisions(cityMap, vehicles);
    this.nearestVehicle = this._findNearestVehicle(vehicles);
  }
}
