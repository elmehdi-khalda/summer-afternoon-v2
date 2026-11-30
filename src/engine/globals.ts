import {
  BufferAttribute,
  BufferGeometry,
  PlaneGeometry,
  PMREMGenerator,
  Uniform,
  UniformsGroup,
  Vector2,
  WebGLRenderer,
} from 'three';
import { events } from './events';
import { math } from './math';
import { DeferredPromise, miscutils } from './misc';

export const plane = new PlaneGeometry();
(plane as BufferGeometry & { isUtilGeometry?: boolean }).isUtilGeometry = true;

export const triangle = new BufferGeometry();
triangle.setAttribute(
  'position',
  new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
);
triangle.setAttribute(
  'uv',
  new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2)
);
(triangle as BufferGeometry & { isUtilGeometry?: boolean }).isUtilGeometry = true;

export const globalUniforms = {
  resolution: { value: new Vector2(2, 2), global: true },
  time: { value: 0, global: true },
  dtRatio: { value: 1, global: true },
};

export const globalUBO = new UniformsGroup();
globalUBO.setName('Global');
globalUBO.add(globalUniforms.resolution as unknown as Uniform);
globalUBO.add(globalUniforms.time as unknown as Uniform);
globalUBO.add(globalUniforms.dtRatio as unknown as Uniform);

export interface EngineState {
  active: boolean;
  renderer: WebGLRenderer;
  DPR: number;
  adaptiveMultiplier: number;
  HDR: boolean;
  PMREMGenerator: PMREMGenerator | null;
  interactionNode: HTMLElement | null;
  initialSceneLoaded: DeferredPromise<void>;
}

export const engineState: EngineState = {
  active: false,
  renderer: null as unknown as WebGLRenderer,
  DPR: 1,
  adaptiveMultiplier: 1,
  HDR: false,
  PMREMGenerator: null,
  interactionNode: null,
  initialSceneLoaded: miscutils.deferred<void>(),
};

events.on('resize', (w: number, h: number) => {
  globalUniforms.resolution.value.set(w, h).multiplyScalar(engineState.DPR).floor();
});

events.on('webgl_prerender', (time: number) => {
  globalUniforms.time.value = time;
  globalUniforms.dtRatio.value = math.ratioFPS();
});
