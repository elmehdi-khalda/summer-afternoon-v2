import { Camera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { client, toGameViewportCoords, tryLockLandscapeOrientation } from './client';
import { events, gsap } from './events';
import { math } from './math';

export const touches: TouchTracker[] = [];
const CLICK_DISTANCE = 15;
const CLICK_TIME = 0.75;
const VELOCITY_FRICTION = 0.95;
const _v1 = new Vector2();
const _coordTmp = { x: 0, y: 0 };

let pointerLockTarget: HTMLElement | null = null;
let pointerLockInitialized = false;

export function isPointerLocked(): boolean {
  return Boolean(document.pointerLockElement);
}

export function requestGamePointerLock(): void {
  if (!pointerLockTarget || document.pointerLockElement === pointerLockTarget) return;
  try {
    const maybePromise = pointerLockTarget.requestPointerLock?.() as unknown as Promise<void> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
    }
  } catch {
    // Ignore pointer lock rejection in restricted contexts
  }
}

export function exitGamePointerLock(): void {
  if (!document.pointerLockElement) return;
  try {
    document.exitPointerLock?.();
  } catch {
    // Ignore
  }
}

function initPointerLockListeners(): void {
  if (pointerLockInitialized) return;
  pointerLockInitialized = true;

  document.addEventListener('pointerlockchange', () => {
    const locked = Boolean(document.pointerLockElement);
    document.documentElement.classList.toggle('pointer-locked', locked);
    events.emit('pointer_lock_change', locked);
  });

  document.addEventListener('pointerlockerror', () => {
    document.documentElement.classList.remove('pointer-locked');
  });

  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (!document.pointerLockElement) return;
    if (e.movementX === 0 && e.movementY === 0) return;
    events.emit('pointer_lock_move', e.movementX, e.movementY);
  });
}

export class TouchTracker {
  touches = touches;
  finger: number;
  touchID: number | false = false;
  eventID: string;
  currentInput: 'mouse' | 'touch';
  button = 0;
  touching = false;
  position: Vector2;
  position01 = new Vector2(0.5, 0.5);
  position11 = new Vector2();
  delta = new Vector2();
  delta11 = new Vector2();
  dragged = new Vector2();
  dragged11 = new Vector2();
  velocity = new Vector2();
  swipeVelocity = new Vector2();
  _start: Vector2;
  _start01: Vector2;
  _last: Vector2;
  _last01: Vector2;
  _startTime = 0;
  _boundTouchStart: (e: PointerEvent) => void;
  _boundTouchMove: (e: PointerEvent) => void;
  _boundTouchEnd: (e: PointerEvent) => void;

  constructor(finger = 0) {
    this.finger = finger;
    this.eventID = this.finger === 0 ? 'touch' : `touch${this.finger + 1}`;
    this.currentInput = this.finger === 0 ? 'mouse' : 'touch';
    this.position = new Vector2(client.screen.w * 0.5, client.screen.h * 0.5);
    this._start = this.position.clone();
    this._start01 = this.position01.clone();
    this._last = this.position.clone();
    this._last01 = this.position01.clone();
    this._boundTouchStart = this._onTouchStart.bind(this);
    this._boundTouchMove = this._onTouchMove.bind(this);
    this._boundTouchEnd = this._onTouchEnd.bind(this);
    events.on('webgl_prerender', this._updateVelocity, this);
  }

  _onTouchStart(e: PointerEvent): void {
    this.touching = true;
    this._startTime = gsap.ticker.time;
    this._updatePosition(e);
    this._saveLastPosition();
    this._updateDelta();
    this._saveStartPosition();
    this._updateDrag();
    events.emit(`${this.eventID}_start`, this);
  }

  _onTouchMove(e: PointerEvent): void {
    this._updatePosition(e);
    this._updateDelta();
    events.emit(`${this.eventID}_move`, this);
    if (this.touching) {
      this._updateDrag();
      events.emit(`${this.eventID}_drag`, this);
    }
  }

  _onTouchEnd(e: PointerEvent): void {
    this._updatePosition(e);
    this._updateDelta();
    this._updateDrag();
    const wasTouching = this.touching;
    this.touching = false;
    if (!wasTouching) return;

    const elapsed = Math.max(0.001, gsap.ticker.time - this._startTime);
    this.swipeVelocity.copy(this.dragged).divideScalar(elapsed);
    events.emit(`${this.eventID}_end`, this);

    if (this.dragged.length() < CLICK_DISTANCE && elapsed < CLICK_TIME && e.type !== 'pointerout') {
      events.emit(`${this.eventID}_click`, this);
    }
  }

  _updatePosition(e: PointerEvent): void {
    toGameViewportCoords(e.clientX, e.clientY, _coordTmp);
    this.position.set(_coordTmp.x, _coordTmp.y);
    this.position01.copy(this.position);
    this.position01.x /= client.screen.w;
    this.position01.y /= client.screen.h;
    this.position01.y = 1 - this.position01.y;
    this.position11.copy(this.position01).multiplyScalar(2).subScalar(1);
    this.currentInput = e.pointerType === 'mouse' ? 'mouse' : 'touch';
    this.button = e.button;
  }

  _updateDrag(): void {
    this.dragged.copy(this.position).sub(this._start);
    this.dragged11.copy(this.position01).sub(this._start01);
  }

  _saveStartPosition(): void {
    this._start.copy(this.position);
    this._start01.copy(this.position01);
  }

  _updateDelta(): void {
    this.delta.copy(this.position).sub(this._last);
    this.delta11.copy(this.position01).sub(this._last01);
    this._saveLastPosition();
    _v1.copy(this.delta11).multiplyScalar(2);
    this.velocity.add(_v1);
  }

  _saveLastPosition(): void {
    this._last.copy(this.position);
    this._last01.copy(this.position01);
  }

  _updateVelocity(): void {
    this.velocity.multiplyScalar(math.frictionFPS(VELOCITY_FRICTION));
    this.velocity.clampScalar(-1, 1);
    if (this.velocity.length() < 0.001) {
      this.velocity.setScalar(0);
    }
  }
}

function getAvailableTouch(): TouchTracker | undefined {
  return touches.find((t) => t.touchID === false);
}

function findTouch(e: PointerEvent): TouchTracker | undefined {
  return touches.find((t) => t.touchID === e.pointerId);
}

export function getActiveTouches(): TouchTracker[] {
  return touches.filter((t) => t.touching);
}

function preventDefault(e: Event): void {
  e.preventDefault();
}

let allowTouchStart = false;
export function touchAllowsClickEvents(allow = false): void {
  allowTouchStart = allow;
}

export function initTouches({
  element = window,
  fingers = 2,
  contextMenu = false,
}: {
  element?: HTMLElement | Window;
  fingers?: number;
  contextMenu?: boolean;
} = {}): void {
  const isCanvas = element instanceof HTMLCanvasElement;
  if (element instanceof HTMLElement) {
    pointerLockTarget = element;
  }
  initPointerLockListeners();

  for (let i = 0; i < fingers; i++) {
    touches.push(new TouchTracker(i));
  }

  if (element instanceof HTMLElement) {
    element.style.touchAction = 'none';
    if (isCanvas) {
      element.style.userSelect = 'none';
    }
  }

  const onPointerDown = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.pointerType !== 'mouse') {
      tryLockLandscapeOrientation();
    }
    const tracker = getAvailableTouch();
    if (tracker) {
      if (isCanvas && getActiveTouches().length === 0) {
        (element as HTMLElement).setPointerCapture(pe.pointerId);
      }
      tracker.touchID = pe.pointerId;
      tracker._boundTouchStart(pe);
    }
  };

  const onPointerMove = (e: Event) => {
    const pe = e as PointerEvent;
    const tracker = findTouch(pe);
    if (tracker) {
      tracker._boundTouchMove(pe);
    } else if (pe.pointerType === 'mouse' && getActiveTouches().length === 0 && touches[0]) {
      touches[0]._boundTouchMove(pe);
    }
  };

  const onPointerEnd = (e: Event) => {
    const pe = e as PointerEvent;
    const tracker = findTouch(pe);
    if (tracker) {
      tracker._boundTouchEnd(pe);
      tracker.touchID = false;
      if (isCanvas && getActiveTouches().length === 0) {
        (element as HTMLElement).releasePointerCapture(pe.pointerId);
      }
    }
  };

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerEnd);
  element.addEventListener('pointerout', onPointerEnd);
  element.addEventListener('pointercancel', onPointerEnd);
  if (!contextMenu) {
    element.addEventListener('contextmenu', preventDefault);
  }
  element.addEventListener(
    'touchstart',
    (e: Event) => {
      if (!allowTouchStart) e.preventDefault();
    },
    { passive: false }
  );
  document.addEventListener('dblclick', (e) => {
    e.preventDefault();
  });
}

const WHEEL_FIREFOX_MULTIPLIER = 33;
const WHEEL_VELOCITY_FRICTION = 0.97;
const _v1Wheel = new Vector2();

export const wheel = {
  position: new Vector2(),
  delta: new Vector2(),
  velocity: new Vector2(),
  isPinching: false,
  _last: new Vector2(),
  _isFireFox: false,
  _isCanvas: true,

  _init(element: HTMLElement | Window): void {
    this._isFireFox = client.browser.name === 'firefox';
    this._isCanvas = element instanceof HTMLCanvasElement;
    element.addEventListener('wheel', this._onWheel.bind(this) as EventListener, { passive: false });
    events.on('webgl_prerender', this._updateVelocity, this);
  },

  _onWheel(e: WheelEvent): void {
    if (this._isCanvas) {
      e.preventDefault();
      e.stopPropagation();
    }
    this.isPinching = e.ctrlKey;
    this._updatePosition(e);
    this._updateDelta();
    events.emit('wheel', this);
  },

  _updatePosition(e: WheelEvent): void {
    _v1Wheel.set(e.deltaX, e.deltaY);
    if (this._isFireFox && e.deltaMode === 1) {
      _v1Wheel.multiplyScalar(WHEEL_FIREFOX_MULTIPLIER);
    }
    this.position.add(_v1Wheel);
  },

  _updateDelta(): void {
    this.delta.copy(this.position).sub(this._last);
    this._last.copy(this.position);
    _v1Wheel.copy(this.delta).multiplyScalar(0.1);
    this.velocity.add(_v1Wheel);
  },

  _updateVelocity(): void {
    this.velocity.multiplyScalar(math.frictionFPS(WHEEL_VELOCITY_FRICTION));
    this.velocity.clampScalar(-1, 1);
    if (this.velocity.length() < 0.001) {
      this.velocity.setScalar(0);
    }
  },
};

export function initWheel({ element = window }: { element?: HTMLElement | Window } = {}): void {
  wheel._init(element);
}

const keys = {
  _init(): void {
    window.addEventListener('keydown', this._onKeyDown.bind(this));
    window.addEventListener('keyup', this._onKeyUp.bind(this));
  },
  _onKeyDown(e: KeyboardEvent): void {
    events.emit('keydown', e);
  },
  _onKeyUp(e: KeyboardEvent): void {
    events.emit('keyup', e);
  },
};

export function initKeys(): void {
  keys._init();
}

const DEFAULT_CONSTANT = 0;
const _raycaster = new Raycaster();
const _v1Plane = new Vector3();
const _v2Plane = new Vector3();

export class PlaneInteraction {
  _camera: (Camera & { target?: Vector3 }) | undefined;
  _plane: Plane;

  constructor(options: { camera?: Camera; normal?: Vector3; constant?: number } = {}) {
    this._camera = options.camera;
    this._plane = new Plane(options.normal || new Vector3(0, 0, -1), options.constant || DEFAULT_CONSTANT);
  }

  _unproject(coords: Vector2): Vector3 {
    if (!this._camera) return new Vector3();
    _raycaster.setFromCamera(coords, this._camera);
    _raycaster.ray.intersectPlane(this._plane, _v1Plane);
    return _v1Plane.clone();
  }

  getTouchPositionOnPlane(finger = 0): Vector3 {
    return this._unproject(touches[finger].position11);
  }

  getPointPositionOnPlane(coords: Vector2): Vector3 {
    return this._unproject(coords);
  }

  getPointPositionOnScreen(point: Vector3): Vector3 {
    if (!this._camera) return new Vector3();
    _v1Plane.copy(point);
    _v1Plane.project(this._camera);
    _v1Plane.set(
      ((_v1Plane.x + 1) / 2) * client.screen.w,
      ((-(_v1Plane.y - 1)) / 2) * client.screen.h,
      _v1Plane.z
    );
    return _v1Plane.clone();
  }

  setPlaneFromPoint(point: Vector3): this {
    if (!this._camera) return this;
    _v1Plane.copy(this._camera.position).sub(point).normalize();
    this._plane.setFromNormalAndCoplanarPoint(_v1Plane, point);
    return this;
  }

  setPlaneFromCameraTarget(): this {
    if (this._camera?.target) {
      return this.setPlaneFromPoint(this._camera.target);
    }
    return this;
  }

  setPlaneFromCameraTargetAndDistance(distance: number): this {
    if (!this._camera?.target) return this;
    _v1Plane.copy(this._camera.position).sub(this._camera.target).normalize();
    _v2Plane.copy(_v1Plane).negate().multiplyScalar(distance).add(this._camera.position);
    this._plane.setFromNormalAndCoplanarPoint(_v1Plane, _v2Plane);
    return this;
  }

  setPlaneFromDirectionAndPoint(dir: Vector3, point: Vector3): this {
    _v1Plane.copy(dir).normalize();
    this._plane.setFromNormalAndCoplanarPoint(_v1Plane, point);
    return this;
  }

  setDefaultPlane(): this {
    this._plane.normal.set(0, 0, -1);
    this._plane.constant = DEFAULT_CONSTANT;
    return this;
  }

  setCamera(cam: Camera): this {
    this._camera = cam;
    return this;
  }

  unprojectFinger(finger = 0): Vector3 {
    return this.setPlaneFromCameraTarget().getTouchPositionOnPlane(finger);
  }

  unprojectPoint(point: Vector2): Vector3 {
    return this.setPlaneFromCameraTarget().getPointPositionOnPlane(point);
  }

  unprojectDistance(distance: number, finger = 0): Vector3 {
    return this.setPlaneFromCameraTargetAndDistance(distance).getTouchPositionOnPlane(finger);
  }

  project(point: Vector3): Vector3 {
    return this.getPointPositionOnScreen(point);
  }
}
