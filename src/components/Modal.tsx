import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { events, gsap } from '../engine/events';
import { Interactive, InteractiveEvent } from './Interactive';

export interface ModalProps {
  onIncreaseEastersDiscovered: () => void;
  onCheckEastersDiscovered: () => void;
}

export interface ModalHandle {
  hide: () => Promise<void>;
}

export const Modal = forwardRef<ModalHandle, ModalProps>(function Modal(
  { onIncreaseEastersDiscovered, onCheckEastersDiscovered },
  ref
) {
  const [text, setText] = useState(
    'You found a very pale and weird looking man! He looks like he works with computers.'
  );
  const [visible, setVisible] = useState(false);
  const [buttonActive, setButtonActive] = useState(false);

  const bgDarkRef = useRef<HTMLDivElement>(null);
  const bgLightRef = useRef<HTMLDivElement>(null);
  const cntRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLDivElement>(null);

  const visibleRef = useRef(false);
  const closingRef = useRef(false);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const increaseCbRef = useRef(onIncreaseEastersDiscovered);
  const checkCbRef = useRef(onCheckEastersDiscovered);
  useEffect(() => {
    increaseCbRef.current = onIncreaseEastersDiscovered;
    checkCbRef.current = onCheckEastersDiscovered;
  }, [onIncreaseEastersDiscovered, onCheckEastersDiscovered]);

  const hideModal = useCallback(async () => {
    if (!visibleRef.current) return;
    if (autoHideTimerRef.current) {
      clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    setButtonActive(false);
    closingRef.current = true;
    if (cntRef.current) {
      await gsap.to(cntRef.current, { opacity: 1e-3, duration: 0.5, delay: 0 });
    }
    visibleRef.current = false;
    setVisible(false);
    closingRef.current = false;
    checkCbRef.current();
  }, []);

  const showModal = useCallback(async () => {
    if (visibleRef.current) return;
    visibleRef.current = true;
    setVisible(true);
    setButtonActive(true);

    if (cntRef.current) {
      gsap.set(cntRef.current, { opacity: 1 });
    }
    if (bgDarkRef.current) {
      gsap.fromTo(
        bgDarkRef.current,
        { scale: 0, rotation: -40, x: 8, y: 8 },
        { scale: 1, rotation: 0.5, ease: 'inOut3', duration: 2, delay: 0.2 }
      );
    }
    if (bgLightRef.current) {
      gsap.fromTo(
        bgLightRef.current,
        { scale: 0 },
        { scale: 1, ease: 'inOut3', duration: 2, delay: 0.35 }
      );
    }
    if (closeBtnRef.current) {
      gsap.fromTo(
        closeBtnRef.current,
        { scale: 0 },
        { scale: 1, ease: 'inOut3', duration: 2, delay: 0.95 }
      );
    }
    if (articleRef.current) {
      await gsap.fromTo(
        articleRef.current,
        { opacity: 1e-3 },
        { opacity: 1, duration: 0.75, delay: 1.5 }
      );
    }

    increaseCbRef.current();
    autoHideTimerRef.current = setTimeout(() => {
      if (visibleRef.current && !closingRef.current) {
        hideModal();
      }
    }, 10 * 1000);
  }, [hideModal]);

  useImperativeHandle(
    ref,
    () => ({
      hide: hideModal,
    }),
    [hideModal]
  );

  useEffect(() => {
    const onShowModal = async (nextText: string) => {
      if (visibleRef.current) {
        if (closingRef.current) {
          await new Promise<void>((resolve) => {
            const interval = setInterval(() => {
              if (!visibleRef.current) {
                clearInterval(interval);
                resolve();
              }
            }, 10);
          });
        } else {
          await hideModal();
        }
      }
      setText(nextText);
      showModal();
    };

    events.on('webgl_show_modal', onShowModal);
    return () => {
      if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
      events.off('webgl_show_modal', onShowModal);
    };
  }, [hideModal, showModal]);

  const handleCloseHover = (e: InteractiveEvent) => {
    if (!closeBtnRef.current) return;
    if (e.action === 'hover_in') {
      gsap.to(closeBtnRef.current, { scale: 1.1, duration: 0.15, ease: 'power2.out' });
    } else {
      gsap.to(closeBtnRef.current, { scale: 1, duration: 0.15, ease: 'power2.out' });
    }
  };

  const handleCloseTouch = (e: InteractiveEvent) => {
    if (!closeBtnRef.current) return;
    if (e.action === 'touch_start') {
      gsap.to(closeBtnRef.current, {
        x: 2,
        y: 2,
        boxShadow: '0px 0px 0px #989389',
        duration: 0.15,
        ease: 'power2.out',
      });
      events.emit('webgl_audio_play_sound', 'click1');
    } else {
      gsap.to(closeBtnRef.current, {
        x: 0,
        y: 0,
        boxShadow: '2px 2px 0px #989389',
        duration: 0.15,
        ease: 'power2.out',
      });
    }
  };

  return (
    <div id="modal" className={visible ? 'visible' : ''}>
      <div ref={cntRef} className="cnt">
        <div ref={bgDarkRef} className="bg-dark" />
        <div ref={bgLightRef} className="bg-light" />
        <article ref={articleRef}>
          <p>{text}</p>
        </article>
        <div ref={closeBtnRef} className={buttonActive ? 'button-close' : 'button-close inactive'}>
          <Interactive
            onClick={() => hideModal()}
            onHover={handleCloseHover}
            onTouch={handleCloseTouch}
          >
            <svg
              width="14"
              height="13"
              viewBox="0 0 14 13"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M0.953544 1.39654C1.48018 0.757055 2.42551 0.665571 3.065 1.19221L12.2188 8.7306C12.8583 9.25724 12.9497 10.2026 12.4231 10.8421C11.8965 11.4815 10.9511 11.573 10.3116 11.0464L1.15788 3.508C0.51839 2.98136 0.426906 2.03603 0.953544 1.39654Z"
                fill="#938D82"
              />
              <path
                d="M12.0486 1.06065C12.6344 1.64643 12.6344 2.59618 12.0486 3.18197L3.66352 11.567C3.07774 12.1528 2.12799 12.1528 1.5422 11.567C0.956417 10.9812 0.956417 10.0315 1.5422 9.44572L9.92727 1.06065C10.5131 0.474861 11.4628 0.474861 12.0486 1.06065Z"
                fill="#938D82"
              />
            </svg>
          </Interactive>
        </div>
      </div>
    </div>
  );
});
