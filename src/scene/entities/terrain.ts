import { Mesh } from 'three';
import { geometryLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { phongMaterial } from '../../shaders/materials';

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
    const geo = await geometryLoader.load('terrain.bin');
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
