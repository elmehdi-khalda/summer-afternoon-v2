import { AnimationMixer, Mesh, Object3D, SkinnedMesh } from 'three';
import { events, renderInfo } from '../../engine/events';
import { geometryLoader } from '../../engine/loaders';
import { math } from '../../engine/math';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { phongMaterial } from '../../shaders/materials';
import { Characters } from './characters';

export type SecretsSceneHost = BaseScene & {
  characters?: Characters;
};

export interface SecretOptions {
  mesh: Object3D;
  player: Object3D;
  distance: number;
  text: string;
}

export class Secret {
  mesh: Object3D;
  player: Object3D;
  distance: number;
  text: string;
  completed = false;

  constructor(options: SecretOptions) {
    this.mesh = options.mesh;
    this.player = options.player;
    this.distance = options.distance;
    this.text = options.text;
    events.emit('webgl_increase_easer_count');
  }

  check(): void {
    if (this.completed) return;
    if (this.mesh.position.distanceTo(this.player.position) < this.distance) {
      this.completed = true;
      events.emit('webgl_show_modal', this.text);
    }
  }
}

export class UFO {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: Mesh;
  secret?: Secret;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geo = await geometryLoader.load('ufo.bin');
    const mat = phongMaterial({ isUFO: true });
    this.mesh = new Mesh(geo, mat);
    this.mesh.name = 'ufo';
    this.mesh.position.set(-56.9402, 2.6553, 22.7015);
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.onBeforeRender = () => {
      this.secret?.check();
    };
    this.scene.add(this.mesh);
    this.ready.resolve();

    this.scene.ready.then(() => {
      this.secret = new Secret({
        mesh: this.mesh,
        player: this.scene.characters!.mesh._localObject,
        distance: 10,
        text: "It's a big metallic object. You want to believe it's some kind of vehicle.",
      });
    });
  }
}

export class Alien {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: SkinnedMesh;
  secret?: Secret;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const [skinned, clip] = await Promise.all([
      geometryLoader.skin('alien.bin', 'alien-bones.bin'),
      geometryLoader.skinAnimation('alien-chill.bin'),
    ]);
    this.mesh = skinned as SkinnedMesh;
    this.mesh.material = phongMaterial({ isAlien: true });
    this.mesh.name = 'alien';
    this.mesh.position.set(60.14, 0.1, 40.6);
    this.mesh.rotation.set(-1.5708, 1.5202, 1.5708);
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);

    const mixer = new AnimationMixer(this.mesh);
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();

    mixer.update(0.1);
    this.mesh.updateMatrixWorld();
    this.mesh.skeleton.computeBoneTexture();

    this.mesh.onBeforeRender = () => {
      const charsMesh = this.scene?.characters?.mesh;
      if (!charsMesh) return;
      if (this.mesh.position.distanceTo(charsMesh._localObject.position) > 30) return;
      mixer.update(renderInfo.delta * 1e-3);
      this.mesh.updateMatrixWorld();
      this.secret?.check();
    };

    this.ready.resolve();
    this.scene.ready.then(() => {
      this.secret = new Secret({
        mesh: this.mesh,
        player: this.scene.characters!.mesh._localObject,
        distance: 3,
        text: "It's a very pale and strange looking man. He probably spends too much time on the computer.",
      });
    });
  }
}

export class Sign {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: Mesh;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geo = await geometryLoader.load('sign.bin');
    const mat = phongMaterial({ isSign: true });
    this.mesh = new Mesh(geo, mat);
    this.mesh.name = 'sign';
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);
    this.ready.resolve();
  }
}

export class Cats {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: SkinnedMesh;
  secret?: Secret;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const [skinned, clip] = await Promise.all([
      geometryLoader.skin('cats.bin', 'cats-bones.bin'),
      geometryLoader.skinAnimation('cats-anim.bin'),
    ]);
    this.mesh = skinned as SkinnedMesh;
    this.mesh.material = phongMaterial({ isCats: true });
    this.mesh.name = 'cats';
    this.mesh.position.set(27.4644, 3.18224, -4.1086);
    this.mesh.rotation.set(0, math.radians(-106.078), 0);
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);

    const mixer = new AnimationMixer(this.mesh);
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();

    mixer.update(0.1);
    this.mesh.updateMatrixWorld();
    this.mesh.skeleton.computeBoneTexture();

    this.mesh.onBeforeRender = () => {
      const charsMesh = this.scene?.characters?.mesh;
      if (!charsMesh) return;
      if (this.mesh.position.distanceTo(charsMesh._localObject.position) > 10) return;
      mixer.update(renderInfo.delta * 1e-3);
      this.mesh.updateMatrixWorld();
      this.secret?.check();
    };

    this.ready.resolve();
    this.scene.ready.then(() => {
      this.secret = new Secret({
        mesh: this.mesh,
        player: this.scene.characters!.mesh._localObject,
        distance: 2,
        text: "If these two white cats weren't next to each other it would seem like they were the same one.",
      });
    });
  }
}

export class Sloth {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: SkinnedMesh;
  secret?: Secret;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const [skinned, clip] = await Promise.all([
      geometryLoader.skin('sloth.bin', 'sloth-bones.bin'),
      geometryLoader.skinAnimation('sloth-anim.bin'),
    ]);
    this.mesh = skinned as SkinnedMesh;
    this.mesh.material = phongMaterial({ isSloth: true });
    this.mesh.name = 'sloth';
    this.mesh.position.set(-8.38, 1.47, 46.16);
    this.mesh.rotation.set(
      math.radians(-30.8),
      math.radians(-42.5),
      math.radians(-25.7)
    );
    this.mesh.scale.setScalar(0.8);
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.scene.add(this.mesh);

    const mixer = new AnimationMixer(this.mesh);
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();

    mixer.update(0.1);
    this.mesh.updateMatrixWorld();
    this.mesh.skeleton.computeBoneTexture();

    this.mesh.onBeforeRender = () => {
      const charsMesh = this.scene?.characters?.mesh;
      if (!charsMesh) return;
      if (this.mesh.position.distanceTo(charsMesh._localObject.position) > 10) return;
      mixer.update(renderInfo.delta * 1e-3);
      this.mesh.updateMatrixWorld();
      this.secret?.check();
    };

    this.ready.resolve();
    this.scene.ready.then(() => {
      this.secret = new Secret({
        mesh: this.mesh,
        player: this.scene.characters!.mesh._localObject,
        distance: 3,
        text: 'A sloth? That permanent smile it has is so creepy. What is it doing there?',
      });
    });
  }
}

export class Gossip {
  scene: SecretsSceneHost;
  ready: DeferredPromise<void>;
  mesh!: Mesh;
  secret?: Secret;

  constructor(scene: SecretsSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const geo = await geometryLoader.load('gossip.bin');
    const mat = phongMaterial({ isGossip: true });
    this.mesh = new Mesh(geo, mat);
    this.mesh.name = 'gossip';
    this.mesh.position.set(-55.9016, 1.47639, -47.3277);
    this.mesh.rotation.set(0, math.radians(-87.0408), 0);
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);

    this.mesh.onBeforeRender = () => {
      this.secret?.check();
    };

    this.ready.resolve();
    this.scene.ready.then(() => {
      this.secret = new Secret({
        mesh: this.mesh,
        player: this.scene.characters!.mesh._localObject,
        distance: 2,
        text: 'These things look as if they have been taken out of a video game.',
      });
    });
  }
}
