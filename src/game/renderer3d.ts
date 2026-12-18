import * as THREE from 'three';
import { CityMap, RoadTileInfo } from './cityMap';
import { clamp, lerp } from './math';
import { createGameTextureBundle, GameTextureBundle } from './textures';
import { ActiveMission, Config, Decal, Particle, Projectile, TileType, TrashBinData, TreeData } from './types';
import { Pedestrian, Player, Vehicle } from './entities';

// Module-scope reusable scratch objects (Zero GC in render loop)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

const CHUNK_TILES = 16; // 256 / 16 = 16x16 spatial chunks (512 world units each)

function createInstancedAtlasMaterial(
  map: THREE.Texture,
  depthWrite: boolean,
  transparent = true,
  alphaTest = 0.05,
  blending: THREE.Blending = THREE.NormalBlending
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uAlphaTest: { value: alphaTest },
    },
    vertexShader: `
      attribute vec4 aUvRect;
      attribute vec4 aColor;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        vUv = vec2(uv.x * aUvRect.z + aUvRect.x, uv.y * aUvRect.w + aUvRect.y);
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uAlphaTest;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < uAlphaTest) discard;
        gl_FragColor = vec4(tex.rgb * vColor.rgb, tex.a * vColor.a);
        #include <colorspace_fragment>
      }
    `,
    transparent,
    depthWrite,
    blending,
  });
}

function pushQuad(
  positions: number[],
  uvs: number[],
  colors: number[],
  indices: number[],
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number],
  shade: number
) {
  const base = positions.length / 3;
  positions.push(...p0, ...p1, ...p2, ...p3);
  uvs.push(...uv0, ...uv1, ...uv2, ...uv3);
  for (let i = 0; i < 4; i++) colors.push(shade, shade, shade);
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

interface CityChunk {
  group: THREE.Group;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  trees: TreeData[];
  trashBins: TrashBinData[];
}

interface ChunkBuffers {
  gPos: number[];
  gUv: number[];
  gCol: number[];
  gIdx: number[];
  bPos: number[];
  bUv: number[];
  bCol: number[];
  bIdx: number[];
  trees: TreeData[];
  trashBins: TrashBinData[];
}

export class Renderer3D {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  textures: GameTextureBundle;
  isSoftwareGl: boolean;

  // Adaptive 60 FPS resolution governor
  private adaptiveScale = 1.0;
  private missedFrames = 0;
  private smoothFrames = 0;

  // Camera state
  camX = 0;
  camZ = 0;
  camHeight: number = Config.CAMERA_HEIGHT_NORMAL;
  debugWide = false;
  autoSpeedZoom = true;
  shakeIntensity = 0;
  shakeTimer = 0;

  // Spatially chunked static city (9x9 grid)
  private chunks: CityChunk[] = [];
  private chunkGridCols = Math.ceil(Config.MAP_COLS / CHUNK_TILES);
  private chunkGridRows = Math.ceil(Config.MAP_ROWS / CHUNK_TILES);
  private groundSharedMat!: THREE.MeshBasicMaterial;
  private buildingSharedMat!: THREE.MeshBasicMaterial;

  // Batched GPU InstancedMesh pools (zero per-object draw calls)
  private treeCanopyInst!: THREE.InstancedMesh;
  private treeShadowInst!: THREE.InstancedMesh;
  private decalInst!: THREE.InstancedMesh;
  private decalUvAttr!: THREE.InstancedBufferAttribute;
  private decalColorAttr!: THREE.InstancedBufferAttribute;

  private vehicleShadowInst!: THREE.InstancedMesh;
  private vehicleShadowUvAttr!: THREE.InstancedBufferAttribute;
  private vehicleShadowColorAttr!: THREE.InstancedBufferAttribute;
  private vehicleBodyInst!: THREE.InstancedMesh;
  private vehicleBodyUvAttr!: THREE.InstancedBufferAttribute;
  private vehicleBodyColorAttr!: THREE.InstancedBufferAttribute;
  private sirenInst!: THREE.InstancedMesh;
  private sirenUvAttr!: THREE.InstancedBufferAttribute;
  private sirenColorAttr!: THREE.InstancedBufferAttribute;
  private doorSillInst!: THREE.InstancedMesh;
  private doorShadowInst!: THREE.InstancedMesh;
  private doorPanelInst!: THREE.InstancedMesh;

  private pedInst!: THREE.InstancedMesh;
  private pedUvAttr!: THREE.InstancedBufferAttribute;
  private pedColorAttr!: THREE.InstancedBufferAttribute;
  private particleInst!: THREE.InstancedMesh;
  private particleUvAttr!: THREE.InstancedBufferAttribute;
  private particleColorAttr!: THREE.InstancedBufferAttribute;
  private projectileInst!: THREE.InstancedMesh;
  private landmarkInst!: THREE.InstancedMesh;

  // Payphones & objective marker
  private payphoneMeshes: { booth: THREE.Mesh; ring: THREE.Mesh; x: number; y: number }[] = [];
  private objectiveRing: THREE.Mesh;

  // Radar offscreen base
  private radarBaseCanvas: HTMLCanvasElement;
  private lastRadarDrawMs = 0;

  constructor(container: HTMLElement, cityMap: CityMap) {
    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.imageRendering = 'pixelated';
    container.appendChild(canvas);

    let renderer: THREE.WebGLRenderer | null = null;
    const configs: THREE.WebGLRendererParameters[] = [
      {
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
        failIfMajorPerformanceCaveat: false,
      },
      {
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'default',
        stencil: false,
        failIfMajorPerformanceCaveat: false,
      },
      {
        canvas,
        antialias: false,
        precision: 'mediump',
        stencil: false,
        failIfMajorPerformanceCaveat: false,
      },
    ];

    let lastError: unknown = null;
    for (const cfg of configs) {
      try {
        renderer = new THREE.WebGLRenderer(cfg);
        if (renderer.getContext()) break;
      } catch (err) {
        lastError = err;
        renderer = null;
      }
    }

    if (!renderer || !renderer.getContext()) {
      throw lastError || new Error('WebGL context could not be created in this browser window.');
    }

    this.renderer = renderer;
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('WebGL context lost - waiting for browser recovery');
    });

    const gl = this.renderer.getContext();
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl ? gl.RENDERER : 0;
    const gpu = gl && param ? String(gl.getParameter(param)) : '';
    this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.adaptiveScale = 1.0;
    this.renderer.setPixelRatio(1.0);
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x161820);

    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(Config.CAMERA_FOV, aspect, 20, 2600);
    // Look straight down (-Y) with North (-Z) at top of screen
    this.camera.up.set(0, 0, -1);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createGameTextureBundle(maxAniso);

    this._buildSpatialCityChunks(cityMap);
    this._buildDynamicPools(cityMap);

    // Mission objective beacon ring
    const ringGeo = new THREE.RingGeometry(18, 24, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.objectiveRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.objectiveRing.position.y = 1.6;
    this.objectiveRing.visible = false;
    this.scene.add(this.objectiveRing);

    this.radarBaseCanvas = this._bakeRadarBase(cityMap);

    const spawn = cityMap.getSpawnPoint();
    this.snapCamera(spawn.x, spawn.y);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  recordFrameTiming(rawDt: number) {
    // 60Hz VSync threshold: rawDt > 21ms indicates a missed 16.6ms frame
    if (rawDt > 0.021) {
      this.missedFrames++;
      this.smoothFrames = 0;
      if (this.missedFrames >= 4 && this.adaptiveScale > 0.65) {
        this.missedFrames = 0;
        this.adaptiveScale = Math.max(0.65, Math.round((this.adaptiveScale - 0.12) * 100) / 100);
        this.renderer.setPixelRatio(this.adaptiveScale);
        const w = this.renderer.domElement.clientWidth || window.innerWidth;
        const h = this.renderer.domElement.clientHeight || window.innerHeight;
        this.renderer.setSize(w, h, false);
      }
    } else {
      this.missedFrames = Math.max(0, this.missedFrames - 1);
      this.smoothFrames++;
      if (this.smoothFrames >= 300 && this.adaptiveScale < 1.0) {
        this.smoothFrames = 0;
        this.adaptiveScale = Math.min(1.0, Math.round((this.adaptiveScale + 0.08) * 100) / 100);
        this.renderer.setPixelRatio(this.adaptiveScale);
        const w = this.renderer.domElement.clientWidth || window.innerWidth;
        const h = this.renderer.domElement.clientHeight || window.innerHeight;
        this.renderer.setSize(w, h, false);
      }
    }
  }

  private _buildSpatialCityChunks(cityMap: CityMap) {
    const numChunks = this.chunkGridCols * this.chunkGridRows;
    const chunkWorldSize = CHUNK_TILES * cityMap.tileSize;
    const buffers: ChunkBuffers[] = [];

    for (let i = 0; i < numChunks; i++) {
      buffers.push({
        gPos: [],
        gUv: [],
        gCol: [],
        gIdx: [],
        bPos: [],
        bUv: [],
        bCol: [],
        bIdx: [],
        trees: [],
        trashBins: [],
      });
    }

    const chunkIdxAtWorld = (wx: number, wy: number) => {
      const cc = clamp(Math.floor(wx / chunkWorldSize), 0, this.chunkGridCols - 1);
      const cr = clamp(Math.floor(wy / chunkWorldSize), 0, this.chunkGridRows - 1);
      return cr * this.chunkGridCols + cc;
    };

    const ts = cityMap.tileSize;
    const atlas = this.textures.getAtlasUV;
    const stripUV = this.textures.getRoadStripUV;
    const roadInfo: RoadTileInfo = {
      isRoad: false,
      isWaterBridge: false,
      axis: 'X',
      lanes: 1,
      laneIdx: 0,
      preferredDirMask: 15,
      spanN: 0,
      spanS: 0,
      spanW: 0,
      spanE: 0,
    };

    const edgeWidth = 4.2;
    const lineHalf = 3.6;

    // 1. Ground tiles assigned to their exact 16x16 spatial chunk
    for (let r = 0; r < cityMap.rows; r++) {
      const cr = Math.floor(r / CHUNK_TILES);
      for (let c = 0; c < cityMap.cols; c++) {
        const cc = Math.floor(c / CHUNK_TILES);
        const buf = buffers[cr * this.chunkGridCols + cc];
        const t = cityMap.getTile(c, r);
        const x0 = c * ts;
        const x1 = x0 + ts;
        const z0 = r * ts;
        const z1 = z0 + ts;

        if (cityMap.isRoadTile(c, r)) {
          // Base seamless slate asphalt for all 1..6-lane roads, intersections & bridges
          const uv = atlas(4, 1);
          pushQuad(
            buf.gPos,
            buf.gUv,
            buf.gCol,
            buf.gIdx,
            [x0, 0, z0],
            [x0, 0, z1],
            [x1, 0, z1],
            [x1, 0, z0],
            [uv.u0, uv.v1],
            [uv.u0, uv.v0],
            [uv.u1, uv.v0],
            [uv.u1, uv.v1],
            1.0
          );

          const isBridge = cityMap.isWaterBridge(c, r);

          // Outer curb or bridge parapet wherever neighbor tile is NOT road
          if (!cityMap.isRoadTile(c, r - 1)) {
            const eUv = stripUV(isBridge || cityMap.getTile(c, r - 1) === TileType.WATER ? 1 : 0);
            pushQuad(
              buf.gPos,
              buf.gUv,
              buf.gCol,
              buf.gIdx,
              [x0, 0.05, z0],
              [x0, 0.05, z0 + edgeWidth],
              [x1, 0.05, z0 + edgeWidth],
              [x1, 0.05, z0],
              [eUv.u0, eUv.v1],
              [eUv.u0, eUv.v0],
              [eUv.u1, eUv.v0],
              [eUv.u1, eUv.v1],
              1.0
            );
          }
          if (!cityMap.isRoadTile(c, r + 1)) {
            const eUv = stripUV(isBridge || cityMap.getTile(c, r + 1) === TileType.WATER ? 1 : 0);
            pushQuad(
              buf.gPos,
              buf.gUv,
              buf.gCol,
              buf.gIdx,
              [x0, 0.05, z1 - edgeWidth],
              [x0, 0.05, z1],
              [x1, 0.05, z1],
              [x1, 0.05, z1 - edgeWidth],
              [eUv.u0, eUv.v0],
              [eUv.u0, eUv.v1],
              [eUv.u1, eUv.v1],
              [eUv.u1, eUv.v0],
              1.0
            );
          }
          if (!cityMap.isRoadTile(c - 1, r)) {
            const eUv = stripUV(isBridge || cityMap.getTile(c - 1, r) === TileType.WATER ? 1 : 0);
            pushQuad(
              buf.gPos,
              buf.gUv,
              buf.gCol,
              buf.gIdx,
              [x0, 0.05, z0],
              [x0, 0.05, z1],
              [x0 + edgeWidth, 0.05, z1],
              [x0 + edgeWidth, 0.05, z0],
              [eUv.u0, eUv.v1],
              [eUv.u1, eUv.v1],
              [eUv.u1, eUv.v0],
              [eUv.u0, eUv.v0],
              1.0
            );
          }
          if (!cityMap.isRoadTile(c + 1, r)) {
            const eUv = stripUV(isBridge || cityMap.getTile(c + 1, r) === TileType.WATER ? 1 : 0);
            pushQuad(
              buf.gPos,
              buf.gUv,
              buf.gCol,
              buf.gIdx,
              [x1 - edgeWidth, 0.05, z0],
              [x1 - edgeWidth, 0.05, z1],
              [x1, 0.05, z1],
              [x1, 0.05, z0],
              [eUv.u0, eUv.v0],
              [eUv.u1, eUv.v0],
              [eUv.u1, eUv.v1],
              [eUv.u0, eUv.v1],
              1.0
            );
          }

          // Multi-lane internal markings (2-, 3-, 4-, 5-, 6-lane roadways)
          if (cityMap.getRoadInfo(c, r, roadInfo) && roadInfo.lanes >= 2 && roadInfo.laneIdx > 0) {
            const isCenterEven = roadInfo.lanes % 2 === 0 && roadInfo.laneIdx === roadInfo.lanes / 2;
            const lUv = stripUV(roadInfo.lanes === 2 ? 4 : isCenterEven ? 3 : 2);
            if (roadInfo.axis === 'H') {
              pushQuad(
                buf.gPos,
                buf.gUv,
                buf.gCol,
                buf.gIdx,
                [x0, 0.07, z0 - lineHalf],
                [x0, 0.07, z0 + lineHalf],
                [x1, 0.07, z0 + lineHalf],
                [x1, 0.07, z0 - lineHalf],
                [lUv.u0, lUv.v1],
                [lUv.u0, lUv.v0],
                [lUv.u1, lUv.v0],
                [lUv.u1, lUv.v1],
                1.0
              );
            } else if (roadInfo.axis === 'V') {
              pushQuad(
                buf.gPos,
                buf.gUv,
                buf.gCol,
                buf.gIdx,
                [x0 - lineHalf, 0.07, z0],
                [x0 - lineHalf, 0.07, z1],
                [x0 + lineHalf, 0.07, z1],
                [x0 + lineHalf, 0.07, z0],
                [lUv.u0, lUv.v1],
                [lUv.u1, lUv.v1],
                [lUv.u1, lUv.v0],
                [lUv.u0, lUv.v0],
                1.0
              );
            }
          }
          continue;
        }

        let cellCol = 0;
        let cellRow = 0;
        let rot = 0;

        if (t === TileType.SIDEWALK || t === TileType.BUILDING) {
          cellCol = (c + r) % 3 === 0 ? 1 : 0;
          cellRow = 0;
        } else if (t === TileType.GRASS) {
          cellCol = 2;
          cellRow = 0;
        } else if (t === TileType.PARK_PATH) {
          cellCol = 3;
          cellRow = 0;
        } else if (t === TileType.WATER) {
          cellCol = 4;
          cellRow = 0;
        } else if (t === TileType.PLAZA) {
          cellCol = 5;
          cellRow = 0;
        } else if (t === TileType.RAIL) {
          cellCol = 5;
          cellRow = 1;
          const railV =
            cityMap.getTile(c, r - 1) === TileType.RAIL ||
            cityMap.getTile(c, r + 1) === TileType.RAIL;
          const railH =
            cityMap.getTile(c - 1, r) === TileType.RAIL ||
            cityMap.getTile(c + 1, r) === TileType.RAIL;
          rot = railV && !railH ? 1 : 0;
        }

        const uv = atlas(cellCol, cellRow);
        const cornerUVs: [number, number][] = [
          [uv.u0, uv.v1],
          [uv.u0, uv.v0],
          [uv.u1, uv.v0],
          [uv.u1, uv.v1],
        ];
        const rUV = [
          cornerUVs[(0 + rot) % 4],
          cornerUVs[(1 + rot) % 4],
          cornerUVs[(2 + rot) % 4],
          cornerUVs[(3 + rot) % 4],
        ];

        pushQuad(
          buf.gPos,
          buf.gUv,
          buf.gCol,
          buf.gIdx,
          [x0, 0, z0],
          [x0, 0, z1],
          [x1, 0, z1],
          [x1, 0, z0],
          rUV[0],
          rUV[1],
          rUV[2],
          rUV[3],
          1.0
        );
      }
    }

    // 2. Storm drains in their spatial chunk
    const drainUv = atlas(2, 1);
    for (let i = 0; i < cityMap.drains.length; i++) {
      const d = cityMap.drains[i];
      const buf = buffers[chunkIdxAtWorld(d.x, d.y)];
      const hw = 7;
      const cos = Math.cos(d.angle);
      const sin = Math.sin(d.angle);
      const rotPt = (lx: number, lz: number): [number, number, number] => [
        d.x + lx * cos - lz * sin,
        0.1,
        d.y + lx * sin + lz * cos,
      ];
      pushQuad(
        buf.gPos,
        buf.gUv,
        buf.gCol,
        buf.gIdx,
        rotPt(-hw, -hw),
        rotPt(-hw, hw),
        rotPt(hw, hw),
        rotPt(hw, -hw),
        [drainUv.u0, drainUv.v1],
        [drainUv.u0, drainUv.v0],
        [drainUv.u1, drainUv.v0],
        [drainUv.u1, drainUv.v1],
        1.0
      );
    }

    // 3. Buildings assigned to their spatial chunk (outward CCW FrontSide only!)
    for (let i = 0; i < cityMap.buildings.length; i++) {
      const b = cityMap.buildings[i];
      const buf = buffers[chunkIdxAtWorld(b.cx, b.cy)];
      const x1 = b.x;
      const x2 = b.x + b.w;
      const z1 = b.y;
      const z2 = b.y + b.h;
      const h = b.height;

      const wUv = atlas(b.wallStyleIndex, 2);
      const rUv = atlas(b.roofStyleIndex, 3);

      // Ground drop shadow under building SE corner
      pushQuad(
        buf.bPos,
        buf.bUv,
        buf.bCol,
        buf.bIdx,
        [x1 + 9, 0.14, z1 + 10],
        [x1 + 9, 0.14, z2 + 10],
        [x2 + 9, 0.14, z2 + 10],
        [x2 + 9, 0.14, z1 + 10],
        [rUv.u0, rUv.v1],
        [rUv.u0, rUv.v0],
        [rUv.u1, rUv.v0],
        [rUv.u1, rUv.v1],
        0.0
      );

      // Roof subdivided per tile so rooftop pipes & AC units stay crisp
      for (let tr = 0; tr < b.hTiles; tr++) {
        for (let tc = 0; tc < b.wTiles; tc++) {
          const rx1 = x1 + (b.w * tc) / b.wTiles;
          const rx2 = x1 + (b.w * (tc + 1)) / b.wTiles;
          const rz1 = z1 + (b.h * tr) / b.hTiles;
          const rz2 = z1 + (b.h * (tr + 1)) / b.hTiles;
          pushQuad(
            buf.bPos,
            buf.bUv,
            buf.bCol,
            buf.bIdx,
            [rx1, h, rz1],
            [rx1, h, rz2],
            [rx2, h, rz2],
            [rx2, h, rz1],
            [rUv.u0, rUv.v1],
            [rUv.u0, rUv.v0],
            [rUv.u1, rUv.v0],
            [rUv.u1, rUv.v1],
            1.0
          );
        }
      }

      const vStories = Math.max(1, Math.round(h / 48));
      const addWall = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        bays: number,
        shade: number
      ) => {
        for (let vs = 0; vs < vStories; vs++) {
          const yBot = (h * vs) / vStories;
          const yTop = (h * (vs + 1)) / vStories;
          for (let bay = 0; bay < bays; bay++) {
            const t0 = bay / bays;
            const t1 = (bay + 1) / bays;
            const px0 = lerp(ax, bx, t0);
            const pz0 = lerp(az, bz, t0);
            const px1 = lerp(ax, bx, t1);
            const pz1 = lerp(az, bz, t1);
            pushQuad(
              buf.bPos,
              buf.bUv,
              buf.bCol,
              buf.bIdx,
              [px0, yTop, pz0],
              [px0, yBot, pz0],
              [px1, yBot, pz1],
              [px1, yTop, pz1],
              [wUv.u0, wUv.v1],
              [wUv.u0, wUv.v0],
              [wUv.u1, wUv.v0],
              [wUv.u1, wUv.v1],
              shade
            );
          }
        }
      };

      // Strict outward CCW winding (culled by FrontSide)
      addWall(x2, z1, x1, z1, b.wTiles, 0.96); // North
      addWall(x1, z2, x2, z2, b.wTiles, 0.72); // South
      addWall(x1, z1, x1, z2, b.hTiles, 0.88); // West
      addWall(x2, z2, x2, z1, b.hTiles, 0.78); // East
    }

    // 4. Blade signs in their spatial chunk
    const signIndexMap: Record<string, number> = { BAR: 0, DINER: 1, CLUB: 2, BANK: 3 };
    for (let i = 0; i < cityMap.bladeSigns.length; i++) {
      const s = cityMap.bladeSigns[i];
      const buf = buffers[chunkIdxAtWorld(s.x, s.y)];
      const sUv = atlas(signIndexMap[s.label] ?? 0, 4);
      const halfL = s.w * 0.5;
      const halfW = 6;
      const sy = s.z;
      const horiz = s.dir === 'E' || s.dir === 'W';
      const hx = horiz ? halfL : halfW;
      const hz = horiz ? halfW : halfL;
      pushQuad(
        buf.bPos,
        buf.bUv,
        buf.bCol,
        buf.bIdx,
        [s.x - hx, sy, s.y - hz],
        [s.x - hx, sy, s.y + hz],
        [s.x + hx, sy, s.y + hz],
        [s.x + hx, sy, s.y - hz],
        [sUv.u0, sUv.v1],
        [sUv.u0, sUv.v0],
        [sUv.u1, sUv.v0],
        [sUv.u1, sUv.v1],
        1.0
      );
    }

    // 5. Bucket trees & trash bins per spatial chunk
    for (let i = 0; i < cityMap.trees.length; i++) {
      const t = cityMap.trees[i];
      buffers[chunkIdxAtWorld(t.x, t.y)].trees.push(t);
    }
    for (let i = 0; i < cityMap.trashBins.length; i++) {
      const tb = cityMap.trashBins[i];
      buffers[chunkIdxAtWorld(tb.x, tb.y)].trashBins.push(tb);
    }

    // Shared materials across all 256 chunks
    this.groundSharedMat = new THREE.MeshBasicMaterial({
      map: this.textures.cityAtlas,
      vertexColors: true,
      alphaTest: 0.15,
    });
    this.buildingSharedMat = new THREE.MeshBasicMaterial({
      map: this.textures.cityAtlas,
      vertexColors: true,
      side: THREE.FrontSide,
    });

    for (let cr = 0; cr < this.chunkGridRows; cr++) {
      for (let cc = 0; cc < this.chunkGridCols; cc++) {
        const idx = cr * this.chunkGridCols + cc;
        const buf = buffers[idx];
        const group = new THREE.Group();
        group.matrixAutoUpdate = false;
        group.updateMatrix();

        if (buf.gIdx.length > 0) {
          const gGeo = new THREE.BufferGeometry();
          gGeo.setAttribute('position', new THREE.Float32BufferAttribute(buf.gPos, 3));
          gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.gUv, 2));
          gGeo.setAttribute('color', new THREE.Float32BufferAttribute(buf.gCol, 3));
          gGeo.setIndex(buf.gIdx);
          const gMesh = new THREE.Mesh(gGeo, this.groundSharedMat);
          gMesh.matrixAutoUpdate = false;
          gMesh.updateMatrix();
          group.add(gMesh);
        }

        if (buf.bIdx.length > 0) {
          const bGeo = new THREE.BufferGeometry();
          bGeo.setAttribute('position', new THREE.Float32BufferAttribute(buf.bPos, 3));
          bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.bUv, 2));
          bGeo.setAttribute('color', new THREE.Float32BufferAttribute(buf.bCol, 3));
          bGeo.setIndex(buf.bIdx);
          const bMesh = new THREE.Mesh(bGeo, this.buildingSharedMat);
          bMesh.matrixAutoUpdate = false;
          bMesh.updateMatrix();
          group.add(bMesh);
        }

        this.scene.add(group);
        this.chunks.push({
          group,
          minX: cc * chunkWorldSize,
          maxX: (cc + 1) * chunkWorldSize,
          minZ: cr * chunkWorldSize,
          maxZ: (cr + 1) * chunkWorldSize,
          trees: buf.trees,
          trashBins: buf.trashBins,
        });
      }
    }
  }

  private _buildDynamicPools(cityMap: CityMap) {
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    unitPlane.rotateX(-Math.PI / 2);

    // 1. Viewport-culled Trees (Shadow + Canopy, max 192 visible per frame)
    const maxTrees = 192;
    this.treeShadowInst = new THREE.InstancedMesh(
      unitPlane.clone(),
      new THREE.MeshBasicMaterial({
        map: this.textures.treeShadowTexture,
        transparent: true,
        depthWrite: false,
      }),
      maxTrees
    );
    this.treeShadowInst.frustumCulled = false;
    this.treeShadowInst.count = 0;
    this.scene.add(this.treeShadowInst);

    this.treeCanopyInst = new THREE.InstancedMesh(
      unitPlane.clone(),
      new THREE.MeshBasicMaterial({
        map: this.textures.treeTexture,
        transparent: false,
        alphaTest: 0.15,
      }),
      maxTrees
    );
    this.treeCanopyInst.frustumCulled = false;
    this.treeCanopyInst.count = 0;
    this.scene.add(this.treeCanopyInst);

    // 2. Viewport-culled Decal + TrashBin pool
    const maxDecals = 480;
    const decalGeo = unitPlane.clone();
    this.decalUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxDecals * 4), 4);
    this.decalColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxDecals * 4), 4);
    decalGeo.setAttribute('aUvRect', this.decalUvAttr);
    decalGeo.setAttribute('aColor', this.decalColorAttr);

    this.decalInst = new THREE.InstancedMesh(
      decalGeo,
      createInstancedAtlasMaterial(this.textures.decalAtlas, false),
      maxDecals
    );
    this.decalInst.frustumCulled = false;
    this.decalInst.count = 0;
    this.scene.add(this.decalInst);

    // 3. Batched Vehicles (2 draw calls total: Shadows + Opaque Bodies) + 1 Siren draw call
    const maxVehicles = 64;
    const vShadowGeo = unitPlane.clone();
    this.vehicleShadowUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxVehicles * 4), 4);
    this.vehicleShadowColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxVehicles * 4), 4);
    vShadowGeo.setAttribute('aUvRect', this.vehicleShadowUvAttr);
    vShadowGeo.setAttribute('aColor', this.vehicleShadowColorAttr);

    this.vehicleShadowInst = new THREE.InstancedMesh(
      vShadowGeo,
      createInstancedAtlasMaterial(this.textures.vehicleAtlas, false, true, 0.08),
      maxVehicles
    );
    this.vehicleShadowInst.frustumCulled = false;
    this.vehicleShadowInst.count = 0;
    this.scene.add(this.vehicleShadowInst);

    const vBodyGeo = unitPlane.clone();
    this.vehicleBodyUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxVehicles * 4), 4);
    this.vehicleBodyColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxVehicles * 4), 4);
    vBodyGeo.setAttribute('aUvRect', this.vehicleBodyUvAttr);
    vBodyGeo.setAttribute('aColor', this.vehicleBodyColorAttr);

    this.vehicleBodyInst = new THREE.InstancedMesh(
      vBodyGeo,
      createInstancedAtlasMaterial(this.textures.vehicleAtlas, true, false, 0.12),
      maxVehicles
    );
    this.vehicleBodyInst.frustumCulled = false;
    this.vehicleBodyInst.count = 0;
    this.scene.add(this.vehicleBodyInst);

    const maxSirens = 24;
    const sirenGeo = unitPlane.clone();
    this.sirenUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxSirens * 4), 4);
    this.sirenColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxSirens * 4), 4);
    sirenGeo.setAttribute('aUvRect', this.sirenUvAttr);
    sirenGeo.setAttribute('aColor', this.sirenColorAttr);

    this.sirenInst = new THREE.InstancedMesh(
      sirenGeo,
      createInstancedAtlasMaterial(
        this.textures.sirenGlowTexture,
        false,
        true,
        0.02,
        THREE.AdditiveBlending
      ),
      maxSirens
    );
    this.sirenInst.frustumCulled = false;
    this.sirenInst.count = 0;
    this.scene.add(this.sirenInst);

    // 3b. Animated Car Doors (0 draw calls unless a door is swung open)
    const maxDoors = 8;
    const doorPlane = new THREE.PlaneGeometry(1, 1);
    doorPlane.translate(-0.5, 0, 0);
    doorPlane.rotateX(-Math.PI / 2);

    this.doorSillInst = new THREE.InstancedMesh(
      unitPlane.clone(),
      new THREE.MeshBasicMaterial({ color: 0x090b10 }),
      maxDoors
    );
    this.doorSillInst.frustumCulled = false;
    this.doorSillInst.count = 0;
    this.scene.add(this.doorSillInst);

    this.doorShadowInst = new THREE.InstancedMesh(
      doorPlane.clone(),
      new THREE.MeshBasicMaterial({
        map: this.textures.doorTexture,
        color: 0x000000,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      }),
      maxDoors
    );
    this.doorShadowInst.frustumCulled = false;
    this.doorShadowInst.count = 0;
    this.scene.add(this.doorShadowInst);

    this.doorPanelInst = new THREE.InstancedMesh(
      doorPlane,
      new THREE.MeshBasicMaterial({
        map: this.textures.doorTexture,
        transparent: false,
        alphaTest: 0.12,
      }),
      maxDoors
    );
    this.doorPanelInst.frustumCulled = false;
    for (let i = 0; i < maxDoors; i++) {
      this.doorPanelInst.setColorAt(i, _color.setHex(0xffffff));
    }
    if (this.doorPanelInst.instanceColor) {
      this.doorPanelInst.instanceColor.needsUpdate = true;
    }
    this.doorPanelInst.count = 0;
    this.scene.add(this.doorPanelInst);

    // 4. Pedestrian + Player pool (single draw call)
    const maxPeds = 96;
    const pedGeo = unitPlane.clone();
    this.pedUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxPeds * 4), 4);
    this.pedColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxPeds * 4), 4);
    pedGeo.setAttribute('aUvRect', this.pedUvAttr);
    pedGeo.setAttribute('aColor', this.pedColorAttr);

    this.pedInst = new THREE.InstancedMesh(
      pedGeo,
      createInstancedAtlasMaterial(this.textures.pedAtlas, false),
      maxPeds
    );
    this.pedInst.frustumCulled = false;
    this.pedInst.count = 0;
    this.scene.add(this.pedInst);

    // 5. Particle pool (single draw call)
    const maxParticles = 320;
    const partGeo = unitPlane.clone();
    this.particleUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 4), 4);
    this.particleColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 4), 4);
    partGeo.setAttribute('aUvRect', this.particleUvAttr);
    partGeo.setAttribute('aColor', this.particleColorAttr);

    this.particleInst = new THREE.InstancedMesh(
      partGeo,
      createInstancedAtlasMaterial(this.textures.particleAtlas, false),
      maxParticles
    );
    this.particleInst.frustumCulled = false;
    this.particleInst.count = 0;
    this.scene.add(this.particleInst);

    // 6. Projectiles InstancedMesh
    this.projectileInst = new THREE.InstancedMesh(
      unitPlane.clone(),
      new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      128
    );
    this.projectileInst.frustumCulled = false;
    this.projectileInst.count = 0;
    this.scene.add(this.projectileInst);

    // 7. Payphones (4 ringing booths)
    const boothGeo = new THREE.PlaneGeometry(24, 24);
    boothGeo.rotateX(-Math.PI / 2);
    const boothMat = new THREE.MeshBasicMaterial({
      map: this.textures.payphoneTexture,
      transparent: true,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(18, 22, 24);
    ringGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < cityMap.payphones.length; i++) {
      const p = cityMap.payphones[i];
      const booth = new THREE.Mesh(boothGeo, boothMat);
      booth.position.set(p.x, 4, p.y);
      this.scene.add(booth);

      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.75,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.position.set(p.x, 2, p.y);
      this.scene.add(ring);

      this.payphoneMeshes.push({ booth, ring, x: p.x, y: p.y });
    }

    // 8. Static InstancedMesh of all Liberty City Landmarks (Hospitals +, Spray Shops, Bomb Shops, Police, Docks)
    const maxLandmarks = 64;
    const lGeo = unitPlane.clone();
    const lUvAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxLandmarks * 4), 4);
    const lColAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxLandmarks * 4), 4);
    lGeo.setAttribute('aUvRect', lUvAttr);
    lGeo.setAttribute('aColor', lColAttr);
    this.landmarkInst = new THREE.InstancedMesh(
      lGeo,
      createInstancedAtlasMaterial(this.textures.landmarkAtlas, false, true, 0.1),
      maxLandmarks
    );
    this.landmarkInst.frustumCulled = false;

    let lIdx = 0;
    const addLandmarkQuad = (wx: number, wy: number, size: number, cellIdx: number) => {
      if (lIdx >= maxLandmarks) return;
      _pos.set(wx, 0.36, wy);
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(size, 1, size);
      _mat4.compose(_pos, _quat, _scale);
      this.landmarkInst.setMatrixAt(lIdx, _mat4);
      lUvAttr.setXYZW(lIdx, cellIdx * 0.2, 0, 0.2, 1);
      lColAttr.setXYZW(lIdx, 1, 1, 1, 1);
      lIdx++;
    };

    for (const h of cityMap.hospitals) addLandmarkQuad(h.x, h.y, 28, 0);
    for (const sp of cityMap.sprayShops) {
      addLandmarkQuad(sp.x, sp.y, 28, 1);
      if (Math.hypot(sp.bayX - sp.x, sp.bayY - sp.y) > 8) {
        addLandmarkQuad(sp.bayX, sp.bayY, 18, 1);
      }
    }
    for (const bs of cityMap.bombShops) {
      addLandmarkQuad(bs.x, bs.y, 28, 2);
      if (Math.hypot(bs.bayX - bs.x, bs.bayY - bs.y) > 8) {
        addLandmarkQuad(bs.bayX, bs.bayY, 18, 2);
      }
    }
    for (const ps of cityMap.policeStations) addLandmarkQuad(ps.x, ps.y, 28, 3);
    for (const dk of cityMap.docks) addLandmarkQuad(dk.x, dk.y, 28, 4);

    this.landmarkInst.count = lIdx;
    this.landmarkInst.instanceMatrix.needsUpdate = true;
    lUvAttr.needsUpdate = true;
    lColAttr.needsUpdate = true;
    this.scene.add(this.landmarkInst);
  }

  removeVehicleNode(_id: number) {
    // Batched vehicles use zero per-car Three.js nodes; nothing to dispose.
  }

  isPointInViewport(x: number, z: number, margin = 48): boolean {
    const halfH = Math.tan(((this.camera.fov * 0.5) * Math.PI) / 180) * this.camHeight;
    const halfW = halfH * this.camera.aspect;
    return (
      x >= this.camX - halfW - margin &&
      x <= this.camX + halfW + margin &&
      z >= this.camZ - halfH - margin &&
      z <= this.camZ + halfH + margin
    );
  }

  snapCamera(x: number, y: number) {
    this.camX = x;
    this.camZ = y;
  }

  addShake(intensity: number, duration: number) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  updateCameraFixed(dt: number, player: Player) {
    const targetX = player.activeX + player.activeVx * Config.CAMERA_LOOKAHEAD;
    const targetZ = player.activeY + player.activeVy * Config.CAMERA_LOOKAHEAD;
    const followT = 1 - Math.exp(-Config.CAMERA_FOLLOW_RATE * dt);
    this.camX = lerp(this.camX, targetX, followT);
    this.camZ = lerp(this.camZ, targetZ, followT);

    let desiredH: number = Config.CAMERA_HEIGHT_NORMAL;
    if (this.debugWide) {
      desiredH = Config.CAMERA_HEIGHT_WIDE;
    } else if (this.autoSpeedZoom) {
      const spdT = clamp(player.speed / 500, 0, 1);
      desiredH = lerp(
        Config.CAMERA_HEIGHT_NORMAL,
        Config.CAMERA_HEIGHT_SPEED_MAX,
        spdT * spdT * 0.85 + spdT * 0.15
      );
    }
    const zoomT = 1 - Math.exp(-Config.CAMERA_ZOOM_RATE * dt);
    this.camHeight = lerp(this.camHeight, desiredH, zoomT);

    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      if (this.shakeTimer <= 0) this.shakeIntensity = 0;
    }
  }

  render(
    cityMap: CityMap,
    player: Player,
    vehicles: Vehicle[],
    pedestrians: Pedestrian[],
    particles: ParticleSystemLike,
    decals: Decal[],
    _decalsDirty: boolean,
    projectiles: Projectile[],
    mission: ActiveMission | null,
    elapsedSec: number,
    radarCanvas: HTMLCanvasElement | null
  ) {
    let sx = this.camX;
    let sz = this.camZ;
    if (this.shakeTimer > 0) {
      sx += (Math.random() - 0.5) * 2 * this.shakeIntensity;
      sz += (Math.random() - 0.5) * 2 * this.shakeIntensity;
    }
    this.camera.position.set(sx, this.camHeight, sz);
    this.camera.lookAt(sx, 0, sz);

    const halfH = Math.tan(((this.camera.fov * 0.5) * Math.PI) / 180) * this.camHeight;
    const halfW = halfH * this.camera.aspect;
    const chunkMinX = sx - halfW - 165;
    const chunkMaxX = sx + halfW + 165;
    const chunkMinZ = sz - halfH - 165;
    const chunkMaxZ = sz + halfH + 165;

    // 1. Cull 9x9 City Chunks & Populate Visible Trees + TrashBins
    let treeIdx = 0;
    let decalIdx = 0;

    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      const vis =
        ch.maxX >= chunkMinX &&
        ch.minX <= chunkMaxX &&
        ch.maxZ >= chunkMinZ &&
        ch.minZ <= chunkMaxZ;
      ch.group.visible = vis;
      if (!vis) continue;

      const trees = ch.trees;
      for (let ti = 0; ti < trees.length && treeIdx < 192; ti++) {
        const t = trees[ti];
        if (t.x < chunkMinX || t.x > chunkMaxX || t.y < chunkMinZ || t.y > chunkMaxZ) continue;
        const dia = t.radius * 2.55;

        _pos.set(t.x + 5, 0.35, t.y + 6);
        _euler.set(0, 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(dia * 1.15, 1, dia * 1.15);
        _mat4.compose(_pos, _quat, _scale);
        this.treeShadowInst.setMatrixAt(treeIdx, _mat4);

        _pos.set(t.x, 22, t.y);
        _euler.set(0, t.rotation, 0);
        _quat.setFromEuler(_euler);
        _scale.set(dia, 1, dia);
        _mat4.compose(_pos, _quat, _scale);
        this.treeCanopyInst.setMatrixAt(treeIdx, _mat4);

        treeIdx++;
      }

      const bins = ch.trashBins;
      for (let bi = 0; bi < bins.length && decalIdx < 480; bi++) {
        const tb = bins[bi];
        if (tb.x < chunkMinX || tb.x > chunkMaxX || tb.y < chunkMinZ || tb.y > chunkMaxZ) continue;
        _pos.set(tb.x, 0.28, tb.y);
        _euler.set(0, 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(14, 1, 14);
        _mat4.compose(_pos, _quat, _scale);
        this.decalInst.setMatrixAt(decalIdx, _mat4);
        this.decalUvAttr.setXYZW(decalIdx, 0.75, 0, 0.25, 1);
        this.decalColorAttr.setXYZW(decalIdx, 1, 1, 1, 1);
        decalIdx++;
      }
    }

    this.treeShadowInst.count = treeIdx;
    this.treeCanopyInst.count = treeIdx;
    this.treeShadowInst.visible = treeIdx > 0;
    this.treeCanopyInst.visible = treeIdx > 0;
    if (treeIdx > 0) {
      this.treeShadowInst.instanceMatrix.clearUpdateRanges();
      this.treeShadowInst.instanceMatrix.addUpdateRange(0, treeIdx * 16);
      this.treeShadowInst.instanceMatrix.needsUpdate = true;

      this.treeCanopyInst.instanceMatrix.clearUpdateRanges();
      this.treeCanopyInst.instanceMatrix.addUpdateRange(0, treeIdx * 16);
      this.treeCanopyInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Viewport-culled Dynamic Decals (skid marks, blood, scorch craters)
    const dMinX = sx - halfW - 60;
    const dMaxX = sx + halfW + 60;
    const dMinZ = sz - halfH - 60;
    const dMaxZ = sz + halfH + 60;
    for (let i = decals.length - 1; i >= 0 && decalIdx < 480; i--) {
      const d = decals[i];
      if (d.x < dMinX || d.x > dMaxX || d.y < dMinZ || d.y > dMaxZ) continue;
      _pos.set(d.x, 0.25, d.y);
      _euler.set(0, -d.angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(d.w, 1, d.h);
      _mat4.compose(_pos, _quat, _scale);
      this.decalInst.setMatrixAt(decalIdx, _mat4);
      const cell = d.kind === 'skid' ? 0 : d.kind === 'blood' ? 1 : 2;
      this.decalUvAttr.setXYZW(decalIdx, cell * 0.25, 0, 0.25, 1);
      this.decalColorAttr.setXYZW(decalIdx, 1, 1, 1, d.alpha);
      decalIdx++;
    }
    this.decalInst.count = decalIdx;
    this.decalInst.visible = decalIdx > 0;
    if (decalIdx > 0) {
      this.decalInst.instanceMatrix.clearUpdateRanges();
      this.decalInst.instanceMatrix.addUpdateRange(0, decalIdx * 16);
      this.decalInst.instanceMatrix.needsUpdate = true;
      this.decalUvAttr.clearUpdateRanges();
      this.decalUvAttr.addUpdateRange(0, decalIdx * 4);
      this.decalUvAttr.needsUpdate = true;
      this.decalColorAttr.clearUpdateRanges();
      this.decalColorAttr.addUpdateRange(0, decalIdx * 4);
      this.decalColorAttr.needsUpdate = true;
    }

    // 3. Batched Vehicles + Contoured Shadows + Police Sirens
    const vMinX = sx - halfW - 96;
    const vMaxX = sx + halfW + 96;
    const vMinZ = sz - halfH - 96;
    const vMaxZ = sz + halfH + 96;
    let vIdx = 0;
    let sIdx = 0;
    const uvMap = this.textures.vehicleAtlasUVs;
    const fallbackUV = uvMap.get('sports')!;
    const flashPhase = Math.floor(elapsedSec * 9) % 2;

    for (let i = 0; i < vehicles.length && vIdx < 64; i++) {
      const v = vehicles[i];
      if (v.x < vMinX || v.x > vMaxX || v.y < vMinZ || v.y > vMaxZ) continue;

      const visW = v.length + 2;
      const visH = v.width + 2;
      const uvRect = uvMap.get(v.wrecked ? 'wreck' : v.archetype.id) ?? fallbackUV;

      _euler.set(0, -v.angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(visW, 1, visH);

      // Contoured ground shadow offset toward SE (+4.5 X, +5.5 Z)
      _pos.set(v.x + 4.5, 0.3, v.y + 5.5);
      _mat4.compose(_pos, _quat, _scale);
      this.vehicleShadowInst.setMatrixAt(vIdx, _mat4);
      this.vehicleShadowUvAttr.setXYZW(vIdx, uvRect[0], uvRect[1], uvRect[2], uvRect[3]);
      this.vehicleShadowColorAttr.setXYZW(vIdx, 0, 0, 0, 0.44);

      // Opaque cutout car body (tinted on Spray Shop resprays!)
      _pos.set(v.x, v.height * 0.75, v.y);
      _mat4.compose(_pos, _quat, _scale);
      this.vehicleBodyInst.setMatrixAt(vIdx, _mat4);
      this.vehicleBodyUvAttr.setXYZW(vIdx, uvRect[0], uvRect[1], uvRect[2], uvRect[3]);
      if (v.wrecked) {
        this.vehicleBodyColorAttr.setXYZW(vIdx, 1, 1, 1, 1);
      } else {
        this.vehicleBodyColorAttr.setXYZW(vIdx, v.tintR, v.tintG, v.tintB, 1);
      }

      vIdx++;

      // Flashing red/blue sirens on active Police Cruisers
      if (
        (v.isPoliceAI || v.driver === player) &&
        v.archetype.isPolice &&
        !v.wrecked &&
        sIdx + 2 <= 24
      ) {
        const sinA = Math.sin(v.angle);
        const cosA = Math.cos(v.angle);
        // Red bulb (-4.5 along car local Z)
        _pos.set(v.x + sinA * 4.5, v.height * 0.75 + 2.5, v.y - cosA * 4.5);
        _scale.set(18, 1, 18);
        _mat4.compose(_pos, _quat, _scale);
        this.sirenInst.setMatrixAt(sIdx, _mat4);
        this.sirenUvAttr.setXYZW(sIdx, 0, 0, 1, 1);
        this.sirenColorAttr.setXYZW(sIdx, 1, 0.17, 0.17, flashPhase === 0 ? 0.95 : 0.22);
        sIdx++;

        // Blue bulb (+4.5 along car local Z)
        _pos.set(v.x - sinA * 4.5, v.height * 0.75 + 2.5, v.y + cosA * 4.5);
        _mat4.compose(_pos, _quat, _scale);
        this.sirenInst.setMatrixAt(sIdx, _mat4);
        this.sirenUvAttr.setXYZW(sIdx, 0, 0, 1, 1);
        this.sirenColorAttr.setXYZW(sIdx, 0.23, 0.51, 0.96, flashPhase === 1 ? 0.95 : 0.22);
        sIdx++;
      }
    }

    this.vehicleShadowInst.count = vIdx;
    this.vehicleBodyInst.count = vIdx;
    this.vehicleShadowInst.visible = vIdx > 0;
    this.vehicleBodyInst.visible = vIdx > 0;
    if (vIdx > 0) {
      this.vehicleShadowInst.instanceMatrix.clearUpdateRanges();
      this.vehicleShadowInst.instanceMatrix.addUpdateRange(0, vIdx * 16);
      this.vehicleShadowInst.instanceMatrix.needsUpdate = true;
      this.vehicleShadowUvAttr.clearUpdateRanges();
      this.vehicleShadowUvAttr.addUpdateRange(0, vIdx * 4);
      this.vehicleShadowUvAttr.needsUpdate = true;
      this.vehicleShadowColorAttr.clearUpdateRanges();
      this.vehicleShadowColorAttr.addUpdateRange(0, vIdx * 4);
      this.vehicleShadowColorAttr.needsUpdate = true;

      this.vehicleBodyInst.instanceMatrix.clearUpdateRanges();
      this.vehicleBodyInst.instanceMatrix.addUpdateRange(0, vIdx * 16);
      this.vehicleBodyInst.instanceMatrix.needsUpdate = true;
      this.vehicleBodyUvAttr.clearUpdateRanges();
      this.vehicleBodyUvAttr.addUpdateRange(0, vIdx * 4);
      this.vehicleBodyUvAttr.needsUpdate = true;
      this.vehicleBodyColorAttr.clearUpdateRanges();
      this.vehicleBodyColorAttr.addUpdateRange(0, vIdx * 4);
      this.vehicleBodyColorAttr.needsUpdate = true;
    }

    this.sirenInst.count = sIdx;
    this.sirenInst.visible = sIdx > 0;
    if (sIdx > 0) {
      this.sirenInst.instanceMatrix.clearUpdateRanges();
      this.sirenInst.instanceMatrix.addUpdateRange(0, sIdx * 16);
      this.sirenInst.instanceMatrix.needsUpdate = true;
      this.sirenUvAttr.clearUpdateRanges();
      this.sirenUvAttr.addUpdateRange(0, sIdx * 4);
      this.sirenUvAttr.needsUpdate = true;
      this.sirenColorAttr.clearUpdateRanges();
      this.sirenColorAttr.addUpdateRange(0, sIdx * 4);
      this.sirenColorAttr.needsUpdate = true;
    }

    // 3b. Sync Open Vehicle Doors (doorway sill + swung door + ground shadow)
    let dIdx = 0;
    for (let i = 0; i < vehicles.length && dIdx < 8; i++) {
      const v = vehicles[i];
      if (v.doorOpen <= 0.02 || v.wrecked) continue;
      if (v.x < vMinX || v.x > vMaxX || v.y < vMinZ || v.y > vMaxZ) continue;

      const doorLen = v.archetype.style === 'bus' ? 12.5 : v.length * 0.36;
      const doorThick = 3.6;
      const hingeLocalX = v.archetype.style === 'bus' ? v.length * 0.36 : v.length * 0.16;
      const hingeLocalZ = v.doorSide * (v.width * 0.5 - 0.7);
      const fx = Math.cos(v.angle);
      const fy = Math.sin(v.angle);
      const rx = -fy;
      const ry = fx;

      // Dark doorway sill gap along car side
      const sillX = v.x + fx * (hingeLocalX - doorLen * 0.48) + rx * (v.doorSide * (v.width * 0.46));
      const sillZ = v.y + fy * (hingeLocalX - doorLen * 0.48) + ry * (v.doorSide * (v.width * 0.46));
      _pos.set(sillX, v.height * 0.75 + 0.08, sillZ);
      _euler.set(0, -v.angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(doorLen * 0.92, 1, 2.4 * clamp(v.doorOpen * 1.4, 0.25, 1));
      _mat4.compose(_pos, _quat, _scale);
      this.doorSillInst.setMatrixAt(dIdx, _mat4);

      // Door pivot & outward swing angle
      const hx = v.x + fx * hingeLocalX + rx * hingeLocalZ;
      const hz = v.y + fy * hingeLocalX + ry * hingeLocalZ;
      const swingAngle = v.doorOpen * 1.18;
      _euler.set(0, -v.angle + v.doorSide * swingAngle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(doorLen, 1, doorThick);

      _pos.set(hx + 4.5, 0.32, hz + 5.5);
      _mat4.compose(_pos, _quat, _scale);
      this.doorShadowInst.setMatrixAt(dIdx, _mat4);

      _pos.set(hx, v.height * 0.75 + 0.14, hz);
      _mat4.compose(_pos, _quat, _scale);
      this.doorPanelInst.setMatrixAt(dIdx, _mat4);

      const doorHex = this.textures.vehicleDoorColors.get(v.archetype.id) ?? 0xd4d8e0;
      this.doorPanelInst.setColorAt(dIdx, _color.setHex(doorHex));
      dIdx++;
    }
    this.doorSillInst.count = dIdx;
    this.doorShadowInst.count = dIdx;
    this.doorPanelInst.count = dIdx;
    this.doorSillInst.visible = dIdx > 0;
    this.doorShadowInst.visible = dIdx > 0;
    this.doorPanelInst.visible = dIdx > 0;
    if (dIdx > 0) {
      this.doorSillInst.instanceMatrix.clearUpdateRanges();
      this.doorSillInst.instanceMatrix.addUpdateRange(0, dIdx * 16);
      this.doorSillInst.instanceMatrix.needsUpdate = true;

      this.doorShadowInst.instanceMatrix.clearUpdateRanges();
      this.doorShadowInst.instanceMatrix.addUpdateRange(0, dIdx * 16);
      this.doorShadowInst.instanceMatrix.needsUpdate = true;

      this.doorPanelInst.instanceMatrix.clearUpdateRanges();
      this.doorPanelInst.instanceMatrix.addUpdateRange(0, dIdx * 16);
      this.doorPanelInst.instanceMatrix.needsUpdate = true;

      if (this.doorPanelInst.instanceColor) {
        this.doorPanelInst.instanceColor.clearUpdateRanges();
        this.doorPanelInst.instanceColor.addUpdateRange(0, dIdx * 3);
        this.doorPanelInst.instanceColor.needsUpdate = true;
      }
    }

    // 4. Sync Pedestrians + On-Foot Player in ONE InstancedMesh draw call (Zero GC)
    let pIdx = 0;
    const setPedInstance = (
      x: number,
      y: number,
      angle: number,
      col: number,
      row: number,
      r: number,
      g: number,
      b: number,
      size: number,
      yPos = 4.5
    ) => {
      _pos.set(x, yPos, y);
      _euler.set(0, -angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(size, 1, size);
      _mat4.compose(_pos, _quat, _scale);
      this.pedInst.setMatrixAt(pIdx, _mat4);
      this.pedUvAttr.setXYZW(pIdx, col * 0.25, 1 - (row + 1) * 0.25, 0.25, 0.25);
      this.pedColorAttr.setXYZW(pIdx, r, g, b, 1);
      pIdx++;
    };

    const pMinX = sx - halfW - 48;
    const pMaxX = sx + halfW + 48;
    const pMinZ = sz - halfH - 48;
    const pMaxZ = sz + halfH + 48;
    const maxRenderPeds = 95;
    for (let i = 0; i < pedestrians.length && pIdx < maxRenderPeds; i++) {
      const ped = pedestrians[i];
      if (ped.x < pMinX || ped.x > pMaxX || ped.y < pMinZ || ped.y > pMaxZ) continue;

      if (!ped.alive) {
        // Dead NPC corpse lying flat on ground until it scrolls out of viewport
        const isCop = ped.isCop;
        const col = (isCop ? 2 : 0) + 1; // row 2, col 1 for civilian corpse, col 3 for cop corpse
        const baseSz = isCop ? 21 : ped.isMissionTarget ? 23 : 19;
        const sz = baseSz * 1.32;
        const yPos = 1.35;
        const r = isCop ? 1 : ped.isMissionTarget ? 1.0 : ped.shirtR;
        const g = isCop ? 1 : ped.isMissionTarget ? 0.28 : ped.shirtG;
        const b = isCop ? 1 : ped.isMissionTarget ? 0.28 : ped.shirtB;
        setPedInstance(ped.x, ped.y, ped.angle, col, 2, r, g, b, sz, yPos);
        continue;
      }

      if (ped.knockdownTimer > 0 && ped.fallProgress > 0.05) {
        const isFlat = ped.fallProgress >= 0.52;
        const col = (ped.isCop ? 2 : 0) + (isFlat ? 1 : 0);
        const yPos = lerp(4.5, 1.6, ped.fallProgress);
        const baseSz = ped.isCop ? 21 : ped.isMissionTarget ? 23 : 19;
        const sz = baseSz * (isFlat ? 1.32 : 1.12);
        const r = ped.isCop ? 1 : ped.isMissionTarget ? 1.0 : ped.shirtR;
        const g = ped.isCop ? 1 : ped.isMissionTarget ? 0.28 : ped.shirtG;
        const b = ped.isCop ? 1 : ped.isMissionTarget ? 0.28 : ped.shirtB;
        setPedInstance(ped.x, ped.y, ped.angle, col, 2, r, g, b, sz, yPos);
        continue;
      }

      const frame = Math.floor(ped.walkCycle) % 2;
      if (ped.isCop) {
        setPedInstance(ped.x, ped.y, ped.angle, 2 + frame, 0, 1, 1, 1, 21);
      } else if (ped.isMissionTarget) {
        setPedInstance(ped.x, ped.y, ped.angle, frame, 0, 1.0, 0.28, 0.28, 23);
      } else {
        setPedInstance(ped.x, ped.y, ped.angle, frame, 0, ped.shirtR, ped.shirtG, ped.shirtB, 19);
      }
    }

    if (!player.vehicle && !player.downState && player.enterRenderScale > 0.05 && pIdx < 96) {
      const walkFrame = Math.floor(player.walkCycle) % 2;
      let col = walkFrame;
      let row = 1;
      if (player.punchTimer > 0) {
        col = 3;
      } else if (player.weaponIndex > 0 && player.weaponShowTimer > 0) {
        if (player.walkCycle > 0) {
          col = walkFrame;
          row = 3;
        } else {
          col = 2;
        }
      }
      setPedInstance(player.x, player.y, player.angle, col, row, 1, 1, 1, 22 * player.enterRenderScale);
    }

    this.pedInst.count = pIdx;
    this.pedInst.visible = pIdx > 0;
    if (pIdx > 0) {
      this.pedInst.instanceMatrix.clearUpdateRanges();
      this.pedInst.instanceMatrix.addUpdateRange(0, pIdx * 16);
      this.pedInst.instanceMatrix.needsUpdate = true;
      this.pedUvAttr.clearUpdateRanges();
      this.pedUvAttr.addUpdateRange(0, pIdx * 4);
      this.pedUvAttr.needsUpdate = true;
      this.pedColorAttr.clearUpdateRanges();
      this.pedColorAttr.addUpdateRange(0, pIdx * 4);
      this.pedColorAttr.needsUpdate = true;
    }

    // 5. Sync Particles in ONE InstancedMesh draw call (Zero GC, 4x4 animated volumetric atlas)
    let ptIdx = 0;
    const ptMinX = sx - halfW - 110;
    const ptMaxX = sx + halfW + 110;
    const ptMinZ = sz - halfH - 110;
    const ptMaxZ = sz + halfH + 110;
    for (let i = 0; i < particles.particles.length && ptIdx < 320; i++) {
      const pt = particles.particles[i];
      if (pt.x < ptMinX || pt.x > ptMaxX || pt.y < ptMinZ || pt.y > ptMaxZ) continue;
      const lifeRatio = clamp(pt.life / pt.maxLife, 0, 1);
      const szWorld = lerp(pt.endSize, pt.size, lifeRatio);
      _pos.set(pt.x, pt.z, pt.y);
      _euler.set(0, pt.rot, 0);
      _quat.setFromEuler(_euler);
      _scale.set(szWorld, 1, szWorld);
      _mat4.compose(_pos, _quat, _scale);
      this.particleInst.setMatrixAt(ptIdx, _mat4);

      const frameOffset =
        pt.animFrames && pt.animFrames > 1
          ? Math.min(pt.animFrames - 1, Math.floor((1 - lifeRatio) * pt.animFrames))
          : 0;
      const cell = pt.spriteIndex + frameOffset;
      const cellCol = cell & 3;
      const cellRow = cell >> 2;
      this.particleUvAttr.setXYZW(ptIdx, cellCol * 0.25, 1 - (cellRow + 1) * 0.25, 0.25, 0.25);

      const r = ((pt.color >> 16) & 255) / 255;
      const g = ((pt.color >> 8) & 255) / 255;
      const b = (pt.color & 255) / 255;
      const alpha =
        pt.animFrames && pt.animFrames > 1
          ? clamp(lifeRatio * 4.0, 0, 1)
          : clamp(lifeRatio * 1.15, 0, 1);
      this.particleColorAttr.setXYZW(ptIdx, r, g, b, alpha);
      ptIdx++;
    }
    this.particleInst.count = ptIdx;
    this.particleInst.visible = ptIdx > 0;
    if (ptIdx > 0) {
      this.particleInst.instanceMatrix.clearUpdateRanges();
      this.particleInst.instanceMatrix.addUpdateRange(0, ptIdx * 16);
      this.particleInst.instanceMatrix.needsUpdate = true;
      this.particleUvAttr.clearUpdateRanges();
      this.particleUvAttr.addUpdateRange(0, ptIdx * 4);
      this.particleUvAttr.needsUpdate = true;
      this.particleColorAttr.clearUpdateRanges();
      this.particleColorAttr.addUpdateRange(0, ptIdx * 4);
      this.particleColorAttr.needsUpdate = true;
    }

    // 6. Sync Projectiles
    let prIdx = 0;
    for (let i = 0; i < projectiles.length && prIdx < 128; i++) {
      const pr = projectiles[i];
      if (pr.x < pMinX || pr.x > pMaxX || pr.y < pMinZ || pr.y > pMaxZ) continue;
      _pos.set(pr.x, 12, pr.y);
      _euler.set(0, -pr.angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(pr.kind === 'rocket' ? 14 : 9, 1, pr.kind === 'rocket' ? 5 : 2.5);
      _mat4.compose(_pos, _quat, _scale);
      this.projectileInst.setMatrixAt(prIdx, _mat4);
      prIdx++;
    }
    this.projectileInst.count = prIdx;
    this.projectileInst.visible = prIdx > 0;
    if (prIdx > 0) {
      this.projectileInst.instanceMatrix.clearUpdateRanges();
      this.projectileInst.instanceMatrix.addUpdateRange(0, prIdx * 16);
      this.projectileInst.instanceMatrix.needsUpdate = true;
    }

    // 7. Animate Payphone Ringing Beacons + Active Mission Marker
    for (let i = 0; i < this.payphoneMeshes.length; i++) {
      const pm = this.payphoneMeshes[i];
      const phoneActive = cityMap.payphones[i].active && !mission;
      pm.ring.visible = phoneActive;
      if (phoneActive) {
        const pulse = 0.8 + ((elapsedSec * 2.2 + i * 0.3) % 1) * 1.25;
        pm.ring.scale.set(pulse, 1, pulse);
        (pm.ring.material as THREE.MeshBasicMaterial).opacity = 1.0 - (pulse - 0.8) / 1.25;
      }
    }

    if (mission) {
      this.objectiveRing.visible = true;
      this.objectiveRing.position.set(mission.targetX, 1.8, mission.targetY);
      const s = 1 + Math.sin(elapsedSec * 7) * 0.25;
      this.objectiveRing.scale.set(s, 1, s);
      const mat = this.objectiveRing.material as THREE.MeshBasicMaterial;
      mat.color.setHex(mission.phase === 'DROPOFF' ? 0x10b981 : 0xfacc15);
    } else {
      this.objectiveRing.visible = false;
    }

    // Draw GPU Scene!
    this.renderer.render(this.scene, this.camera);

    // Throttled Radar Minimap (10 Hz)
    const now = performance.now();
    if (radarCanvas && now - this.lastRadarDrawMs >= 100) {
      this.lastRadarDrawMs = now;
      this._renderRadar(radarCanvas, cityMap, player, vehicles, pedestrians, mission, elapsedSec);
    }
  }

  private _bakeRadarBase(cityMap: CityMap): HTMLCanvasElement {
    const rw = 256;
    const c = document.createElement('canvas');
    c.width = rw;
    c.height = rw;
    const ctx = c.getContext('2d')!;
    const s = rw / cityMap.cols;
    for (let r = 0; r < cityMap.rows; r++) {
      for (let col = 0; col < cityMap.cols; col++) {
        const t = cityMap.getTile(col, r);
        if (t === TileType.BUILDING) ctx.fillStyle = '#3c404a';
        else if (t === TileType.GRASS) ctx.fillStyle = '#26461b';
        else if (t === TileType.WATER) ctx.fillStyle = '#1b4764';
        else if (t === TileType.RAIL) ctx.fillStyle = '#3f3830';
        else if (cityMap.isWaterBridge(col, r)) ctx.fillStyle = '#8b90a8';
        else if (t >= TileType.ROAD_H && t <= TileType.ROAD_CURVE_SW) ctx.fillStyle = '#5a5978';
        else ctx.fillStyle = '#7c7e64';
        ctx.fillRect(col * s, r * s, s + 0.5, s + 0.5);
      }
    }

    // Bake Liberty City Legend icons onto radar map
    const rx = rw / cityMap.worldWidth;
    const ry = rw / cityMap.worldHeight;
    for (const h of cityMap.hospitals) {
      const hx = Math.round(h.x * rx);
      const hy = Math.round(h.y * ry);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx - 3, hy - 3, 6, 6);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(hx - 1, hy - 2.5, 2, 5);
      ctx.fillRect(hx - 2.5, hy - 1, 5, 2);
    }
    ctx.fillStyle = '#4ade80';
    for (const sp of cityMap.sprayShops) {
      ctx.fillRect(sp.x * rx - 2, sp.y * ry - 2, 4, 4);
    }
    ctx.fillStyle = '#f59e0b';
    for (const bs of cityMap.bombShops) {
      ctx.fillRect(bs.x * rx - 2, bs.y * ry - 2, 4, 4);
    }
    ctx.fillStyle = '#3b82f6';
    for (const ps of cityMap.policeStations) {
      ctx.fillRect(ps.x * rx - 2, ps.y * ry - 2, 4, 4);
    }
    ctx.fillStyle = '#22d3ee';
    for (const dk of cityMap.docks) {
      ctx.fillRect(dk.x * rx - 2, dk.y * ry - 2, 4, 4);
    }
    return c;
  }

  private _renderRadar(
    radarCanvas: HTMLCanvasElement,
    cityMap: CityMap,
    player: Player,
    vehicles: Vehicle[],
    pedestrians: Pedestrian[],
    mission: ActiveMission | null,
    elapsedSec: number
  ) {
    const ctx = radarCanvas.getContext('2d');
    if (!ctx) return;
    const rw = radarCanvas.width;
    const rh = radarCanvas.height;
    ctx.drawImage(this.radarBaseCanvas, 0, 0, rw, rh);

    const sx = rw / cityMap.worldWidth;
    const sy = rh / cityMap.worldHeight;

    if (!mission) {
      ctx.fillStyle = '#38bdf8';
      for (let i = 0; i < cityMap.payphones.length; i++) {
        const p = cityMap.payphones[i];
        if (!p.active) continue;
        ctx.beginPath();
        ctx.arc(p.x * sx, p.y * sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (mission) {
      const blink = Math.floor(elapsedSec * 5) % 2 === 0;
      ctx.fillStyle = mission.phase === 'DROPOFF' ? '#10b981' : blink ? '#facc15' : '#f97316';
      ctx.beginPath();
      ctx.arc(mission.targetX * sx, mission.targetY * sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const flash = Math.floor(elapsedSec * 8) % 2 === 0;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.wrecked) continue;
      if (v.isPoliceAI) {
        ctx.fillStyle = flash ? '#ef4444' : '#3b82f6';
        ctx.fillRect(v.x * sx - 2, v.y * sy - 2, 4, 4);
      } else {
        ctx.fillStyle = v.driver ? '#facc15' : 'rgba(229,231,235,0.45)';
        ctx.fillRect(v.x * sx - 1, v.y * sy - 1, 2.2, 2.2);
      }
    }

    ctx.fillStyle = '#60a5fa';
    for (let i = 0; i < pedestrians.length; i++) {
      const ped = pedestrians[i];
      if (ped.alive && ped.isCop) {
        ctx.fillRect(ped.x * sx - 1.5, ped.y * sy - 1.5, 3, 3);
      }
    }

    const px = player.activeX * sx;
    const py = player.activeY * sy;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(player.angle);
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-4, -3.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      }
    });
    this.textures.cityAtlas.dispose();
    this.textures.landmarkAtlas.dispose();
    this.textures.vehicleAtlas.dispose();
    this.textures.pedAtlas.dispose();
    this.textures.particleAtlas.dispose();
    this.textures.decalAtlas.dispose();
    this.textures.treeTexture.dispose();
    this.textures.treeShadowTexture.dispose();
    this.textures.sirenGlowTexture.dispose();
    this.textures.payphoneTexture.dispose();
    this.textures.doorTexture.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}

interface ParticleSystemLike {
  particles: Particle[];
}
