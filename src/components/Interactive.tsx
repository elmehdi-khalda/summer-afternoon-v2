import React, { useRef } from 'react';
import { Vector2 } from 'three';
import { ticker } from '../engine/events';

const CLICK_DISTANCE = 15;
const CLICK_TIME = 0.75;

export type InteractiveAction =
  | 'hover_in'
  | 'hover_out'
  | 'touch_start'
  | 'touch_end'
  | 'click';

export interface InteractiveEvent {
  action: InteractiveAction;
  clientX: number;
  clientY: number;
  pointerType?: string;
  button?: number;
}

export interface InteractiveProps {
  onClick?: (event: InteractiveEvent) => void;
  onHover?: (event: InteractiveEvent) => void;
  onTouch?: (event: InteractiveEvent) => void;
  children?: React.ReactNode;
}

export function Interactive({
  onClick,
  onHover,
  onTouch,
  children,
}: InteractiveProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const startPosRef = useRef(new Vector2());
  const endPosRef = useRef(new Vector2());
  const startTimeRef = useRef(0);
  const touchingRef = useRef(false);

  const handleTouchStart = (clientX: number, clientY: number, pointerType?: string, button?: number) => {
    if (pointerType === 'mouse' && button !== 0) return;
    if (touchingRef.current) return;
    touchingRef.current = true;
    startTimeRef.current = ticker.time;
    startPosRef.current.set(clientX, clientY);
    onTouch?.({ action: 'touch_start', clientX, clientY, pointerType, button });
  };

  const handleTouchEnd = (
    clientX: number,
    clientY: number,
    pointerType?: string,
    button?: number,
    cancel = false
  ) => {
    if (!cancel && pointerType === 'mouse' && button !== 0) return;
    if (!touchingRef.current) return;
    touchingRef.current = false;
    onTouch?.({ action: 'touch_end', clientX, clientY, pointerType, button });

    const distance = endPosRef.current.set(clientX, clientY).sub(startPosRef.current).length();
    const elapsed = ticker.time - startTimeRef.current;
    if (!cancel && elapsed < CLICK_TIME && distance < CLICK_DISTANCE) {
      onClick?.({ action: 'click', clientX, clientY, pointerType, button });
    }
  };

  return (
    <div
      ref={elRef}
      className="interactive"
      tabIndex={0}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') {
          onHover?.({
            action: 'hover_in',
            clientX: e.clientX,
            clientY: e.clientY,
            pointerType: e.pointerType,
            button: e.button,
          });
        }
      }}
      onPointerOut={(e) => {
        if (touchingRef.current) {
          handleTouchEnd(e.clientX, e.clientY, e.pointerType, e.button, true);
        }
        if (e.pointerType === 'mouse') {
          onHover?.({
            action: 'hover_out',
            clientX: e.clientX,
            clientY: e.clientY,
            pointerType: e.pointerType,
            button: e.button,
          });
        }
      }}
      onPointerDown={(e) => {
        handleTouchStart(e.clientX, e.clientY, e.pointerType, e.button);
      }}
      onPointerUp={(e) => {
        handleTouchEnd(e.clientX, e.clientY, e.pointerType, e.button, false);
      }}
      onKeyDown={(e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          handleTouchStart(0, 0);
        } else if (e.code !== 'Tab') {
          elRef.current?.blur();
        } else if (touchingRef.current) {
          handleTouchEnd(0, 0, undefined, undefined, true);
        }
      }}
      onKeyUp={(e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          handleTouchEnd(0, 0);
        }
      }}
    >
      {children}
    </div>
  );
}
