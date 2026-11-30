import { useEffect, useRef, useState } from 'react';
import { gsap } from '../engine/events';

export interface LoaderProps {
  hiding: boolean;
  onHidden: () => void;
}

export function Loader({ hiding, onHidden }: LoaderProps) {
  const [fallback, setFallback] = useState(true);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const spinnerRef = useRef<HTMLDivElement>(null);
  const startedHideRef = useRef(false);
  const onHiddenRef = useRef(onHidden);

  useEffect(() => {
    onHiddenRef.current = onHidden;
  }, [onHidden]);

  useEffect(() => {
    let mounted = true;
    document.fonts.load('1em Stylish').then(() => {
      if (mounted) {
        setFallback(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!hiding || startedHideRef.current) return;
    startedHideRef.current = true;

    const targets = [titleRef.current, spinnerRef.current].filter(Boolean);
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    if (targets.length === 0) {
      onHiddenRef.current();
      return;
    }

    gsap.to(targets, {
      opacity: 0,
      duration: 0.75,
      ease: 'power2.inOut',
      onComplete: () => {
        timeoutId = setTimeout(() => {
          onHiddenRef.current();
        }, 250);
      },
    });

    return () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, [hiding]);

  return (
    <div id="loader">
      <h1 ref={titleRef} className={fallback ? 'fallback' : ''}>
        Summer
        <br />
        Afternoon
      </h1>
      <div
        ref={spinnerRef}
        className="spinner"
        style={{ '--spin-duration': '2.5s' } as React.CSSProperties}
      >
        <svg viewBox="0 0 66 66" xmlns="http://www.w3.org/2000/svg">
          <circle
            className="path"
            fill="none"
            strokeWidth="7"
            strokeLinecap="round"
            cx="33"
            cy="33"
            r="29"
          />
        </svg>
      </div>
    </div>
  );
}
