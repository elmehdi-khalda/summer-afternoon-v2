import EventEmitter from 'eventemitter3';
import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';

gsap.registerPlugin(CustomEase);
gsap.config({ force3D: true });
gsap.defaults({ ease: 'power2.inOut', duration: 0.6, overwrite: 'auto' });

export const events = new EventEmitter();

export interface RenderInfo {
  time: number;
  delta: number;
  averageFPS: number;
  maxFPS: number;
}

export const renderInfo: RenderInfo = {
  time: 0,
  delta: 16,
  averageFPS: 60,
  maxFPS: 0,
};

type TickerWithFPS = typeof gsap.ticker & {
  baseFPS: number;
  minDeltaFPS: number;
  maxDeltaRatio: number;
  ratio: () => number;
};

export const ticker = gsap.ticker as TickerWithFPS;
ticker.baseFPS = 60;
ticker.minDeltaFPS = ticker.baseFPS * 0.2;
ticker.maxDeltaRatio = ticker.baseFPS / ticker.minDeltaFPS;
ticker.ratio = () => Math.min(ticker.maxDeltaRatio, renderInfo.delta / (1000 / ticker.baseFPS));

let lastFramerateUpdateTime = 0;
const framerateUpdateTime = 0.5;
const deltasBuffer: number[] = [];
const renderEvents = ['webgl_prerender', 'webgl_render', 'webgl_postrender'] as const;

ticker.add((time: number) => {
  const delta = Math.round((time - renderInfo.time) * 1000);
  deltasBuffer.push(delta);

  if (time - lastFramerateUpdateTime >= framerateUpdateTime && deltasBuffer.length > 1) {
    const avgFPS = Math.round(
      1000 / (deltasBuffer.reduce((acc, v) => acc + v, 0) / deltasBuffer.length)
    );
    renderInfo.maxFPS = Math.max(renderInfo.maxFPS, avgFPS);
    renderInfo.averageFPS = avgFPS;
    deltasBuffer.length = 0;
    lastFramerateUpdateTime = time;
    events.emit('webgl_average_fps_update', renderInfo.averageFPS);
  }

  renderInfo.time = time;
  renderInfo.delta = delta;

  for (let i = 0; i < renderEvents.length; i++) {
    events.emit(renderEvents[i], time, delta);
  }
});

export function initCustomEases(): void {
  CustomEase.create('inOut1', 'M0,0 C0.5,0 0.1,1 1,1');
  CustomEase.create('inOut2', 'M0,0 C0.56,0 0,1 1,1');
  CustomEase.create('inOut3', 'M0,0 C0.6,0 0,1 1,1');
  CustomEase.create('inOut4', 'M0,0 C0.4,0 -0.06,1 1,1');
}

export { gsap, CustomEase };
