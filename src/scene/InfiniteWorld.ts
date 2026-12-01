import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { geometryLoader } from '../engine/loaders';
import { DeferredPromise, miscutils } from '../engine/misc';
import { InfiniteGroundHit, setInfiniteWorldPhysics } from '../engine/physics';
import { BaseScene } from '../engine/scene';
import { phongMaterial } from '../shaders/materials';

const CHUNK_SIZE = 64;
const CHUNK_SEGMENTS = 24;
const VIEW_CHUNKS = 5; // 11 x 11 chunks around player (~320m radius)
const MAX_CHUNKS_PER_FRAME = 3;
const SEA_LEVEL = -0.815;

// Core terrain.bin spatial grid for seamless boundary stitching
const GRID_RES = 160;
const GRID_MIN_X = -112;
const GRID_MAX_X = 112;
const GRID_MIN_Z = -124;
const GRID_MAX_Z = 124;
const GRID_SPAN_X = GRID_MAX_X - GRID_MIN_X;
const GRID_SPAN_Z = GRID_MAX_Z - GRID_MIN_Z;

const _tmpMatrix = new Matrix4();
const _tmpPos = new Vector3();
const _tmpQuat = new Quaternion();
const _tmpScale = new Vector3();
const _up = new Vector3(0, 1, 0);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2D(ix: number, iz: number, seed = 0): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function gradDot(ix: number, iz: number, dx: number, dz: number): number {
  const h = Math.floor(hash2D(ix, iz, 17) * 8);
  switch (h) {
    case 0:
      return dx + dz;
    case 1:
      return -dx + dz;
    case 2:
      return dx - dz;
    case 3:
      return -dx - dz;
    case 4:
      return dx;
    case 5:
      return -dx;
    case 6:
      return dz;
    default:
      return -dz;
  }
}

function valueNoise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const n00 = gradDot(ix, iz, fx, fz);
  const n10 = gradDot(ix + 1, iz, fx - 1, fz);
  const n01 = gradDot(ix, iz + 1, fx, fz - 1);
  const n11 = gradDot(ix + 1, iz + 1, fx - 1, fz - 1);

  return lerp(lerp(n00, n10, ux), lerp(n01, n11, ux), uz);
}

function fbm2(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * freq, z * freq);
    freq *= 2.07;
    amp *= 0.5;
    // Rotate domain per octave to eliminate axis-aligned tiling
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx + 13.7;
    z = nz - 9.3;
  }
  return sum;
}

export function getInfRoadCenterX(z: number): number {
  const az = Math.abs(z);
  const curveT = smoothstep(94.0, 210.0, az);
  return 14.0 + curveT * (Math.sin(z * 0.0041) * 22.0 + Math.sin(z * 0.00173 + 1.7) * 16.0);
}

export function getInfRoadSlope(z: number): number {
  const az = Math.abs(z);
  const curveT = smoothstep(94.0, 210.0, az);
  return (
    curveT *
    (0.0041 * 22.0 * Math.cos(z * 0.0041) + 0.00173 * 16.0 * Math.cos(z * 0.00173 + 1.7))
  );
}

export function getInfRoadY(z: number): number {
  const az = Math.abs(z);
  const baseY = z < 0 ? 2.15 : 1.25;
  const waveT = smoothstep(94.0, 185.0, az);
  return (
    baseY +
    waveT * (Math.sin(z * 0.0083 + 0.5) * 1.35 + Math.sin(z * 0.0037 - 1.1) * 1.75 + 0.65)
  );
}

export function getInfShoreX(z: number): number {
  const az = Math.abs(z);
  const roadCenter = getInfRoadCenterX(z);
  const curveT = smoothstep(94.0, 210.0, az);
  const baseShore = Math.max(58.0, roadCenter + 34.0);
  const meander =
    curveT * (Math.sin(z * 0.0067 + 0.9) * 11.0 + fbm2(z * 0.007, 4.3, 2) * 10.0);
  return Math.max(roadCenter + 26.0, baseShore + meander);
}

interface PropCollider {
  x: number;
  z: number;
  r: number;
}

interface TerrainChunk {
  key: string;
  cx: number;
  cz: number;
  mesh: Mesh;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  strictFlags: Uint8Array;
}

function createProceduralCactusGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];

  const trunk = new CylinderGeometry(0.19, 0.24, 2.7, 7, 1);
  trunk.translate(0, 1.35, 0);
  parts.push(trunk);

  const cap = new SphereGeometry(0.19, 7, 5);
  cap.translate(0, 2.7, 0);
  parts.push(cap);

  // Left arm
  const armLHoriz = new CylinderGeometry(0.13, 0.14, 0.62, 6, 1);
  armLHoriz.rotateZ(Math.PI * 0.5);
  armLHoriz.translate(-0.32, 1.35, 0);
  parts.push(armLHoriz);

  const armLVert = new CylinderGeometry(0.12, 0.13, 0.95, 6, 1);
  armLVert.translate(-0.6, 1.82, 0);
  parts.push(armLVert);

  const armLCap = new SphereGeometry(0.12, 6, 4);
  armLCap.translate(-0.6, 2.3, 0);
  parts.push(armLCap);

  // Right arm
  const armRHoriz = new CylinderGeometry(0.12, 0.13, 0.52, 6, 1);
  armRHoriz.rotateZ(Math.PI * 0.5);
  armRHoriz.translate(0.28, 1.72, 0.04);
  parts.push(armRHoriz);

  const armRVert = new CylinderGeometry(0.11, 0.12, 0.72, 6, 1);
  armRVert.translate(0.52, 2.08, 0.04);
  parts.push(armRVert);

  const armRCap = new SphereGeometry(0.11, 6, 4);
  armRCap.translate(0.52, 2.44, 0.04);
  parts.push(armRCap);

  const nonIndexedParts = parts.map((g) => g.toNonIndexed());
  parts.forEach((g) => g.dispose());
  const merged = mergeBufferGeometries(nonIndexedParts, false)!;
  nonIndexedParts.forEach((g) => g.dispose());

  const vertCount = merged.attributes.position.count;
  const colorInfo = new Float32Array(vertCount * 2);
  for (let i = 0; i < vertCount; i++) {
    colorInfo[i * 2] = 48; // deep cactus green ramp
    colorInfo[i * 2 + 1] = 0;
  }
  merged.setAttribute('colorInfo', new Float32BufferAttribute(colorInfo, 2));
  merged.computeVertexNormals();
  return merged;
}

export class InfiniteWorld {
  scene: BaseScene;
  ready: DeferredPromise<void>;

  // Rasterized core terrain field
  private hasCore = new Uint8Array(GRID_RES * GRID_RES);
  private coreY = new Float32Array(GRID_RES * GRID_RES);
  private distOut = new Float32Array(GRID_RES * GRID_RES);
  private edgeY = new Float32Array(GRID_RES * GRID_RES);
  private strictInterior = new Uint8Array(GRID_RES * GRID_RES);

  // Chunk management
  private chunkMaterial!: ReturnType<typeof phongMaterial>;
  private activeChunks = new Map<string, TerrainChunk>();
  private freeChunks: TerrainChunk[] = [];
  private pendingKeys: Array<{ key: string; cx: number; cz: number; distSq: number }> = [];
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;

  // Instanced procedural props
  private propPools: Array<{
    name: string;
    mesh: InstancedMesh;
    maxCount: number;
    yOffset: number;
    matrices: Matrix4[];
  }> = [];
  private lightpostGeo: BufferGeometry | null = null;
  private rock1Geo: BufferGeometry | null = null;
  private rock2Geo: BufferGeometry | null = null;
  private bushGeo: BufferGeometry | null = null;
  private palmGeo: BufferGeometry | null = null;
  private cactusGeo: BufferGeometry | null = null;

  private propColliderCells = new Map<string, PropCollider[]>();
  private lastPropCenterCx = Number.NaN;
  private lastPropCenterCz = Number.NaN;

  constructor(scene: BaseScene, terrainGeometry: BufferGeometry) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init(terrainGeometry);
  }

  private async init(terrainGeometry: BufferGeometry): Promise<void> {
    this.buildCoreBoundaryField(terrainGeometry);
    this.chunkMaterial = phongMaterial({ isInfTerrain: true });

    // Load prop geometries from cache (already loaded by props.ts)
    const [lightpostGeo, rock1Geo, rock2Geo, bushGeo, palmGeo] = await Promise.all([
      geometryLoader.load('lightpost.bin'),
      geometryLoader.load('rock1-lod2.bin'),
      geometryLoader.load('rock2-lod2.bin'),
      geometryLoader.load('bush-lod2.bin'),
      geometryLoader.load('palmtree-lod2.bin'),
    ]);

    this.lightpostGeo = lightpostGeo;
    this.rock1Geo = rock1Geo;
    this.rock2Geo = rock2Geo;
    this.bushGeo = bushGeo;
    this.palmGeo = palmGeo;
    this.cactusGeo = createProceduralCactusGeometry();

    [
      this.lightpostGeo,
      this.rock1Geo,
      this.rock2Geo,
      this.bushGeo,
      this.palmGeo,
      this.cactusGeo,
    ].forEach((g) => {
      if (!g.boundingBox) g.computeBoundingBox();
    });

    const getMinY = (g: BufferGeometry) => g.boundingBox?.min.y ?? 0;

    this.createPropPool('inf-lightposts', this.lightpostGeo, phongMaterial({ isLightPost: true }), 90, -getMinY(this.lightpostGeo) - 0.08);
    this.createPropPool('inf-rocks1', this.rock1Geo, phongMaterial({ isRock: true }), 260, -getMinY(this.rock1Geo) * 0.55 - 0.15);
    this.createPropPool('inf-rocks2', this.rock2Geo, phongMaterial({ isRock: true }), 220, -getMinY(this.rock2Geo) * 0.55 - 0.15);
    this.createPropPool('inf-bushes', this.bushGeo, phongMaterial({ isBush: true }), 280, -getMinY(this.bushGeo) - 0.08);
    this.createPropPool('inf-palms', this.palmGeo, phongMaterial({ isPalmTree: true }), 140, -getMinY(this.palmGeo) - 0.12);
    this.createPropPool('inf-cacti', this.cactusGeo, phongMaterial(), 240, -0.06);

    // Pre-allocate chunk pool
    const poolSize = (VIEW_CHUNKS * 2 + 1) * (VIEW_CHUNKS * 2 + 1);
    for (let i = 0; i < poolSize; i++) {
      this.freeChunks.push(this.allocateChunk());
    }

    // Build initial chunks & props synchronously around spawn (12, -58)
    this.updateAround(12, -58, true);
    this.rebuildPropsAround(12, -58);

    // Hook into physics engine
    setInfiniteWorldPhysics(
      (x, z, outNormal) => this.getGroundHit(x, z, outNormal),
      (pos, radius) => this.pushFromProps(pos, radius)
    );

    // Stream chunks & props seamlessly every frame
    this.scene.beforeRenderCbs.push(() => {
      const target = this.scene.camera.position;
      // Use player position if available (via camera target, which tracks player closely)
      const camTarget = (this.scene.camera as unknown as { _panTarget?: Vector3 })._panTarget;
      const px = camTarget ? camTarget.x : target.x;
      const pz = camTarget ? camTarget.z : target.z;
      this.updateAround(px, pz, false);
      this.updatePropsIfMoved(px, pz);
    });

    this.ready.resolve();
  }

  private createPropPool(
    name: string,
    geo: BufferGeometry,
    mat: ReturnType<typeof phongMaterial>,
    maxCount: number,
    yOffset = 0
  ): void {
    const mesh = new InstancedMesh(geo, mat, maxCount) as InstancedMesh & { ignore?: boolean };
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.ignore = true;
    this.scene.add(mesh);
    this.propPools.push({ name, mesh, maxCount, yOffset, matrices: [] });
  }

  private buildCoreBoundaryField(terrainGeometry: BufferGeometry): void {
    const pos = terrainGeometry.attributes.position;
    const index = terrainGeometry.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    const cellW = GRID_SPAN_X / (GRID_RES - 1);
    const cellH = GRID_SPAN_Z / (GRID_RES - 1);

    this.hasCore.fill(0);
    this.coreY.fill(0);

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
      const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
      const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

      const minX = Math.min(x0, x1, x2);
      const maxX = Math.max(x0, x1, x2);
      const minZ = Math.min(z0, z1, z2);
      const maxZ = Math.max(z0, z1, z2);

      const ix0 = Math.max(0, Math.floor((minX - GRID_MIN_X) / cellW));
      const ix1 = Math.min(GRID_RES - 1, Math.ceil((maxX - GRID_MIN_X) / cellW));
      const iz0 = Math.max(0, Math.floor((minZ - GRID_MIN_Z) / cellH));
      const iz1 = Math.min(GRID_RES - 1, Math.ceil((maxZ - GRID_MIN_Z) / cellH));

      const denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      if (Math.abs(denom) < 1e-6) continue;

      for (let iz = iz0; iz <= iz1; iz++) {
        const gz = GRID_MIN_Z + iz * cellH;
        for (let ix = ix0; ix <= ix1; ix++) {
          const gx = GRID_MIN_X + ix * cellW;
          const w0 = ((z1 - z2) * (gx - x2) + (x2 - x1) * (gz - z2)) / denom;
          const w1 = ((z2 - z0) * (gx - x2) + (x0 - x2) * (gz - z2)) / denom;
          const w2 = 1 - w0 - w1;
          if (w0 >= -0.08 && w1 >= -0.08 && w2 >= -0.08) {
            const idx = iz * GRID_RES + ix;
            const h = w0 * y0 + w1 * y1 + w2 * y2;
            if (this.hasCore[idx] === 0 || h > this.coreY[idx]) {
              this.hasCore[idx] = 1;
              this.coreY[idx] = h;
            }
          }
        }
      }
    }

    // Mark strictly interior cells (>= 2 cells away from any non-core cell)
    this.strictInterior.fill(0);
    for (let iz = 2; iz < GRID_RES - 2; iz++) {
      for (let ix = 2; ix < GRID_RES - 2; ix++) {
        const idx = iz * GRID_RES + ix;
        if (this.hasCore[idx] === 0) continue;
        let allCore = true;
        for (let dz = -2; dz <= 2 && allCore; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (this.hasCore[(iz + dz) * GRID_RES + (ix + dx)] === 0) {
              allCore = false;
              break;
            }
          }
        }
        if (allCore) {
          this.strictInterior[idx] = 1;
        }
      }
    }

    // Multi-source BFS / Chamfer propagation from boundary cells outward
    const INF = 1e6;
    const nearestSrcX = new Int16Array(GRID_RES * GRID_RES);
    const nearestSrcZ = new Int16Array(GRID_RES * GRID_RES);

    for (let iz = 0; iz < GRID_RES; iz++) {
      for (let ix = 0; ix < GRID_RES; ix++) {
        const idx = iz * GRID_RES + ix;
        if (this.hasCore[idx] === 1) {
          this.distOut[idx] = 0;
          this.edgeY[idx] = this.coreY[idx];
          nearestSrcX[idx] = ix;
          nearestSrcZ[idx] = iz;
        } else {
          this.distOut[idx] = INF;
          nearestSrcX[idx] = -1;
          nearestSrcZ[idx] = -1;
        }
      }
    }

    const relax = (ix: number, iz: number, nx: number, nz: number) => {
      if (nx < 0 || nx >= GRID_RES || nz < 0 || nz >= GRID_RES) return;
      const nIdx = nz * GRID_RES + nx;
      const sx = nearestSrcX[nIdx];
      const sz = nearestSrcZ[nIdx];
      if (sx < 0) return;
      const d = Math.hypot((ix - sx) * cellW, (iz - sz) * cellH);
      const idx = iz * GRID_RES + ix;
      if (d < this.distOut[idx]) {
        this.distOut[idx] = d;
        nearestSrcX[idx] = sx;
        nearestSrcZ[idx] = sz;
        this.edgeY[idx] = this.coreY[sz * GRID_RES + sx];
      }
    };

    // Forward & backward passes give accurate Euclidean distance & nearest boundary height
    for (let pass = 0; pass < 3; pass++) {
      for (let iz = 0; iz < GRID_RES; iz++) {
        for (let ix = 0; ix < GRID_RES; ix++) {
          if (this.hasCore[iz * GRID_RES + ix] === 1) continue;
          relax(ix, iz, ix - 1, iz);
          relax(ix, iz, ix, iz - 1);
          relax(ix, iz, ix - 1, iz - 1);
          relax(ix, iz, ix + 1, iz - 1);
        }
      }
      for (let iz = GRID_RES - 1; iz >= 0; iz--) {
        for (let ix = GRID_RES - 1; ix >= 0; ix--) {
          if (this.hasCore[iz * GRID_RES + ix] === 1) continue;
          relax(ix, iz, ix + 1, iz);
          relax(ix, iz, ix, iz + 1);
          relax(ix, iz, ix + 1, iz + 1);
          relax(ix, iz, ix - 1, iz + 1);
        }
      }
    }
  }

  private sampleCoreGrid(x: number, z: number): {
    inBounds: boolean;
    strictInside: boolean;
    hasCore: boolean;
    distOut: number;
    edgeY: number;
    coreY: number;
  } {
    const fx = ((x - GRID_MIN_X) / GRID_SPAN_X) * (GRID_RES - 1);
    const fz = ((z - GRID_MIN_Z) / GRID_SPAN_Z) * (GRID_RES - 1);

    if (fx < 0 || fx >= GRID_RES - 1 || fz < 0 || fz >= GRID_RES - 1) {
      return {
        inBounds: false,
        strictInside: false,
        hasCore: false,
        distOut: 999,
        edgeY: 0,
        coreY: 0,
      };
    }

    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;

    const i00 = iz * GRID_RES + ix;
    const i10 = i00 + 1;
    const i01 = i00 + GRID_RES;
    const i11 = i01 + 1;

    const dOut = lerp(
      lerp(this.distOut[i00], this.distOut[i10], tx),
      lerp(this.distOut[i01], this.distOut[i11], tx),
      tz
    );
    const eY = lerp(
      lerp(this.edgeY[i00], this.edgeY[i10], tx),
      lerp(this.edgeY[i01], this.edgeY[i11], tx),
      tz
    );
    const cY = lerp(
      lerp(this.coreY[i00], this.coreY[i10], tx),
      lerp(this.coreY[i01], this.coreY[i11], tx),
      tz
    );

    const anyCore =
      this.hasCore[i00] + this.hasCore[i10] + this.hasCore[i01] + this.hasCore[i11] > 0;
    const allStrict =
      this.strictInterior[i00] +
        this.strictInterior[i10] +
        this.strictInterior[i01] +
        this.strictInterior[i11] ===
      4;

    return {
      inBounds: true,
      strictInside: allStrict,
      hasCore: anyCore && dOut < 0.35,
      distOut: dOut,
      edgeY: eY,
      coreY: cY,
    };
  }

  sampleProceduralHeight(x: number, z: number): number {
    const roadCenter = getInfRoadCenterX(z);
    const roadSlope = getInfRoadSlope(z);
    const roadY = getInfRoadY(z);
    const shoreX = getInfShoreX(z);

    const signedDx = (x - roadCenter) / Math.sqrt(1 + roadSlope * roadSlope);
    const absDx = Math.abs(signedDx);

    let surroundY: number;

    if (signedDx >= 0) {
      // East side: coastal dunes sloping smoothly into beach & ocean seabed
      const beachDist = Math.max(0, x - (roadCenter + 6.0));
      const beachSpan = Math.max(18.0, shoreX - (roadCenter + 6.0));
      const tShore = beachDist / beachSpan;

      const gentleSand =
        fbm2(x * 0.018 + 3.1, z * 0.018 - 5.4, 3) * 1.15 +
        fbm2(x * 0.006 - 2.3, z * 0.006 + 7.2, 2) * 0.85;

      if (tShore <= 1.0) {
        const berm = Math.sin(tShore * Math.PI) * 0.9;
        const slopeToSea = lerp(roadY - 0.1, SEA_LEVEL, smoothstep(0.05, 1.0, tShore));
        surroundY = slopeToSea + (berm + gentleSand * 0.6) * (1 - smoothstep(0.65, 1.0, tShore));
      } else {
        const off = smoothstep(1.0, 1.45, tShore);
        surroundY = lerp(SEA_LEVEL, -3.1, off);
      }
    } else {
      // West side: vast domain-warped endless desert & rolling sand dunes
      const warpX = x * 0.009 + fbm2(x * 0.0045, z * 0.0045, 2) * 1.8;
      const warpZ = z * 0.009 + fbm2(x * 0.0045 + 19.3, z * 0.0045 - 7.1, 2) * 1.8;
      const duneRidge = (1.0 - Math.abs(valueNoise2(warpX * 1.45, warpZ * 0.9))) * 4.4;
      const rolling = fbm2(x * 0.006 - 4.2, z * 0.006 + 8.7, 3) * 8.0;
      const broad = fbm2(x * 0.0018 + 11.4, z * 0.0018 - 3.6, 2) * 10.5;
      const az = Math.abs(z);
      const desertRamp = smoothstep(82.0, 175.0, Math.max(az, -signedDx + 18.0));
      const baseH = z < 0 ? 2.6 : 1.7;
      surroundY = baseH + desertRamp * (duneRidge * 0.72 + rolling * 0.7 + broad * 0.55 + 0.8);
    }

    // Smooth highway shoulder transition
    const shoulderT = smoothstep(5.6, 17.5, absDx);
    return lerp(roadY, surroundY, shoulderT);
  }

  sampleWorldHeight(x: number, z: number, forPhysics = false): { height: number; strictInside: boolean } {
    const core = this.sampleCoreGrid(x, z);
    const procY = this.sampleProceduralHeight(x, z);
    const tuck = forPhysics ? 0 : 0.04;

    if (core.strictInside) {
      // Slightly tucked under terrain.bin so boundary quads never z-fight and never form a cliff
      return { height: core.coreY - tuck, strictInside: true };
    }

    if (core.inBounds && core.distOut < 34.0) {
      const rimY = core.edgeY - tuck;
      if (core.hasCore) {
        return { height: rimY, strictInside: false };
      }
      const blendT = smoothstep(0.0, 34.0, core.distOut);
      return { height: lerp(rimY, procY, blendT), strictInside: false };
    }

    return { height: procY, strictInside: false };
  }

  getGroundHit(x: number, z: number, outNormal?: Vector3): InfiniteGroundHit | null {
    const core = this.sampleCoreGrid(x, z);
    // Deep inside village core, collider.bin BVH handles ground & buildings
    if (core.strictInside) {
      return null;
    }

    const h = this.sampleWorldHeight(x, z, true).height;

    if (outNormal) {
      const eps = 0.35;
      const hL = this.sampleWorldHeight(x - eps, z, true).height;
      const hR = this.sampleWorldHeight(x + eps, z, true).height;
      const hD = this.sampleWorldHeight(x, z - eps, true).height;
      const hU = this.sampleWorldHeight(x, z + eps, true).height;
      outNormal.set(hL - hR, 2 * eps, hD - hU).normalize();
    }

    return { height: h, active: true };
  }

  private allocateChunk(): TerrainChunk {
    const vertsPerSide = CHUNK_SEGMENTS + 1;
    const vertCount = vertsPerSide * vertsPerSide;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colorInfo = new Float32Array(vertCount * 2);
    const indices = new Uint16Array(CHUNK_SEGMENTS * CHUNK_SEGMENTS * 6);
    const strictFlags = new Uint8Array(vertCount);

    for (let iz = 0; iz < vertsPerSide; iz++) {
      for (let ix = 0; ix < vertsPerSide; ix++) {
        const idx = iz * vertsPerSide + ix;
        uvs[idx * 2] = ix / CHUNK_SEGMENTS;
        uvs[idx * 2 + 1] = iz / CHUNK_SEGMENTS;
        colorInfo[idx * 2] = 56;
        colorInfo[idx * 2 + 1] = 0;
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('normal', new BufferAttribute(normals, 3));
    geo.setAttribute('uv', new BufferAttribute(uvs, 2));
    geo.setAttribute('colorInfo', new BufferAttribute(colorInfo, 2));
    geo.setIndex(new BufferAttribute(indices, 1));

    const mesh = new Mesh(geo, this.chunkMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    return { key: '', cx: 0, cz: 0, mesh, positions, normals, indices, strictFlags };
  }

  private isChunkFullyInsideHero(cx: number, cz: number): boolean {
    const minX = cx * CHUNK_SIZE;
    const maxX = minX + CHUNK_SIZE;
    const minZ = cz * CHUNK_SIZE;
    const maxZ = minZ + CHUNK_SIZE;
    return minX > -82 && maxX < 62 && minZ > -84 && maxZ < 84;
  }

  private buildChunkGeometry(chunk: TerrainChunk, cx: number, cz: number): void {
    chunk.cx = cx;
    chunk.cz = cz;
    chunk.key = `${cx},${cz}`;

    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    const step = CHUNK_SIZE / CHUNK_SEGMENTS;
    const vertsPerSide = CHUNK_SEGMENTS + 1;
    const eps = 0.6;

    const pos = chunk.positions;
    const nrm = chunk.normals;
    const strict = chunk.strictFlags;

    for (let iz = 0; iz < vertsPerSide; iz++) {
      const wz = startZ + iz * step;
      for (let ix = 0; ix < vertsPerSide; ix++) {
        const wx = startX + ix * step;
        const vIdx = iz * vertsPerSide + ix;
        const idx3 = vIdx * 3;
        const { height, strictInside } = this.sampleWorldHeight(wx, wz);

        strict[vIdx] = strictInside ? 1 : 0;
        pos[idx3] = wx;
        pos[idx3 + 1] = height;
        pos[idx3 + 2] = wz;

        const hL = this.sampleWorldHeight(wx - eps, wz).height;
        const hR = this.sampleWorldHeight(wx + eps, wz).height;
        const hD = this.sampleWorldHeight(wx, wz - eps).height;
        const hU = this.sampleWorldHeight(wx, wz + eps).height;

        const nx = hL - hR;
        const ny = 2 * eps;
        const nz = hD - hU;
        const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);
        nrm[idx3] = nx * invLen;
        nrm[idx3 + 1] = ny * invLen;
        nrm[idx3 + 2] = nz * invLen;
      }
    }

    // Build index buffer skipping quads completely inside hero terrain.bin
    const indices = chunk.indices;
    let writeIdx = 0;
    for (let iz = 0; iz < CHUNK_SEGMENTS; iz++) {
      for (let ix = 0; ix < CHUNK_SEGMENTS; ix++) {
        const a = iz * vertsPerSide + ix;
        const b = a + 1;
        const c = a + vertsPerSide;
        const d = c + 1;
        if (strict[a] && strict[b] && strict[c] && strict[d]) {
          continue;
        }
        indices[writeIdx++] = a;
        indices[writeIdx++] = c;
        indices[writeIdx++] = b;
        indices[writeIdx++] = b;
        indices[writeIdx++] = c;
        indices[writeIdx++] = d;
      }
    }

    const geo = chunk.mesh.geometry;
    (geo.attributes.position as BufferAttribute).needsUpdate = true;
    (geo.attributes.normal as BufferAttribute).needsUpdate = true;
    if (geo.index) {
      geo.index.needsUpdate = true;
    }
    geo.setDrawRange(0, writeIdx);
    geo.boundingBox = new Box3(
      new Vector3(startX, -8, startZ),
      new Vector3(startX + CHUNK_SIZE, 36, startZ + CHUNK_SIZE)
    );
    chunk.mesh.updateMatrixWorld(true);
    chunk.mesh.visible = writeIdx > 0;
  }

  private updateAround(px: number, pz: number, synchronous: boolean): void {
    const centerCx = Math.floor(px / CHUNK_SIZE);
    const centerCz = Math.floor(pz / CHUNK_SIZE);

    if (centerCx !== this.lastCenterCx || centerCz !== this.lastCenterCz) {
      this.lastCenterCx = centerCx;
      this.lastCenterCz = centerCz;

      const wantedKeys = new Set<string>();
      const needed: Array<{ key: string; cx: number; cz: number; distSq: number }> = [];

      for (let dz = -VIEW_CHUNKS; dz <= VIEW_CHUNKS; dz++) {
        for (let dx = -VIEW_CHUNKS; dx <= VIEW_CHUNKS; dx++) {
          const cx = centerCx + dx;
          const cz = centerCz + dz;
          if (this.isChunkFullyInsideHero(cx, cz)) continue;
          const key = `${cx},${cz}`;
          wantedKeys.add(key);
          if (!this.activeChunks.has(key)) {
            needed.push({ key, cx, cz, distSq: dx * dx + dz * dz });
          }
        }
      }

      // Recycle chunks outside view window
      for (const [key, chunk] of this.activeChunks.entries()) {
        if (!wantedKeys.has(key)) {
          chunk.mesh.visible = false;
          this.activeChunks.delete(key);
          this.freeChunks.push(chunk);
        }
      }

      needed.sort((a, b) => a.distSq - b.distSq);
      this.pendingKeys = needed;
    }

    if (this.pendingKeys.length === 0) return;

    const budget = synchronous ? this.pendingKeys.length : MAX_CHUNKS_PER_FRAME;
    let built = 0;
    while (this.pendingKeys.length > 0 && built < budget) {
      const next = this.pendingKeys.shift()!;
      if (this.activeChunks.has(next.key)) continue;
      const chunk = this.freeChunks.pop() || this.allocateChunk();
      this.buildChunkGeometry(chunk, next.cx, next.cz);
      this.activeChunks.set(next.key, chunk);
      built++;
    }
  }

  private updatePropsIfMoved(px: number, pz: number): void {
    const cx = Math.floor(px / CHUNK_SIZE);
    const cz = Math.floor(pz / CHUNK_SIZE);
    if (cx === this.lastPropCenterCx && cz === this.lastPropCenterCz) return;
    this.rebuildPropsAround(px, pz);
  }

  private addPropInstance(
    poolIdx: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    scale: number,
    colliderRadius = 0
  ): void {
    const pool = this.propPools[poolIdx];
    if (!pool) return;
    const count = pool.matrices.length;
    if (count >= pool.maxCount) return;

    _tmpPos.set(x, y + pool.yOffset * scale, z);
    _tmpQuat.setFromAxisAngle(_up, rotY);
    _tmpScale.setScalar(scale);
    _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
    pool.matrices.push(_tmpMatrix.clone());

    if (colliderRadius > 0) {
      const cellKey = `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
      let list = this.propColliderCells.get(cellKey);
      if (!list) {
        list = [];
        this.propColliderCells.set(cellKey, list);
      }
      list.push({ x, z, r: colliderRadius });
    }
  }

  private rebuildPropsAround(px: number, pz: number): void {
    const centerCx = Math.floor(px / CHUNK_SIZE);
    const centerCz = Math.floor(pz / CHUNK_SIZE);
    this.lastPropCenterCx = centerCx;
    this.lastPropCenterCz = centerCz;

    for (const pool of this.propPools) {
      pool.matrices.length = 0;
    }
    this.propColliderCells.clear();

    const PROP_RANGE = 3; // +-192m around player

    // 1. Highway roadside lightposts (pool 0)
    const minSegZ = (centerCz - PROP_RANGE) * CHUNK_SIZE;
    const maxSegZ = (centerCz + PROP_RANGE + 1) * CHUNK_SIZE;
    const stepZ = 38;
    const firstIdx = Math.floor(minSegZ / stepZ);
    const lastIdx = Math.ceil(maxSegZ / stepZ);

    for (let i = firstIdx; i <= lastIdx; i++) {
      const lz = i * stepZ;
      if (Math.abs(lz) < 98) continue;
      const roadX = getInfRoadCenterX(lz);
      const slope = getInfRoadSlope(lz);
      const side = i % 2 === 0 ? 1 : -1;
      const lx = roadX + side * 6.9;
      const ly = this.sampleWorldHeight(lx, lz).height - 0.1;
      const yaw = Math.atan(-slope) + (side > 0 ? Math.PI : 0);
      this.addPropInstance(0, lx, ly, lz, yaw, 1.0, 0.35);
    }

    // 2. Non-repeating chunk-seeded desert, rock, bush & coastal palm scatter
    for (let dz = -PROP_RANGE; dz <= PROP_RANGE; dz++) {
      for (let dx = -PROP_RANGE; dx <= PROP_RANGE; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;

        const baseX = cx * CHUNK_SIZE;
        const baseZ = cz * CHUNK_SIZE;

        // Up to 7 candidate prop anchors per 64x64 chunk
        for (let k = 0; k < 7; k++) {
          const rx = hash2D(cx, cz, 101 + k * 13);
          const rz = hash2D(cx, cz, 211 + k * 17);
          const rType = hash2D(cx, cz, 307 + k * 23);
          const rRot = hash2D(cx, cz, 409 + k * 29);
          const rScale = hash2D(cx, cz, 503 + k * 31);

          const wx = baseX + rx * CHUNK_SIZE;
          const wz = baseZ + rz * CHUNK_SIZE;

          // Keep strictly outside hero village core & off the highway corridor
          const core = this.sampleCoreGrid(wx, wz);
          if (core.inBounds && core.distOut < 8.0) continue;

          const roadX = getInfRoadCenterX(wz);
          const slope = getInfRoadSlope(wz);
          const perpDist = Math.abs(wx - roadX) / Math.sqrt(1 + slope * slope);
          if (perpDist < 8.2) continue;

          const h = this.sampleWorldHeight(wx, wz).height;
          if (h < SEA_LEVEL + 0.15) continue; // Don't place desert props underwater

          const shoreX = getInfShoreX(wz);
          const nearCoast = wx > roadX + 10.0 && wx < shoreX - 2.0;

          if (nearCoast) {
            // Coastal palms & beach rocks
            if (rType < 0.36 && h > SEA_LEVEL + 0.45) {
              this.addPropInstance(4, wx, h - 0.12, wz, rRot * Math.PI * 2, 0.85 + rScale * 0.4, 0.45);
            } else if (rType < 0.56) {
              this.addPropInstance(1, wx, h - 0.15, wz, rRot * Math.PI * 2, 0.55 + rScale * 0.55, 0.8);
            }
          } else if (wx < roadX - 8.0) {
            // Endless desert: cacti, desert boulders, scrub bushes
            if (rType < 0.28) {
              this.addPropInstance(5, wx, h - 0.08, wz, rRot * Math.PI * 2, 0.85 + rScale * 0.55, 0.38);
            } else if (rType < 0.50) {
              this.addPropInstance(1, wx, h - 0.2, wz, rRot * Math.PI * 2, 0.75 + rScale * 1.15, 1.1);
            } else if (rType < 0.68) {
              this.addPropInstance(2, wx, h - 0.2, wz, rRot * Math.PI * 2, 0.75 + rScale * 1.1, 1.0);
            } else if (rType < 0.90) {
              this.addPropInstance(3, wx, h - 0.1, wz, rRot * Math.PI * 2, 0.75 + rScale * 0.55, 0);
            }
          }
        }
      }
    }

    for (const pool of this.propPools) {
      const count = pool.matrices.length;
      pool.mesh.count = count;
      for (let i = 0; i < count; i++) {
        pool.mesh.setMatrixAt(i, pool.matrices[i]);
      }
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private pushFromProps(position: Vector3, charRadius: number): void {
    const cx = Math.floor(position.x / 16);
    const cz = Math.floor(position.z / 16);

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.propColliderCells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const rx = position.x - item.x;
          const rz = position.z - item.z;
          const minDist = item.r + charRadius;
          const distSq = rx * rx + rz * rz;
          if (distSq > 1e-6 && distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const push = (minDist - dist) / dist;
            position.x += rx * push;
            position.z += rz * push;
          }
        }
      }
    }
  }

  dispose(): void {
    setInfiniteWorldPhysics(null, null);
    this.activeChunks.forEach((c) => {
      c.mesh.geometry.dispose();
      this.scene.remove(c.mesh);
    });
    this.freeChunks.forEach((c) => {
      c.mesh.geometry.dispose();
      this.scene.remove(c.mesh);
    });
    this.propPools.forEach((p) => {
      this.scene.remove(p.mesh);
    });
    this.cactusGeo?.dispose();
  }
}

// Keep Object3D import lint-clean if needed
export type _UnusedObjRef = Object3D;
