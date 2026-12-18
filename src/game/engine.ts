import * as THREE from 'three';
import { SoundFX } from './audio';
import { CityMap } from './cityMap';
import {
  DecalBuffer,
  FloatingPopupSystem,
  InputManager,
  ParticleSystem,
  Pedestrian,
  Player,
  Vehicle,
} from './entities';
import { clamp, Physics, distToSegmentSquared } from './math';
import { Renderer3D } from './renderer3d';
import {
  ActiveMission,
  Config,
  CriminalRecord,
  DIR_VECS,
  GamePhase,
  HudSnapshot,
  Projectile,
  TileType,
  VehicleArchetypes,
  Weapons,
} from './types';

export interface ScreenPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
}

const _projVec = new THREE.Vector3();
const EMPTY_POPUPS: ScreenPopup[] = [];

export class GameEngine {
  readonly cityMap: CityMap;
  readonly input: InputManager;
  readonly sfx: SoundFX;
  readonly renderer3d: Renderer3D;
  readonly particles: ParticleSystem;
  readonly decals: DecalBuffer;
  readonly popups: FloatingPopupSystem;

  player!: Player;
  vehicles: Vehicle[] = [];
  pedestrians: Pedestrian[] = [];
  projectiles: Projectile[] = [];

  phase: GamePhase = 'TITLE';
  score = 0;
  multiplier = 1;
  lives: number = Config.INITIAL_LIVES;
  wantedLevel = 0;
  crimeHeat = 0;
  wantedDecayGrace = 0;

  activeMission: ActiveMission | null = null;
  missionCounter = 0;
  payphoneCooldown = 0;
  stageClearedOnce = false;

  statsPedsRunOver = 0;
  statsCarsStolen = 0;
  statsBulletsFired = 0;
  statsCopsEliminated = 0;
  hasJailFreeCard = false;
  criminalRecord: CriminalRecord | null = null;

  bannerTitle = '';
  bannerSub = '';
  bannerColor = '#facc15';
  bannerTimer = 0;

  showRadar = true;
  elapsedSec = 0;

  private nextVehicleId = 1;
  private nextPedId = 1;
  private nextTroupeId = 1;
  private nextMissionId = 1;
  private copSpawnTimer = 0;
  private wantedZeroTimer = 0;
  private lastDownReason: 'BUSTED' | 'WASTED' = 'BUSTED';
  private sprayCooldown = 0;
  private hospitalCooldown = 0;
  private armedBombVehicleId: number | null = null;
  private nearestLandmarkPrompt = '';
  private voiceCooldown = 0;
  private ambientVoiceTimer = 3.5;
  private copVoiceTimer = 2.0;

  private rafId = 0;
  private accumulator = 0;
  private lastFrameMs = 0;
  private fpsWindowStart = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private currentFrameMs = 16.6;
  private lastHudEmitMs = 0;

  private container: HTMLElement;
  private radarCanvas: HTMLCanvasElement | null = null;
  private onHudUpdate: (snap: HudSnapshot, screenPopups: ScreenPopup[]) => void;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snap: HudSnapshot, screenPopups: ScreenPopup[]) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.cityMap = new CityMap();
    this.input = new InputManager();
    this.sfx = new SoundFX();
    this.particles = new ParticleSystem();
    this.decals = new DecalBuffer();
    this.popups = new FloatingPopupSystem();
    this.renderer3d = new Renderer3D(container, this.cityMap);
    this.input.bindCanvas(this.renderer3d.renderer.domElement);

    this._initWorldEntities();

    this.resizeObserver = new ResizeObserver(() => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.renderer3d.resize(w, h);
    });
    this.resizeObserver.observe(container);

    this.lastFrameMs = performance.now();
    this.fpsWindowStart = this.lastFrameMs;
    this._emitHud(true);
    this.rafId = requestAnimationFrame(this._loop);
  }

  setRadarCanvas(canvas: HTMLCanvasElement | null) {
    this.radarCanvas = canvas;
  }

  getWeaponIcons(): string[] {
    return this.renderer3d.textures.weaponIconUrls;
  }

  startGame() {
    this.sfx.unlock();
    if (this.phase === 'TITLE') {
      this.phase = 'PLAYING';
      this.showBanner('LIBERTY 97', 'ANSWER A RINGING PAYPHONE OR CAUSE MAYHEM!', '#facc15', 3.4);
      this._emitHud(true);
    } else if (this.phase === 'PAUSED') {
      this.phase = 'PLAYING';
      this._emitHud(true);
    }
  }

  togglePause() {
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      this.sfx.updateContinuous({
        inVehicle: false,
        speed: 0,
        maxSpeed: 400,
        isSkidding: false,
        wantedLevel: 0,
        nearPayphone: false,
        paused: true,
        elapsedSec: this.elapsedSec,
      });
      this._emitHud(true);
    } else if (this.phase === 'PAUSED') {
      this.sfx.unlock();
      this.phase = 'PLAYING';
      this._emitHud(true);
    }
  }

  closeCriminalRecord() {
    this.criminalRecord = null;
    this._respawnPlayerAfterDown();
  }

  restartStage() {
    this.sfx.unlock();
    this.score = 0;
    this.multiplier = 1;
    this.lives = Config.INITIAL_LIVES;
    this.wantedLevel = 0;
    this.crimeHeat = 0;
    this.statsPedsRunOver = 0;
    this.statsCarsStolen = 0;
    this.statsBulletsFired = 0;
    this.statsCopsEliminated = 0;
    this.hasJailFreeCard = false;
    this.criminalRecord = null;
    this.cityMap.jailFreeCards.forEach((c) => (c.collected = false));
    this.activeMission = null;
    this.missionCounter = 0;
    this.stageClearedOnce = false;
    this.projectiles.length = 0;
    this.particles.particles.length = 0;
    this.decals.clear();
    this.vehicles.length = 0;
    this.pedestrians.length = 0;
    this._initWorldEntities();
    this.phase = 'PLAYING';
    this.showBanner('STAGE STARTED', 'EARN $50,000 TO CLEAR LIBERTY 97', '#facc15', 3.2);
    this._emitHud(true);
  }

  continueFreeRoam() {
    this.sfx.unlock();
    this.phase = 'PLAYING';
    this.showBanner('FREE ROAM', 'KEEP CAUSING CHAOS IN LIBERTY 97!', '#4ade80', 2.8);
    this._emitHud(true);
  }

  selectWeapon(index: number) {
    if (!this.player || index < 0 || index >= Weapons.length) return;
    this.player.weaponIndex = index;
    this.player.weaponShowTimer = 0;
    this._emitHud(true);
  }

  toggleZoom() {
    this.renderer3d.debugWide = !this.renderer3d.debugWide;
    this._emitHud(true);
  }

  toggleSpeedZoom() {
    this.renderer3d.autoSpeedZoom = !this.renderer3d.autoSpeedZoom;
    this._emitHud(true);
  }

  toggleRadar() {
    this.showRadar = !this.showRadar;
    this._emitHud(true);
  }

  toggleSfx() {
    this.sfx.setEnabled(!this.sfx.enabled);
    if (this.sfx.enabled) this.sfx.unlock();
    this._emitHud(true);
  }

  showBanner(title: string, sub: string, color = '#facc15', duration = 3.0) {
    this.bannerTitle = title;
    this.bannerSub = sub;
    this.bannerColor = color;
    this.bannerTimer = duration;
  }

  private _initWorldEntities() {
    const spawn = this.cityMap.getSpawnPoint();
    this.player = new Player(spawn.x, spawn.y);
    this.renderer3d.snapCamera(spawn.x, spawn.y);
    this.armedBombVehicleId = null;
    this.sprayCooldown = 0;
    this.hospitalCooldown = 0;

    const ts = this.cityMap.tileSize;
    const spawnCol = Math.floor(spawn.x / ts);
    const spawnRow = Math.floor(spawn.y / ts);

    // Find nearby valid road tiles around Schelchberg spawn for starter parked cars
    const nearbyRoads: { c: number; r: number; dist: number; angle: number }[] = [];
    for (let dr = -12; dr <= 12; dr++) {
      for (let dc = -12; dc <= 12; dc++) {
        const nc = spawnCol + dc;
        const nr = spawnRow + dr;
        if (!this.cityMap.isRoadTile(nc, nr)) continue;
        const mask = this.cityMap.getPreferredDirMask(nc, nr);
        let dir = 0;
        for (let d = 0; d < 4; d++) {
          if (mask & (1 << d)) {
            dir = d;
            break;
          }
        }
        nearbyRoads.push({ c: nc, r: nr, dist: Math.hypot(dc, dr), angle: DIR_VECS[dir].angle });
      }
    }
    nearbyRoads.sort((a, b) => a.dist - b.dist);

    const starterKeys: (keyof typeof VehicleArchetypes)[] = [
      'SPORTS',
      'MUSCLE',
      'POLICE',
      'TAXI',
      'SUPER',
      'VAN',
    ];
    let placedCount = 0;
    const usedCoords: { x: number; y: number }[] = [];
    for (let i = 0; i < nearbyRoads.length && placedCount < starterKeys.length; i++) {
      const cand = nearbyRoads[i];
      if (cand.dist < 1.5) continue;
      const vx = (cand.c + 0.5) * ts;
      const vy = (cand.r + 0.5) * ts;
      if (usedCoords.some((u) => Math.hypot(u.x - vx, u.y - vy) < 62)) continue;
      usedCoords.push({ x: vx, y: vy });
      this.vehicles.push(
        new Vehicle(
          this.nextVehicleId++,
          VehicleArchetypes[starterKeys[placedCount++]],
          vx,
          vy,
          cand.angle
        )
      );
    }

    // Pooled AI traffic vehicles
    const aiPoolKeys: (keyof typeof VehicleArchetypes)[] = [
      'SPORTS',
      'SUPER',
      'FASTBACK',
      'MUSCLE',
      'TAXI',
      'VAN',
      'BUS',
    ];
    for (let i = 0; i < Config.MAX_TRAFFIC_AI; i++) {
      const key = aiPoolKeys[i % aiPoolKeys.length];
      const v = new Vehicle(this.nextVehicleId++, VehicleArchetypes[key], 0, 0, 0);
      this._spawnTrafficVehicle(v, false);
      this.vehicles.push(v);
    }

    // Pooled pedestrians
    for (let i = 0; i < Config.MAX_PEDESTRIANS; i++) {
      const p = new Pedestrian(this.nextPedId++);
      this.pedestrians.push(p);
    }
    this._populateInitialPedestrians();
  }

  private _spawnTrafficVehicle(v: Vehicle, nearRing: boolean) {
    const tiles = this.cityMap.roadTiles;
    const ts = this.cityMap.tileSize;
    const cx = this.renderer3d.camX;
    const cy = this.renderer3d.camZ;

    for (let attempt = 0; attempt < 40; attempt++) {
      const tile = tiles[Math.floor(Math.random() * tiles.length)];
      const wx = (tile.c + 0.5) * ts;
      const wy = (tile.r + 0.5) * ts;
      const d = Math.hypot(wx - cx, wy - cy);

      if (nearRing) {
        if (d < 520 || d > 1020) continue;
      } else {
        if (d < 220) continue;
      }

      const validDirs: number[] = [];
      for (let dir = 0; dir < 4; dir++) {
        const dv = DIR_VECS[dir];
        if (this.cityMap.isRoadTile(tile.c + dv.dx, tile.r + dv.dy)) {
          validDirs.push(dir);
        }
      }
      if (validDirs.length === 0) continue;

      let crowded = false;
      for (let j = 0; j < this.vehicles.length; j++) {
        const other = this.vehicles[j];
        if (other !== v && Math.hypot(other.x - wx, other.y - wy) < 145) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;

      const dir = validDirs[Math.floor(Math.random() * validDirs.length)];
      v.configureAI(tile.c, tile.r, dir, this.cityMap);
      return;
    }

    const fallback = tiles[Math.floor(Math.random() * tiles.length)];
    v.configureAI(fallback.c, fallback.r, 0, this.cityMap);
  }

  private _populateInitialPedestrians() {
    let idx = 0;
    const walkTiles = this.cityMap.walkTiles;

    // 2 quirky GTA1 walking troupes (Hare Krishna & Elvis)
    const styles: ('krishna' | 'elvis')[] = ['krishna', 'elvis'];
    for (const st of styles) {
      if (idx + 4 >= this.pedestrians.length) break;
      const tile = walkTiles[Math.floor(Math.random() * walkTiles.length)];
      const tid = this.nextTroupeId++;
      let prev: Pedestrian | null = null;
      for (let m = 0; m < 4; m++) {
        const p = this.pedestrians[idx++];
        p.spawnAtTile(tile.c, tile.r, this.cityMap, st, tid, prev);
        prev = p;
      }
    }

    while (idx < this.pedestrians.length) {
      const tile = walkTiles[Math.floor(Math.random() * walkTiles.length)];
      this.pedestrians[idx++].spawnAtTile(tile.c, tile.r, this.cityMap);
    }
  }

  private _respawnPedestrianInRing(p: Pedestrian) {
    const walkTiles = this.cityMap.walkTiles;
    const ts = this.cityMap.tileSize;
    const cx = this.renderer3d.camX;
    const cy = this.renderer3d.camZ;
    for (let a = 0; a < 30; a++) {
      const tile = walkTiles[Math.floor(Math.random() * walkTiles.length)];
      const wx = (tile.c + 0.5) * ts;
      const wy = (tile.r + 0.5) * ts;
      const d = Math.hypot(wx - cx, wy - cy);
      if (d >= 460 && d <= 960) {
        p.spawnAtTile(tile.c, tile.r, this.cityMap);
        return;
      }
    }
    const tile = walkTiles[Math.floor(Math.random() * walkTiles.length)];
    p.spawnAtTile(tile.c, tile.r, this.cityMap);
  }

  private _addScore(baseAmount: number, x?: number, y?: number, color = '#facc15') {
    const gained = Math.round(baseAmount * this.multiplier);
    this.score += gained;
    if (x !== undefined && y !== undefined) {
      this.popups.spawn(x, y, `+${gained}`, color, gained >= 500 ? 1.25 : 1.0);
    }
    if (!this.stageClearedOnce && this.score >= Config.STAGE_CLEAR_SCORE && this.phase === 'PLAYING') {
      this.stageClearedOnce = true;
      this.phase = 'STAGE_CLEAR';
      this.sfx.playMissionComplete();
      this._emitHud(true);
    }
  }

  private _addCrimeHeat(amount: number, x: number, y: number) {
    let seenByPolice = false;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if ((v.isPoliceAI || v.archetype.isPolice) && Math.hypot(v.x - x, v.y - y) < 420) {
        seenByPolice = true;
        break;
      }
    }
    const mult = seenByPolice ? 1.65 : 1.0;
    this.crimeHeat = clamp(this.crimeHeat + amount * mult, 0, 140);
    this.wantedDecayGrace = 9.0;
    this._recomputeWantedLevel();
  }

  private _recomputeWantedLevel() {
    let lvl = 0;
    if (this.crimeHeat >= 100) lvl = 4;
    else if (this.crimeHeat >= 65) lvl = 3;
    else if (this.crimeHeat >= 35) lvl = 2;
    else if (this.crimeHeat >= 14) lvl = 1;

    this.wantedLevel = lvl;
  }

  private _spawnPoliceUnit() {
    const tiles = this.cityMap.roadTiles;
    const ts = this.cityMap.tileSize;
    const px = this.player.activeX;
    const py = this.player.activeY;

    for (let a = 0; a < 35; a++) {
      const tile = tiles[Math.floor(Math.random() * tiles.length)];
      const wx = (tile.c + 0.5) * ts;
      const wy = (tile.r + 0.5) * ts;
      const d = Math.hypot(wx - px, wy - py);
      if (d < 460 || d > 950) continue;

      // Reuse a distant AI vehicle slot if available
      let candidate: Vehicle | null = null;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v.isAI && !v.isPoliceAI && !v.isMissionTarget && Math.hypot(v.x - px, v.y - py) > 620) {
          candidate = v;
          break;
        }
      }
      if (!candidate) {
        candidate = new Vehicle(this.nextVehicleId++, VehicleArchetypes.POLICE, wx, wy, 0);
        this.vehicles.push(candidate);
      }

      const validDirs: number[] = [];
      for (let dir = 0; dir < 4; dir++) {
        const dv = DIR_VECS[dir];
        if (this.cityMap.isRoadTile(tile.c + dv.dx, tile.r + dv.dy)) validDirs.push(dir);
      }
      const dir = validDirs.length > 0 ? validDirs[0] : 0;
      candidate.configurePoliceChase(tile.c, tile.r, dir, this.cityMap);
      return;
    }
  }

  private _spawnCopFromCruiser(cruiser: Vehicle) {
    cruiser.policeCrewExited = true;
    cruiser.hasDriver = false;
    cruiser.isPoliceAI = false;
    cruiser.isAI = false;
    cruiser.doorSide = -1;
    cruiser.doorExitTimer = 0.36;
    const side = cruiser.angle - Math.PI * 0.5;
    const sx = cruiser.x + Math.cos(side) * (cruiser.width * 0.5 + 12);
    const sy = cruiser.y + Math.sin(side) * (cruiser.width * 0.5 + 12);

    let slot: Pedestrian | null = null;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.isCop && !p.isMissionTarget && Math.hypot(p.x - this.player.activeX, p.y - this.player.activeY) > 480) {
        slot = p;
        break;
      }
    }
    if (!slot) {
      slot = new Pedestrian(this.nextPedId++);
      this.pedestrians.push(slot);
    }
    slot.spawnAsCop(sx, sy, Math.atan2(this.player.activeY - sy, this.player.activeX - sx), this.cityMap);
  }

  private _spawnCarjackNpc = (
    _v: Vehicle,
    x: number,
    y: number,
    angle: number,
    isCop: boolean
  ): Pedestrian => {
    let slot: Pedestrian | null = null;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (
        !p.exitingVehicle &&
        !p.isCop &&
        !p.isMissionTarget &&
        (!p.alive || Math.hypot(p.x - this.player.activeX, p.y - this.player.activeY) > 480)
      ) {
        slot = p;
        break;
      }
    }
    if (!slot) {
      slot = new Pedestrian(this.nextPedId++);
      this.pedestrians.push(slot);
    }
    slot.spawnFromVehicle(x, y, angle, isCop, this.cityMap);
    this._playNpcVoice('carjack', x, y, true);
    return slot;
  };

  private _damagePlayer(amount: number) {
    if (this.player.downState || amount <= 0) return;
    if (this.player.armor > 0) {
      const absorbed = Math.min(this.player.armor, amount * 0.72);
      this.player.armor -= absorbed;
      this.player.health -= amount - absorbed;
    } else {
      this.player.health -= amount;
    }
    this.renderer3d.addShake(5, 0.16);
    if (this.player.health <= 0) {
      this.player.health = 0;
      this._triggerPlayerDown('WASTED');
    }
  }

  private _triggerPlayerDown(reason: 'BUSTED' | 'WASTED') {
    if (this.player.downState) return;

    if (reason === 'BUSTED') {
      if (this.hasJailFreeCard) {
        this.hasJailFreeCard = false;
        this.criminalRecord = {
          pedsRunOver: this.statsPedsRunOver,
          carsStolen: this.statsCarsStolen,
          bulletsFired: this.statsBulletsFired,
          copsEliminated: this.statsCopsEliminated,
          bailPaid: 0,
          jailFreeUsed: true,
        };
        this.sfx.playMissionComplete();
        this.showBanner('JAIL FREE CARD USED!', 'RELEASED WITH IMMUNITY', '#4ade80', 3.4);
        this.player.downState = 'BUSTED';
        this.player.downTimer = 2.0;
        this._emitHud(true);
        return;
      }

      if (this.wantedLevel === 4) {
        // Wanted level 4 deadly force -> Wasted
        reason = 'WASTED';
      }
    }

    this.lastDownReason = reason;
    this.player.downState = reason;
    this.player.downTimer = 2.6;
    this.player.bustProgress = 0;
    this.player.cancelCarjack();
    if (this.player.vehicle) {
      this.player.vehicle.driver = null;
      this.player.vehicle = null;
    }

    if (reason === 'BUSTED') {
      this.criminalRecord = {
        pedsRunOver: this.statsPedsRunOver,
        carsStolen: this.statsCarsStolen,
        bulletsFired: this.statsBulletsFired,
        copsEliminated: this.statsCopsEliminated,
        bailPaid: 5000,
        jailFreeUsed: false,
      };
      this.score = Math.max(0, this.score - 5000);
      this.multiplier = Math.max(1, Math.floor(this.multiplier / 2));
      this.player.weaponIndex = 0;
      this.player.weaponShowTimer = 0;
      this.player.armor = 0;
      this.player.ammo = [-1, 99, 99, 20, 99];
    } else {
      this.lives = Math.max(0, this.lives - 1);
      this.multiplier = 1;
    }

    if (reason === 'BUSTED') {
      this.sfx.playBusted();
      this._playNpcVoice('cop', this.player.activeX, this.player.activeY, true);
    } else {
      this.sfx.playPlayerWasted();
    }
    this.showBanner(
      reason,
      this.lives > 0 ? `${this.lives} LIVES REMAINING` : 'GAME OVER — RESTARTING STAGE',
      reason === 'BUSTED' ? '#38bdf8' : '#ef4444',
      2.6
    );
    this._emitHud(true);
  }

  private _respawnPlayerAfterDown() {
    if (this.lives <= 0 && !this.hasJailFreeCard) {
      this.restartStage();
      return;
    }
    const respawnLandmark =
      this.lastDownReason === 'WASTED'
        ? this.cityMap.getNearestHospital(this.player.activeX, this.player.activeY)
        : this.cityMap.getNearestPoliceStation(this.player.activeX, this.player.activeY);
    this.player.downState = null;
    this.player.health = 100;
    this.player.x = respawnLandmark.x;
    this.player.y = respawnLandmark.y;
    this.player.vx = 0;
    this.player.vy = 0;
    this.wantedLevel = 0;
    this.crimeHeat = 0;
    this.activeMission = null;
    this.cityMap.payphones.forEach((p) => (p.active = true));
    for (let i = 0; i < this.pedestrians.length; i++) {
      if (this.pedestrians[i].isCop) {
        this._respawnPedestrianInRing(this.pedestrians[i]);
      }
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      if (this.vehicles[i].isPoliceAI) {
        this.vehicles[i].isPoliceAI = false;
        this._spawnTrafficVehicle(this.vehicles[i], true);
      }
    }
    this.renderer3d.snapCamera(this.player.x, this.player.y);
    this._emitHud(true);
  }

  private _triggerExplosion(x: number, y: number, radius: number, maxDamage: number, fromPlayer: boolean) {
    this.decals.add({
      kind: 'crater',
      x,
      y,
      angle: Math.random() * Math.PI * 2,
      w: radius * 0.95,
      h: radius * 0.95,
      alpha: 0.92,
    });
    this.particles.emitExplosion(x, y, radius);
    this.renderer3d.addShake(16, 0.42);
    this.sfx.playExplosion();

    // Blast vehicles
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.wrecked) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < radius) {
        const falloff = 1 - d / radius;
        v.applyDamage(maxDamage * falloff, fromPlayer);
        if (fromPlayer && (v.archetype.isPolice || v.isPoliceAI)) {
          this._addCrimeHeat(18, v.x, v.y);
        }
        const ang = Math.atan2(v.y - y, v.x - x);
        v.vx += (Math.cos(ang) * 280 * falloff) / v.mass;
        v.vy += (Math.sin(ang) * 280 * falloff) / v.mass;
      }
    }

    // Blast pedestrians
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (!ped.alive) continue;
      const d = Math.hypot(ped.x - x, ped.y - y);
      if (d < radius * 1.1) {
        if (d < radius * 0.88) {
          ped.alive = false;
          this.decals.add({
            kind: 'blood',
            x: ped.x,
            y: ped.y,
            angle: Math.random() * Math.PI * 2,
            w: 22,
            h: 16,
            alpha: 0.86,
          });
          this.particles.emitBloodBurst(ped.x, ped.y, ped.x - x, ped.y - y);
          if (fromPlayer) {
            this._addScore(ped.isCop ? 150 : 75, ped.x, ped.y, '#fb923c');
            this._addCrimeHeat(ped.isCop ? 20 : 12, ped.x, ped.y);
          }
          this._checkTargetEliminated(ped);
        } else {
          ped.panicFrom(x, y, 5.0);
        }
      } else if (d < 360) {
        ped.panicFrom(x, y, 4.0);
      }
    }

    // Blast player
    const pd = Math.hypot(this.player.activeX - x, this.player.activeY - y);
    if (pd < radius * 0.9) {
      this._damagePlayer((1 - pd / (radius * 0.9)) * 62);
    }
  }

  private _playNpcVoice(
    category: 'cop' | 'panic' | 'carjack' | 'bump' | 'ambient' | 'death' | 'squash' | 'fire' | 'krishna',
    x: number,
    y: number,
    force = false
  ) {
    if (!this.renderer3d.isPointInViewport(x, y, 64)) return;
    if (!force && this.voiceCooldown > 0) return;

    if (category === 'cop') {
      this.sfx.playCopBark();
      this.voiceCooldown = 2.4;
    } else if (category === 'panic') {
      this.sfx.playPanicBark();
      this.voiceCooldown = 2.2;
    } else if (category === 'carjack') {
      this.sfx.playCarjackBark();
      this.voiceCooldown = 2.0;
    } else if (category === 'bump') {
      this.sfx.playBumpBark();
      this.voiceCooldown = 2.6;
    } else if (category === 'ambient') {
      this.sfx.playAmbientBark();
      this.voiceCooldown = 3.2;
    } else if (category === 'death') {
      this.sfx.playDeathCry();
      this.voiceCooldown = 1.4;
    } else if (category === 'squash') {
      this.sfx.playSquashed();
      this.voiceCooldown = 1.4;
    } else if (category === 'fire') {
      this.sfx.playOnFire();
      this.voiceCooldown = 1.6;
    } else if (category === 'krishna') {
      this.sfx.playHareKrishna();
      this.voiceCooldown = 4.0;
    }
  }

  private _panicNearbyPeds(x: number, y: number, radius: number) {
    let triggeredVoice = false;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.alive || p.isCop) continue;
      if (Math.hypot(p.x - x, p.y - y) < radius) {
        p.panicFrom(x, y, 4.2);
        if (!triggeredVoice && this.renderer3d.isPointInViewport(p.x, p.y, 48)) {
          this._playNpcVoice('panic', p.x, p.y);
          triggeredVoice = true;
        }
      }
    }
  }

  private _firePlayerWeapon() {
    const p = this.player;
    const w = p.weapon;
    if (p.fireCooldown > 0 || p.downState || p.carjack) return;
    if (w.maxAmmo > 0 && p.ammo[p.weaponIndex] <= 0) {
      p.weaponIndex = 0; // Fallback to fists
      return;
    }

    p.fireCooldown = w.cooldown;
    this.statsBulletsFired++;
    if (w.maxAmmo > 0) {
      p.ammo[p.weaponIndex] = Math.max(0, p.ammo[p.weaponIndex] - 1);
    }

    const originX = p.activeX;
    const originY = p.activeY;
    const aimAngle = p.vehicle ? p.vehicle.angle : p.angle;
    const muzzleDist = p.vehicle ? p.vehicle.length * 0.52 : 15;
    const mx = originX + Math.cos(aimAngle) * muzzleDist;
    const my = originY + Math.sin(aimAngle) * muzzleDist;

    if (w.id === 'fists') {
      if (p.vehicle) return;
      p.punchTimer = 0.2;
      this.sfx.playPunch();
      const hitX = p.x + Math.cos(aimAngle) * 20;
      const hitY = p.y + Math.sin(aimAngle) * 20;

      for (let i = 0; i < this.pedestrians.length; i++) {
        const ped = this.pedestrians[i];
        if (!ped.alive) continue;
        if (Math.hypot(ped.x - hitX, ped.y - hitY) < 24) {
          ped.hp -= w.damage;
          this.particles.emitBloodBurst(ped.x, ped.y, Math.cos(aimAngle) * 80, Math.sin(aimAngle) * 80);
          this._addCrimeHeat(ped.isCop ? 18 : 9, ped.x, ped.y);
          if (ped.hp <= 0) {
            ped.alive = false;
            this.decals.add({
              kind: 'blood',
              x: ped.x,
              y: ped.y,
              angle: aimAngle,
              w: 22,
              h: 16,
              alpha: 0.85,
            });
            this._addScore(ped.isCop ? 100 : 50, ped.x, ped.y, '#facc15');
            this._checkTargetEliminated(ped);
            this._playNpcVoice('death', ped.x, ped.y, true);
          } else {
            ped.panicFrom(p.x, p.y, 4.0);
            if (ped.isCop) {
              this._playNpcVoice('cop', ped.x, ped.y);
            }
          }
          break;
        }
      }
      return;
    }

    // Gun / Rocket / Flamethrower (only direct hits on peds or police vehicles raise Wanted Level!)
    const shotAngle = aimAngle + (Math.random() - 0.5) * w.spread;
    p.muzzleTimer = 0.08;
    p.weaponShowTimer = Math.max(0.24, Math.min(w.cooldown, 0.32));
    this._panicNearbyPeds(mx, my, 250);

    if (w.id === 'rocket') {
      this.sfx.playRocket();
      this.renderer3d.addShake(5.5, 0.14);
    } else if (w.id === 'flamethrower') {
      this.particles.emitFire(mx, my, 12, 18);
      if (Math.random() < 0.35) this.sfx.playShot(true);
    } else {
      this.sfx.playShot(w.id === 'smg');
    }

    if (w.id !== 'flamethrower') {
      this.particles.emitSparks(mx, my, Math.cos(shotAngle), Math.sin(shotAngle), 4, 0.7);
    }

    // Point-blank check: target standing right in front of player (ensures zero close-range misses)
    if (!p.vehicle) {
      let closestPed: Pedestrian | null = null;
      let closestDist = Infinity;
      for (let i = 0; i < this.pedestrians.length; i++) {
        const ped = this.pedestrians[i];
        if (!ped.alive) continue;
        const dx = ped.x - originX;
        const dy = ped.y - originY;
        const d = Math.hypot(dx, dy);
        if (d > muzzleDist + 16) continue;
        const fwd = dx * Math.cos(aimAngle) + dy * Math.sin(aimAngle);
        const lat = Math.abs(-dx * Math.sin(aimAngle) + dy * Math.cos(aimAngle));
        if (fwd > -4 && fwd <= muzzleDist + 16 && lat <= ped.radius + 8) {
          if (d < closestDist) {
            closestDist = d;
            closestPed = ped;
          }
        }
      }

      if (closestPed) {
        if (w.id === 'rocket') {
          this._triggerExplosion(closestPed.x, closestPed.y, w.blastRadius || 135, w.damage, true);
          return;
        }

        closestPed.hp -= w.damage;
        this._addCrimeHeat(closestPed.isCop ? 20 : 10, closestPed.x, closestPed.y);
        if (w.id === 'flamethrower') {
          this.particles.emitFire(closestPed.x, closestPed.y, 14, 24);
        } else {
          this.particles.emitBloodBurst(closestPed.x, closestPed.y, Math.cos(shotAngle) * 350, Math.sin(shotAngle) * 350);
        }

        if (closestPed.hp <= 0) {
          closestPed.alive = false;
          if (closestPed.isCop) this.statsCopsEliminated++;
          this.decals.add({
            kind: 'blood',
            x: closestPed.x,
            y: closestPed.y,
            angle: shotAngle,
            w: 22,
            h: 16,
            alpha: 0.85,
          });
          this._addScore(closestPed.isCop ? 100 : 50, closestPed.x, closestPed.y, '#facc15');
          this._checkTargetEliminated(closestPed);
          this._playNpcVoice(w.id === 'flamethrower' ? 'fire' : 'death', closestPed.x, closestPed.y, true);
        } else {
          closestPed.panicFrom(originX, originY, 4.0);
          if (closestPed.isCop) {
            this._playNpcVoice('cop', closestPed.x, closestPed.y);
          } else {
            this._playNpcVoice('panic', closestPed.x, closestPed.y);
          }
        }

        if (w.id !== 'flamethrower') {
          return;
        }
      }
    }

    this.projectiles.push({
      kind: w.id === 'rocket' ? 'rocket' : w.id === 'flamethrower' ? 'flame' : 'bullet',
      x: mx,
      y: my,
      prevX: p.vehicle ? mx : originX,
      prevY: p.vehicle ? my : originY,
      vx: Math.cos(shotAngle) * w.speed,
      vy: Math.sin(shotAngle) * w.speed,
      angle: shotAngle,
      dist: 0,
      maxRange: w.range,
      damage: w.damage,
      blastRadius: w.blastRadius || 0,
      fromPlayer: true,
      fromCop: false,
      ignoreVehicleId: p.vehicle ? p.vehicle.id : -1,
      smokeTimer: 0,
    });
  }

  private _fireCopBullet(cop: Pedestrian) {
    const dx = this.player.activeX - cop.x;
    const dy = this.player.activeY - cop.y;
    const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.14;
    const mx = cop.x + Math.cos(ang) * 14;
    const my = cop.y + Math.sin(ang) * 14;
    this.sfx.playShot(false);
    if (Math.random() < 0.35) {
      this._playNpcVoice('cop', cop.x, cop.y);
    }
    this.projectiles.push({
      kind: 'bullet',
      x: mx,
      y: my,
      prevX: cop.x,
      prevY: cop.y,
      vx: Math.cos(ang) * 650,
      vy: Math.sin(ang) * 650,
      angle: ang,
      dist: 0,
      maxRange: 340,
      damage: 11,
      blastRadius: 0,
      fromPlayer: false,
      fromCop: true,
      ignoreVehicleId: -1,
      smokeTimer: 0,
    });
  }

  private _updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const startX = pr.prevX;
      const startY = pr.prevY;
      const stepX = pr.vx * dt;
      const stepY = pr.vy * dt;
      pr.prevX = pr.x;
      pr.prevY = pr.y;
      pr.x += stepX;
      pr.y += stepY;
      pr.dist += Math.hypot(stepX, stepY);

      if (pr.kind === 'rocket') {
        pr.smokeTimer += dt;
        if (pr.smokeTimer >= 0.028) {
          pr.smokeTimer = 0;
          this.particles.emitSmoke(pr.x, pr.y, -pr.vx * 0.08, -pr.vy * 0.08, 13, 12);
        }
      } else if (pr.kind === 'flame') {
        pr.smokeTimer += dt;
        if (pr.smokeTimer >= 0.032) {
          pr.smokeTimer = 0;
          this.particles.emitFire(pr.x, pr.y, 12, 22);
        }
      }

      let hit = false;
      let hitX = pr.x;
      let hitY = pr.y;

      // Building check (O(1) spatial grid query)
      const minBx = Math.min(startX, pr.x) - 4;
      const minBy = Math.min(startY, pr.y) - 4;
      const maxBx = Math.max(startX, pr.x) + 4;
      const maxBy = Math.max(startY, pr.y) + 4;
      const nearBuildings = this.cityMap.queryBuildingsInAABB(minBx, minBy, maxBx, maxBy);
      for (let bIdx = 0; bIdx < nearBuildings.length; bIdx++) {
        const b = nearBuildings[bIdx];
        if (
          (pr.x >= b.x && pr.x <= b.x + b.w && pr.y >= b.y && pr.y <= b.y + b.h) ||
          (startX >= b.x && startX <= b.x + b.w && startY >= b.y && startY <= b.y + b.h)
        ) {
          hit = true;
          this.particles.emitSparks(hitX, hitY, -pr.vx, -pr.vy, 5, 0.85);
          break;
        }
      }

      // Vehicle check
      if (!hit) {
        for (let vIdx = 0; vIdx < this.vehicles.length; vIdx++) {
          const v = this.vehicles[vIdx];
          if (v.id === pr.ignoreVehicleId) continue;
          if (Math.abs(pr.x - v.x) > 65 || Math.abs(pr.y - v.y) > 65) continue;
          const hitNow = Physics.resolveCircleOBB(pr.x, pr.y, pr.kind === 'flame' ? 12 : 5, v);
          const hitMid = Physics.resolveCircleOBB((startX + pr.x) * 0.5, (startY + pr.y) * 0.5, pr.kind === 'flame' ? 12 : 5, v);
          if (hitNow || hitMid) {
            hit = true;
            if (pr.kind === 'bullet' || pr.kind === 'flame') {
              v.applyDamage(pr.damage, pr.fromPlayer);
              if (pr.fromPlayer && (v.archetype.isPolice || v.isPoliceAI)) {
                this._addCrimeHeat(pr.kind === 'flame' ? 7 : 15, pr.x, pr.y);
              }
              if (pr.kind === 'bullet') {
                this.particles.emitSparks(pr.x, pr.y, -pr.vx, -pr.vy, 7, 1.0);
              } else {
                this.particles.emitFire(pr.x, pr.y, 14, 24);
              }
            }
            break;
          }
        }
      }

      // Pedestrians check (Continuous raycast segment check so close-up cops never miss!)
      if (!hit && pr.fromPlayer) {
        for (let pIdx = 0; pIdx < this.pedestrians.length; pIdx++) {
          const ped = this.pedestrians[pIdx];
          if (!ped.alive) continue;
          const hitRadius = ped.radius + (pr.kind === 'flame' ? 14 : 7);
          const dSq = distToSegmentSquared(ped.x, ped.y, startX, startY, pr.x, pr.y);
          if (dSq <= hitRadius * hitRadius) {
            hit = true;
            hitX = ped.x;
            hitY = ped.y;
            if (pr.kind === 'bullet' || pr.kind === 'flame') {
              ped.hp -= pr.damage;
              this._addCrimeHeat(ped.isCop ? 18 : 10, ped.x, ped.y);
              if (pr.kind === 'flame') {
                this.particles.emitFire(ped.x, ped.y, 12, 22);
              } else {
                this.particles.emitBloodBurst(ped.x, ped.y, pr.vx, pr.vy);
              }
              if (ped.hp <= 0) {
                ped.alive = false;
                if (ped.isCop) this.statsCopsEliminated++;
                this.decals.add({
                  kind: 'blood',
                  x: ped.x,
                  y: ped.y,
                  angle: pr.angle,
                  w: 22,
                  h: 16,
                  alpha: 0.85,
                });
                this._addScore(ped.isCop ? 100 : 50, ped.x, ped.y, '#facc15');
                this._checkTargetEliminated(ped);
                this._playNpcVoice(pr.kind === 'flame' ? 'fire' : 'death', ped.x, ped.y, true);
              } else {
                ped.panicFrom(startX, startY, 4.0);
                if (ped.isCop) {
                  this._playNpcVoice('cop', ped.x, ped.y);
                } else {
                  this._playNpcVoice('panic', ped.x, ped.y);
                }
              }
            }
            break;
          }
        }
      }

      // Cop bullet vs player (continuous segment check)
      if (!hit && pr.fromCop && !this.player.vehicle && !this.player.downState) {
        const pRad = this.player.radius + 5;
        const dSq = distToSegmentSquared(this.player.x, this.player.y, startX, startY, pr.x, pr.y);
        if (dSq <= pRad * pRad) {
          hit = true;
          this._damagePlayer(pr.damage);
          this.particles.emitBloodBurst(this.player.x, this.player.y, pr.vx, pr.vy);
        }
      }

      if (hit || pr.dist >= pr.maxRange) {
        if (pr.kind === 'rocket') {
          this._triggerExplosion(hitX, hitY, pr.blastRadius || 135, pr.damage, pr.fromPlayer);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private _resolveVehicleCollisions() {
    const ts = this.cityMap.tileSize;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];

      // 1. Vehicles vs Buildings (O(1) spatial grid query)
      const nearBuildings = this.cityMap.queryBuildingsInAABB(v.x - 56, v.y - 56, v.x + 56, v.y + 56);
      for (let bIdx = 0; bIdx < nearBuildings.length; bIdx++) {
        const b = nearBuildings[bIdx];
        const hit = Physics.resolveOBBAABB(v, b.x, b.y, b.w, b.h);
        if (!hit) continue;

        v.x += hit.nx * hit.pen;
        v.y += hit.ny * hit.pen;
        const vn = v.vx * hit.nx + v.vy * hit.ny;
        if (vn < 0) {
          const impact = -vn;
          v.vx -= (1 + 0.34) * vn * hit.nx;
          v.vy -= (1 + 0.34) * vn * hit.ny;
          v.vx *= 0.88;
          v.vy *= 0.88;
          if (impact > 75) {
            v.applyDamage(impact * 0.085, v.driver === this.player);
            this.particles.emitSparks(hit.contactX, hit.contactY, hit.nx, hit.ny, 8, clamp(impact / 220, 0.6, 1.5));
            if (v.driver === this.player) {
              this.renderer3d.addShake(clamp(impact * 0.028, 2, 10), 0.16);
              this.sfx.playImpact();
            }
          }
        }
      }

      // 2. Vehicles vs Water
      const c0 = Math.floor((v.x - 40) / ts);
      const c1 = Math.floor((v.x + 40) / ts);
      const r0 = Math.floor((v.y - 40) / ts);
      const r1 = Math.floor((v.y + 40) / ts);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (this.cityMap.getTile(c, r) === TileType.WATER) {
            const hit = Physics.resolveOBBAABB(v, c * ts, r * ts, ts, ts);
            if (hit) {
              v.x += hit.nx * hit.pen;
              v.y += hit.ny * hit.pen;
              const vn = v.vx * hit.nx + v.vy * hit.ny;
              if (vn < 0) {
                v.vx -= 1.2 * vn * hit.nx;
                v.vy -= 1.2 * vn * hit.ny;
              }
            }
          }
        }
      }
    }

    // 3. Vehicle vs Vehicle
    for (let i = 0; i < this.vehicles.length; i++) {
      const a = this.vehicles[i];
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const b = this.vehicles[j];
        const maxReach = (a.length + b.length) * 0.5 + 14;
        if (Math.abs(a.x - b.x) > maxReach || Math.abs(a.y - b.y) > maxReach) continue;

        const hit = Physics.resolveOBBOBB(a, b);
        if (!hit) continue;

        const totalMass = a.mass + b.mass;
        const shareA = b.mass / totalMass;
        const shareB = a.mass / totalMass;
        a.x += hit.nx * hit.pen * shareA;
        a.y += hit.ny * hit.pen * shareA;
        b.x -= hit.nx * hit.pen * shareB;
        b.y -= hit.ny * hit.pen * shareB;

        const rvx = a.vx - b.vx;
        const rvy = a.vy - b.vy;
        const velAlongNormal = rvx * hit.nx + rvy * hit.ny;
        if (velAlongNormal < 0) {
          const restitution = 0.42;
          const jImp = (-(1 + restitution) * velAlongNormal) / (1 / a.mass + 1 / b.mass);
          a.vx += (jImp / a.mass) * hit.nx;
          a.vy += (jImp / a.mass) * hit.ny;
          b.vx -= (jImp / b.mass) * hit.nx;
          b.vy -= (jImp / b.mass) * hit.ny;

          const impact = -velAlongNormal;
          if (impact > 75) {
            const byPlayer = a.driver === this.player || b.driver === this.player;
            a.applyDamage(impact * 0.08 * (b.mass / a.mass), byPlayer);
            b.applyDamage(impact * 0.08 * (a.mass / b.mass), byPlayer);
            this.particles.emitSparks(hit.contactX, hit.contactY, hit.nx, hit.ny, 9, clamp(impact / 210, 0.7, 1.5));
            if (byPlayer) {
              this.renderer3d.addShake(clamp(impact * 0.032, 2.5, 11), 0.18);
              this.sfx.playImpact();
              if (a.isPoliceAI || b.isPoliceAI) {
                this._addCrimeHeat(8, hit.contactX, hit.contactY);
              }
            }
          }
        }
      }
    }
  }

  private _updatePedInteractions() {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (!ped.alive || ped.exitingVehicle || ped.knockdownTimer > 0.55) continue;

      // Vehicle collisions with pedestrians
      for (let vIdx = 0; vIdx < this.vehicles.length; vIdx++) {
        const v = this.vehicles[vIdx];
        if (Math.abs(ped.x - v.x) > 58 || Math.abs(ped.y - v.y) > 58) continue;
        const hit = Physics.resolveCircleOBB(ped.x, ped.y, ped.radius, v);
        if (!hit) continue;

        const spd = v.speed;
        if (spd > 62) {
          ped.alive = false;
          this.statsPedsRunOver++;
          if (ped.isCop) this.statsCopsEliminated++;
          this.decals.add({
            kind: 'blood',
            x: ped.x,
            y: ped.y,
            angle: Math.atan2(v.vy, v.vx),
            w: 24,
            h: 16,
            alpha: 0.88,
          });
          this.particles.emitBloodBurst(ped.x, ped.y, v.vx, v.vy);
          this._playNpcVoice('squash', ped.x, ped.y, true);
          if (v.driver === this.player) {
            this.renderer3d.addShake(4.2, 0.13);
            this.sfx.playScore(!!ped.troupeStyle);
            const basePts = ped.troupeStyle ? 150 : ped.isCop ? 120 : 50;
            this._addScore(basePts, ped.x, ped.y, '#facc15');
            this._addCrimeHeat(ped.isCop ? 20 : 12, ped.x, ped.y);
            this._panicNearbyPeds(ped.x, ped.y, 210);
          }
          this._checkTargetEliminated(ped);
          break;
        } else {
          ped.x = hit.x;
          ped.y = hit.y;
          if (spd > 18) ped.panicFrom(v.x, v.y, 3.0);
        }
      }

      if (!ped.alive) continue;

      // Sprint bump panic on foot
      if (!this.player.vehicle && !this.player.downState && !ped.isCop) {
        const d = Math.hypot(ped.x - this.player.x, ped.y - this.player.y);
        if (this.player.isSprinting && d < 62) {
          ped.panicFrom(this.player.x, this.player.y, 3.5);
          this._playNpcVoice('bump', ped.x, ped.y);
        } else if (d < this.player.radius + ped.radius + 3) {
          ped.panicFrom(this.player.x, this.player.y, 2.8);
          this._playNpcVoice('bump', ped.x, ped.y);
        }
      }
    }
  }

  private _checkTargetEliminated(ped: Pedestrian) {
    if (this.activeMission?.type === 'ELIMINATE_TARGET' && this.activeMission.targetPedId === ped.id) {
      this._completeActiveMission();
    }
  }

  private _startNextMission(phoneIdx: number) {
    const mNum = this.missionCounter++;
    const ts = this.cityMap.tileSize;
    const id = this.nextMissionId++;
    this.cityMap.payphones[phoneIdx].active = false;

    const kind = mNum % 3;
    if (kind === 0) {
      // STEAL THE SPORTS CAR -> DELIVER TO LIBERTY CITY DOCKS
      const spawnTile = this.cityMap.roadTiles[Math.floor(Math.random() * this.cityMap.roadTiles.length)];
      const sx = (spawnTile.c + 0.5) * ts;
      const sy = (spawnTile.r + 0.5) * ts;
      const car = new Vehicle(this.nextVehicleId++, VehicleArchetypes.SPORTS, sx, sy, 0);
      car.isMissionTarget = true;
      this.vehicles.push(car);

      const dock =
        this.cityMap.docks[Math.floor(Math.random() * this.cityMap.docks.length)] ??
        { name: 'Harbor Docks', bayX: 18.5 * ts, bayY: 221.5 * ts };
      const dropX = dock.bayX;
      const dropY = dock.bayY;
      this.activeMission = {
        id,
        type: 'STEAL_CAR',
        title: 'HOT WHEELS',
        briefing: 'STEAL THE MARKED BANSHEE GT SPORTS CAR!',
        reward: 8000,
        targetX: sx,
        targetY: sy,
        targetVehicleId: car.id,
        dropoffX: dropX,
        dropoffY: dropY,
        phase: 'PRIMARY',
        timer: 0,
      };
      this.showBanner('MISSION: HOT WHEELS', 'STEAL THE MARKED BANSHEE GT!', '#facc15', 3.4);
    } else if (kind === 1) {
      // ELIMINATE THE TARGET
      const tTile = this.cityMap.walkTiles[Math.floor(Math.random() * this.cityMap.walkTiles.length)];
      const target = new Pedestrian(this.nextPedId++);
      target.spawnAsTarget(tTile.c, tTile.r, this.cityMap);
      this.pedestrians.push(target);

      this.activeMission = {
        id,
        type: 'ELIMINATE_TARGET',
        title: 'MOB CONTRACT',
        briefing: 'ELIMINATE THE RED MOB TARGET!',
        reward: 10000,
        targetX: target.x,
        targetY: target.y,
        targetPedId: target.id,
        phase: 'PRIMARY',
        timer: 0,
      };
      this.showBanner('MISSION: MOB CONTRACT', 'ELIMINATE THE MARKED TARGET!', '#ef4444', 3.4);
    } else {
      // ESCAPE THE COPS
      this.crimeHeat = Math.max(this.crimeHeat, 42);
      this.wantedDecayGrace = 4.0;
      this._recomputeWantedLevel();

      this.activeMission = {
        id,
        type: 'ESCAPE_COPS',
        title: 'HEAT WAVE',
        briefing: 'LOSE THE POLICE WANTED LEVEL TO COLLECT!',
        reward: 12000,
        targetX: this.player.activeX,
        targetY: this.player.activeY,
        phase: 'PRIMARY',
        timer: 0,
      };
      this.showBanner('MISSION: HEAT WAVE', 'ESCAPE THE COPS AND LOSE YOUR HEAT!', '#38bdf8', 3.4);
    }
    this.sfx.playScore(true);
    this._emitHud(true);
  }

  private _completeActiveMission() {
    if (!this.activeMission) return;
    const reward = this.activeMission.reward;
    this.multiplier = Math.min(8, this.multiplier + 1);
    const totalCash = reward * this.multiplier;
    this.score += totalCash;
    this.popups.spawn(this.player.activeX, this.player.activeY, `+$${totalCash}`, '#4ade80', 1.45);
    this.sfx.playMissionComplete();
    this.showBanner(
      'MISSION PASSED!',
      `+$${totalCash.toLocaleString()}   MULTIPLIER x${this.multiplier}`,
      '#4ade80',
      3.8
    );
    this.activeMission = null;
    this.cityMap.payphones.forEach((p) => (p.active = true));
    this.payphoneCooldown = 3.0;

    if (!this.stageClearedOnce && this.score >= Config.STAGE_CLEAR_SCORE) {
      this.stageClearedOnce = true;
      this.phase = 'STAGE_CLEAR';
    }
    this._emitHud(true);
  }

  private _updateMissions(dt: number) {
    if (this.payphoneCooldown > 0) this.payphoneCooldown -= dt;

    // Check phone booth triggers when idle
    if (!this.activeMission && this.payphoneCooldown <= 0 && !this.player.downState) {
      for (let i = 0; i < this.cityMap.payphones.length; i++) {
        const phone = this.cityMap.payphones[i];
        if (!phone.active) continue;
        if (Math.hypot(this.player.activeX - phone.x, this.player.activeY - phone.y) < 32) {
          this._startNextMission(i);
          return;
        }
      }
      return;
    }

    const m = this.activeMission;
    if (!m) return;
    m.timer += dt;

    if (m.type === 'STEAL_CAR') {
      const car = this.vehicles.find((v) => v.id === m.targetVehicleId);
      if (!car || car.wrecked) {
        this.activeMission = null;
        this.cityMap.payphones.forEach((p) => (p.active = true));
        this.showBanner('MISSION FAILED', 'TARGET VEHICLE DESTROYED', '#ef4444', 3.0);
        return;
      }
      if (m.phase === 'PRIMARY') {
        m.targetX = car.x;
        m.targetY = car.y;
        if (car.driver === this.player && m.dropoffX !== undefined && m.dropoffY !== undefined) {
          m.phase = 'DROPOFF';
          m.targetX = m.dropoffX;
          m.targetY = m.dropoffY;
          m.briefing = 'DELIVER THE BANSHEE GT TO HARBOR DOCKS!';
          this.showBanner('DROP-OFF POINT', 'DRIVE TO HARBOR DOCKS GARAGE!', '#4ade80', 2.8);
        }
      } else if (m.phase === 'DROPOFF') {
        if (car.driver === this.player && Math.hypot(car.x - m.targetX, car.y - m.targetY) < 48) {
          car.isMissionTarget = false;
          this._completeActiveMission();
        }
      }
    } else if (m.type === 'ELIMINATE_TARGET') {
      const target = this.pedestrians.find((p) => p.id === m.targetPedId);
      if (!target || !target.alive) {
        this._completeActiveMission();
      } else {
        m.targetX = target.x;
        m.targetY = target.y;
      }
    } else if (m.type === 'ESCAPE_COPS') {
      m.targetX = this.player.activeX;
      m.targetY = this.player.activeY;
      // Accelerated heat decay if evading cleanly out of immediate police contact
      this.wantedZeroTimer += dt;
      if (this.wantedLevel === 0 || m.timer >= 28) {
        this.crimeHeat = 0;
        this.wantedLevel = 0;
        this._completeActiveMission();
      }
    }
  }

  private _updateLandmarks(dt: number) {
    if (this.sprayCooldown > 0) this.sprayCooldown = Math.max(0, this.sprayCooldown - dt);
    if (this.hospitalCooldown > 0) this.hospitalCooldown = Math.max(0, this.hospitalCooldown - dt);
    this.nearestLandmarkPrompt = '';

    const px = this.player.activeX;
    const py = this.player.activeY;
    const bombPressed = this.input.consumeBomb();

    // Detonate armed car bomb remotely or inside vehicle with [B]
    if (bombPressed && this.armedBombVehicleId !== null) {
      const bv = this.vehicles.find((v) => v.id === this.armedBombVehicleId && !v.wrecked);
      this.armedBombVehicleId = null;
      if (bv) {
        bv.hasBomb = false;
        bv.wrecked = true;
        bv.isAI = false;
        bv.isPoliceAI = false;
        if (bv.driver === this.player) {
          bv.driver = null;
          this.player.vehicle = null;
          this.player.x = bv.x;
          this.player.y = bv.y;
          this._damagePlayer(95);
        }
        this._triggerExplosion(bv.x, bv.y, 175, 220, true);
        return;
      }
    }

    if (this.player.downState) return;

    // 1. Hospitals (+) — Heal to 100 HP
    for (let i = 0; i < this.cityMap.hospitals.length; i++) {
      const h = this.cityMap.hospitals[i];
      const d = Math.hypot(px - h.x, py - h.y);
      if (d < 34) {
        if (this.player.health < this.player.maxHealth && this.hospitalCooldown <= 0) {
          this.player.health = this.player.maxHealth;
          this.hospitalCooldown = 4.0;
          this.sfx.playScore(true);
          this.popups.spawn(h.x, h.y, '+100 HP', '#4ade80', 1.3);
          this.showBanner(h.name.toUpperCase(), 'HEALTH RESTORED TO 100%', '#4ade80', 2.4);
          this._emitHud(true);
        } else {
          this.nearestLandmarkPrompt = `${h.name} — Full Health`;
        }
        return;
      }
    }

    // 2. Spray Shops — Spend $500 to respray vehicle, repair hull & wipe ALL wanted levels
    for (let i = 0; i < this.cityMap.sprayShops.length; i++) {
      const sp = this.cityMap.sprayShops[i];
      const d = Math.min(
        Math.hypot(px - sp.x, py - sp.y),
        Math.hypot(px - sp.bayX, py - sp.bayY)
      );
      if (d < 36) {
        const car = this.player.vehicle;
        if (!car) {
          this.nearestLandmarkPrompt = `${sp.name} — Drive a vehicle in ($500 clears Wanted!)`;
        } else if (this.sprayCooldown <= 0 && (this.wantedLevel > 0 || this.crimeHeat > 0 || car.hp < car.maxHp)) {
          const cost = 500;
          if (this.score >= cost) {
            this.score -= cost;
            this.sprayCooldown = 3.5;
            this.wantedLevel = 0;
            this.crimeHeat = 0;
            this.wantedDecayGrace = 0;
            this.player.bustProgress = 0;
            car.hp = car.maxHp;
            car.burnTimer = 2.0;
            car.wrecked = false;

            const tints: [number, number, number][] = [
              [1.0, 0.45, 0.45],
              [0.45, 0.95, 0.65],
              [0.5, 0.78, 1.0],
              [1.0, 0.85, 0.35],
              [0.95, 0.52, 0.95],
              [0.95, 0.95, 0.98],
            ];
            const pick = tints[Math.floor(Math.random() * tints.length)];
            car.tintR = pick[0];
            car.tintG = pick[1];
            car.tintB = pick[2];

            // Disperse nearby cops / chase cars
            for (let k = 0; k < this.vehicles.length; k++) {
              const cv = this.vehicles[k];
              if (cv.isPoliceAI) {
                cv.isPoliceAI = false;
                cv.isAI = true;
              }
            }
            for (let k = 0; k < this.pedestrians.length; k++) {
              if (this.pedestrians[k].isCop) {
                this._respawnPedestrianInRing(this.pedestrians[k]);
              }
            }

            this.particles.emitSmoke(car.x, car.y, 0, 0, 28, 16);
            this.sfx.playMissionComplete();
            this.popups.spawn(car.x, car.y, '-$500 RESPRAY!', '#4ade80', 1.45);
            this.showBanner('WANTED CLEARED!', `${sp.name.toUpperCase()} — FRESH PAINT`, '#4ade80', 2.8);
            this._emitHud(true);
          } else {
            this.nearestLandmarkPrompt = `${sp.name} — Need $500 to Respray & Clear Wanted`;
          }
        } else {
          this.nearestLandmarkPrompt = `${sp.name} — Clean & Repaired`;
        }
        return;
      }
    }

    // 3. Bomb Shops — Arm Car Bomb ($500) with [B]
    for (let i = 0; i < this.cityMap.bombShops.length; i++) {
      const bs = this.cityMap.bombShops[i];
      const d = Math.min(
        Math.hypot(px - bs.x, py - bs.y),
        Math.hypot(px - bs.bayX, py - bs.bayY)
      );
      if (d < 36) {
        const car = this.player.vehicle;
        if (!car) {
          this.nearestLandmarkPrompt = `${bs.name} — Bring a car to rig a Bomb ($500)`;
        } else if (car.hasBomb) {
          this.nearestLandmarkPrompt = `${bs.name} — Car Bomb Armed! Exit & press B to Detonate`;
        } else if (this.score < 500) {
          this.nearestLandmarkPrompt = `${bs.name} — Need $500 for Car Bomb`;
        } else {
          this.nearestLandmarkPrompt = `${bs.name} — Press B to rig Car Bomb ($500)`;
          if (bombPressed) {
            this.score -= 500;
            car.hasBomb = true;
            this.armedBombVehicleId = car.id;
            this.sfx.playScore(true);
            this.popups.spawn(car.x, car.y, '-$500 BOMB ARMED', '#fb923c', 1.35);
            this.showBanner('CAR BOMB FITTED', 'PARK & PRESS [B] TO DETONATE!', '#fb923c', 2.8);
            this._emitHud(true);
          }
        }
        return;
      }
    }

    // 4. Docks harbor info
    for (let i = 0; i < this.cityMap.docks.length; i++) {
      const dk = this.cityMap.docks[i];
      if (Math.hypot(px - dk.x, py - dk.y) < 38) {
        this.nearestLandmarkPrompt = `${dk.name} — Export Harbor`;
        return;
      }
    }
  }

  private _updateFixed(dt: number) {
    this.elapsedSec += dt;

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }

    // Handle Title Screen live city preview
    if (this.phase === 'TITLE') {
      if (this.input.consumePress('Enter') || this.input.consumePress('NumpadEnter')) {
        this.startGame();
        return;
      }
      const spawn = this.cityMap.getSpawnPoint();
      const orbitX = spawn.x + Math.cos(this.elapsedSec * 0.14) * 260;
      const orbitY = spawn.y + Math.sin(this.elapsedSec * 0.14) * 220;
      this.renderer3d.camX = orbitX;
      this.renderer3d.camZ = orbitY;
      this.renderer3d.camHeight = 690;
      this._stepLivingCityOnly(dt);
      this.input.clearFramePresses();
      return;
    }

    if (this.input.consumePress('KeyP') || this.input.consumePress('Escape')) {
      this.togglePause();
      this.input.clearFramePresses();
      return;
    }

    if (this.phase === 'STAGE_CLEAR') {
      if (this.input.consumePress('Enter') || this.input.consumePress('NumpadEnter')) {
        this.continueFreeRoam();
      }
      this.input.clearFramePresses();
      return;
    }

    if (this.phase === 'PAUSED') {
      this.input.clearFramePresses();
      return;
    }

    // Quick toggles
    if (this.input.consumePress('KeyZ')) this.toggleZoom();
    if (this.input.consumePress('KeyV')) this.toggleSpeedZoom();
    if (this.input.consumePress('KeyM')) this.toggleRadar();
    if (this.input.consumePress('KeyN')) this.toggleSfx();
    if (this.input.consumePress('KeyR')) this.restartStage();

    // Weapon selection (1-5 or mouse wheel)
    if (this.input.consumePress('Digit1')) this.selectWeapon(0);
    if (this.input.consumePress('Digit2')) this.selectWeapon(1);
    if (this.input.consumePress('Digit3')) this.selectWeapon(2);
    if (this.input.consumePress('Digit4')) this.selectWeapon(3);
    if (this.input.consumePress('Digit5')) this.selectWeapon(4);
    const wheel = this.input.consumeWheelStep();
    if (wheel !== 0) {
      const next = (this.player.weaponIndex + (wheel > 0 ? 1 : -1) + Weapons.length) % Weapons.length;
      this.selectWeapon(next);
    }

    // Down timer (BUSTED / WASTED)
    if (this.player.downState) {
      this.player.downTimer -= dt;
      if (this.player.downTimer <= 0) {
        this._respawnPlayerAfterDown();
      }
    }

    // Enter / Exit vehicles
    if (this.input.consumeInteract()) {
      this.sfx.unlock();
      this.player.tryToggleVehicle(
        this.cityMap,
        this.vehicles,
        this.sfx,
        this._spawnCarjackNpc,
        (v, _wasAI, wasPoliceAI) => {
          this.statsCarsStolen++;
          if (wasPoliceAI || v.archetype.isPolice) {
            this._addCrimeHeat(22, v.x, v.y);
          }
          this.sfx.playScore(false);
        }
      );
    }

    // Jail Free Cards collection
    for (const card of this.cityMap.jailFreeCards) {
      if (!card.collected && Math.hypot(this.player.activeX - card.x, this.player.activeY - card.y) < 32) {
        card.collected = true;
        this.hasJailFreeCard = true;
        this.score += 5000;
        this.popups.spawn(card.x, card.y, '+ $5,000\nJAIL FREE CARD!', '#facc15', 1.8);
        this.sfx.playMissionComplete();
        this.showBanner('GET OUTTA JAIL FREE!', 'ARREST IMMUNITY ACQUIRED!', '#facc15', 3.0);
        this._emitHud(true);
      }
    }

    // Horn
    if (this.input.consumeHorn() && this.player.vehicle) {
      this.sfx.unlock();
      this.sfx.playHorn(1.0);
    }

    // Fire weapon
    const weapon = this.player.weapon;
    const fireHeld = this.input.isFireDown();
    const firePressed = this.input.consumeShoot();
    if ((weapon.auto && fireHeld) || (!weapon.auto && (firePressed || fireHeld))) {
      if (firePressed) this.sfx.unlock();
      this._firePlayerWeapon();
    }

    // Update Player
    this.player.updateFixed(dt, this.input, this.cityMap, this.vehicles, this.sfx);

    // Update Vehicles & Burn Countdown Explosions
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      v.updateFixed(
        dt,
        this.input,
        this.cityMap,
        this.vehicles,
        this.pedestrians,
        this.player,
        this.sfx,
        this.renderer3d.camX,
        this.renderer3d.camZ,
        this.particles,
        this.decals,
        this.wantedLevel
      );

      if (!v.wrecked && v.hp <= 0 && v.burnTimer <= 0) {
        v.wrecked = true;
        v.isAI = false;
        v.isPoliceAI = false;
        const wasPlayerCar = v.driver === this.player;
        if (wasPlayerCar) {
          v.driver = null;
          this.player.vehicle = null;
          this.player.x = v.x;
          this.player.y = v.y;
          this._damagePlayer(85);
        }
        this._triggerExplosion(v.x, v.y, 140, 145, v.lastDamagedByPlayer || wasPlayerCar);
      }

      // Despawn destroyed cars when they get out of the player viewport
      if (v.wrecked && !this.renderer3d.isPointInViewport(v.x, v.y, 48)) {
        this.renderer3d.removeVehicleNode(v.id);
        this.vehicles.splice(i, 1);
        continue;
      }

      // Cull distant AI cars
      if (v.isAI && !v.isPoliceAI && !v.isMissionTarget && !v.driver) {
        if (Math.hypot(v.x - this.renderer3d.camX, v.y - this.renderer3d.camZ) > 1160) {
          this._spawnTrafficVehicle(v, true);
        }
      }
    }

    // Maintain ambient traffic AI pool if any traffic cars were destroyed and despawned
    let activeTrafficCount = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.isAI && !v.wrecked && !v.isPoliceAI && !v.isMissionTarget && !v.driver) {
        activeTrafficCount++;
      }
    }
    if (activeTrafficCount < Config.MAX_TRAFFIC_AI) {
      const aiPoolKeys: (keyof typeof VehicleArchetypes)[] = [
        'SPORTS',
        'SUPER',
        'FASTBACK',
        'MUSCLE',
        'TAXI',
        'VAN',
        'BUS',
      ];
      const key = aiPoolKeys[Math.floor(Math.random() * aiPoolKeys.length)];
      const fresh = new Vehicle(this.nextVehicleId++, VehicleArchetypes[key], 0, 0, 0);
      this._spawnTrafficVehicle(fresh, true);
      this.vehicles.push(fresh);
    }

    this._resolveVehicleCollisions();

    // Update Pedestrians & Cops
    let closestCopDist = Infinity;
    let aliveCount = 0;
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const ped = this.pedestrians[i];
      if (ped.alive) {
        aliveCount++;
        ped.updateFixed(dt, this.cityMap, this.player, this.wantedLevel, (cop) => this._fireCopBullet(cop));
        if (ped.isCop) {
          const d = Math.hypot(ped.x - this.player.activeX, ped.y - this.player.activeY);
          if (d < closestCopDist) closestCopDist = d;
        }

        if (
          !ped.isCop &&
          !ped.isMissionTarget &&
          !ped.exitingVehicle &&
          ped.knockdownTimer <= 0 &&
          Math.hypot(ped.x - this.renderer3d.camX, ped.y - this.renderer3d.camZ) > 1080
        ) {
          this._respawnPedestrianInRing(ped);
        }
      } else {
        // Dead NPC corpse: leave in world until it gets out of the player's viewport!
        const inViewport = this.renderer3d.isPointInViewport(ped.x, ped.y, 64);
        if (!inViewport) {
          if (ped.isCop) {
            if (this.pedestrians.length > Config.MAX_PEDESTRIANS) {
              this.pedestrians.splice(i, 1);
            } else {
              this._respawnPedestrianInRing(ped);
            }
          } else {
            this._respawnPedestrianInRing(ped);
          }
        }
      }
    }

    // Maintain live city pedestrian density even if many corpses remain on screen
    if (aliveCount < 28 && this.pedestrians.length < 88) {
      const freshPed = new Pedestrian(this.nextPedId++);
      this._respawnPedestrianInRing(freshPed);
      this.pedestrians.push(freshPed);
    }

    this._updatePedInteractions();
    this._updateProjectiles(dt);
    this.particles.updateFixed(dt);
    this.popups.updateFixed(dt);

    // Update voice cooldown & ambient viewport NPC chatter
    if (this.voiceCooldown > 0) {
      this.voiceCooldown -= dt;
    }

    if (this.wantedLevel >= 1) {
      this.copVoiceTimer -= dt;
      if (this.copVoiceTimer <= 0) {
        this.copVoiceTimer = 2.8 + Math.random() * 2.2;
        const copInView = this.pedestrians.find(
          (p) => p.alive && p.isCop && this.renderer3d.isPointInViewport(p.x, p.y, 48)
        );
        if (copInView) {
          this._playNpcVoice('cop', copInView.x, copInView.y);
        }
      }
    }

    this.ambientVoiceTimer -= dt;
    if (this.ambientVoiceTimer <= 0) {
      this.ambientVoiceTimer = 3.2 + Math.random() * 2.8;
      const visiblePeds = this.pedestrians.filter(
        (p) => p.alive && !p.isCop && p.panicTimer <= 0 && this.renderer3d.isPointInViewport(p.x, p.y, 48)
      );
      if (visiblePeds.length > 0) {
        const chosen = visiblePeds[Math.floor(Math.random() * visiblePeds.length)];
        if (chosen.troupeStyle) {
          this._playNpcVoice('krishna', chosen.x, chosen.y);
        } else {
          this._playNpcVoice('ambient', chosen.x, chosen.y);
        }
      }
    }

    // Police Wanted System & Busting
    if (this.wantedLevel > 0) {
      if (this.wantedDecayGrace > 0) {
        this.wantedDecayGrace -= dt;
      } else {
        this.crimeHeat = Math.max(0, this.crimeHeat - dt * (this.activeMission?.type === 'ESCAPE_COPS' ? 5.2 : 2.8));
        this._recomputeWantedLevel();
      }

      let activePoliceCars = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (!v.isPoliceAI || v.wrecked) continue;
        activePoliceCars++;
        const dToPlayer = Math.hypot(v.x - this.player.activeX, v.y - this.player.activeY);
        if (
          this.wantedLevel < 4 &&
          !v.policeCrewExited &&
          dToPlayer < 145 &&
          v.speed < 48
        ) {
          this._spawnCopFromCruiser(v);
        }
        if (dToPlayer < closestCopDist) closestCopDist = dToPlayer;
      }

      this.copSpawnTimer -= dt;
      const targetPolice = Math.min(4, this.wantedLevel + 1);
      if (activePoliceCars < targetPolice && this.copSpawnTimer <= 0) {
        this.copSpawnTimer = 2.4;
        this._spawnPoliceUnit();
      }

      if (this.wantedLevel === 4) {
        // High wanted level 4: deadly force, no arrests / busting
        this.player.bustProgress = 0;
      } else {
        let boxedIn = false;
        if (this.player.vehicle) {
          const v = this.player.vehicle;
          if (v.speed < 14) {
            let nearbyCopsCount = 0;
            for (let i = 0; i < this.vehicles.length; i++) {
              const other = this.vehicles[i];
              if ((other.isPoliceAI || other.archetype.isPolice) && Math.hypot(other.x - v.x, other.y - v.y) < 65) {
                nearbyCopsCount++;
              }
            }
            for (let i = 0; i < this.pedestrians.length; i++) {
              const p = this.pedestrians[i];
              if (p.alive && p.isCop && Math.hypot(p.x - v.x, p.y - v.y) < 50) {
                nearbyCopsCount++;
              }
            }
            if (nearbyCopsCount >= 2) {
              boxedIn = true;
            }
          }
        }

        const playerSpeed = this.player.speed;
        if (closestCopDist < 38 && (playerSpeed < 25 || boxedIn) && !this.player.downState) {
          this.player.bustProgress = clamp(this.player.bustProgress + dt * (boxedIn ? 0.95 : 0.72), 0, 1);
          if (this.player.bustProgress >= 1) {
            this._triggerPlayerDown('BUSTED');
          }
        } else {
          this.player.bustProgress = Math.max(0, this.player.bustProgress - dt * 0.85);
        }
      }
    } else {
      this.player.bustProgress = 0;
      // Release police AI cars back to traffic
      for (let i = 0; i < this.vehicles.length; i++) {
        if (this.vehicles[i].isPoliceAI) {
          this.vehicles[i].isPoliceAI = false;
        }
      }
    }

    // Missions, Payphones & Map Landmarks (Hospitals, Spray Shops, Bomb Shops, Docks)
    this._updateMissions(dt);
    this._updateLandmarks(dt);

    // Camera
    this.renderer3d.updateCameraFixed(dt, this.player);

    // Continuous Web Audio Synth
    let nearPhone = false;
    if (!this.activeMission) {
      for (let i = 0; i < this.cityMap.payphones.length; i++) {
        const ph = this.cityMap.payphones[i];
        if (ph.active && Math.hypot(this.player.activeX - ph.x, this.player.activeY - ph.y) < 260) {
          nearPhone = true;
          break;
        }
      }
    }

    this.sfx.updateContinuous({
      inVehicle: !!this.player.vehicle,
      speed: this.player.vehicle ? this.player.vehicle.speed : 0,
      maxSpeed: this.player.vehicle ? this.player.vehicle.archetype.maxSpeed : 400,
      isSkidding: this.player.vehicle ? this.player.vehicle.isSkidding : false,
      wantedLevel: this.wantedLevel,
      nearPayphone: nearPhone,
      paused: false,
      elapsedSec: this.elapsedSec,
    });

    this.input.clearFramePresses();
  }

  private _stepLivingCityOnly(dt: number) {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      v.updateFixed(
        dt,
        this.input,
        this.cityMap,
        this.vehicles,
        this.pedestrians,
        this.player,
        this.sfx,
        this.renderer3d.camX,
        this.renderer3d.camZ,
        this.particles,
        this.decals
      );
      if (v.wrecked && !this.renderer3d.isPointInViewport(v.x, v.y, 48)) {
        this.renderer3d.removeVehicleNode(v.id);
        this.vehicles.splice(i, 1);
        continue;
      }
      if (v.isAI && Math.hypot(v.x - this.renderer3d.camX, v.y - this.renderer3d.camZ) > 1160) {
        this._spawnTrafficVehicle(v, true);
      }
    }
    this._resolveVehicleCollisions();
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.alive) p.updateFixed(dt, this.cityMap, this.player, 0, () => {});
    }
    this.particles.updateFixed(dt);
  }

  private _computeScreenPopups(): ScreenPopup[] {
    if (this.popups.items.length === 0) return EMPTY_POPUPS;
    const w = this.renderer3d.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer3d.renderer.domElement.clientHeight || window.innerHeight;
    const out: ScreenPopup[] = [];
    for (let i = 0; i < this.popups.items.length; i++) {
      const p = this.popups.items[i];
      _projVec.set(p.x, 18, p.y).project(this.renderer3d.camera);
      out.push({
        x: (_projVec.x * 0.5 + 0.5) * w,
        y: (-_projVec.y * 0.5 + 0.5) * h,
        text: p.text,
        color: p.color,
        alpha: clamp(p.life / p.maxLife, 0, 1),
      });
    }
    return out;
  }

  private _emitHud(force = false) {
    const now = performance.now();
    const minIntervalMs = this.popups.items.length > 0 || this.player.bustProgress > 0 ? 45 : 100;
    if (!force && now - this.lastHudEmitMs < minIntervalMs) return;
    this.lastHudEmitMs = now;

    const ts = this.cityMap.tileSize;
    const col = clamp(Math.floor(this.player.activeX / ts), 0, this.cityMap.cols - 1);
    const row = clamp(Math.floor(this.player.activeY / ts), 0, this.cityMap.rows - 1);

    let promptText = '';
    if (this.player.carjack) {
      promptText = `Stealing ${this.player.carjack.vehicle.name}...`;
    } else if (this.nearestLandmarkPrompt) {
      promptText = this.nearestLandmarkPrompt;
    } else if (this.armedBombVehicleId !== null && !this.player.vehicle) {
      promptText = 'Press B to Detonate Car Bomb!';
    } else if (this.player.vehicle) {
      promptText = `${this.player.vehicle.name} • SPACE Drift • F Exit`;
    } else if (this.player.nearestVehicle) {
      promptText = `Press F to steal ${this.player.nearestVehicle.name}`;
    } else if (!this.activeMission) {
      for (let i = 0; i < this.cityMap.payphones.length; i++) {
        const ph = this.cityMap.payphones[i];
        if (ph.active && Math.hypot(this.player.x - ph.x, this.player.y - ph.y) < 120) {
          promptText = 'Walk into the ringing Payphone for a Mission!';
          break;
        }
      }
    }

    let arrowAngle: number | null = null;
    let arrowVisible = false;
    if (this.activeMission) {
      const dx = this.activeMission.targetX - this.player.activeX;
      const dy = this.activeMission.targetY - this.player.activeY;
      if (Math.hypot(dx, dy) > 90) {
        arrowAngle = Math.atan2(dy, dx);
        arrowVisible = true;
      }
    } else {
      // Point toward nearest active ringing payphone if none active
      let bestDist = Infinity;
      for (let i = 0; i < this.cityMap.payphones.length; i++) {
        const ph = this.cityMap.payphones[i];
        if (!ph.active) continue;
        const d = Math.hypot(ph.x - this.player.activeX, ph.y - this.player.activeY);
        if (d < bestDist) {
          bestDist = d;
          if (d > 85) {
            arrowAngle = Math.atan2(ph.y - this.player.activeY, ph.x - this.player.activeX);
            arrowVisible = true;
          }
        }
      }
    }

    const snap: HudSnapshot = {
      phase: this.phase,
      fps: this.currentFps,
      frameMs: this.currentFrameMs,
      score: this.score,
      multiplier: this.multiplier,
      lives: this.lives,
      health: Math.round(this.player.health),
      armor: Math.round(this.player.armor),
      weaponIndex: this.player.weaponIndex,
      weaponName: this.player.weapon.name,
      ammo: this.player.ammo[this.player.weaponIndex],
      wantedLevel: this.wantedLevel,
      bustProgress: this.player.bustProgress,
      downState: this.player.downState,
      hasJailFreeCard: this.hasJailFreeCard,
      criminalRecord: this.criminalRecord,
      district: this.cityMap.getDistrictName(col, row),
      promptText,
      missionTitle: this.activeMission ? this.activeMission.title : 'FREE ROAM',
      missionText: this.activeMission
        ? this.activeMission.briefing
        : 'Follow yellow arrow to a ringing payphone',
      missionArrowAngle: arrowAngle,
      missionArrowVisible: arrowVisible,
      bannerTitle: this.bannerTitle,
      bannerSub: this.bannerSub,
      bannerColor: this.bannerColor,
      bannerVisible: this.bannerTimer > 0,
      speedMph: Math.round(this.player.speed * 0.25),
      zoomLabel: this.renderer3d.debugWide
        ? 'WIDE DEBUG'
        : this.renderer3d.autoSpeedZoom
          ? 'DYNAMIC'
          : 'FIXED',
      sfxEnabled: this.sfx.enabled,
      showRadar: this.showRadar,
      debugWide: this.renderer3d.debugWide,
    };

    this.onHudUpdate(snap, this._computeScreenPopups());
  }

  private _loop = (now: number) => {
    const rawDt = Math.max(0, (now - this.lastFrameMs) * 0.001);
    const dt = Math.min(rawDt, Config.MAX_FRAME_DT);
    this.lastFrameMs = now;
    if (this.phase === 'PLAYING' && rawDt < 0.25) {
      this.renderer3d.recordFrameTiming(rawDt);
    }

    this.fpsFrames++;
    if (now - this.fpsWindowStart >= 350) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.fpsWindowStart));
      this.currentFrameMs = (now - this.fpsWindowStart) / this.fpsFrames;
      this.fpsFrames = 0;
      this.fpsWindowStart = now;
    }

    this.accumulator = Math.min(this.accumulator + dt, Config.FIXED_DT * 2.5);
    let steps = 0;
    while (this.accumulator >= Config.FIXED_DT && steps < 2) {
      this._updateFixed(Config.FIXED_DT);
      this.accumulator -= Config.FIXED_DT;
      steps++;
    }

    this.renderer3d.render(
      this.cityMap,
      this.player,
      this.vehicles,
      this.pedestrians,
      this.particles,
      this.decals.decals,
      this.decals.dirty,
      this.projectiles,
      this.activeMission,
      this.elapsedSec,
      this.showRadar ? this.radarCanvas : null
    );
    this.decals.dirty = false;

    this._emitHud(false);
    this.rafId = requestAnimationFrame(this._loop);
  };

  dispose() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.sfx.setEnabled(false);
    this.renderer3d.dispose();
  }
}
