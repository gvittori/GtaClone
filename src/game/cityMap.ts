import {
  LIBERTY_BOMB_SHOPS,
  LIBERTY_COLS,
  LIBERTY_DOCKS,
  LIBERTY_HOSPITALS,
  LIBERTY_POLICE_STATIONS,
  LIBERTY_ROWS,
  LIBERTY_ROWS_RLE,
  LIBERTY_SPRAY_SHOPS,
  MapSpot,
} from './libertyCityData';
import { clamp, mulberry32 } from './math';
import {
  BladeSign,
  BombShopData,
  BuildingData,
  Config,
  DIR_VECS,
  DockData,
  DrainData,
  HospitalData,
  JailFreeCardData,
  LandmarkData,
  PayphoneData,
  PoliceStationData,
  SprayShopData,
  TileType,
  TrashBinData,
  TreeData,
} from './types';

export interface TileCoord {
  c: number;
  r: number;
}

export interface RoadTileInfo {
  isRoad: boolean;
  isWaterBridge: boolean;
  /** 'H' = East-West street/highway, 'V' = North-South avenue/highway, 'X' = intersection/curve */
  axis: 'H' | 'V' | 'X';
  /** Number of lanes perpendicular to axis (1..12) */
  lanes: number;
  /** 0-indexed lane position from North (for H) or West (for V) */
  laneIdx: number;
  /** Bitmask of right-hand traffic directions (bit d => 1 << d for DIR_VECS[d]) */
  preferredDirMask: number;
  spanN: number;
  spanS: number;
  spanW: number;
  spanE: number;
}

function decodeLibertyGrid(): string[][] {
  const grid: string[][] = new Array(LIBERTY_ROWS);
  for (let r = 0; r < LIBERTY_ROWS; r++) {
    const line = LIBERTY_ROWS_RLE[r] || `${LIBERTY_COLS}S`;
    const rowArr: string[] = new Array(LIBERTY_COLS);
    let idx = 0;
    let numStr = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch >= '0' && ch <= '9') {
        numStr += ch;
      } else {
        const count = numStr ? parseInt(numStr, 10) : 1;
        numStr = '';
        for (let k = 0; k < count && idx < LIBERTY_COLS; k++) {
          rowArr[idx++] = ch;
        }
      }
    }
    while (idx < LIBERTY_COLS) {
      rowArr[idx++] = 'S';
    }
    grid[r] = rowArr;
  }
  return grid;
}

export class CityMap {
  cols = Config.MAP_COLS;
  rows = Config.MAP_ROWS;
  tileSize = Config.TILE_SIZE;
  worldWidth = Config.MAP_COLS * Config.TILE_SIZE;
  worldHeight = Config.MAP_ROWS * Config.TILE_SIZE;
  tiles = new Uint8Array(this.cols * this.rows);

  // Per-tile multi-lane road & bridge metadata (zero GC lookups)
  waterBridgeMask = new Uint8Array(this.cols * this.rows);
  roadSpanN = new Uint8Array(this.cols * this.rows);
  roadSpanS = new Uint8Array(this.cols * this.rows);
  roadSpanW = new Uint8Array(this.cols * this.rows);
  roadSpanE = new Uint8Array(this.cols * this.rows);
  roadAxis = new Uint8Array(this.cols * this.rows); // 0=none, 1=H, 2=V, 3=X(intersection/curve)
  roadPrefDirMask = new Uint8Array(this.cols * this.rows);

  buildings: BuildingData[] = [];
  private buildingGrid = new Int32Array(this.cols * this.rows).fill(-1);
  private queryScratch: BuildingData[] = [];

  bladeSigns: BladeSign[] = [];
  trees: TreeData[] = [];
  drains: DrainData[] = [];
  trashBins: TrashBinData[] = [];
  payphones: PayphoneData[] = [];
  roadTiles: TileCoord[] = [];
  walkTiles: TileCoord[] = [];

  hospitals: HospitalData[] = [];
  sprayShops: SprayShopData[] = [];
  policeStations: PoliceStationData[] = [];
  bombShops: BombShopData[] = [];
  docks: DockData[] = [];

  jailFreeCards: JailFreeCardData[] = [];
  private spawnPos = { x: 56.5 * Config.TILE_SIZE, y: 98.5 * Config.TILE_SIZE };

  constructor() {
    this._generateLibertyCityLayout();
    this._computeRoadLaneMetadata();
    this._snapLandmarksAndSpawn();
    this._indexNavigationTiles();
  }

  getTile(c: number, r: number): number {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return TileType.WATER;
    return this.tiles[r * this.cols + c];
  }

  setTile(c: number, r: number, type: number) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    this.tiles[r * this.cols + c] = type;
  }

  isRoadTile(c: number, r: number): boolean {
    const t = this.getTile(c, r);
    return (
      (t >= TileType.ROAD_H && t <= TileType.ROAD_CURVE_SW) ||
      t === TileType.BRIDGE_H ||
      t === TileType.BRIDGE_V
    );
  }

  isWaterBridge(c: number, r: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    return this.waterBridgeMask[r * this.cols + c] === 1;
  }

  isWalkableSidewalk(c: number, r: number): boolean {
    const t = this.getTile(c, r);
    return (
      t === TileType.SIDEWALK ||
      t === TileType.PARK_PATH ||
      t === TileType.PLAZA ||
      t === TileType.BRIDGE_H ||
      t === TileType.BRIDGE_V
    );
  }

  getPreferredDirMask(c: number, r: number): number {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 15;
    return this.roadPrefDirMask[r * this.cols + c];
  }

  getRoadInfo(c: number, r: number, out: RoadTileInfo): boolean {
    if (!this.isRoadTile(c, r)) {
      out.isRoad = false;
      return false;
    }
    const idx = r * this.cols + c;
    const ax = this.roadAxis[idx];
    const spanN = this.roadSpanN[idx];
    const spanS = this.roadSpanS[idx];
    const spanW = this.roadSpanW[idx];
    const spanE = this.roadSpanE[idx];

    out.isRoad = true;
    out.isWaterBridge = this.waterBridgeMask[idx] === 1;
    out.axis = ax === 1 ? 'H' : ax === 2 ? 'V' : 'X';
    out.lanes = ax === 1 ? spanN + 1 + spanS : ax === 2 ? spanW + 1 + spanE : 1;
    out.laneIdx = ax === 1 ? spanN : ax === 2 ? spanW : 0;
    out.preferredDirMask = this.roadPrefDirMask[idx];
    out.spanN = spanN;
    out.spanS = spanS;
    out.spanW = spanW;
    out.spanE = spanE;
    return true;
  }

  getDistrictName(col: number, row: number): string {
    if (col >= 102 && col <= 146 && row >= 90 && row <= 146) return 'Central Park';
    if (row < 57) {
      if (col < 104) return 'Hackenslash';
      if (col < 173) return 'Eaglewood';
      if (col < 208) return 'No Law';
      return 'Brix';
    }
    if (row < 93) {
      if (col < 64) return 'Guernsey City';
      if (col < 114) return 'Fort Law';
      if (col < 194) return 'Island Heights';
      return 'Island View';
    }
    if (row < 146) {
      if (col < 60) return 'Guernsey City';
      if (col < 102) return 'Schelchberg';
      if (col < 190) return 'Nixon Island';
      if (col >= 208 && row < 126) return 'Law Island';
      return 'Estoria';
    }
    if (row < 198) {
      if (col < 36) return 'New Guernsey';
      if (col < 104) return 'Island City';
      if (col < 178) return 'Ardler';
      return 'Estoria';
    }
    if (col < 85) return 'Brocklyn Docks';
    if (col < 130) return 'Tellburg';
    if (col < 195) return 'Brocklyn';
    return 'Kings';
  }

  queryBuildingsInAABB(minX: number, minY: number, maxX: number, maxY: number): BuildingData[] {
    const out = this.queryScratch;
    out.length = 0;
    const ts = this.tileSize;
    const c0 = clamp(Math.floor(minX / ts), 0, this.cols - 1);
    const c1 = clamp(Math.floor(maxX / ts), 0, this.cols - 1);
    const r0 = clamp(Math.floor(minY / ts), 0, this.rows - 1);
    const r1 = clamp(Math.floor(maxY / ts), 0, this.rows - 1);

    for (let r = r0; r <= r1; r++) {
      const rowOff = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const bIdx = this.buildingGrid[rowOff + c];
        if (bIdx >= 0) {
          const b = this.buildings[bIdx];
          if (!out.includes(b)) out.push(b);
        }
      }
    }
    return out;
  }

  private _indexNavigationTiles() {
    this.roadTiles = [];
    this.walkTiles = [];
    for (let r = 2; r < this.rows - 2; r++) {
      for (let c = 2; c < this.cols - 2; c++) {
        if (this.isRoadTile(c, r)) {
          this.roadTiles.push({ c, r });
        } else if (this.getTile(c, r) === TileType.SIDEWALK || this.getTile(c, r) === TileType.PLAZA) {
          for (let d = 0; d < 4; d++) {
            const dv = DIR_VECS[d];
            if (this.isRoadTile(c + dv.dx, r + dv.dy)) {
              this.walkTiles.push({ c, r });
              break;
            }
          }
        }
      }
    }
  }

  private _generateLibertyCityLayout() {
    const C = this.cols;
    const R = this.rows;
    const raw = decodeLibertyGrid();
    this.tiles.fill(TileType.SIDEWALK);
    this.waterBridgeMask.fill(0);
    this.buildingGrid.fill(-1);

    const roadMask = Array.from({ length: R }, () => new Uint8Array(C));
    const buildMask = Array.from({ length: R }, () => new Uint8Array(C));

    for (let r = 0; r < R; r++) {
      const rowStr = raw[r];
      for (let c = 0; c < C; c++) {
        const ch = rowStr[c];
        if (ch === '~') {
          this.setTile(c, r, TileType.WATER);
        } else if (ch === 'G') {
          this.setTile(c, r, TileType.GRASS);
        } else if (ch === 'T') {
          this.setTile(c, r, TileType.RAIL);
        } else if (ch === 'R') {
          roadMask[r][c] = 1;
        } else if (ch === 'X') {
          roadMask[r][c] = 1;
          this.waterBridgeMask[r * C + c] = 1;
        } else if (ch === 'B') {
          buildMask[r][c] = 1;
        } else {
          this.setTile(c, r, TileType.SIDEWALK);
        }
      }
    }

    // Reserve clean 3x3 plaza clearings around landmark icons (never clearing roads or water)
    const landmarkSpots: MapSpot[] = [
      ...LIBERTY_HOSPITALS,
      ...LIBERTY_SPRAY_SHOPS,
      ...LIBERTY_POLICE_STATIONS,
      ...LIBERTY_BOMB_SHOPS,
      ...LIBERTY_DOCKS,
    ];
    for (let i = 0; i < landmarkSpots.length; i++) {
      const sp = landmarkSpots[i];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nc = sp.col + dc;
          const nr = sp.row + dr;
          if (nc < 1 || nr < 1 || nc >= C - 1 || nr >= R - 1) continue;
          buildMask[nr][nc] = 0;
          if (!roadMask[nr][nc] && this.getTile(nc, nr) !== TileType.WATER && this.getTile(nc, nr) !== TileType.RAIL) {
            this.setTile(nc, nr, TileType.PLAZA);
          }
        }
      }
    }

    // Keep Schelchberg starter block open plaza around (56, 97)
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nc = 56 + dc;
        const nr = 97 + dr;
        buildMask[nr][nc] = 0;
        if (!roadMask[nr][nc] && this.getTile(nc, nr) !== TileType.WATER) {
          this.setTile(nc, nr, TileType.SIDEWALK);
        }
      }
    }

    // Assign road & bridge tile types
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (!roadMask[r][c]) continue;
        const n = r > 0 ? roadMask[r - 1][c] : 0;
        const s = r < R - 1 ? roadMask[r + 1][c] : 0;
        const w = c > 0 ? roadMask[r][c - 1] : 0;
        const e = c < C - 1 ? roadMask[r][c + 1] : 0;
        const isBridge = this.waterBridgeMask[r * C + c] === 1;
        const count = n + s + w + e;

        if (isBridge) {
          this.setTile(c, r, n && s && !(w && e) ? TileType.BRIDGE_V : TileType.BRIDGE_H);
        } else if (count === 4) {
          this.setTile(c, r, TileType.ROAD_CROSS);
        } else if (count === 3) {
          if (!n) this.setTile(c, r, TileType.ROAD_T_S);
          else if (!s) this.setTile(c, r, TileType.ROAD_T_N);
          else if (!w) this.setTile(c, r, TileType.ROAD_T_E);
          else this.setTile(c, r, TileType.ROAD_T_W);
        } else if (count === 2) {
          if (w && e) this.setTile(c, r, TileType.ROAD_H);
          else if (n && s) this.setTile(c, r, TileType.ROAD_V);
          else if (s && e) this.setTile(c, r, TileType.ROAD_CURVE_SE);
          else if (s && w) this.setTile(c, r, TileType.ROAD_CURVE_SW);
          else if (n && e) this.setTile(c, r, TileType.ROAD_CURVE_NE);
          else this.setTile(c, r, TileType.ROAD_CURVE_NW);
        } else {
          this.setTile(c, r, n || s ? TileType.ROAD_V : TileType.ROAD_H);
        }
      }
    }

    // Add winding park footpaths inside Central Park grass pockets
    for (let r = 96; r <= 140; r++) {
      if (this.getTile(125, r) === TileType.GRASS) this.setTile(125, r, TileType.PARK_PATH);
    }
    for (let c = 108; c <= 142; c++) {
      if (this.getTile(c, 118) === TileType.GRASS) this.setTile(c, 118, TileType.PARK_PATH);
    }

    // Pack exact 'B' tiles from Liberty City map into crisp 2.5D rectangular building blocks
    const occupied = Array.from({ length: R }, () => new Uint8Array(C));
    const rand = mulberry32(19971021);
    let buildingIdx = 0;

    const isBuildable = (c: number, r: number) => {
      if (c < 1 || r < 1 || c >= C - 1 || r >= R - 1) return false;
      if (occupied[r][c] || !buildMask[r][c]) return false;
      if (this.getTile(c, r) !== TileType.SIDEWALK) return false;
      return true;
    };

    const canPlaceRect = (c0: number, r0: number, w: number, h: number) => {
      for (let r = r0; r < r0 + h; r++) {
        for (let c = c0; c < c0 + w; c++) {
          if (!isBuildable(c, r)) return false;
        }
      }
      return true;
    };

    const markRect = (c0: number, r0: number, w: number, h: number, bIdx: number) => {
      for (let r = r0; r < r0 + h; r++) {
        for (let c = c0; c < c0 + w; c++) {
          occupied[r][c] = 1;
          this.setTile(c, r, TileType.BUILDING);
          this.buildingGrid[r * C + c] = bIdx;
        }
      }
    };

    const signPresets = [
      { label: 'BAR', bgColor: '#0c402c', textColor: '#dc2626' },
      { label: 'DINER', bgColor: '#541212', textColor: '#fde047' },
      { label: 'CLUB', bgColor: '#1e1b4b', textColor: '#f472b6' },
      { label: 'BANK', bgColor: '#143828', textColor: '#facc15' },
    ];

    const candidates: [number, number][] = [
      [5, 4],
      [4, 5],
      [4, 4],
      [4, 3],
      [3, 4],
      [3, 3],
      [3, 2],
      [2, 3],
      [2, 2],
      [2, 1],
      [1, 2],
      [1, 1],
    ];

    const ts = this.tileSize;
    for (let r = 1; r < R - 1; r++) {
      for (let c = 1; c < C - 1; c++) {
        if (!isBuildable(c, r)) continue;

        if (rand() < 0.04) {
          this.setTile(c, r, TileType.PLAZA);
          occupied[r][c] = 1;
          continue;
        }

        let placed = false;
        for (const [bw, bh] of candidates) {
          const area = bw * bh;
          const wantSize = area >= 12 ? rand() < 0.6 : area >= 4 ? rand() < 0.72 : rand() < 0.85;
          if ((wantSize || (bw === 1 && bh === 1)) && canPlaceRect(c, r, bw, bh)) {
            const district = this.getDistrictName(c, r);
            let minH = 54;
            let maxH = 108;
            let wallStyleIndex = Math.floor(rand() * 4);
            let roofStyleIndex = Math.floor(rand() * 3);

            if (district === 'Guernsey City' || district === 'Schelchberg' || district === 'Estoria' || district === 'Nixon Island') {
              minH = 76;
              maxH = 148;
              wallStyleIndex = rand() < 0.55 ? 0 : 2;
              roofStyleIndex = rand() < 0.3 ? 3 : rand() < 0.65 ? 0 : 1;
            } else if (district === 'Brocklyn Docks' || district === 'Hackenslash' || district === 'Brix') {
              minH = 44;
              maxH = 84;
              wallStyleIndex = rand() < 0.55 ? 3 : 1;
              roofStyleIndex = 0;
            } else if (district === 'Island City' || district === 'Kings' || district === 'Ardler') {
              minH = 62;
              maxH = 118;
              wallStyleIndex = rand() < 0.5 ? 0 : 1;
              roofStyleIndex = rand() < 0.4 ? 0 : 2;
            }

            const inset = 2;
            const bx = c * ts + inset;
            const by = r * ts + inset;
            const w = bw * ts - inset * 2;
            const h = bh * ts - inset * 2;
            const height = minH + rand() * (maxH - minH);

            const bIdx = buildingIdx++;
            markRect(c, r, bw, bh, bIdx);

            const bData: BuildingData = {
              id: bIdx + 1,
              col: c,
              row: r,
              wTiles: bw,
              hTiles: bh,
              x: bx,
              y: by,
              w,
              h,
              cx: bx + w * 0.5,
              cy: by + h * 0.5,
              height,
              wallStyleIndex,
              roofStyleIndex,
              seed: Math.floor(rand() * 0xffffffff),
            };
            this.buildings.push(bData);

            // Protruding 3D "BAR" / "DINER" / "CLUB" blade signs on tall buildings
            if (rand() < 0.14 && height >= 76) {
              const sp = signPresets[Math.floor(rand() * signPresets.length)];
              const side = Math.floor(rand() * 4);
              const zPos = 24 + rand() * 18;
              if (side === 0 && this.getTile(c + bw, r) === TileType.SIDEWALK) {
                this.bladeSigns.push({ x: bx + w + 9, y: by + h * 0.5, z: zPos, w: 18, d: 3, dir: 'E', ...sp });
              } else if (side === 1 && this.getTile(c - 1, r) === TileType.SIDEWALK) {
                this.bladeSigns.push({ x: bx - 9, y: by + h * 0.5, z: zPos, w: 18, d: 3, dir: 'W', ...sp });
              } else if (side === 2 && this.getTile(c, r + bh) === TileType.SIDEWALK) {
                this.bladeSigns.push({ x: bx + w * 0.5, y: by + h + 9, z: zPos, w: 18, d: 3, dir: 'S', ...sp });
              } else if (this.getTile(c, r - 1) === TileType.SIDEWALK) {
                this.bladeSigns.push({ x: bx + w * 0.5, y: by - 9, z: zPos, w: 18, d: 3, dir: 'N', ...sp });
              }
            }

            placed = true;
            break;
          }
        }
        if (!placed) occupied[r][c] = 1;
      }
    }

    // Trees, Trash Bins, and Storm Drains scaled cleanly for 32-unit lanes
    for (let r = 2; r < R - 2; r++) {
      for (let c = 2; c < C - 2; c++) {
        const t = this.getTile(c, r);
        if (t === TileType.GRASS && rand() < 0.22) {
          this.trees.push({
            x: c * ts + 8 + rand() * 16,
            y: r * ts + 8 + rand() * 16,
            radius: 12 + rand() * 5,
            variant: Math.floor(rand() * 3),
            rotation: rand() * Math.PI * 2,
          });
        } else if (t === TileType.SIDEWALK) {
          if (rand() < 0.015) {
            this.trees.push({
              x: c * ts + ts * 0.5,
              y: r * ts + ts * 0.5,
              radius: 12.5,
              variant: Math.floor(rand() * 3),
              rotation: rand() * Math.PI * 2,
            });
          } else if (rand() < 0.024) {
            this.trashBins.push({
              x: c * ts + 8 + rand() * 16,
              y: r * ts + 8 + rand() * 16,
            });
          }
        } else if ((t === TileType.ROAD_H || t === TileType.ROAD_V) && rand() < 0.055) {
          if (t === TileType.ROAD_H && (!this.isRoadTile(c, r - 1) || !this.isRoadTile(c, r + 1))) {
            const topSide = !this.isRoadTile(c, r - 1);
            this.drains.push({
              x: c * ts + ts * 0.5,
              y: topSide ? r * ts + 6 : (r + 1) * ts - 6,
              angle: topSide ? 0 : Math.PI,
            });
          } else if (t === TileType.ROAD_V && (!this.isRoadTile(c - 1, r) || !this.isRoadTile(c + 1, r))) {
            const leftSide = !this.isRoadTile(c - 1, r);
            this.drains.push({
              x: leftSide ? c * ts + 6 : (c + 1) * ts - 6,
              y: r * ts + ts * 0.5,
              angle: leftSide ? -Math.PI * 0.5 : Math.PI * 0.5,
            });
          }
        }
      }
    }
  }

  private _computeRoadLaneMetadata() {
    const C = this.cols;
    const R = this.rows;
    const maxSpan = 12;

    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (!this.isRoadTile(c, r)) continue;
        const idx = r * C + c;

        let sn = 0;
        while (sn < maxSpan && r - sn - 1 >= 0 && this.isRoadTile(c, r - sn - 1)) sn++;
        let ss = 0;
        while (ss < maxSpan && r + ss + 1 < R && this.isRoadTile(c, r + ss + 1)) ss++;
        let sw = 0;
        while (sw < maxSpan && c - sw - 1 >= 0 && this.isRoadTile(c - sw - 1, r)) sw++;
        let se = 0;
        while (se < maxSpan && c + se + 1 < C && this.isRoadTile(c + se + 1, r)) se++;

        this.roadSpanN[idx] = sn;
        this.roadSpanS[idx] = ss;
        this.roadSpanW[idx] = sw;
        this.roadSpanE[idx] = se;

        const hSpan = sn + 1 + ss;
        const wSpan = sw + 1 + se;

        // Classify whether tile belongs to a straight H road, straight V road, or intersection/curve
        let axis = 3; // Intersection/corner
        let mask = 0;

        if (wSpan > hSpan && hSpan <= 6) {
          axis = 1; // Horizontal carriageway (E-W), hSpan lanes tall (1..6 lanes)
          if (hSpan === 1) {
            mask = (1 << 0) | (1 << 2); // Bidirectional 1-lane alley
          } else {
            // Right-hand driving: North half (sn < hSpan/2) drives West (2), South half drives East (0)
            mask = sn < hSpan * 0.5 ? 1 << 2 : 1 << 0;
          }
        } else if (hSpan > wSpan && wSpan <= 6) {
          axis = 2; // Vertical carriageway (N-S), wSpan lanes wide (1..6 lanes)
          if (wSpan === 1) {
            mask = (1 << 1) | (1 << 3); // Bidirectional 1-lane alley
          } else {
            // Right-hand driving: West half (sw < wSpan/2) drives South (1), East half drives North (3)
            mask = sw < wSpan * 0.5 ? 1 << 1 : 1 << 3;
          }
        } else {
          // Intersection or bend: allow any adjacent road direction
          for (let d = 0; d < 4; d++) {
            const dv = DIR_VECS[d];
            if (this.isRoadTile(c + dv.dx, r + dv.dy)) {
              mask |= 1 << d;
            }
          }
        }

        this.roadAxis[idx] = axis;
        this.roadPrefDirMask[idx] = mask || 15;
      }
    }
  }

  private _findNearestWalkableTile(col: number, row: number, maxR = 8): TileCoord {
    const startC = clamp(col, 1, this.cols - 2);
    const startR = clamp(row, 1, this.rows - 2);
    if (this.isWalkableSidewalk(startC, startR) && !this.isRoadTile(startC, startR)) {
      return { c: startC, r: startR };
    }
    let best: TileCoord = { c: startC, r: startR };
    let bestD = Infinity;
    for (let dr = -maxR; dr <= maxR; dr++) {
      for (let dc = -maxR; dc <= maxR; dc++) {
        const nc = startC + dc;
        const nr = startR + dr;
        if (nc < 1 || nr < 1 || nc >= this.cols - 1 || nr >= this.rows - 1) continue;
        const t = this.getTile(nc, nr);
        if (t === TileType.SIDEWALK || t === TileType.PLAZA || t === TileType.GRASS || t === TileType.PARK_PATH) {
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            best = { c: nc, r: nr };
          }
        }
      }
    }
    return best;
  }

  private _findNearestRoadTile(col: number, row: number, maxR = 16): TileCoord {
    const startC = clamp(col, 1, this.cols - 2);
    const startR = clamp(row, 1, this.rows - 2);
    let best: TileCoord = { c: startC, r: startR };
    let bestD = Infinity;
    for (let dr = -maxR; dr <= maxR; dr++) {
      for (let dc = -maxR; dc <= maxR; dc++) {
        const nc = startC + dc;
        const nr = startR + dr;
        if (nc < 1 || nr < 1 || nc >= this.cols - 1 || nr >= this.rows - 1) continue;
        if (this.isRoadTile(nc, nr)) {
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            best = { c: nc, r: nr };
          }
        }
      }
    }
    return best;
  }

  private _snapLandmark(spot: MapSpot, preferRoadBay: boolean): LandmarkData {
    const ts = this.tileSize;
    const padTile = this._findNearestWalkableTile(spot.col, spot.row, 6);
    const roadTile = this._findNearestRoadTile(spot.col, spot.row, 16);
    const x = (padTile.c + 0.5) * ts;
    const y = (padTile.r + 0.5) * ts;
    const bayTile = preferRoadBay ? roadTile : padTile;
    return {
      name: spot.name,
      col: padTile.c,
      row: padTile.r,
      x,
      y,
      bayX: (bayTile.c + 0.5) * ts,
      bayY: (bayTile.r + 0.5) * ts,
    };
  }

  private _snapLandmarksAndSpawn() {
    const ts = this.tileSize;
    this.hospitals = LIBERTY_HOSPITALS.map((s) => this._snapLandmark(s, false));
    this.sprayShops = LIBERTY_SPRAY_SHOPS.map((s) => this._snapLandmark(s, true));
    this.policeStations = LIBERTY_POLICE_STATIONS.map((s) => this._snapLandmark(s, false));
    this.bombShops = LIBERTY_BOMB_SHOPS.map((s) => this._snapLandmark(s, true));
    this.docks = LIBERTY_DOCKS.map((s) => this._snapLandmark(s, false));

    // Starter Schelchberg sidewalk spawn
    const spTile = this._findNearestWalkableTile(56, 98, 6);
    this.spawnPos = {
      x: (spTile.c + 0.5) * ts,
      y: (spTile.r + 0.5) * ts,
    };

    // 6 iconic Liberty City ringing payphones on dry sidewalks
    const payphoneTargets: TileCoord[] = [
      { c: 56, r: 96 }, // Schelchberg near spawn
      { c: 127, r: 20 }, // Eaglewood
      { c: 52, r: 165 }, // Island City
      { c: 199, r: 146 }, // Estoria
      { c: 145, r: 206 }, // Brocklyn
      { c: 213, r: 194 }, // Kings
    ];
    this.payphones = payphoneTargets.map((spot, idx) => {
      const snapped = this._findNearestWalkableTile(spot.c, spot.r, 6);
      return {
        id: idx + 1,
        x: (snapped.c + 0.5) * ts,
        y: (snapped.r + 0.5) * ts,
        district: this.getDistrictName(snapped.c, snapped.r),
        active: true,
      };
    });

    // 3 Get Outta Jail Free Cards hidden in Central Park, Island Heights, and Brocklyn
    const cardTargets: TileCoord[] = [
      { c: 125, r: 118 }, // Central Park plaza
      { c: 166, r: 72 }, // Island Heights
      { c: 158, r: 218 }, // Brocklyn
    ];
    this.jailFreeCards = cardTargets.map((spot, idx) => {
      const snapped = this._findNearestWalkableTile(spot.c, spot.r, 6);
      return {
        id: idx + 1,
        x: (snapped.c + 0.5) * ts,
        y: (snapped.r + 0.5) * ts,
        collected: false,
      };
    });
  }

  getSpawnPoint() {
    return this.spawnPos;
  }

  getNearestHospital(x: number, y: number): HospitalData {
    let best = this.hospitals[0];
    let minDist = Infinity;
    for (let i = 0; i < this.hospitals.length; i++) {
      const h = this.hospitals[i];
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < minDist) {
        minDist = d;
        best = h;
      }
    }
    return best;
  }

  getNearestPoliceStation(x: number, y: number): PoliceStationData {
    let best = this.policeStations[0];
    let minDist = Infinity;
    for (let i = 0; i < this.policeStations.length; i++) {
      const ps = this.policeStations[i];
      const d = Math.hypot(ps.x - x, ps.y - y);
      if (d < minDist) {
        minDist = d;
        best = ps;
      }
    }
    return best;
  }

  isPointBlockedForPed(x: number, y: number, radius = 8): boolean {
    if (x < radius || y < radius || x > this.worldWidth - radius || y > this.worldHeight - radius) {
      return true;
    }
    const c = clamp(Math.floor(x / this.tileSize), 0, this.cols - 1);
    const r = clamp(Math.floor(y / this.tileSize), 0, this.rows - 1);
    const t = this.getTile(c, r);
    if (t === TileType.WATER) return true;

    const near = this.queryBuildingsInAABB(x - radius, y - radius, x + radius, y + radius);
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (
        x + radius > b.x &&
        x - radius < b.x + b.w &&
        y + radius > b.y &&
        y - radius < b.y + b.h
      ) {
        return true;
      }
    }
    return false;
  }
}
