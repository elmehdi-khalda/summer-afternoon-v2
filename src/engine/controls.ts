import { Group, Mesh, ShaderMaterial, Vector2, Vector3 } from 'three';
import { blendmodes, globalUBO } from '../shaders/chunks';
import { client, isMobileLayout } from './client';
import { events, gsap } from './events';
import { engineState } from './globals';
import { exitGamePointerLock, requestGamePointerLock, TouchTracker } from './input';
import { textureLoader } from './loaders';
import { math } from './math';
import { threeutils } from './threeUtils';

const _v0 = new Vector3();

function validInitialEvent(tracker: TouchTracker): boolean {
  return (
    (tracker.currentInput === 'mouse' && tracker.button === 0) ||
    (tracker.currentInput === 'touch' && tracker.finger === 0)
  );
}

function validFocus(): boolean {
  return client.device === 'desktop' ? client.visible && client.focused : client.visible;
}

function gamepadAxisNormalize(axis = 0, sign = 1): number {
  return axis * math.smoothstep(0.15, 0.25, Math.abs(axis)) * sign;
}

export class Circles extends Group {
  _controls: Controls;
  _touchPosition = new Vector2();
  _touchActive = 0;
  _jumpAnimVar = { value: 0 };
  _moveCircle!: Mesh<typeof threeutils.plane, ShaderMaterial>;
  _jumpCircle!: Mesh<typeof threeutils.plane, ShaderMaterial>;

  constructor(controls: Controls) {
    super();
    this.name = 'PlayerControls UI';
    this._controls = controls;
    this._createMoveCircle();
    this._createJumpCircle();
  }

  _createMoveCircle(): void {
    const material = new ShaderMaterial({
      uniformsGroups: [threeutils.globalUBO],
      uniforms: {
        tCircles: { value: textureLoader.load('controls/circles.png') },
        uInnerPos: { value: new Vector2() },
        uScale: { value: 1 },
        uAlpha: { value: 1 },
      },
      vertexShader: `
                ${globalUBO}

                uniform float uScale;
                varying vec2 vUv;

                void main() {
                    vUv = uv;

                    vec3 pos = position;
                    pos.x /= resolution.x / resolution.y;
                    pos /= resolution.y / (640.0 * uScale);

                    gl_Position = modelMatrix * vec4(pos, 1.0);
                }
            `,
      fragmentShader: `
                ${blendmodes}

                uniform sampler2D tCircles;
                uniform vec2 uInnerPos;
                uniform float uAlpha;

                varying vec2 vUv;

                void main() {
                    vec2 bg = texture2D(tCircles, vUv).rg;
                    vec4 color = vec4(vec3(mix(vec3(0.0), vec3(1.0), bg.x)), bg.y);

                    vec2 inner = texture2D(tCircles, vUv + uInnerPos).ba;
                    color.rgb = blendScreen(color.rgb, vec3(mix(vec3(0.0), vec3(1.0), inner.x)));
                    color.a = max(color.a, inner.y);

                    gl_FragColor = color;
                    gl_FragColor.a *= uAlpha;
                }
            `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    const mesh = new Mesh(threeutils.plane, material) as typeof this._moveCircle & {
      isCharacterControls?: boolean;
    };
    mesh.isCharacterControls = true;
    mesh.name = 'Move Circle';
    mesh.frustumCulled = false;
    mesh.renderOrder = 99999;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = false;
    this._moveCircle = mesh;
    this.add(mesh);
  }

  _createJumpCircle(): void {
    const material = new ShaderMaterial({
      uniformsGroups: [threeutils.globalUBO],
      uniforms: {
        uScale: { value: 1 },
        uAlpha: { value: 1 },
      },
      vertexShader: `
                ${globalUBO}

                uniform float uScale;
                varying vec2 vUv;

                void main() {
                    vUv = uv;

                    vec3 pos = position;
                    pos.x /= resolution.x / resolution.y;
                    pos /= resolution.y / (400.0 * uScale);

                    gl_Position = modelMatrix * vec4(pos, 1.0);
                }
            `,
      fragmentShader: `
                uniform float uAlpha;

                varying vec2 vUv;

                void main() {
                    float dist = length(vUv - 0.5);
                    float margin = fwidth(vUv.x);
                    float d = smoothstep(0.4 + margin, 0.4, dist);

                    gl_FragColor.rgb = vec3(1.0);
                    gl_FragColor.a = 0.15 * d * uAlpha;
                }
            `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    const mesh = new Mesh(threeutils.plane, material) as typeof this._jumpCircle & {
      isCharacterControls?: boolean;
    };
    mesh.isCharacterControls = true;
    mesh.name = 'Jump Circle';
    mesh.frustumCulled = false;
    mesh.renderOrder = 99999;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = false;
    this._jumpCircle = mesh;
    this.add(mesh);
  }

  _update(): void {
    this._touchActive = math.lerpFPS(this._touchActive, this._controls._isTouching ? 1 : 0, 0.25);
    if (this._touchActive < 1e-3) {
      this._touchActive = 0;
    } else if (this._touchActive > 0.999) {
      this._touchActive = 1;
    }

    this._touchPosition.lerp(this._controls._touchDelta, math.lerpCoefFPS(0.2));
    this._moveCircle.material.uniforms.uInnerPos.value
      .copy(this._touchPosition)
      .multiplyScalar(0.35);
    this._moveCircle.material.uniforms.uInnerPos.value.y *= -1;
    this._moveCircle.visible = this._touchActive !== 0;
    this._moveCircle.material.uniforms.uScale.value = math.fit(this._touchActive, 0, 1, 0.75, 1);
    this._moveCircle.material.uniforms.uAlpha.value = math.ease(this._touchActive, 'power3.out');

    this._jumpCircle.visible = this._jumpAnimVar.value > 0;
    this._jumpCircle.material.uniforms.uScale.value = 1 - this._jumpAnimVar.value;
    this._jumpCircle.material.uniforms.uAlpha.value = math.ease(this._jumpAnimVar.value, 'power3.out');
  }

  _animateJump(tracker: TouchTracker): void {
    this._jumpCircle.position.x = tracker.position11.x;
    this._jumpCircle.position.y = tracker.position11.y;
    gsap.fromTo(
      this._jumpAnimVar,
      { value: 1 },
      { value: 0, ease: 'power2.out', duration: 0.5 }
    );
  }
}

export interface ControlsHost {
  _localObject: {
    jumpRequested: boolean;
  };
}

export interface ControlsOptions {
  mouseCenter?: Vector2;
  mouseToggleCb?: ((active: boolean) => void) | false;
  controlTouchAmount?: number;
  controlMouseAmount?: number;
}

export class Controls {
  _characters: ControlsHost;
  _moveKeysPressed = [false, false, false, false];
  _isShiftPressed = false;
  _devSpeedUpPressed = false;
  _jumpRequestTimeout: ReturnType<typeof setTimeout> | null = null;
  _jumpKeyLocked = false;
  _jumpRequestGamepad = false;
  _isTouching = false;
  _isDragging = false;
  _touchDelta = new Vector2();
  _virtualJoystick = new Vector2();
  _mouseCenter: Vector2;
  _mouseToggleCb: ((active: boolean) => void) | false;
  _mouseRightButtonTime = 0;
  _controlTouchAmount: number;
  _controlMouseAmount: number;
  _browserActive: boolean;
  _circles: Circles;
  _boundMouseDown: (e: MouseEvent) => void;
  _boundMouseUp: (e: MouseEvent) => void;
  _enabled = false;

  constructor(characters: ControlsHost, options: ControlsOptions = {}) {
    this._characters = characters;
    this._mouseCenter = options.mouseCenter || new Vector2(0, -0.45);
    this._mouseToggleCb = options.mouseToggleCb || false;
    this._controlTouchAmount =
      typeof options.controlTouchAmount === 'number' ? options.controlTouchAmount : 75;
    this._controlMouseAmount =
      typeof options.controlMouseAmount === 'number' ? options.controlMouseAmount : 200;
    this._browserActive = validFocus();
    this._circles = new Circles(this);
    this._circles.visible = false;
    this._boundMouseDown = this._mouseDown.bind(this);
    this._boundMouseUp = this._mouseUp.bind(this);
  }

  _onActiveChange(): void {
    this._browserActive = validFocus();
    if (!this._browserActive) {
      this._endInteraction();
    }
  }

  _onKey(e: KeyboardEvent): void {
    const pressed = e.type === 'keydown';
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this._moveKeysPressed[0] = pressed;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this._moveKeysPressed[1] = pressed;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this._moveKeysPressed[2] = pressed;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this._moveKeysPressed[3] = pressed;
        break;
      case 'Space':
        this._requestJump(pressed);
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this._isShiftPressed = pressed;
        break;
    }
  }

  _requestJump(pressed = false): void {
    if (pressed) {
      if (!this._jumpKeyLocked) {
        this._jumpKeyLocked = true;
        this._characters._localObject.jumpRequested = true;
        if (this._jumpRequestTimeout) clearTimeout(this._jumpRequestTimeout);
        this._jumpRequestTimeout = setTimeout(() => {
          this._characters._localObject.jumpRequested = false;
        }, 75);
      }
    } else {
      this._jumpKeyLocked = false;
    }
  }

  _onVirtualJoystick(x: number, y: number): void {
    this._virtualJoystick.set(x, y);
  }

  _onVirtualJump(): void {
    this._requestJump(true);
    this._requestJump(false);
  }

  _onTouchStart(tracker: TouchTracker): void {
    if (!validInitialEvent(tracker)) return;
    if (tracker.currentInput === 'mouse') {
      if (this._enabled && !isMobileLayout()) {
        requestGamePointerLock();
      }
      return;
    }
    this._isDragging = true;
  }

  _onTouchDrag(_tracker: TouchTracker): void {
    // Canvas drag controls camera via orbitCamera; player movement is via WASD/Arrows or VirtualJoystick
  }

  _onTouchEnd(): void {
    this._isTouching = false;
    this._isDragging = false;
    this._touchDelta.setScalar(0);
  }

  _onTouchClick(tracker: TouchTracker): void {
    if (tracker.currentInput !== 'mouse') {
      this._requestJump(true);
      this._requestJump(false);
    }
  }

  _mouseDown(e: MouseEvent): void {
    if (e.button === 0 && this._enabled && !isMobileLayout()) {
      requestGamePointerLock();
    }
    if (e.button === 2) {
      this._mouseRightButtonTime = gsap.ticker.time;
    }
  }

  _mouseUp(e: MouseEvent): void {
    if (e.button === 2 && Math.max(1e-3, gsap.ticker.time - this._mouseRightButtonTime) < 0.5) {
      this._requestJump(true);
      this._requestJump(false);
    }
  }

  _update(): Vector3 {
    _v0.setScalar(0);
    if (!this._browserActive || !this._enabled) return _v0;

    if (this._moveKeysPressed.includes(true)) {
      if (this._moveKeysPressed[0]) _v0.z += 1;
      if (this._moveKeysPressed[1]) _v0.z -= 1;
      if (this._moveKeysPressed[2]) _v0.x += 1;
      if (this._moveKeysPressed[3]) _v0.x -= 1;
      _v0.normalize();
    }

    _v0.x += this._virtualJoystick.x;
    _v0.z += this._virtualJoystick.y;

    const gamepad = navigator.getGamepads?.()[0];
    if (this._enabled && gamepad) {
      if (gamepad.axes.length > 0) {
        _v0.x += gamepadAxisNormalize(gamepad.axes[0], -1);
        _v0.z += gamepadAxisNormalize(gamepad.axes[1], -1);
      }
      if (gamepad.buttons[0]) {
        if (gamepad.buttons[0].pressed) {
          this._jumpRequestGamepad = true;
          this._requestJump(true);
        } else if (this._jumpRequestGamepad) {
          this._jumpRequestGamepad = false;
          this._requestJump(false);
        }
      }
    }

    _v0.clampLength(-1, 1);
    if (this._isShiftPressed) {
      _v0.multiplyScalar(1.65);
    }
    if (this._devSpeedUpPressed) {
      _v0.multiplyScalar(4);
    }
    return _v0;
  }

  _endInteraction(): void {
    for (let i = 0; i < this._moveKeysPressed.length; i++) {
      this._moveKeysPressed[i] = false;
    }
    this._virtualJoystick.setScalar(0);
    this._requestJump(false);
    this._isShiftPressed = false;
    this._devSpeedUpPressed = false;
    this._jumpRequestGamepad = false;
    this._onTouchEnd();
  }

  _dispose(): void {
    this.disable();
  }

  enable(): void {
    if (this._enabled) return;
    this._enabled = true;
    this._browserActive = validFocus();
    events.on('keydown', this._onKey, this);
    events.on('keyup', this._onKey, this);
    events.on('touch_start', this._onTouchStart, this);
    events.on('touch_drag', this._onTouchDrag, this);
    events.on('touch_end', this._onTouchEnd, this);
    events.on('touch_click', this._onTouchClick, this);
    events.on('touch2_click', this._onTouchClick, this);
    events.on('virtual_joystick_move', this._onVirtualJoystick, this);
    events.on('virtual_jump_trigger', this._onVirtualJump, this);
    events.on('visibility_change', this._onActiveChange, this);
    events.on('focus_change', this._onActiveChange, this);
    engineState.interactionNode?.addEventListener('mousedown', this._boundMouseDown);
    engineState.interactionNode?.addEventListener('mouseup', this._boundMouseUp);
    engineState.interactionNode?.addEventListener('mouseout', this._boundMouseUp);
  }

  disable(): void {
    if (!this._enabled) return;
    this._enabled = false;
    exitGamePointerLock();
    events.off('keydown', this._onKey, this);
    events.off('keyup', this._onKey, this);
    events.off('touch_start', this._onTouchStart, this);
    events.off('touch_drag', this._onTouchDrag, this);
    events.off('touch_end', this._onTouchEnd, this);
    events.off('touch_click', this._onTouchClick, this);
    events.off('touch2_click', this._onTouchClick, this);
    events.off('virtual_joystick_move', this._onVirtualJoystick, this);
    events.off('virtual_jump_trigger', this._onVirtualJump, this);
    events.off('visibility_change', this._onActiveChange, this);
    events.off('focus_change', this._onActiveChange, this);
    engineState.interactionNode?.removeEventListener('mousedown', this._boundMouseDown);
    engineState.interactionNode?.removeEventListener('mouseup', this._boundMouseUp);
    engineState.interactionNode?.removeEventListener('mouseout', this._boundMouseUp);
    this._endInteraction();
  }
}
