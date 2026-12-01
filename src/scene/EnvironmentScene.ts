import { Color, HemisphereLight, Sphere, Spherical } from 'three';
import { FollowCameraInstance } from '../engine/cameras';
import { client } from '../engine/client';
import { events, gsap } from '../engine/events';
import { BaseScene } from '../engine/scene';
import { FollowCSMLight } from '../engine/threeUtils';
import { phongUniforms } from '../shaders/materials';
import { AudioController } from './audioController';
import { Birds } from './entities/birds';
import { Characters } from './entities/characters';
import {
  Bushes,
  Castles,
  Grass,
  Houses,
  Lightposts,
  Machines,
  Palmtrees,
  Parasols,
  Rocks1,
  Rocks2,
  Trees,
  Warehouses,
} from './entities/props';
import { Sea } from './entities/sea';
import { Alien, Cats, Gossip, Sign, Sloth, UFO } from './entities/secrets';
import { Sky } from './entities/sky';
import { Terrain } from './entities/terrain';
import { InfiniteWorld } from './InfiniteWorld';
import type { MainController } from './MainController';

export class EnvironmentScene extends BaseScene {
  mainController: MainController;
  audioController!: AudioController;
  characters!: Characters;
  sky!: Sky;
  terrain!: Terrain;
  sea!: Sea;
  birds!: Birds;
  trees!: Trees;
  bushes!: Bushes;
  lightposts!: Lightposts;
  palmtrees!: Palmtrees;
  houses!: Houses;
  warehouses!: Warehouses;
  machines!: Machines;
  rocks1!: Rocks1;
  rocks2!: Rocks2;
  parasols!: Parasols;
  castles!: Castles;
  grass!: Grass;
  infiniteWorld!: InfiniteWorld;
  ufo!: UFO;
  alien!: Alien;
  sign!: Sign;
  cats!: Cats;
  sloth!: Sloth;
  gossip!: Gossip;

  constructor(mainController: MainController) {
    super({ follow: true });
    this.mainController = mainController;
    this.init();
  }

  async init(): Promise<void> {
    this.setupCamera();
    await this.setupPostProcessing();
    this.audioController = new AudioController(this, 0.25);

    const entities: Array<[keyof EnvironmentScene, new (scene: EnvironmentScene) => { ready: Promise<void> }]> = [
      ['characters', Characters],
      ['sky', Sky],
      ['terrain', Terrain],
      ['sea', Sea],
      ['birds', Birds],
      ['trees', Trees],
      ['bushes', Bushes],
      ['lightposts', Lightposts],
      ['palmtrees', Palmtrees],
      ['houses', Houses],
      ['warehouses', Warehouses],
      ['machines', Machines],
      ['rocks1', Rocks1],
      ['rocks2', Rocks2],
      ['parasols', Parasols],
      ['castles', Castles],
      ['grass', Grass],
      ['ufo', UFO],
      ['alien', Alien],
      ['sign', Sign],
      ['cats', Cats],
      ['sloth', Sloth],
      ['gossip', Gossip],
    ];

    await Promise.all(
      entities.map(([prop, EntityClass]) => {
        const instance = new EntityClass(this);
        (this as unknown as Record<string, unknown>)[prop as string] = instance;
        return instance.ready;
      })
    );

    this.setupLights();
    this.background = new Color('#caf0fe');
    this.infiniteWorld = new InfiniteWorld(this, this.terrain.mesh.geometry);
    await this.infiniteWorld.ready;
    this.sea.mesh.addReflectedObject(this.sky.mesh);
    this.ready.resolve();
  }

  setupCamera(): void {
    this.camera.shake.set(0.08, 0.08, 0.02);
    this.camera.shakeSpeed.setScalar(0.2);
    this.camera.near = 1;
    this.camera.far = 500;
    this.camera.updateProjectionMatrix();
    if (client.device === 'mobile') {
      this.camera.displacement.position.y = 0;
    }
  }

  async setupPostProcessing(): Promise<void> {}

  setupLights(): void {
    const hemiLight = new HemisphereLight('#33434f', '#737575', 0.7);
    this.add(hemiLight);

    const csmBoundingSphere =
      this.characters.mesh._collisionPhysics._colliderMesh.geometry.boundingSphere ||
      new Sphere();

    const sunLight = new FollowCSMLight({
      scene: this as unknown as import('three').Scene & {
        camera: import('three').Camera & { target: import('three').Vector3 };
      },
      positionOffset: new Spherical(100, Math.PI * 0.2, Math.PI * -1.75),
      forwardOffset: 6,
      castShadow: true,
      shadowMapSize: 2048,
      shadowSize: 12,
      csm: true,
      csmBoundingSphere,
      csmNear: 50,
      csmLODLevel: client.oldIphone ? 1 : 3,
      skipCSMMeshes: [this.characters.mesh, this.sky.mesh, this.sea.mesh, this.birds.mesh],
    });
    sunLight.shadow.normalBias = phongUniforms.csmBiases.value.x;
    this.add(sunLight);
  }

  playIntroAnimation(): void {
    const followCam = this.camera as unknown as FollowCameraInstance & {
      _spherical: Spherical;
      _sphericalTarget: Spherical;
    };
    followCam.followSphericalZoom = 12;
    followCam._update();
    followCam._spherical.copy(followCam._sphericalTarget);

    gsap.to(followCam, {
      followSphericalZoom: 0,
      delay: 0,
      ease: 'inOut3',
      duration: 6,
    });

    followCam.touchAmount = 0;
    gsap.to(followCam, {
      touchAmount: 1,
      delay: 4,
      duration: 4,
    });

    gsap.delayedCall(1.5, () => {
      events.emit('webgl_character_controls_enable', true);
      this.audioController.canPlaySound.resolve();
    });
  }
}
