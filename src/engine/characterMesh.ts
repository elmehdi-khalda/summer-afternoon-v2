import {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  DataTexture,
  FloatType,
  Frustum,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  RGBAFormat,
  Skeleton,
  SkinnedMesh,
  Spherical,
  Vector3,
} from 'three';
import { BaseCameraInstance } from './cameras';
import { Controls, ControlsOptions } from './controls';
import { gsap, renderInfo } from './events';
import { math } from './math';
import { DeferredPromise, miscutils } from './misc';
import { MicroRealmConnection, MicroRealmConnectionOptions } from './network';
import { CollisionPhysics, CollisionPhysicsOptions, quaternionFromSpherical } from './physics';

function cloneSkinned(source: SkinnedMesh): SkinnedMesh {
  const sourceLookup = new Map<Object3D, Object3D>();
  const cloneLookup = new Map<Object3D, Object3D>();
  const cloned = source.clone() as SkinnedMesh;

  parallelTraverse(source, cloned, (srcNode, dstNode) => {
    sourceLookup.set(dstNode, srcNode);
    cloneLookup.set(srcNode, dstNode);
  });

  cloned.traverse((node) => {
    const skinned = node as SkinnedMesh;
    if (!skinned.isSkinnedMesh) return;
    const srcMesh = sourceLookup.get(node) as SkinnedMesh;
    const bones = srcMesh.skeleton.bones;
    skinned.skeleton = srcMesh.skeleton.clone();
    skinned.bindMatrix.copy(srcMesh.bindMatrix);
    skinned.skeleton.bones = bones.map((b) => cloneLookup.get(b) as import('three').Bone);
    skinned.bind(skinned.skeleton, skinned.bindMatrix);
  });

  return cloned;
}

function parallelTraverse(
  a: Object3D,
  b: Object3D,
  callback: (a: Object3D, b: Object3D) => void
): void {
  callback(a, b);
  for (let i = 0; i < a.children.length; i++) {
    parallelTraverse(a.children[i], b.children[i], callback);
  }
}

const _m0 = new Matrix4();
const MAX_CHARS = 128;

function createInstancedSkinGeometry(mesh: SkinnedMesh): InstancedBufferGeometry {
  const srcGeo = mesh.geometry.clone();
  const instGeo = new InstancedBufferGeometry();
  if (srcGeo.index) {
    instGeo.setIndex(srcGeo.index);
  }
  for (const attr in srcGeo.attributes) {
    instGeo.setAttribute(attr, srcGeo.attributes[attr]);
  }
  instGeo.setAttribute(
    'instanceID',
    new InstancedBufferAttribute(
      new Int32Array(new Array(MAX_CHARS).fill(0).map((_v, idx) => idx)),
      1
    )
  );
  return instGeo;
}

function secureLerp(val: number): number {
  return val > 0.9999 ? 1 : val < 1e-4 ? 0 : val;
}

export interface CharacterAnimationOption {
  speed?: number;
}

export interface CharacterInstanceObject extends Object3D {
  instanceID?: number;
  spherical: Spherical;
  targetPosition?: Vector3;
  targetRotation?: Quaternion;
  targetSpherical: Spherical;
  acceleration: Vector3;
  velocity: Vector3;
  velocityHorizontal: number;
  initialPosition: Vector3;
  isOnFloor: boolean;
  jumpRequested: boolean;
  animationOffset: number;
  animationWeights: number[];
  userData: Record<string, unknown>;
}

export interface CharacterSkinnedMeshOptions {
  skinShadows?: boolean;
  animationsOptions?: CharacterAnimationOption[];
}

export class CharacterSkinnedMesh extends InstancedMesh {
  isSkinnedMesh = true;
  bindMode: string;
  bindMatrix: Matrix4;
  bindMatrixInverse: Matrix4;
  skeleton: Skeleton;
  _mixer: AnimationMixer;
  _actions: AnimationAction[];
  declare _localObject: CharacterInstanceObject;

  constructor(
    skinnedMesh: SkinnedMesh,
    clips: AnimationClip[],
    options: CharacterSkinnedMeshOptions = {}
  ) {
    super(
      createInstancedSkinGeometry(skinnedMesh),
      skinnedMesh.material as Material,
      MAX_CHARS
    );
    this.frustumCulled = false;
    this.matrixWorldAutoUpdate = false;
    if ((skinnedMesh as Mesh).customDepthMaterial) {
      this.customDepthMaterial = (skinnedMesh as Mesh).customDepthMaterial;
    }
    if ((skinnedMesh as Mesh).customDistanceMaterial) {
      this.customDistanceMaterial = (skinnedMesh as Mesh).customDistanceMaterial;
    }
    this.receiveShadow = options.skinShadows !== false;
    this.castShadow = options.skinShadows !== false;

    const cloned = cloneSkinned(skinnedMesh);
    this.bindMode = cloned.bindMode;
    this.bindMatrix = cloned.bindMatrix;
    this.bindMatrixInverse = cloned.bindMatrixInverse;
    this.skeleton = cloned.skeleton;
    cloned.children.forEach((child) => this.add(child));

    this._mixer = new AnimationMixer(this);
    const animOpts = options.animationsOptions || [];
    this._actions = clips.map((clip, idx) => {
      const action = this._mixer.clipAction(clip);
      action.setEffectiveTimeScale(animOpts[idx]?.speed || 1);
      action.play();
      action.enabled = false;
      return action;
    });

    const texWidth = math.ceilPowerOfTwo(this.skeleton.bones.length * 4);
    const texHeight = math.ceilPowerOfTwo(MAX_CHARS);
    const boneMatrices = new Float32Array(texWidth * texHeight * 4);
    const boneTexture = new DataTexture(boneMatrices, texWidth, texHeight, RGBAFormat, FloatType);
    boneTexture.needsUpdate = true;

    this.skeleton.boneMatrices = boneMatrices;
    this.skeleton.boneTexture = boneTexture;
    this.skeleton.boneTextureSize = texWidth;
    this.skeleton.computeBoneTexture = (() =>
      this.skeleton) as unknown as typeof this.skeleton.computeBoneTexture;
    this.skeleton.update = () => {};
  }

  _updateAnimations(charObj: CharacterInstanceObject, inFrustum: boolean, animLerp: number): void {
    const weights = charObj.animationWeights;
    const idleWeight = math.fit(charObj.velocityHorizontal, 1e-3, 0.045, 1, 0);
    weights[0] = secureLerp(math.lerp(weights[0], idleWeight, animLerp));
    weights[1] = 1 - weights[0];

    for (let i = 2; i < weights.length; i++) {
      const active = charObj.userData.a === i - 1;
      weights[i] = secureLerp(math.lerp(weights[i], active ? 1 : 0, animLerp));
    }

    if (charObj.instanceID !== 0 && (!inFrustum || charObj.position.distanceTo(this._localObject.position) > 100)) {
      return;
    }

    this._actions.forEach((action, idx) => {
      let overrideWeight = 0;
      for (let j = weights.length - 1; j > Math.max(1, idx); j--) {
        overrideWeight += weights[j];
      }
      const mult = 1 - math.clamp(overrideWeight, 0, 1);
      const effectiveWeight = weights[idx] * mult;
      action.enabled = effectiveWeight > 0;
      action.setEffectiveWeight(effectiveWeight);
      if (idx === 1) {
        action.timeScale = math.fit(charObj.velocityHorizontal, 0.04, 0.1, 1.0, 1.55);
      }
    });

    this._mixer.setTime(gsap.ticker.time + charObj.animationOffset);
    this.children.forEach((child) => child.updateMatrixWorld());

    const offset = (charObj.instanceID || 0) * this.skeleton.boneTextureSize * 4;
    for (let i = 0; i < this.skeleton.bones.length; i++) {
      _m0.multiplyMatrices(this.skeleton.bones[i].matrixWorld, this.skeleton.boneInverses[i]);
      _m0.toArray(this.skeleton.boneMatrices, offset + i * 16);
    }
  }

  pose(): void {
    this.skeleton.pose();
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (this.bindMode === 'attached') {
      this.bindMatrixInverse.copy(this.matrixWorld).invert();
    } else if (this.bindMode === 'detached') {
      this.bindMatrixInverse.copy(this.bindMatrix).invert();
    } else {
      console.warn(`THREE.SkinnedMesh: Unrecognized bindMode: ${this.bindMode}`);
    }
  }
}

const _v0 = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _q0 = new Quaternion();
const _f0 = new Frustum();
const _m0Frustum = new Matrix4();

export type CharactersBaseOptions = CharacterSkinnedMeshOptions &
  ControlsOptions &
  CollisionPhysicsOptions &
  MicroRealmConnectionOptions & {
    camera: BaseCameraInstance & {
      _spherical: Spherical;
      isFollowCamera?: boolean;
      follow?: (opts: unknown) => void;
    };
    initialData?: Record<string, unknown>;
    initialPosition?: number[];
    initialRadius?: number;
    positionCharLerp?: number;
    rotationCharLerp?: number;
    animationCharLerp?: number;
    remoteDamp?: number;
    positionDeltaLimitSnap?: number;
    customDataUpdate?: (
      userData: Record<string, unknown>,
      connectionData: Record<string, unknown>
    ) => void;
    customAttribUpdate?: (
      charObj: CharacterInstanceObject,
      id: string,
      index: number,
      inFrustum: boolean,
      animLerp: number
    ) => void;
    inactiveTime?: number;
    relativeCameraPosition?: Vector3;
    lookatMeshOffset?: Vector3;
  };

export class CharactersBase extends CharacterSkinnedMesh {
  connected: DeferredPromise<void>;
  _camera: CharactersBaseOptions['camera'];
  declare _localObject: CharacterInstanceObject;
  _charactersObjects = new Map<string, CharacterInstanceObject>();
  _positionCharLerp: number;
  _rotationCharLerp: number;
  _animationCharLerp: number;
  _remoteCharDamp: number;
  _positionDeltaLimitSnap: number;
  _customDataUpdate?: CharactersBaseOptions['customDataUpdate'];
  _customAttribUpdate?: CharactersBaseOptions['customAttribUpdate'];
  _inactiveTime: number;
  _inactiveMilliseconds = 0;
  _controls: Controls;
  _collisionPhysics: CollisionPhysics;
  _connection!: MicroRealmConnection;

  constructor(
    skinnedMesh: SkinnedMesh,
    clips: AnimationClip[],
    options: CharactersBaseOptions
  ) {
    super(skinnedMesh, clips, options);
    this.name = 'Characters';
    this.count = 1;
    this.connected = miscutils.deferred<void>();
    this._camera = options.camera;

    const localObj = Object.assign(new Object3D(), {
      instanceID: 0,
      userData: { a: 0, ...(options.initialData || {}) },
      acceleration: new Vector3(),
      velocity: new Vector3(),
      velocityHorizontal: 0,
      spherical: new Spherical(1, math.HALF_PI),
      targetSpherical: this._camera._spherical.clone(),
      initialPosition: new Vector3(),
      isOnFloor: false,
      jumpRequested: false,
      animationOffset: Math.random() * 100,
      animationWeights: new Array(this._actions.length).fill(0).map((_v, idx) => (idx === 0 ? 1 : 0)),
    }) as CharacterInstanceObject;

    localObj.targetSpherical.phi = math.HALF_PI;
    this._localObject = localObj;
    this._charactersObjects.set('local', this._localObject);

    this._positionCharLerp =
      typeof options.positionCharLerp === 'number' ? options.positionCharLerp : 0.4;
    this._rotationCharLerp =
      typeof options.rotationCharLerp === 'number' ? options.rotationCharLerp : 0.4;
    this._animationCharLerp =
      typeof options.animationCharLerp === 'number' ? options.animationCharLerp : 0.1;
    this._remoteCharDamp =
      typeof options.remoteDamp === 'number' ? options.remoteDamp : 0.625;
    this._positionDeltaLimitSnap =
      typeof options.positionDeltaLimitSnap === 'number' ? options.positionDeltaLimitSnap : 10;
    this._customDataUpdate = options.customDataUpdate;
    this._customAttribUpdate = options.customAttribUpdate;
    this._inactiveTime = (typeof options.inactiveTime === 'number' ? options.inactiveTime : 60) * 1000;

    this._controls = new Controls(this, options);
    this._collisionPhysics = new CollisionPhysics(this, {
      ...options,
      onCollisionsReady: () => {
        this.setInitialPosition(options.initialPosition, options.initialRadius);
        if (this._camera.isFollowCamera && this._camera.follow) {
          this._camera.follow({ mesh: this, ...options });
        }
        this._connection = new MicroRealmConnection({
          data: {
            p: this._localObject.position.toArray(),
            r: [this._localObject.spherical.phi, this._localObject.spherical.theta],
            a: 0,
            ...(options.initialData || {}),
          },
          dataTypesOverwrite: { p: 'float', r: 'float', a: 'uint32' },
          servers: ['ws://localhost:3005'],
          ...options,
          onConnect: () => {
            this.connected.resolve();
          },
          addClient: (id, data) => {
            this._addCharacter(id, data);
          },
          removeClient: (id) => {
            this._removeCharacter(id);
          },
          removeAllClients: () => {
            this._removeAllCharacters();
          },
        });
      },
    });
  }

  _update(): void {
    if (!this._collisionPhysics._collider) return;

    const delta = renderInfo.delta;
    const ratio = math.ratioFPS();
    const posLerp = math.lerpCoefFPS(this._positionCharLerp);
    const rotLerp = math.lerpCoefFPS(this._rotationCharLerp);
    const animLerp = math.lerpCoefFPS(this._animationCharLerp);
    const remoteDamp = math.frictionFPS(this._remoteCharDamp);
    const inputVec = this._controls._update();

    this._collisionPhysics._update(inputVec, rotLerp);
    this._localObject.updateMatrixWorld();

    if (this._localObject.velocity.manhattanLength() < 1e-5) {
      this._inactiveMilliseconds += delta;
      if (this._inactiveMilliseconds > this._inactiveTime && this._localObject.userData.a === 0) {
        this._localObject.userData.a = 2;
      }
    } else {
      this._inactiveMilliseconds = 0;
      if (this._localObject.userData.a === 2) {
        this._localObject.userData.a = 0;
      }
    }

    if (this._connection) {
      this._connection._data.p = this._localObject.position
        .toArray()
        .map((v) => +Number(v).toFixed(2));
      this._connection._data.r = [
        this._localObject.spherical.phi % math.TWO_PI,
        this._localObject.spherical.theta % math.TWO_PI,
      ].map((v) => +Number(v).toFixed(2));
      Object.keys(this._localObject.userData).forEach((key) => {
        this._connection._data[key] = this._localObject.userData[key];
      });
      this._customDataUpdate?.(this._localObject.userData, this._connection._data);
    }

    const bigDelta = delta > 2000;
    const pLerp = bigDelta ? 1 : posLerp;
    const rLerp = bigDelta ? 1 : rotLerp;
    const velMask = bigDelta ? 0 : 1;

    if (this._camera.isPerspectiveCamera) {
      _m0Frustum.multiplyMatrices(
        (this._camera as unknown as import('three').PerspectiveCamera).projectionMatrix,
        this._camera.matrixWorldInverse
      );
      _f0.setFromProjectionMatrix(_m0Frustum);
    }

    let index = 0;
    this._charactersObjects.forEach((charObj, id) => {
      if (index > 0 && this._connection) {
        const clientData = this._connection._clients.get(id);
        if (clientData) {
          Object.keys(clientData).forEach((key) => {
            if (key === 'p') {
              const p = clientData.p as number[];
              if (!Array.isArray(p) || p.length !== 3) return;
              _v1.copy(charObj.position);
              _v0.fromArray(p);
              const snap = _v0.distanceTo(_v1) > this._positionDeltaLimitSnap;
              const effLerp = snap ? 1 : pLerp;
              const effMask = snap ? 0 : 1;
              charObj.targetPosition?.lerp(_v0, effLerp);
              if (charObj.targetPosition) {
                charObj.position.lerp(charObj.targetPosition, effLerp);
              }
              charObj.velocity.add(_v2.subVectors(charObj.position, _v1).multiplyScalar(ratio));
              charObj.velocity.multiplyScalar(remoteDamp * velMask * effMask);
              charObj.velocityHorizontal = _v0.copy(charObj.velocity).setY(0).length();
            } else if (key === 'r') {
              const r = clientData.r as number[];
              if (!Array.isArray(r) || r.length !== 2) return;
              charObj.spherical.phi = r[0];
              charObj.spherical.theta = r[1];
              quaternionFromSpherical(charObj.spherical, _q0);
              charObj.targetRotation?.slerp(_q0, rLerp);
              if (charObj.targetRotation) {
                charObj.quaternion.slerp(charObj.targetRotation, rLerp);
              }
            } else {
              charObj.userData[key] = clientData[key];
            }
          });
        }
      }

      this._collisionPhysics._charBoundingSphere.center.add(charObj.position);
      const inFrustum = this._camera.isPerspectiveCamera
        ? _f0.intersectsSphere(this._collisionPhysics._charBoundingSphere)
        : true;
      this._collisionPhysics._charBoundingSphere.center.copy(
        this._collisionPhysics._charBoundingSphere._originalCenter
      );

      this._customAttribUpdate?.(charObj, id, index, inFrustum, animLerp);
      charObj.updateMatrix();
      this.setMatrixAt(index++, charObj.matrix);
      this._updateAnimations(charObj, inFrustum, animLerp);
    });

    this.instanceMatrix.needsUpdate = true;
    if (this.skeleton.boneTexture) {
      this.skeleton.boneTexture.needsUpdate = true;
    }
  }

  _updateCharacterIDs(): void {
    let idx = 0;
    this._charactersObjects.forEach((obj) => {
      obj.instanceID = idx++;
    });
  }

  _addCharacter(id: string, data: Record<string, unknown>): void {
    const obj = Object.assign(new Object3D(), {
      spherical: new Spherical(1, math.HALF_PI),
      targetPosition: new Vector3(),
      targetRotation: new Quaternion(),
      targetSpherical: new Spherical(1, math.HALF_PI),
      acceleration: new Vector3(),
      velocity: new Vector3(),
      velocityHorizontal: 0,
      initialPosition: new Vector3(),
      isOnFloor: false,
      jumpRequested: false,
      userData: { a: 0 },
      animationOffset: Math.random() * 100,
      animationWeights: new Array(this._actions.length)
        .fill(0)
        .map((_v, idx) => (idx === 0 ? 1 : 0)),
    }) as CharacterInstanceObject;

    Object.keys(data).forEach((key) => {
      if (key === 'p') {
        const p = data.p as number[];
        if (!Array.isArray(p) || p.length !== 3) return;
        obj.position.fromArray(p);
        obj.targetPosition?.copy(obj.position);
      } else if (key === 'r') {
        const r = data.r as number[];
        if (!Array.isArray(r) || r.length !== 2) return;
        obj.spherical.phi = r[0] || math.HALF_PI;
        obj.spherical.theta = r[1] || 0;
        if (obj.targetRotation) {
          quaternionFromSpherical(obj.spherical, obj.targetRotation);
          obj.quaternion.copy(obj.targetRotation);
        }
      } else {
        obj.userData[key] = data[key];
      }
    });

    this._charactersObjects.set(id, obj);
    this._updateCharacterIDs();
    this.count++;

    gsap.fromTo(
      obj.scale,
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1, ease: 'power2.out', duration: 0.35 }
    );
  }

  _removeCharacter(id: string): void {
    const obj = this._charactersObjects.get(id);
    if (!obj) return;
    gsap.to(obj.scale, {
      x: 0,
      y: 0,
      z: 0,
      ease: 'power2.out',
      duration: 0.25,
      onComplete: () => {
        this._charactersObjects.delete(id);
        this._updateCharacterIDs();
        this.count = Math.max(1, this.count - 1);
      },
    });
  }

  _removeAllCharacters(): void {
    this._charactersObjects.clear();
    this._updateCharacterIDs();
    this._charactersObjects.set('local', this._localObject);
    this.count = 1;
  }

  setInitialPosition(pos = [0, 0, 0], radius = 2): void {
    if (!this._collisionPhysics._collider || !this._collisionPhysics._geometry?.boundsTree) return;
    _v0.set(
      (Math.random() * 2 - 1) * radius,
      (Math.random() * 2 - 1) * radius,
      (Math.random() * 2 - 1) * radius
    );
    _v1.fromArray(pos).add(_v0);
    const closest = this._collisionPhysics._geometry.boundsTree.closestPointToPoint(_v1);
    if (closest) {
      this._localObject.initialPosition.copy(closest.point);
    }
    this.snap(this._localObject.initialPosition.toArray());
  }

  snap(pos = [0, 0, 0]): void {
    this._localObject.position.fromArray(pos);
    this._localObject.velocity.setScalar(0);
    this._localObject.velocityHorizontal = 0;
    this._localObject.acceleration.setScalar(0);
  }

  dispose(): void {
    this.skeleton.dispose();
    this._controls._dispose();
    this._connection?._dispose();
    this._collisionPhysics._geometry?.dispose();
  }
}
