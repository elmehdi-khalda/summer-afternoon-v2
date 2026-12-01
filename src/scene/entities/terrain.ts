import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three';
import { geometryLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { phongMaterial } from '../../shaders/materials';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function flattenRoadExitY(x: number, y: number, z: number): number {
  // Smoothly level the road corridor & immediate shoulders at the north & south exits
  // so there are no dips, banked curves, or V-shaped craters where InfiniteWorld attaches
  const roadCorridor = smoothstep(2.0, 7.5, x) * (1 - smoothstep(20.5, 26.0, x));
  if (roadCorridor <= 0) return y;

  if (z < -68.0) {
    const tZ = smoothstep(-68.0, -78.0, z);
    return y + (2.15 - y) * tZ * roadCorridor;
  }
  if (z > 68.0) {
    const tZ = smoothstep(68.0, 78.0, z);
    return y + (1.25 - y) * tZ * roadCorridor;
  }
  return y;
}

export class Terrain {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  mesh!: Mesh;

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const rawGeo = await geometryLoader.load('terrain.bin');

    // Filter out legacy road blocker meshes, perimeter walls, and mounds
    const posAttr = rawGeo.attributes.position;
    const normAttr = rawGeo.attributes.normal;
    const uvAttr = rawGeo.attributes.uv;
    const indexAttr = rawGeo.index;
    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

    const keptPos: number[] = [];
    const keptNorm: number[] = [];
    const keptUv: number[] = [];

    const pushVert = (idx: number) => {
      const x = posAttr.getX(idx);
      const z = posAttr.getZ(idx);
      const y = flattenRoadExitY(x, posAttr.getY(idx), z);
      keptPos.push(x, y, z);
      if (normAttr) {
        keptNorm.push(normAttr.getX(idx), normAttr.getY(idx), normAttr.getZ(idx));
      }
      if (uvAttr) {
        keptUv.push(uvAttr.getX(idx), uvAttr.getY(idx));
      }
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
      const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
      const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);

      const minY = Math.min(y0, y1, y2);
      const maxY = Math.max(y0, y1, y2);
      const dy = maxY - minY;

      // Strip invisible perimeter sky/fence boundary walls
      if (maxY > 10.58 || dy > 6.2) continue;

      const cx = (x0 + x1 + x2) / 3;
      const cz = (z0 + z1 + z2) / 3;

      // Compute face normal Y
      const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
      const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const absNy = Math.abs(ny / nLen);

      // Strip north & south highway blocker boxes (the black trapezoids on the horizon)
      // Preserve all road deck & road side triangles; only strip elevated blocker geometry
      const inNorthBlockerZone = cx > 4.0 && cx < 22.0 && cz > -92.0 && cz < -76.0;
      const inSouthBlockerZone = cx > 4.0 && cx < 22.0 && cz > 76.0 && cz < 92.0;
      if (inNorthBlockerZone && maxY > 2.85) continue;
      if (inSouthBlockerZone && maxY > 1.85) continue;

      // Strip vertical perimeter skirt walls and west horizon mound
      if ((Math.abs(cz) > 91.5 || cx < -93.0) && absNy < 0.45) continue;
      if (cx < -94.0 && maxY > 3.8) continue;

      pushVert(i0);
      pushVert(i1);
      pushVert(i2);
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(keptPos, 3));
    if (keptNorm.length > 0) {
      geo.setAttribute('normal', new Float32BufferAttribute(keptNorm, 3));
    }
    if (keptUv.length > 0) {
      geo.setAttribute('uv', new Float32BufferAttribute(keptUv, 2));
    }
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mat = phongMaterial({ isTerrain: true });
    this.mesh = new Mesh(geo, mat);
    this.mesh.name = 'terrain';
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);
    this.ready.resolve();
  }
}
