import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Line3,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Raycaster,
  Spherical,
  Triangle,
  Vector3,
} from 'three';
import { acceleratedRaycast, MeshBVH, SerializedBVH } from 'three-mesh-bvh';
import { BaseCameraInstance } from './cameras';
import { renderInfo } from './events';
import { math } from './math';

const _s0 = new Spherical();
const _v0 = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _l0 = new Line3();
const _l1 = new Line3();
const _b = new Box3();
const ZERO_VECTOR = new Vector3();
const BASE_UP = new Vector3(0, 1, 0);
export const BASE_DOWN = new Vector3(0, -1, 0);
const _m0 = new Matrix4();
const _forward = new Vector3();
const _right = new Vector3();
const _up = new Vector3();

export function quaternionFromSpherical(spherical: Spherical, outQuaternion: Quaternion): void {
  _forward.setFromSpherical(spherical);
  _right.crossVectors(_forward, BASE_UP);
  _up.crossVectors(_right, _forward);
  _m0.lookAt(ZERO_VECTOR, _forward, _up);
  outQuaternion.setFromRotationMatrix(_m0);
}

export class Collider extends Mesh {}
Collider.prototype.raycast = acceleratedRaycast;

export interface PhysicsCharacterHost {
  geometry: BufferGeometry;
  _camera: BaseCameraInstance & { _spherical: Spherical };
  _localObject: Object3D & {
    acceleration: Vector3;
    velocity: Vector3;
    velocityHorizontal: number;
    spherical: Spherical;
    targetSpherical: Spherical;
    initialPosition: Vector3;
    isOnFloor: boolean;
    jumpRequested: boolean;
    userData: Record<string, unknown>;
  };
  snap(position?: number[]): void;
}

const _vGroundNormal = new Vector3(0, 1, 0);

export interface InfiniteGroundHit {
  height: number;
  active: boolean;
}

export type InfiniteGroundSampler = (
  x: number,
  z: number,
  outNormal?: Vector3
) => InfiniteGroundHit | null;

export type InfiniteObstaclePush = (position: Vector3, radius: number) => void;

let globalInfiniteGroundSampler: InfiniteGroundSampler | null = null;
let globalInfiniteObstaclePush: InfiniteObstaclePush | null = null;

export function setInfiniteWorldPhysics(
  groundSampler: InfiniteGroundSampler | null,
  obstaclePush: InfiniteObstaclePush | null = null
): void {
  globalInfiniteGroundSampler = groundSampler;
  globalInfiniteObstaclePush = obstaclePush;
}

export interface CollisionPhysicsOptions {
  colliderMesh: Mesh;
  substeps?: number;
  positionForce?: number;
  jumpForce?: number;
  gravity?: number;
  damp?: number;
  directionLerp?: number;
  rotVelocityMin?: number;
  rotVelocityMax?: number;
  canFly?: boolean;
  checkFalling?: boolean;
  radiusPercentage?: number;
  floorDetectInclination?: number;
  fallLimitDistance?: number;
  onCollisionsReady?: () => void;
}

export class CollisionPhysics {
  _characters: PhysicsCharacterHost;
  _camera: BaseCameraInstance & { _spherical: Spherical };
  _colliderMesh: Mesh;
  _substeps: number;
  _positionForce: number;
  _jumpForce: number;
  _gravity: number;
  _charDamp: number;
  _directionLerp: number;
  _rotVelocityMin: number;
  _rotVelocityMax: number;
  _isMoving = false;
  _canFly: boolean;
  _checkFalling: boolean;
  _geometry: (BufferGeometry & { boundsTree?: MeshBVH }) | null = null;
  _collider: Collider | null = null;
  _rayCaster: Raycaster & { firstHitOnly?: boolean };
  _nearestVerticalPoint = -1;
  _charBoundingSphere: import('three').Sphere & { _originalCenter: Vector3 };
  _charactersCapsule: { radius: number; segment: Line3 };
  _floorDetectInclination: number;
  _fallLimitDistance: number;
  _prevIsOnFloor: boolean;
  _prevIsOnFloorTime = -1;
  _shapecastFuncs: {
    intersectsBounds: (box: Box3) => boolean;
    intersectsTriangle: (tri: Triangle) => boolean;
  };

  constructor(characters: PhysicsCharacterHost, options: CollisionPhysicsOptions) {
    this._characters = characters;
    this._camera = this._characters._camera;
    this._colliderMesh = options.colliderMesh;
    this._colliderMesh.geometry.computeBoundingSphere();

    this._substeps = typeof options.substeps === 'number' ? options.substeps : 4;
    this._positionForce =
      typeof options.positionForce === 'number' ? options.positionForce : 0.0045;
    this._jumpForce = typeof options.jumpForce === 'number' ? options.jumpForce : 0.2;
    this._gravity = typeof options.gravity === 'number' ? options.gravity : -0.009832;
    this._charDamp = typeof options.damp === 'number' ? options.damp : 0.92;
    this._directionLerp =
      typeof options.directionLerp === 'number' ? options.directionLerp : 0.075;
    this._rotVelocityMin =
      typeof options.rotVelocityMin === 'number' ? options.rotVelocityMin : 0.0035;
    this._rotVelocityMax =
      typeof options.rotVelocityMax === 'number' ? options.rotVelocityMax : 0.02;
    this._canFly = options.canFly === true;
    this._checkFalling = options.checkFalling !== false;

    this._rayCaster = new Raycaster() as Raycaster & { firstHitOnly?: boolean };
    this._rayCaster.firstHitOnly = true;

    if (!this._characters.geometry.boundingBox) {
      this._characters.geometry.computeBoundingBox();
    }
    if (!this._characters.geometry.boundingSphere) {
      this._characters.geometry.computeBoundingSphere();
    }

    const baseSphere = this._characters.geometry.boundingSphere!.clone();
    this._charBoundingSphere = Object.assign(baseSphere, {
      _originalCenter: baseSphere.center.clone(),
    });

    const charHeight = Math.abs(
      this._characters.geometry.boundingBox!.max.y - this._characters.geometry.boundingBox!.min.y
    );
    const radiusPct =
      typeof options.radiusPercentage === 'number' ? Math.min(options.radiusPercentage, 0.45) : 0.2;
    const radius = charHeight * radiusPct;
    const segLen = charHeight - radius * 2;
    this._charactersCapsule = {
      radius,
      segment: new Line3(new Vector3(0, 0, 0), new Vector3(0, segLen, 0)),
    };

    this._floorDetectInclination =
      typeof options.floorDetectInclination === 'number'
        ? Math.min(1, options.floorDetectInclination)
        : 0.7;
    this._fallLimitDistance =
      typeof options.fallLimitDistance === 'number' ? Math.min(1, options.fallLimitDistance) : 10;

    this._prevIsOnFloor = this._characters._localObject.isOnFloor;

    this._shapecastFuncs = {
      intersectsBounds: (box: Box3) => box.intersectsBox(_b),
      intersectsTriangle: (tri: Triangle) => {
        const triPoint = _v0;
        const segPoint = _v1;
        const dist = tri.closestPointToSegment(_l0, triPoint, segPoint);
        if (dist < this._charactersCapsule.radius) {
          const isStart = segPoint.equals(_l0.start);
          const depth = this._charactersCapsule.radius - dist;
          const normal = segPoint.sub(triPoint).normalize();
          _l0.start.addScaledVector(normal, depth);
          _l0.end.addScaledVector(normal, depth);
          if (isStart && normal.y > 0) {
            tri.getNormal(_v2);
            if (_v2.y > this._floorDetectInclination) {
              this._characters._localObject.isOnFloor = true;
            }
          }
        }
        return false;
      },
    };

    this._initializeGeometry(options);
  }

  _initializeGeometry(options: CollisionPhysicsOptions): void {
    const worker = new Worker(new URL('../workers/bvhWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (
      event: MessageEvent<{ serialized: SerializedBVH; position: Float32Array }>
    ) => {
      const { serialized, position } = event.data;
      const geo = new BufferGeometry() as BufferGeometry & { boundsTree?: MeshBVH };
      geo.setAttribute('position', new BufferAttribute(position, 3));
      if (serialized.index) {
        geo.setIndex(new BufferAttribute(serialized.index as unknown as ArrayLike<number>, 1));
      }
      geo.computeBoundingBox();
      geo.boundsTree = MeshBVH.deserialize(serialized, geo, { setIndex: true });
      this._geometry = geo;
      this._collider = new Collider(geo);
      worker.terminate();
      options.onCollisionsReady?.();
    };

    const mesh = this._colliderMesh;
    mesh.updateMatrixWorld(true);
    worker.postMessage({
      position: mesh.geometry.attributes.position.array,
      index: mesh.geometry.index ? mesh.geometry.index.array : null,
      matrixWorld: mesh.matrixWorld.elements,
    });
  }

  _update(moveVec: Vector3, rotLerp: number): void {
    const localObj = this._characters._localObject;
    this._isMoving = moveVec.length() > 1e-5;

    if (this._isMoving) {
      // Transform input vector relative to horizontal camera perspective
      const cam = this._characters._camera;
      if (cam) {
        const camTarget =
          (cam as unknown as { baseTarget?: Vector3 }).baseTarget ||
          (cam as unknown as { _panTarget?: Vector3 })._panTarget ||
          localObj.position;
        const fwdX = camTarget.x - cam.position.x;
        const fwdZ = camTarget.z - cam.position.z;
        const fwdLen = Math.hypot(fwdX, fwdZ) || 1;
        const camFwdX = fwdX / fwdLen;
        const camFwdZ = fwdZ / fwdLen;
        const camLeftX = camFwdZ;
        const camLeftZ = -camFwdX;

        const worldX = camFwdX * moveVec.z + camLeftX * moveVec.x;
        const worldZ = camFwdZ * moveVec.z + camLeftZ * moveVec.x;
        moveVec.x = worldX;
        moveVec.z = worldZ;
      }

      moveVec.multiplyScalar(this._positionForce);
      localObj.acceleration.x += moveVec.x;
      localObj.acceleration.z += moveVec.z;
      _s0.setFromVector3(moveVec);
      const targetTheta = _s0.theta + Math.PI;
      const dirLerp = math.lerpCoefFPS(this._directionLerp);
      localObj.targetSpherical.theta = math.lerp(
        localObj.targetSpherical.theta,
        math.getShortestRotationAngle(localObj.spherical.theta, targetTheta),
        dirLerp
      );
      localObj.targetSpherical.phi = math.lerp(
        localObj.targetSpherical.phi,
        math.getShortestRotationAngle(localObj.spherical.phi, math.HALF_PI),
        dirLerp
      );
    }

    if (!localObj.isOnFloor) {
      localObj.acceleration.y += this._gravity;
    }

    localObj.spherical.theta = math.lerp(localObj.spherical.theta, localObj.targetSpherical.theta, rotLerp);
    localObj.spherical.phi = math.lerp(localObj.spherical.phi, localObj.targetSpherical.phi, rotLerp);
    quaternionFromSpherical(localObj.spherical, localObj.quaternion);

    const ratio = math.ratioFPS();
    localObj.velocity.add(localObj.acceleration.multiplyScalar(ratio));
    const substeps = Math.max(Math.round(ratio * this._substeps), 3);
    localObj.velocity.clampLength(0, substeps * this._charactersCapsule.radius * 0.9);
    localObj.isOnFloor = false;

    for (let i = 0, stepDt = ratio / substeps; i < substeps; i++) {
      this._substep(stepDt);
    }

    const damp = math.frictionFPS(this._charDamp);
    localObj.velocity.multiplyScalar(damp);
    localObj.velocityHorizontal = _v0.copy(localObj.velocity).setY(0).length();
    localObj.acceleration.setScalar(0);

    if (localObj.velocityHorizontal > this._rotVelocityMin) {
      _s0.setFromVector3(_v0);
      localObj.targetSpherical.theta = math.lerpFPS(
        localObj.targetSpherical.theta,
        math.getShortestRotationAngle(localObj.targetSpherical.theta, _s0.theta + Math.PI),
        this._directionLerp *
          math.fit(localObj.velocityHorizontal, this._rotVelocityMin, this._rotVelocityMax, 0, 1)
      );
    }

    this._rayCaster.set(_v0.copy(localObj.position).add(_v1.set(0, 1e-3, 0)), BASE_DOWN);
    const hit = this._collider ? this._rayCaster.intersectObject(this._collider)[0] : undefined;
    let groundDist = hit ? hit.distance : Infinity;

    if (globalInfiniteGroundSampler) {
      const infHit = globalInfiniteGroundSampler(localObj.position.x, localObj.position.z);
      if (infHit && infHit.active) {
        const dy = localObj.position.y - infHit.height;
        if (dy >= -0.05 && dy < groundDist) {
          groundDist = Math.max(0, dy);
        }
      }
    }

    const isInAir = groundDist > 0.2;

    this._detectJump(localObj, isInAir);
    this._updateNearestVerticalPoint(hit);

    if (this._checkFalling && localObj.position.y < -15) {
      this._characters.snap(localObj.initialPosition.toArray());
    }
  }

  _substep(dt: number): void {
    const localObj = this._characters._localObject;
    _v0.copy(localObj.velocity).multiplyScalar(dt);
    localObj.position.add(_v0);
    localObj.updateMatrix();

    _l0.copy(this._charactersCapsule.segment);
    _l0.start.y += this._charactersCapsule.radius;
    _l0.end.y += this._charactersCapsule.radius;
    _l0.start.applyMatrix4(localObj.matrix);
    _l0.end.applyMatrix4(localObj.matrix);
    _l1.copy(_l0);

    _b.makeEmpty();
    _b.expandByPoint(_l0.start);
    _b.expandByPoint(_l0.end);
    _b.min.addScalar(-this._charactersCapsule.radius);
    _b.max.addScalar(this._charactersCapsule.radius);

    this._geometry?.boundsTree?.shapecast(this._shapecastFuncs);

    const delta = _v0;
    delta.subVectors(_l0.start, _l1.start);
    const len = Math.max(0, delta.length() - 1e-5 * dt);
    delta.normalize();
    localObj.position.addScaledVector(delta, len);
    localObj.velocity.addScaledVector(delta, -delta.dot(localObj.velocity));

    if (globalInfiniteGroundSampler) {
      const infHit = globalInfiniteGroundSampler(
        localObj.position.x,
        localObj.position.z,
        _vGroundNormal
      );
      if (infHit && infHit.active && localObj.position.y <= infHit.height + 0.08) {
        localObj.position.y = Math.max(localObj.position.y, infHit.height);
        if (localObj.velocity.y < 0) {
          localObj.velocity.y = 0;
        }
        if (_vGroundNormal.y > this._floorDetectInclination) {
          localObj.isOnFloor = true;
        }
      }
    }

    if (globalInfiniteObstaclePush) {
      globalInfiniteObstaclePush(localObj.position, this._charactersCapsule.radius);
    }
  }

  _detectJump(localObj: PhysicsCharacterHost['_localObject'], isInAir: boolean): void {
    if (this._prevIsOnFloor !== localObj.isOnFloor) {
      if (!this._prevIsOnFloor) {
        this._prevIsOnFloor = true;
        localObj.userData.a = 0;
      } else {
        const t = renderInfo.time;
        if (this._prevIsOnFloorTime === -1) {
          this._prevIsOnFloorTime = t;
        } else if (t - this._prevIsOnFloorTime > 0.045 && isInAir) {
          this._prevIsOnFloor = false;
          this._prevIsOnFloorTime = -1;
          localObj.userData.a = 1;
        }
      }
    } else {
      this._prevIsOnFloorTime = -1;
    }

    if (!this._prevIsOnFloor) {
      if (!isInAir && localObj.userData.a === 1) {
        localObj.userData.a = 0;
      }
      if (isInAir && localObj.userData.a === 0) {
        localObj.userData.a = 1;
      }
    }

    if (localObj.jumpRequested && localObj.isOnFloor) {
      localObj.jumpRequested = false;
      localObj.velocity.y += this._jumpForce;
    }
  }

  _updateNearestVerticalPoint(hit?: import('three').Intersection): void {
    if (!hit || !hit.face) {
      this._nearestVerticalPoint = -1;
      return;
    }
    const face = hit.face;
    const posAttr = this._colliderMesh.geometry.attributes.position;
    const da = _v0.fromBufferAttribute(posAttr, face.a).distanceToSquared(hit.point);
    const db = _v0.fromBufferAttribute(posAttr, face.b).distanceToSquared(hit.point);
    const dc = _v0.fromBufferAttribute(posAttr, face.c).distanceToSquared(hit.point);

    let nearest = face.a;
    if (db < da && db < dc) nearest = face.b;
    if (dc < da && dc < db) nearest = face.c;
    this._nearestVerticalPoint = nearest;
  }
}
