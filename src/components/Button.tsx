import React, { useRef } from 'react';
import { events, gsap } from '../engine/events';
import { Interactive, InteractiveEvent } from './Interactive';

export interface ButtonProps {
  onClick?: () => void;
  children?: React.ReactNode;
}

export function Button({ onClick, children }: ButtonProps) {
  const elRef = useRef<HTMLDivElement>(null);

  const handleHover = (e: InteractiveEvent) => {
    if (!elRef.current) return;
    if (e.action === 'hover_in') {
      gsap.to(elRef.current, { scale: 1.1, duration: 0.15, ease: 'power2.out' });
    } else {
      gsap.to(elRef.current, { scale: 1, duration: 0.15, ease: 'power2.out' });
    }
  };

  const handleTouch = (e: InteractiveEvent) => {
    if (!elRef.current) return;
    if (e.action === 'touch_start') {
      gsap.to(elRef.current, {
        x: 2,
        y: 2,
        boxShadow: '0px 0px 0px #716C66',
        duration: 0.15,
        ease: 'power2.out',
      });
      events.emit('webgl_audio_play_sound', 'click1');
    } else {
      gsap.to(elRef.current, {
        x: 0,
        y: 0,
        boxShadow: '2px 2px 0px #716C66',
        duration: 0.15,
        ease: 'power2.out',
      });
    }
  };

  return (
    <div ref={elRef} className="button">
      <Interactive onClick={() => onClick?.()} onHover={handleHover} onTouch={handleTouch}>
        {children}
      </Interactive>
    </div>
  );
}
