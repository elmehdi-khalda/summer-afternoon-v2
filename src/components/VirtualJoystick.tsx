import { useCallback, useEffect, useRef, useState } from 'react';
import { toGameViewportCoords, tryLockLandscapeOrientation } from '../engine/client';
import { events } from '../engine/events';

const MAX_RADIUS = 42;
const _ptTmp = { x: 0, y: 0 };
const _centerTmp = { x: 0, y: 0 };

export interface VirtualJoystickProps {
  visible: boolean;
}

export function VirtualJoystick({ visible }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    setActive(false);
    setKnobOffset({ x: 0, y: 0 });
    events.emit('virtual_joystick_move', 0, 0);
  }, []);

  useEffect(() => {
    if (!visible) {
      resetStick();
    }
  }, [visible, resetStick]);

  const updateFromPointer = useCallback((clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    toGameViewportCoords(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5, _centerTmp);
    toGameViewportCoords(clientX, clientY, _ptTmp);

    let dx = _ptTmp.x - _centerTmp.x;
    let dy = _ptTmp.y - _centerTmp.y;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      const scale = MAX_RADIUS / dist;
      dx *= scale;
      dy *= scale;
    }

    setKnobOffset({ x: dx, y: dy });

    // World XZ mapping matches W/A/S/D: up (-dy) -> +Z, left (-dx) -> +X
    const nx = -dx / MAX_RADIUS;
    const ny = -dy / MAX_RADIUS;
    events.emit('virtual_joystick_move', nx, ny);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      tryLockLandscapeOrientation();
      if (pointerIdRef.current !== null) return;
      pointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setActive(true);
      updateFromPointer(e.clientX, e.clientY);
    },
    [updateFromPointer]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      updateFromPointer(e.clientX, e.clientY);
    },
    [updateFromPointer]
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      resetStick();
    },
    [resetStick]
  );

  const handleJump = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    tryLockLandscapeOrientation();
    events.emit('virtual_jump_trigger');
  }, []);

  if (!visible) return null;

  return (
    <>
      <div
        ref={baseRef}
        className={`virtual-joystick-base${active ? ' is-active' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Movement joystick"
      >
        <div className="virtual-joystick-cross" />
        <div
          className="virtual-joystick-knob"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        />
      </div>

      <button
        type="button"
        className="mobile-jump-btn"
        onPointerDown={handleJump}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Jump"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 5L5.5 11.5M12 5L18.5 11.5M12 5V19"
            stroke="#716C66"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </>
  );
}
