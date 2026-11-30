import { useCallback, useEffect, useRef, useState } from 'react';
import { PCFSoftShadowMap } from 'three';
import { GenericInfo, GenericInfoHandle, InfoMode } from './components/GenericInfo';
import { Loader } from './components/Loader';
import { Modal, ModalHandle } from './components/Modal';
import { UI, UIHandle } from './components/UI';
import { Unsupported } from './components/Unsupported';
import { VirtualJoystick } from './components/VirtualJoystick';
import { client, isMobileLayout, isPortraitRotated, tryLockLandscapeOrientation } from './engine/client';
import { events, initCustomEases } from './engine/events';
import { globalEngine } from './engine/globalEngine';
import { miscutils } from './engine/misc';
import { MainController } from './scene/MainController';

export default function App() {
  const [webglReady] = useState(() => client.capabilities.webgl);
  const [unsupportedVisible, setUnsupportedVisible] = useState(false);
  const [loaderHiding, setLoaderHiding] = useState(false);
  const [loaderVisible, setLoaderVisible] = useState(true);
  const [easterEggsTotal, setEasterEggsTotal] = useState(0);
  const [easterEggsDiscovered, setEasterEggsDiscovered] = useState(0);
  const [mobileLayout, setMobileLayout] = useState(() => isMobileLayout());
  const [portraitRotated, setPortraitRotated] = useState(() => isPortraitRotated());
  const [controlsEnabled, setControlsEnabled] = useState(false);

  const webglCntRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<ModalHandle>(null);
  const infoRef = useRef<GenericInfoHandle>(null);
  const uiRef = useRef<UIHandle>(null);

  const infoOpenRef = useRef(false);
  const infoAnimatingRef = useRef(false);
  const startedRef = useRef(false);
  const loaderHiddenPromiseRef = useRef(miscutils.deferred<void>());

  const totalEggsRef = useRef(0);
  const discoveredEggsRef = useRef(0);

  const toggleInfo = useCallback(async (detail?: { info?: InfoMode }) => {
    if (infoAnimatingRef.current) return;
    infoAnimatingRef.current = true;

    if (infoOpenRef.current) {
      events.emit('webgl_overlay_animation', 0);
      events.emit('webgl_character_controls_enable', true);
      uiRef.current?.show(0.5);
      await infoRef.current?.hide();
    } else {
      modalRef.current?.hide();
      uiRef.current?.hide();
      events.emit('webgl_overlay_animation', 1);
      events.emit('webgl_character_controls_enable', false);
      const mode: InfoMode = detail?.info || 'about';
      await infoRef.current?.show(mode);
    }

    infoOpenRef.current = !infoOpenRef.current;
    infoAnimatingRef.current = false;
  }, []);

  const handleIncreaseEastersDiscovered = useCallback(() => {
    setEasterEggsDiscovered((prev) => {
      const next = Math.min(totalEggsRef.current, prev + 1);
      discoveredEggsRef.current = next;
      return next;
    });
  }, []);

  const handleCheckEastersDiscovered = useCallback(() => {
    if (totalEggsRef.current > 0 && discoveredEggsRef.current >= totalEggsRef.current) {
      toggleInfo({ info: 'congrats' });
    }
  }, [toggleInfo]);

  const handleLoaderHidden = useCallback(() => {
    setLoaderVisible(false);
    loaderHiddenPromiseRef.current.resolve();
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const onIncreaseCount = () => {
      totalEggsRef.current += 1;
      setEasterEggsTotal(totalEggsRef.current);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && infoOpenRef.current && !infoAnimatingRef.current) {
        toggleInfo();
      }
    };

    const onControlsEnable = (enabled: boolean) => {
      setControlsEnabled(enabled);
    };

    const onViewportResize = () => {
      setMobileLayout(isMobileLayout());
      setPortraitRotated(isPortraitRotated());
    };

    const boot = async () => {
      if (!client.capabilities.webgl) {
        setLoaderHiding(true);
        await loaderHiddenPromiseRef.current;
        setUnsupportedVisible(true);
        return;
      }

      if (!webglCntRef.current) return;

      events.on('webgl_increase_easer_count', onIncreaseCount);
      events.on('webgl_character_controls_enable', onControlsEnable);
      events.on('keyup', onKeyUp);
      window.addEventListener('resize', onViewportResize);
      window.addEventListener('orientationchange', onViewportResize);
      tryLockLandscapeOrientation();
      initCustomEases();

      const isDesktopSafari =
        client.browser.name === 'safari' && client.device === 'desktop';

      globalEngine.init({
        webglCnt: webglCntRef.current,
        interactionNode: null,
        fingers: 2,
        contextMenu: false,
        DPR: isDesktopSafari ? 1 : Math.min(window.devicePixelRatio, 1.5) || 1,
        adaptiveDPR: true,
        HDR: false,
      });

      globalEngine.renderer.shadowMap.enabled = true;
      globalEngine.renderer.shadowMap.type = PCFSoftShadowMap;

      const controller = new MainController();
      await controller.ready;

      setLoaderHiding(true);
      await loaderHiddenPromiseRef.current;

      uiRef.current?.show(2.5);
      globalEngine.initialSceneLoaded.resolve();
    };

    boot();

    return () => {
      events.off('webgl_increase_easer_count', onIncreaseCount);
      events.off('webgl_character_controls_enable', onControlsEnable);
      events.off('keyup', onKeyUp);
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
    };
  }, [toggleInfo]);

  return (
    <div className={portraitRotated ? 'app-viewport forced-landscape' : 'app-viewport'}>
      {unsupportedVisible && <Unsupported />}
      {webglReady && (
        <>
          <div id="webgl" ref={webglCntRef} />
          <Modal
            ref={modalRef}
            onIncreaseEastersDiscovered={handleIncreaseEastersDiscovered}
            onCheckEastersDiscovered={handleCheckEastersDiscovered}
          />
          <GenericInfo ref={infoRef} onToggleInfo={() => toggleInfo()} />
          <UI
            ref={uiRef}
            easterEggsTotal={easterEggsTotal}
            easterEggsDiscovered={easterEggsDiscovered}
            onToggleInfo={toggleInfo}
          />
          <VirtualJoystick visible={mobileLayout && controlsEnabled} />
        </>
      )}
      {loaderVisible && <Loader hiding={loaderHiding} onHidden={handleLoaderHidden} />}
    </div>
  );
}
