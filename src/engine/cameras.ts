import {
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Spherical,
  Vector2,
  Vector3,
} from 'three';
import { client } from './client';
import { events } from './events';
import { globalUniforms } from './globals';
import { getActiveTouches, TouchTracker, touches } from './input';
import { math } from './math';
import { noises } from './noises';

const _v0 = new Vector3();
const _v1 = new Vector3();
const _m0 = new Matrix4();
const _s0 = new Spherical();
const HALF_PI = Math.PI * 0.5;
const EPS = 1e-6;
const ZERO_V2 = new Vector2();

const CAMERA_TYPE = {
  PERSPECTIVE: 1,
  ORTHOGRAPHIC: 2,
} as const;

const CAMERA_SIZING = {
  SCREEN: 1,
  CUSTOM: 2,
} as const;

const BASE_NEAR = 0.1;
const BASE_FAR = 1000;
const BASE_Z = 6;

export interface BaseCameraInstance {
  isBaseCamera: boolean;
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
  isOrbitCamera?: boolean;
  isFollowCamera?: boolean;
  position: Vector3;
  quaternion: Quaternion;
  up: Vector3;
  matrix: Matrix4;
  matrixWorld: Matrix4;
  matrixWorldInverse: Matrix4;
  projectionMatrix: Matrix4;
  zoom: number;
  near: number;
  far: number;
  aspect: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  target: Vector3;
  basePosition: Vector3;
  baseTarget: Vector3;
  baseUp: Vector3;
  displacement: { position: Vector2; target: Vector2; rotation: number };
  lerpPosition: number;
  lerpTarget: number;
  lerpRotation: number;
  shake: Vector3;
  shakeSpeed: Vector3;
  touchAmount: number;
  resetOnTouch: boolean;
  updateProjectionMatrix(): void;
  _update(): void;
  _resize(): void;
  setCustomSize(w: number, h: number): void;
}

type CameraConstructor = new (...args: number[]) => PerspectiveCamera;

export function baseCamera(typeName: 'perspective' | 'orthographic' = 'perspective') {
  const camType = CAMERA_TYPE[typeName.toUpperCase() as 'PERSPECTIVE' | 'ORTHOGRAPHIC'];
  const BaseThreeCamera = (
    camType === CAMERA_TYPE.PERSPECTIVE ? PerspectiveCamera : OrthographicCamera
  ) as unknown as CameraConstructor;

  return class extends BaseThreeCamera {
    isBaseCamera = true;
    _sizing: number = CAMERA_SIZING.SCREEN;
    _size = new Vector2(client.screen.w, client.screen.h);
    _firstUpdate = true;
    _prevSize = new Vector2(client.screen.w, client.screen.h);
    _prevPosition = new Vector3();
    _prevTarget = new Vector3();
    _prevUp = new Vector3();
    _additionalSphericalPosition = new Spherical();
    _additionalSphericalTarget = new Spherical();
    target = new Vector3();
    basePosition = new Vector3(0, 0, BASE_Z);
    baseTarget = new Vector3();
    baseUp = new Vector3(0, 1, 0);
    displacement = { position: new Vector2(), target: new Vector2(), rotation: 0 };
    lerpPosition = 0.035;
    lerpTarget = 0.035;
    lerpRotation = 0.035;
    shake = new Vector3();
    shakeSpeed = new Vector3(1, 1, 1);
    touchAmount = 1;
    resetOnTouch = true;

    constructor(..._args: any[]) {
      super(
        ...(camType === CAMERA_TYPE.PERSPECTIVE
          ? [45, client.screen.w / client.screen.h, BASE_NEAR, BASE_FAR]
          : [
              client.screen.w * -0.5,
              client.screen.w * 0.5,
              client.screen.h * 0.5,
              client.screen.h * -0.5,
              BASE_NEAR,
              BASE_FAR,
            ])
      );
    }

    _update(): void {
      if (this._firstUpdate) {
        this._firstUpdate = false;
        this.position.copy(this.basePosition);
        this.target.copy(this.baseTarget);
        this.up.copy(this.baseUp);
      }

      const touch0 = touches[0];
      const resetTouch = this.resetOnTouch && touch0?.currentInput === 'touch' && !touch0.touching;
      const mult = resetTouch ? 0.5 : 1;
      const tx = math.fit(resetTouch || !touch0 ? 0 : touch0.position11.x, -1, 1, -HALF_PI, HALF_PI) * this.touchAmount;
      const ty = math.fit(resetTouch || !touch0 ? 0 : touch0.position11.y, 1, -1, -HALF_PI, HALF_PI) * this.touchAmount;

      _v0.copy(this.basePosition).sub(this.baseTarget);
      if (this.displacement.position.equals(ZERO_V2)) {
        this.position.copy(this.basePosition);
        this._additionalSphericalPosition.set(1, 0, 0);
      } else {
        this._additionalSphericalPosition.theta = math.lerpFPS(
          this._additionalSphericalPosition.theta,
          tx * this.displacement.position.x,
          this.lerpPosition * mult
        );
        this._additionalSphericalPosition.phi = math.lerpFPS(
          this._additionalSphericalPosition.phi,
          ty * this.displacement.position.y,
          this.lerpPosition * mult
        );
        _s0.setFromVector3(_v0);
        _s0.theta += this._additionalSphericalPosition.theta;
        _s0.phi = math.clamp(_s0.phi + this._additionalSphericalPosition.phi, EPS, Math.PI - EPS);
        _v0.setFromSpherical(_s0);
        this.position.copy(this.baseTarget).add(_v0);
      }

      _v0.copy(this.baseTarget).sub(this.basePosition);
      if (this.displacement.target.equals(ZERO_V2) && this.shake.x === 0 && this.shake.y === 0) {
        this.target.copy(this.baseTarget);
        this._additionalSphericalTarget.set(1, 0, 0);
      } else {
        this._additionalSphericalTarget.theta = math.lerpFPS(
          this._additionalSphericalTarget.theta,
          tx * this.displacement.target.x,
          this.lerpTarget * mult
        );
        this._additionalSphericalTarget.phi = math.lerpFPS(
          this._additionalSphericalTarget.phi,
          ty * this.displacement.target.y,
          this.lerpTarget * mult
        );
        const shakeX =
          this.shake.x === 0
            ? 0
            : noises.sineNoise1(12.23, 3.44, -3.234 + globalUniforms.time.value * this.shakeSpeed.x) *
              this.shake.x *
              this.touchAmount;
        const shakeY =
          this.shake.y === 0
            ? 0
            : noises.sineNoise1(-2.45, 4.789, 7.343 + globalUniforms.time.value * this.shakeSpeed.y) *
              this.shake.y *
              this.touchAmount;
        _s0.setFromVector3(_v0);
        _s0.theta += this._additionalSphericalTarget.theta + shakeX;
        _s0.phi = math.clamp(_s0.phi + this._additionalSphericalTarget.phi + shakeY, EPS, Math.PI - EPS);
        _v0.setFromSpherical(_s0);
        this.target.copy(this.basePosition).add(_v0);
      }

      if (this.displacement.rotation === 0 && this.shake.z === 0) {
        this.up.copy(this.baseUp);
      } else {
        _v0.copy(this.basePosition).sub(this.baseTarget);
        if (_v0.lengthSq() === 0) _v0.z = 1;
        _v0.normalize();
        _v1.crossVectors(this.baseUp, _v0);
        if (_v1.lengthSq() === 0) {
          if (Math.abs(this.baseUp.z) === 1) _v0.x += 1e-4;
          else _v0.z += 1e-4;
          _v0.normalize();
          _v1.crossVectors(this.baseUp, _v0);
        }
        _v1.normalize();
        const shakeZ =
          this.shake.z === 0
            ? 0
            : noises.sineNoise1(23.434, -1.565, 8.454 + globalUniforms.time.value * this.shakeSpeed.z) *
              this.shake.z *
              this.touchAmount;
        const velX = touch0 ? touch0.velocity.x : 0;
        _v1.multiplyScalar(this.displacement.rotation * velX * this.touchAmount + shakeZ);
        _v0.copy(this.baseUp).add(_v1).normalize();
        this.up.lerp(_v0, math.lerpCoefFPS(this.lerpRotation * mult)).normalize();
      }

      if (
        !this.position.equals(this._prevPosition) ||
        !this.target.equals(this._prevTarget) ||
        !this.up.equals(this._prevUp)
      ) {
        this._prevPosition.copy(this.position);
        this._prevTarget.copy(this.target);
        this._prevUp.copy(this.up);
        _m0.lookAt(this.position, this.target, this.up);
        this.quaternion.setFromRotationMatrix(_m0);
      }
    }

    _resize(): void {
      if (this._sizing === CAMERA_SIZING.SCREEN) {
        this._size.set(client.screen.w, client.screen.h);
      }
      if (!this._prevSize.equals(this._size)) {
        this._prevSize.copy(this._size);
        if (this.isPerspectiveCamera) {
          this.aspect = this._size.x / this._size.y;
        } else {
          const halfW = this._size.x * 0.5;
          const halfH = this._size.y * 0.5;
          const ortho = this as unknown as OrthographicCamera;
          ortho.left = -halfW;
          ortho.right = halfW;
          ortho.top = halfH;
          ortho.bottom = -halfH;
        }
        this.updateProjectionMatrix();
      }
    }

    setCustomSize(w: number, h: number): void {
      this._sizing = CAMERA_SIZING.CUSTOM;
      this._size.set(w, h);
    }
  };
}

export function createCamera(typeName: 'perspective' | 'orthographic' = 'perspective') {
  const CamClass = baseCamera(typeName);
  return new CamClass();
}

const STATE = {
  NONE: -1,
  ROTATE: 0,
  DOLLY: 1,
  PAN: 2,
  DOLLY_PAN: 3,
  DOLLY_ROTATE: 4,
} as const;

const TOUCH_ACTIONS = {
  NONE: -1,
  ROTATE: 0,
  PAN: 1,
  DOLLY_PAN: 2,
  DOLLY_ROTATE: 3,
} as const;

const MAGIC_NUMBER_DOLLY_MULTIPLIER = 0.02;
const ORBIT_EPS = 1e-6;
const _v2Orbit = new Vector2();
const _v3Orbit = new Vector3();

type BaseCamClass = new (...args: any[]) => InstanceType<ReturnType<typeof baseCamera>>;

export function orbitCamera<T extends BaseCamClass>(BaseCam: T) {
  return class extends BaseCam {
    isOrbitCamera = true;
    enabled = true;
    buttons = { ROTATE: 0, DOLLY: 1, PAN: 2 };
    touches = { ONE: TOUCH_ACTIONS.ROTATE, TWO: TOUCH_ACTIONS.DOLLY_PAN };
    enableRotate = true;
    rotateSpeed = 1;
    lerpRotate = 0.25;
    minAzimuthAngle = -Infinity;
    maxAzimuthAngle = Infinity;
    minPolarAngle = 0;
    maxPolarAngle = Math.PI;
    autoRotate = false;
    autoRotateSpeed = 2;
    enableZoom = true;
    zoomSpeed = 1;
    zoomSpeedWheel = 0.05;
    lerpZoom = 0.1;
    minDistance = 0;
    maxDistance = Infinity;
    minZoom = 0;
    maxZoom = Infinity;
    enablePan = true;
    panSpeed = 1;
    lerpPan = 0.25;
    touchResetPan = true;

    _state: number = STATE.NONE;
    _spherical = new Spherical();
    _sphericalTarget = new Spherical();
    _sphericalDelta = new Spherical();
    _panTarget = new Vector3();
    _panDelta = new Vector3();
    _zoomTarget = 1;
    _zoomDelta = 1;
    _multiTouchDistance = 0;
    _multiTouchPosition = new Vector2();

    constructor(..._args: any[]) {
      super();
      this.displacement.position.setScalar(0);
      this.displacement.target.setScalar(0);
      this.displacement.rotation = 0;
      this.lerpPosition = 1;
      this.lerpTarget = 1;
      this.lerpRotation = 1;

      events.on('touch_start', this._touchStart, this);
      events.on('touch_drag', this._touchDrag, this);
      events.on('touch_end', this._touchEnd, this);
      events.on('touch2_start', this._touchStart, this);
      events.on('touch2_drag', this._touchDrag, this);
      events.on('touch2_end', this._touchEnd, this);
      events.on('wheel', this._wheel, this);
      events.on('pointer_lock_move', this._onPointerLockMove, this);
    }

    _onPointerLockMove(dx: number, dy: number): void {
      if (!this.enabled || !this.enableRotate) return;
      _v2Orbit.set(dx, dy);
      this._handleRotateMove({ delta: _v2Orbit });
    }

    override _update(): void {
      if (this._firstUpdate) this.snap();

      if (this.autoRotate) {
        this._sphericalTarget.theta -= ((2 * Math.PI) / 60 / 60) * this.autoRotateSpeed * math.ratioFPS();
      }

      this._sphericalTarget.theta += this._sphericalDelta.theta;
      this._sphericalTarget.phi += this._sphericalDelta.phi;
      this._sphericalTarget.radius *= this._sphericalDelta.radius;

      this._sphericalTarget.theta = math.clamp(
        this._sphericalTarget.theta,
        this.minAzimuthAngle,
        this.maxAzimuthAngle
      );
      this._sphericalTarget.phi = math.clamp(
        this._sphericalTarget.phi,
        Math.max(ORBIT_EPS, this.minPolarAngle),
        Math.min(Math.PI - ORBIT_EPS, this.maxPolarAngle)
      );
      this._sphericalTarget.radius = math.clamp(
        this._sphericalTarget.radius,
        this.minDistance,
        this.maxDistance
      );

      this._panTarget.add(this._panDelta);
      this._zoomTarget = math.clamp(this._zoomTarget * this._zoomDelta, this.minZoom, this.maxZoom);

      this._sphericalDelta.set(1, 0, 0);
      this._panDelta.setScalar(0);
      this._zoomDelta = 1;

      const rotCoef = math.lerpCoefFPS(this.lerpRotate);
      this._spherical.theta = math.lerp(this._spherical.theta, this._sphericalTarget.theta, rotCoef);
      this._spherical.phi = math.lerp(this._spherical.phi, this._sphericalTarget.phi, rotCoef);
      this._spherical.radius = math.lerp(
        this._spherical.radius,
        this._sphericalTarget.radius,
        math.lerpCoefFPS(this.lerpZoom)
      );

      this.baseTarget.lerp(this._panTarget, math.lerpCoefFPS(this.lerpPan));
      _v3Orbit.setFromSpherical(this._spherical);
      this.basePosition.copy(this.baseTarget).add(_v3Orbit);

      if (!this.isPerspectiveCamera) {
        const nextZoom = math.lerp(this.zoom, this._zoomTarget, math.lerpCoefFPS(this.lerpZoom));
        if (nextZoom !== this.zoom) {
          this.zoom = nextZoom;
          this.updateProjectionMatrix();
        }
      }

      super._update();
    }

    _handleRotateMove(e: { delta: Vector2 }): void {
      _v2Orbit.copy(e.delta).multiplyScalar(this.rotateSpeed);
      this._sphericalDelta.theta -= (2 * Math.PI * _v2Orbit.x) / client.screen.h;
      this._sphericalDelta.phi -= (2 * Math.PI * _v2Orbit.y) / client.screen.h;
    }

    _handleDollyMove(e: { delta: { y: number }; isPinching?: boolean }, isWheel = false): void {
      let deltaY = e.delta.y;
      if (isWheel) {
        deltaY *= MAGIC_NUMBER_DOLLY_MULTIPLIER * this.zoomSpeedWheel * (e.isPinching ? 10 : 1);
      } else {
        deltaY /= MAGIC_NUMBER_DOLLY_MULTIPLIER * client.screen.h;
      }

      const scale = Math.pow(0.95, this.zoomSpeed * Math.abs(deltaY));
      if (this.isPerspectiveCamera) {
        if (deltaY < 0) this._sphericalDelta.radius *= scale;
        else if (deltaY > 0) this._sphericalDelta.radius /= scale;
      } else {
        if (deltaY < 0) this._zoomDelta /= scale;
        else if (deltaY > 0) this._zoomDelta *= scale;
      }
    }

    _handlePanMove(e: { delta: Vector2 }): void {
      _v2Orbit.copy(e.delta).multiplyScalar(this.panSpeed);
      if (this.isPerspectiveCamera) {
        _v3Orbit.copy(this.basePosition).sub(this.baseTarget);
        let targetDist = _v3Orbit.length();
        targetDist *= Math.tan(((this.fov / 2) * Math.PI) / 180);
        this._panLeft((2 * _v2Orbit.x * targetDist) / client.screen.h, this.matrix);
        this._panUp((2 * _v2Orbit.y * targetDist) / client.screen.h, this.matrix);
      } else {
        const ortho = this as unknown as OrthographicCamera;
        this._panLeft((_v2Orbit.x * (ortho.right - ortho.left)) / this.zoom / client.screen.w, this.matrix);
        this._panUp((_v2Orbit.y * (ortho.top - ortho.bottom)) / this.zoom / client.screen.h, this.matrix);
      }
    }

    _panLeft(dist: number, matrix: Matrix4): void {
      _v3Orbit.setFromMatrixColumn(matrix, 0);
      _v3Orbit.multiplyScalar(-dist);
      this._panDelta.add(_v3Orbit);
    }

    _panUp(dist: number, matrix: Matrix4): void {
      _v3Orbit.setFromMatrixColumn(matrix, 1);
      _v3Orbit.multiplyScalar(dist);
      this._panDelta.add(_v3Orbit);
    }

    _getTouchesDistance(a: TouchTracker, b: TouchTracker): number {
      return _v2Orbit.copy(a.position).sub(b.position).length();
    }

    _getTouchesMiddle(a: TouchTracker, b: TouchTracker): Vector2 {
      return _v2Orbit.copy(a.position).add(b.position).multiplyScalar(0.5);
    }

    _handleMultitouchMove(): void {
      const active = getActiveTouches();
      if (active.length < 2) return;
      if (this.enableZoom) {
        const dist = this._getTouchesDistance(active[0], active[1]);
        this._handleDollyMove({ delta: { y: this._multiTouchDistance - dist } });
        this._multiTouchDistance = dist;
      }
      const mid = this._getTouchesMiddle(active[0], active[1]);
      if (this.enablePan && this._state === STATE.DOLLY_PAN) {
        this._handlePanMove({ delta: mid.sub(this._multiTouchPosition) });
      } else if (this.enableRotate && this._state === STATE.DOLLY_ROTATE) {
        this._handleRotateMove({ delta: mid.sub(this._multiTouchPosition) });
      }
      this._multiTouchPosition.copy(this._getTouchesMiddle(active[0], active[1]));
    }

    _wheel(e: { delta: Vector2; isPinching: boolean }): void {
      if (!this.enabled || !this.enableZoom) return;
      if (this._state !== STATE.NONE && this._state !== STATE.ROTATE) return;
      this._handleDollyMove(e, true);
    }

    _touchStart(e: TouchTracker): void {
      if (!this.enabled) return;
      if (e.currentInput === 'mouse') {
        if (e.button === this.buttons.ROTATE) {
          if (!this.enableRotate) return;
          this._state = STATE.ROTATE;
        } else if (e.button === this.buttons.DOLLY || e.button === this.buttons.PAN) {
          if (!this.enablePan) return;
          this._state = STATE.PAN;
        }
      } else {
        const active = getActiveTouches();
        if (active.length === 1) {
          if (this.touches.ONE === TOUCH_ACTIONS.ROTATE) {
            if (!this.enableRotate) return;
            this._state = STATE.ROTATE;
          } else if (this.touches.ONE === TOUCH_ACTIONS.PAN) {
            if (!this.enablePan) return;
            this._state = STATE.PAN;
          }
        } else if (active.length === 2) {
          if (this.touches.TWO === TOUCH_ACTIONS.DOLLY_PAN) {
            if (!this.enableZoom && !this.enablePan) return;
            this._state = STATE.DOLLY_PAN;
            this._multiTouchDistance = this._getTouchesDistance(active[0], active[1]);
            this._multiTouchPosition.copy(this._getTouchesMiddle(active[0], active[1]));
          } else if (this.touches.TWO === TOUCH_ACTIONS.DOLLY_ROTATE) {
            if (!this.enableZoom && !this.enableRotate) return;
            this._state = STATE.DOLLY_ROTATE;
            this._multiTouchDistance = this._getTouchesDistance(active[0], active[1]);
            this._multiTouchPosition.copy(this._getTouchesMiddle(active[0], active[1]));
          }
        }
      }
    }

    _touchDrag(e: TouchTracker): void {
      if (!this.enabled) return;
      if (this._state === STATE.ROTATE) {
        if (!this.enableRotate) return;
        this._handleRotateMove(e);
      } else if (this._state === STATE.PAN) {
        if (!this.enablePan) return;
        this._handlePanMove(e);
      } else if (this._state === STATE.DOLLY_PAN) {
        if (!this.enableZoom && !this.enablePan) return;
        this._handleMultitouchMove();
      } else if (this._state === STATE.DOLLY_ROTATE) {
        if (!this.enableZoom && !this.enableRotate) return;
        this._handleMultitouchMove();
      }
    }

    _touchEnd(e: TouchTracker): void {
      if (!this.enabled) return;
      if (this.touchResetPan) {
        this._state = STATE.NONE;
      } else if (e.currentInput === 'mouse') {
        this._state = STATE.NONE;
      } else {
        this._touchStart(e);
      }
    }

    snap(): void {
      _v3Orbit.copy(this.basePosition).sub(this.baseTarget);
      this._spherical.setFromVector3(_v3Orbit);
      this._sphericalTarget.copy(this._spherical);
      this._sphericalDelta.set(1, 0, 0);
      this._panTarget.copy(this.baseTarget);
      this._panDelta.setScalar(0);
      this._zoomTarget = this.zoom;
      this._zoomDelta = 1;
    }

    enable(): void {
      this.enabled = true;
    }

    disable(): void {
      this.enabled = false;
      this._state = STATE.NONE;
    }

    dispose(): void {
      events.off('touch_start', this._touchStart, this);
      events.off('touch_drag', this._touchDrag, this);
      events.off('touch_end', this._touchEnd, this);
      events.off('touch2_start', this._touchStart, this);
      events.off('touch2_drag', this._touchDrag, this);
      events.off('touch2_end', this._touchEnd, this);
      events.off('wheel', this._wheel, this);
      events.off('pointer_lock_move', this._onPointerLockMove, this);
    }
  };
}

export function createOrbitCamera(typeName: 'perspective' | 'orthographic' = 'perspective') {
  const BaseCam = baseCamera(typeName);
  const OrbitCam = orbitCamera(BaseCam);
  return new OrbitCam();
}

const _q0Follow = new Quaternion();
const _UP = new Vector3(0, 1, 0);
const _v0Follow = new Vector3();
const _v1Follow = new Vector3();

export interface FollowTargetCharacter {
  _camera: unknown;
  _localObject: {
    position: Vector3;
    spherical: Spherical;
    targetSpherical: Spherical;
  };
  _collisionPhysics: {
    _canFly: boolean;
    _isMoving: boolean;
    _collider: import('three').Object3D | null;
    _rayCaster: import('three').Raycaster;
    _charactersCapsule: { radius: number };
  };
}

type OrbitCamClass = new (...args: any[]) => InstanceType<ReturnType<typeof orbitCamera>>;

export function followCamera<T extends OrbitCamClass>(OrbitCam: T) {
  return class extends OrbitCam {
    isFollowCamera = true;
    _followedMesh: FollowTargetCharacter | null = null;
    _cameraCollisions = false;
    _cameraRotationLerp = 0.03;
    _cameraInactiveMultiplier = 0.025;
    _followedMeshDistance = 1;
    _followedMeshOffset = new Vector3();
    _panTargetOffset = new Vector3();
    _canFly = false;
    followSphericalZoom = 0;

    constructor(..._args: any[]) {
      super();
      this.displacement.position.set(0, 0);
      this.lerpPosition = 1;
      this.enableRotate = true;
      this.enablePan = false;
      this.enableZoom = false;
      this.lerpRotate = 0.25;
      this.lerpPan = client.device === 'mobile' ? 0.175 : 0.15;
      this.lerpZoom = 0.05;
      this.minPolarAngle = 0.25;
      this.maxPolarAngle = Math.PI * 0.62;
    }

    follow({
      mesh = null,
      relativeCameraPosition = new Vector3(0, 1, -2),
      lookatMeshOffset = new Vector3(),
      cameraCollisions = true,
      cameraRotationLerp = 0.03,
      cameraInactiveMultiplier = 0.025,
    }: {
      mesh?: FollowTargetCharacter | null;
      relativeCameraPosition?: Vector3;
      lookatMeshOffset?: Vector3;
      cameraCollisions?: boolean;
      cameraRotationLerp?: number;
      cameraInactiveMultiplier?: number;
    } = {}): void {
      if (!mesh) throw new Error('follow camera needs a mesh');
      if (this._firstUpdate) this._update();

      this._followedMesh = mesh;
      this._cameraCollisions = cameraCollisions;
      this._cameraRotationLerp = cameraRotationLerp;
      this._cameraInactiveMultiplier = cameraInactiveMultiplier;

      _v0Follow.copy(relativeCameraPosition);
      this._followedMeshDistance = _v0Follow.length();
      this._followedMeshOffset.copy(lookatMeshOffset);
      this._panTargetOffset.copy(lookatMeshOffset);
      this._panTarget.copy(this._followedMesh._localObject.position).add(this._followedMeshOffset);
      this.baseTarget.copy(this._panTarget);
      this.basePosition.copy(_v0Follow.add(this.baseTarget));
      this.snap();

      if (this._followedMesh._camera === this) {
        this._followedMesh._localObject.spherical.theta = this._spherical.theta;
        this._followedMesh._localObject.targetSpherical.theta = this._spherical.theta;
        if (this._followedMesh._collisionPhysics._canFly) {
          this._followedMesh._localObject.spherical.phi = this._spherical.phi;
          this._followedMesh._localObject.targetSpherical.phi = this._spherical.phi;
        }
      }
    }

    override _update(): void {
      if (this._followedMesh) {
        this._panTargetOffset.copy(this._followedMeshOffset);
        this._panTarget.copy(this._followedMesh._localObject.position).add(this._panTargetOffset);

        let occluded = false;
        if (this._cameraCollisions && this._followedMesh._collisionPhysics._collider) {
          this._followedMesh._collisionPhysics._rayCaster.set(
            this.baseTarget,
            _v0Follow.copy(this.basePosition).sub(this.baseTarget).normalize()
          );
          const hits = this._followedMesh._collisionPhysics._rayCaster.intersectObject(
            this._followedMesh._collisionPhysics._collider
          );
          if (hits.length > 0) {
            const hit = hits[0];
            if (hit.distance < this._followedMeshDistance) {
              occluded = true;
              this._sphericalTarget.radius = Math.max(
                this._followedMesh._collisionPhysics._charactersCapsule.radius * 1.25,
                hit.distance * 0.9
              );
            }
          }
        }
        if (!occluded) {
          this._sphericalTarget.radius = this._followedMeshDistance;
        }
        this._sphericalTarget.radius += this.followSphericalZoom;
      }

      super._update();
    }
  };
}

export function createFollowCamera(typeName: 'perspective' | 'orthographic' = 'perspective') {
  const BaseCam = baseCamera(typeName);
  const OrbitCam = orbitCamera(BaseCam);
  const FollowCam = followCamera(OrbitCam);
  return new FollowCam();
}

export type FollowCameraInstance = ReturnType<typeof createFollowCamera>;
