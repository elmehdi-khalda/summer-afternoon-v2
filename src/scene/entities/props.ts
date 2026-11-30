import { InstancedMesh, Mesh, Vector3 } from 'three';
import { geometryLoader, InstancedPatchGeometry } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { LODExtended, threeutils } from '../../engine/threeUtils';
import { phongMaterial } from '../../shaders/materials';
import { Characters } from './characters';

type TaggedInstancedMesh = InstancedMesh & { ignore?: boolean };

function createLODInstancedGroup(
  scene: BaseScene,
  lods: Array<{ mesh: string; distance: number; hysteresis: number }>,
  patches: InstancedPatchGeometry[][],
  name: string,
  materialFactory: () => ReturnType<typeof phongMaterial>,
  options: { hideDistance?: number; castShadow?: boolean } = {}
): LODExtended[] {
  const meshes: LODExtended[] = [];
  const patchCount = patches[0].length;

  for (let p = 0; p < patchCount; p++) {
    const lod = new LODExtended(
      options.hideDistance !== undefined ? { hideDistance: options.hideDistance } : {}
    );
    meshes.push(lod);
    scene.add(lod);

    for (let l = 0; l < lods.length; l++) {
      const geo = patches[l][p];
      const mesh = new InstancedMesh(
        geo,
        materialFactory(),
        (geo as unknown as { instanceCount: number }).instanceCount
      ) as TaggedInstancedMesh;
      mesh.instanceMatrix.array = geo._matrixArray;
      if (geo._colors) {
        mesh.instanceColor = geo._colors;
      }
      threeutils.frustumcullInstanced(mesh);
      mesh.name = name;
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = options.castShadow !== false;
      mesh.ignore = p !== 0 || l !== 0;
      lod.addLevel(mesh, lods[l].distance, lods[l].hysteresis);
    }
    lod.updateMatrixWorld(true);
  }

  return meshes;
}

export class Trees {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [
      { mesh: 'tree.bin', distance: 0, hysteresis: 0 },
      { mesh: 'tree-lod2.bin', distance: 30, hysteresis: 0 },
      { mesh: 'tree-lod3.bin', distance: 50, hysteresis: 0 },
    ];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'tree-instances.bin', {
          maxPerPatch: 30,
          maxDistance: 30,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'trees',
      () => phongMaterial({ isTree: true })
    );
    this.ready.resolve();
  }
}

export class Bushes {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [
      { mesh: 'bush.bin', distance: 0, hysteresis: 0 },
      { mesh: 'bush-lod2.bin', distance: 30, hysteresis: 0 },
      { mesh: 'bush-lod3.bin', distance: 50, hysteresis: 0 },
    ];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'bush-instances.bin', {
          maxPerPatch: 25,
          maxDistance: 30,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'bushes',
      () => phongMaterial({ isBush: true })
    );
    this.ready.resolve();
  }
}

export class Lightposts {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: TaggedInstancedMesh[] = [];
  meshWire!: Mesh;

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const patches = await geometryLoader.instancedPatches(
      'lightpost.bin',
      'lightposts-instances.bin',
      { maxPerPatch: 5, maxDistance: 30 }
    );
    const mat = phongMaterial({ isLightPost: true });
    this.meshes = patches.map((geo, idx) => {
      const mesh = new InstancedMesh(
        geo,
        mat,
        (geo as unknown as { instanceCount: number }).instanceCount
      ) as TaggedInstancedMesh;
      mesh.instanceMatrix.array = geo._matrixArray;
      if (geo._colors) {
        mesh.instanceColor = geo._colors;
      }
      threeutils.frustumcullInstanced(mesh);
      mesh.name = 'lightposts';
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.ignore = idx !== 0;
      this.scene.add(mesh);
      return mesh;
    });

    const wireGeo = await geometryLoader.load('lightposts-wires.bin');
    const wireMat = phongMaterial({ isWires: true });
    this.meshWire = new Mesh(wireGeo, wireMat);
    this.meshWire.name = 'lightposts wires';
    this.meshWire.updateMatrixWorld(true);
    this.meshWire.matrixWorldAutoUpdate = false;
    this.meshWire.receiveShadow = true;
    this.meshWire.castShadow = true;
    this.scene.add(this.meshWire);
    this.ready.resolve();
  }
}

export class Palmtrees {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [
      { mesh: 'palmtree.bin', distance: 0, hysteresis: 0 },
      { mesh: 'palmtree-lod2.bin', distance: 60, hysteresis: 0 },
    ];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'palmtree-instances.bin', {
          maxPerPatch: 30,
          maxDistance: 40,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'palmtrees',
      () => phongMaterial({ isPalmTree: true })
    );
    this.ready.resolve();
  }
}

export class Houses {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: Mesh[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geos = await Promise.all([
      geometryLoader.load('house1.bin'),
      geometryLoader.load('house2.bin'),
      geometryLoader.load('house3.bin'),
    ]);
    this.meshes = geos.map((geo, idx) => {
      const mat = phongMaterial(idx === 0 ? { isHouse: true } : { isHouse2: true });
      const mesh = new Mesh(geo, mat);
      mesh.name = `house${idx}`;
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    this.ready.resolve();
  }
}

export class Warehouses {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: Mesh[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geos = await Promise.all([
      geometryLoader.load('warehouse1.bin'),
      geometryLoader.load('warehouse2.bin'),
      geometryLoader.load('warehouse3.bin'),
    ]);
    this.meshes = geos.map((geo, idx) => {
      const mat = phongMaterial({ isWarehouse: true });
      const mesh = new Mesh(geo, mat);
      mesh.name = `warehouse${idx}`;
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    this.ready.resolve();
  }
}

export class Machines {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: TaggedInstancedMesh[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const patches = await geometryLoader.instancedPatches('machine.bin', 'machine-instances.bin', {
      maxPerPatch: 5,
      maxDistance: 30,
    });
    const mat = phongMaterial({ isMachine: true });
    this.meshes = patches.map((geo, idx) => {
      const mesh = new InstancedMesh(
        geo,
        mat,
        (geo as unknown as { instanceCount: number }).instanceCount
      ) as TaggedInstancedMesh;
      mesh.instanceMatrix.array = geo._matrixArray;
      if (geo._colors) {
        mesh.instanceColor = geo._colors;
      }
      threeutils.frustumcullInstanced(mesh);
      mesh.name = 'machines';
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.ignore = idx !== 0;
      this.scene.add(mesh);
      return mesh;
    });
    this.ready.resolve();
  }
}

export class Rocks1 {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [
      { mesh: 'rock1.bin', distance: 0, hysteresis: 0 },
      { mesh: 'rock1-lod2.bin', distance: 40, hysteresis: 0 },
    ];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'rock1-instances.bin', {
          maxPerPatch: 40,
          maxDistance: 50,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'rocks1',
      () => phongMaterial({ isRock: true }),
      { hideDistance: 70 }
    );
    this.ready.resolve();
  }
}

export class Rocks2 {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [
      { mesh: 'rock2.bin', distance: 0, hysteresis: 0 },
      { mesh: 'rock2-lod2.bin', distance: 70, hysteresis: 0 },
    ];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'rock2-instances.bin', {
          maxPerPatch: 15,
          maxDistance: 40,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'rocks2',
      () => phongMaterial({ isRock: true })
    );
    this.ready.resolve();
  }
}

export type GrassSceneHost = BaseScene & {
  characters?: Characters;
};

export class Grass {
  scene: GrassSceneHost;
  ready: DeferredPromise<void>;
  meshes: LODExtended[] = [];

  constructor(scene: GrassSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const lods = [{ mesh: 'grass.bin', distance: 0, hysteresis: 0 }];
    const patches = await Promise.all(
      lods.map((l) =>
        geometryLoader.instancedPatches(l.mesh, 'grass-instances.bin', {
          maxPerPatch: 500,
          maxDistance: 25,
        })
      )
    );
    this.meshes = createLODInstancedGroup(
      this.scene,
      lods,
      patches,
      'grass',
      () => phongMaterial({ isGrass: true }),
      { hideDistance: 55, castShadow: false }
    );

    const charPosUniform = { value: new Vector3() };
    const charSpeedUniform = { value: 0 };

    this.meshes.forEach((lod) => {
      lod.traverse((obj) => {
        const mesh = obj as Mesh;
        const mat = mesh.material as ReturnType<typeof phongMaterial> | undefined;
        if (mat && mat.isMaterial) {
          mat.uniforms.charPos = charPosUniform;
          mat.uniforms.charSpeed = charSpeedUniform;
        }
      });
    });

    this.ready.resolve();
    await this.scene.ready;

    const charsMesh = this.scene.characters!.mesh;
    this.scene.beforeRenderCbs.push(() => {
      charPosUniform.value.copy(charsMesh._localObject.position);
      charSpeedUniform.value = charsMesh._localObject.velocityHorizontal;
    });
  }
}

export class Parasols {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  mesh!: Mesh;

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geo = await geometryLoader.load('parasol.bin');
    const mat = phongMaterial({ isParasol: true });
    this.mesh = new Mesh(geo, mat);
    this.mesh.name = 'parasol';
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);
    this.ready.resolve();
  }
}

export class Castles {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: Mesh[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geos = await Promise.all([
      geometryLoader.load('sandcastles1.bin'),
      geometryLoader.load('sandcastles2.bin'),
    ]);
    this.meshes = geos.map((geo, idx) => {
      const mat = phongMaterial({ isCastles: true });
      const mesh = new Mesh(geo, mat);
      mesh.name = `castles${idx}`;
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    this.ready.resolve();
  }
}

export class Blockers {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  meshes: Mesh[] = [];

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geos = await Promise.all([
      geometryLoader.load('blockers1.bin'),
      geometryLoader.load('blockers2.bin'),
    ]);
    this.meshes = geos.map((geo, idx) => {
      const mat = phongMaterial({ isBlocker: true });
      const mesh = new Mesh(geo, mat);
      mesh.name = `road blocker ${idx}`;
      mesh.updateMatrixWorld(true);
      mesh.matrixWorldAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    });
    this.ready.resolve();
  }
}
