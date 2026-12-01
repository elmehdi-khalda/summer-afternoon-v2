import { Color, Float32BufferAttribute, InstancedBufferAttribute, Mesh, SkinnedMesh, Spherical, Vector3 } from 'three';
import { CharactersBase, CharactersBaseOptions } from '../../engine/characterMesh';
import { events } from '../../engine/events';
import { geometryLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { depthCharsMaterial, phongMaterial } from '../../shaders/materials';
import { AudioController } from '../audioController';

const _color = new Color();

export type CharactersSceneHost = BaseScene & {
  audioController?: AudioController;
};

export class Characters {
  scene: CharactersSceneHost;
  ready: DeferredPromise<void>;
  seed = 0;
  mesh!: CharactersBase;

  constructor(scene: CharactersSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const [skinnedMesh, clips, colliderGeo] = await Promise.all([
      geometryLoader.skin('kid.bin', 'kid-bones.bin'),
      Promise.all(
        ['kid-idle.bin', 'kid-run.bin', 'kid-air.bin', 'kid-bored.bin'].map((file) =>
          geometryLoader.skinAnimation(file)
        )
      ),
      geometryLoader.load('collider.bin'),
    ]);

    const skinned = skinnedMesh as SkinnedMesh;
    skinned.geometry.setAttribute(
      'instanceSeed',
      new InstancedBufferAttribute(new Float32Array(128), 1)
    );
    skinned.material = phongMaterial({ isCharacters: true });
    skinned.customDepthMaterial = depthCharsMaterial();

    this.changeColor();
    events.on('webgl_character_randomize_color', this.changeColor, this);
    events.on('webgl_character_controls_enable', this.enableControls, this);

    const posAttr = colliderGeo.attributes.position;
    const indexAttr = colliderGeo.index;
    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
    const keptPositions: number[] = [];

    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    const flattenRoadExitY = (x: number, y: number, z: number) => {
      const roadCorridor = smoothstep(2.0, 7.5, x) * (1 - smoothstep(20.5, 26.0, x));
      if (roadCorridor <= 0) return y;
      if (z < -68.0) {
        return y + (2.15 - y) * smoothstep(-68.0, -78.0, z) * roadCorridor;
      }
      if (z > 68.0) {
        return y + (1.25 - y) * smoothstep(68.0, 78.0, z) * roadCorridor;
      }
      return y;
    };

    const pushVertex = (idx: number) => {
      const x = posAttr.getX(idx);
      const z = posAttr.getZ(idx);
      const y = flattenRoadExitY(x, posAttr.getY(idx), z);
      keptPositions.push(x, y, z);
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

      // Strip invisible tall perimeter boundary fence walls
      if (maxY > 10.58 || dy > 6.2) continue;

      const cx = (x0 + x1 + x2) / 3;
      const cz = (z0 + z1 + z2) / 3;

      // Compute face normal Y to distinguish flat road deck from vertical blocker walls
      const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
      const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const absNy = Math.abs(ny / nLen);

      // Strip north & south highway blocker collision boxes while preserving flat road deck
      const inNorthBlockerZone = cx > 4.2 && cx < 20.5 && cz > -90.5 && cz < -77.0;
      const inSouthBlockerZone = cx > 4.2 && cx < 20.5 && cz > 78.0 && cz < 89.5;
      if (inNorthBlockerZone && (maxY > 2.85 || absNy < 0.65)) continue;
      if (inSouthBlockerZone && (maxY > 1.85 || absNy < 0.65)) continue;

      // Strip any vertical perimeter skirt walls at the outer edges of terrain.bin
      if ((Math.abs(cz) > 92.2 || cx < -93.5) && absNy < 0.45) continue;

      pushVertex(i0);
      pushVertex(i1);
      pushVertex(i2);
    }

    const filteredColliderGeo = colliderGeo.clone();
    filteredColliderGeo.setIndex(null);
    filteredColliderGeo.setAttribute(
      'position',
      new Float32BufferAttribute(keptPositions, 3)
    );
    filteredColliderGeo.computeBoundingBox();
    filteredColliderGeo.computeBoundingSphere();

    const colliderMesh = new Mesh(filteredColliderGeo);

    this.mesh = new CharactersBase(skinned, clips, {
      animationsOptions: [{ speed: 1 }, { speed: 1.1 }, { speed: 1 }, { speed: 1 }],
      colliderMesh,
      radiusPercentage: 0.2,
      floorDetectInclination: 0.8,
      positionForce: 0.0045,
      damp: 0.92,
      initialPosition: [12.2, 2.25, -58],
      initialRadius: 4,
      camera: this.scene.camera as unknown as CharactersBaseOptions['camera'] & {
        _spherical: Spherical;
      },
      relativeCameraPosition: new Vector3(0, 1, -5.75),
      lookatMeshOffset: new Vector3(0, 1.1, 0.5),
      servers: ['wss://summer-afternoon-nipcjeapgq-uc.a.run.app'],
      roomPrefix: 'summer',
      inactiveDisconnect: true,
      initialData: { seed: this.seed },
      customAttribUpdate: (charObj, _id, index) => {
        (this.mesh.geometry.attributes.instanceSeed as InstancedBufferAttribute).setX(
          index,
          Number(charObj.userData.seed ?? this.seed)
        );
      },
    });

    this.scene.beforeRenderCbs.push(() => {
      (this.mesh.geometry.attributes.instanceSeed as InstancedBufferAttribute).needsUpdate = true;
      this.mesh._update();
      this.scene.audioController?.updatePlayerPosition(
        this.mesh._localObject.position.toArray(),
        this.mesh._localObject.velocityHorizontal,
        this.mesh._localObject.userData.a === 0
      );
    });

    this.scene.add(this.mesh);
    this.scene.add(this.mesh._controls._circles);
    this.ready.resolve();
    await this.mesh.connected;
  }

  enableControls(enable: boolean): void {
    if (enable) {
      this.mesh._controls.enable();
    } else {
      this.mesh._controls.disable();
    }
  }

  changeColor(): void {
    const skinBucket = Math.floor(Math.random() * 4);
    const prevHue = this.seed % 1;
    let hue = Math.random();
    while (Math.abs(hue - prevHue) < 0.2) {
      hue = Math.random();
    }
    this.seed = skinBucket + hue;
    if (this.mesh) {
      this.mesh._localObject.userData.seed = this.seed;
    }
    _color.setHSL(hue, 0.4, 0.3);
    events.emit('webgl_character_update_color', `#${_color.getHexString()}`);
  }
}
