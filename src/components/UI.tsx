import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { events, gsap } from '../engine/events';
import { Button } from './Button';

export interface UIProps {
  easterEggsTotal: number;
  easterEggsDiscovered: number;
  onToggleInfo: (detail?: { info?: 'about' | 'congrats' }) => void;
}

export interface UIHandle {
  show: (delay?: number) => Promise<void>;
  hide: (delay?: number) => Promise<void>;
}

export const UI = forwardRef<UIHandle, UIProps>(function UI(
  { easterEggsTotal, easterEggsDiscovered, onToggleInfo },
  ref
) {
  const navRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(false);
  const [muted, setMuted] = useState(true);
  const [color, setColor] = useState('#F0EADE');

  useEffect(() => {
    const onMuteUpdate = (isMuted: boolean) => setMuted(isMuted);
    const onColorUpdate = (nextColor: string) => setColor(nextColor);

    events.on('webgl_audio_update_mute', onMuteUpdate);
    events.on('webgl_character_update_color', onColorUpdate);

    return () => {
      events.off('webgl_audio_update_mute', onMuteUpdate);
      events.off('webgl_character_update_color', onColorUpdate);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    async show(delay = 0) {
      setActive(true);
      if (!navRef.current) return;
      await gsap.to(navRef.current, {
        display: 'flex',
        x: 0,
        ease: 'power2.out',
        duration: 1.5,
        delay,
      });
    },
    async hide(delay = 0) {
      setActive(false);
      if (!navRef.current) return;
      await gsap.to(navRef.current, {
        x: 80,
        ease: 'inOut1',
        duration: 0.75,
        delay,
      });
      gsap.set(navRef.current, { display: 'none' });
    },
  }));

  return (
    <nav ref={navRef} className={active ? 'ui-nav' : 'ui-nav inactive'}>
      <Button onClick={() => events.emit('webgl_audio_mute_toggle')}>
        {muted ? (
          <svg
            className="sound"
            width="17"
            height="13"
            viewBox="0 0 17 13"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M10.1891 0.227726L6.12965 3.33204H4.16819C3.65646 3.33204 3.23005 3.74143 3.23005 4.27018V8.65375C3.23005 8.81868 3.27258 8.97476 3.34792 9.11054L0.815582 10.9067C0.36511 11.2262 0.25895 11.8504 0.578469 12.3009C0.897988 12.7514 1.52219 12.8576 1.97266 12.538L6.12627 9.59189H6.1468L6.17341 9.61233L11.929 5.52989V5.47601L15.623 2.85588C16.0735 2.53637 16.1796 1.91216 15.8601 1.46169C15.5406 1.01122 14.9164 0.905058 14.4659 1.22458L11.929 3.02399V1.08062C11.9119 0.176617 10.8886 -0.318087 10.1892 0.227787L10.1891 0.227726ZM11.929 7.98191L7.83329 10.887L10.1892 12.6962C10.8886 13.2421 11.929 12.7304 11.929 11.8434V7.98191Z"
              fill="#716C66"
            />
          </svg>
        ) : (
          <svg
            className="sound sound2"
            width="17"
            height="13"
            viewBox="0 0 17 13"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M6.95909 0.227726L2.8996 3.33204H0.938147C0.426417 3.33204 0 3.74143 0 4.27018V8.65375C0 9.16548 0.40939 9.59189 0.938147 9.59189H2.91675L6.95918 12.6962C7.65853 13.2421 8.69899 12.7304 8.69899 11.8434V1.08062C8.68186 0.176617 7.65853 -0.318087 6.95918 0.227787L6.95909 0.227726Z"
              fill="#716C66"
            />
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M11 2.40002C11.5523 2.40002 12 2.84774 12 3.40002V9.40002C12 9.95231 11.5523 10.4 11 10.4C10.4477 10.4 10 9.95231 10 9.40002V3.40002C10 2.84774 10.4477 2.40002 11 2.40002Z"
              fill="#716C66"
            />
          </svg>
        )}
      </Button>

      <Button onClick={() => events.emit('webgl_character_randomize_color')}>
        <div className="color-square" style={{ backgroundColor: color }} />
      </Button>

      <Button onClick={() => onToggleInfo({ info: 'about' })}>
        <svg
          className="info"
          width="4"
          height="17"
          viewBox="0 0 4 17"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M4 2C4 3.10457 3.10457 4 2 4C0.89543 4 0 3.10457 0 2C0 0.89543 0.89543 0 2 0C3.10457 0 4 0.89543 4 2Z"
            fill="#716C66"
          />
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M2 6C3.10457 6 4 6.89543 4 8L4 14.8182C4 15.9228 3.10457 16.8182 2 16.8182C0.895431 16.8182 0 15.9228 0 14.8182L0 8C0 6.89543 0.895431 6 2 6Z"
            fill="#716C66"
          />
        </svg>
      </Button>

      <div className="cnt">
        {easterEggsDiscovered}/{easterEggsTotal}
      </div>
    </nav>
  );
});
