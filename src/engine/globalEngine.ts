import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import {
  Cache,
  Camera,
  Color,
  ColorManagement,
  PMREMGenerator,
  sRGBEncoding,
  WebGLRenderer,
} from 'three';
import { client } from './client';
import { events, renderInfo } from './events';
import { engineState } from './globals';
import { initKeys, initTouches, initWheel } from './input';
import { basisLoader } from './loaders';
import { miscutils } from './misc';
import { createComposer, EffectComposer, PostprocessingPass } from './postprocessing';
import { BaseScene } from './scene';
import { checkFloatRenderTarget, threeutils } from './threeUtils';

Cache.enabled = true;

let baseDPR = 1;

export const AdaptiveDPR = {
  _initialWaitTime: 2,
  _measureInterval: 4,
  _minThresholdFPS: 30,
  _maxThresholdFPS: 60,
  _dprStep: 0.1,
  _dprMinLimit: 0.6,
  _pingPongLimit: 4,
  _lastUpdateTime: 2,
  _averagesBuffer: [] as number[],
  _direction: 0,
  _pingPongs: 0,

  _update(avgFPS: number): void {
    if (renderInfo.time < this._initialWaitTime) return;
    this._averagesBuffer.push(avgFPS);
    if (
      renderInfo.time - this._lastUpdateTime >= this._measureInterval &&
      this._averagesBuffer.length > 1
    ) {
      const meanFPS =
        this._averagesBuffer.reduce((acc, v) => acc + v, 0) / this._averagesBuffer.length;
      if (meanFPS < this._minThresholdFPS && globalEngine.adaptiveMultiplier > this._dprMinLimit) {
        globalEngine.adaptiveMultiplier = Math.max(
          this._dprMinLimit,
          globalEngine.adaptiveMultiplier - this._dprStep
        );
        globalEngine._setupDPR();
        if (this._direction === 1) this._pingPongs++;
        this._direction = -1;
      } else if (meanFPS >= this._maxThresholdFPS && globalEngine.adaptiveMultiplier < 1) {
        globalEngine.adaptiveMultiplier = Math.min(
          1,
          globalEngine.adaptiveMultiplier + this._dprStep
        );
        globalEngine._setupDPR();
        if (this._direction === -1) this._pingPongs++;
        this._direction = 1;
      }

      this._averagesBuffer.length = 0;
      this._lastUpdateTime = renderInfo.time;
      if (this._pingPongs >= this._pingPongLimit) {
        console.warn('Adaptive DPR stopped.');
        this.stop();
      }
    }
  },

  start({
    initialWaitTime = 2,
    measureInterval = 4,
    minThresholdFPS = 30,
    maxThresholdFPS = 60,
    dprStep = 0.1,
    dprMinLimit = 0.6,
    pingPongLimit = 4,
  } = {}): void {
    this._initialWaitTime = renderInfo.time + initialWaitTime;
    this._lastUpdateTime = this._initialWaitTime;
    this._measureInterval = measureInterval;
    this._minThresholdFPS = minThresholdFPS;
    this._maxThresholdFPS = maxThresholdFPS;
    this._dprStep = dprStep;
    this._dprMinLimit = dprMinLimit;
    this._pingPongLimit = pingPongLimit;
    events.on('webgl_average_fps_update', this._update, this);
  },

  stop(): void {
    this._averagesBuffer.length = 0;
    events.off('webgl_average_fps_update', this._update, this);
  },
};

export interface GlobalEngineInitOptions {
  webglCnt: HTMLElement;
  interactionNode?: HTMLElement | null;
  fingers?: number;
  contextMenu?: boolean;
  HDR?: boolean;
  DPR?: number;
  adaptiveDPR?: boolean;
}

export const globalEngine = {
  active: false,
  renderer: null as unknown as WebGLRenderer & {
    capabilities: WebGLRenderer['capabilities'] & {
      floatLinearFiltering?: boolean;
      floatRenderTarget?: boolean;
    };
  },
  clearColor: new Color('#caf0fe'),
  clearAlpha: 1,
  DPR: 1,
  adaptiveMultiplier: 1,
  HDR: false,
  composer: null as unknown as EffectComposer,
  renderPass: null as unknown as RenderPass,
  PMREMGenerator: null as unknown as PMREMGenerator,
  webglCnt: null as unknown as HTMLElement,
  interactionNode: null as unknown as HTMLElement,
  fingers: 1,
  initialSceneLoaded: engineState.initialSceneLoaded,

  init({
    webglCnt,
    interactionNode,
    fingers = 1,
    contextMenu = false,
    HDR = false,
    DPR = 1,
    adaptiveDPR = true,
  }: GlobalEngineInitOptions): void {
    this.webglCnt = webglCnt;
    this.fingers = fingers;
    this.HDR = HDR;
    engineState.HDR = HDR;
    baseDPR = DPR;

    this._setupDPR();
    this._setupRenderer();

    this.interactionNode = interactionNode || this.renderer.domElement;
    engineState.interactionNode = this.interactionNode;

    initTouches({
      element: this.interactionNode,
      fingers: this.fingers,
      contextMenu,
    });
    initWheel({ element: this.interactionNode });
    initKeys();

    this._createComposer();
    this._addEvents();

    if (adaptiveDPR) {
      this.initialSceneLoaded.then(() => {
        AdaptiveDPR.start({
          initialWaitTime: 2,
          measureInterval: 4,
          dprStep: 0.1,
          dprMinLimit: 0.7,
          minThresholdFPS: 30,
          maxThresholdFPS: 60,
          pingPongLimit: 4,
        });
      });
    }
  },

  setRenderScene(scn: BaseScene): void {
    const rp = this.renderPass as unknown as { scene: BaseScene; camera: Camera };
    rp.scene = scn;
    rp.camera = scn.camera as unknown as Camera;
  },

  addPass(pass: Pass & { isGammaCorrectionPass?: boolean }): void {
    this.composer.addPass(pass);
    this.composer.passes.sort((a: Pass & { isGammaCorrectionPass?: boolean }, b: Pass & { isGammaCorrectionPass?: boolean }) => {
      const aGamma = a.isGammaCorrectionPass ? 1 : 0;
      const bGamma = b.isGammaCorrectionPass ? 1 : 0;
      return aGamma - bGamma;
    });
  },

  _setupDPR(): void {
    this.DPR = baseDPR * this.adaptiveMultiplier;
    engineState.DPR = this.DPR;
    engineState.adaptiveMultiplier = this.adaptiveMultiplier;
    events.emit('resize', client.screen.w, client.screen.h);
  },

  _setupRenderer(): void {
    const renderer = new WebGLRenderer({
      powerPreference: 'high-performance',
      alpha: false,
      antialias: false,
      stencil: false,
      depth: false,
    }) as typeof this.renderer;

    this.renderer = renderer;
    engineState.renderer = renderer;

    renderer.setClearColor(this.clearColor, this.clearAlpha);
    renderer.outputEncoding = sRGBEncoding;
    renderer.info.autoReset = false;
    ColorManagement.legacyMode = false;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.top = '0';
    renderer.domElement.style.left = '0';

    const wrapper = document.createElement('div');
    wrapper.attachShadow({ mode: 'closed' }).append(renderer.domElement);
    this.webglCnt.prepend(wrapper);

    renderer.debug.checkShaderErrors = false;
    basisLoader.detectSupport(renderer);
    renderer.capabilities.floatLinearFiltering = renderer.extensions.has('OES_texture_float_linear');
    renderer.capabilities.floatRenderTarget = checkFloatRenderTarget();
    this.PMREMGenerator = new PMREMGenerator(renderer);
    engineState.PMREMGenerator = this.PMREMGenerator;
  },

  _createComposer(): void {
    this.composer = createComposer({ renderToScreen: true });
    const defaultScene = new BaseScene();
    this.renderPass = new RenderPass(
      defaultScene,
      defaultScene.camera as unknown as Camera,
      undefined,
      this.clearColor,
      this.clearAlpha
    );
    this.addPass(this.renderPass);

    const gammaPass = new PostprocessingPass();
    gammaPass.isGammaCorrectionPass = true;
    gammaPass.addSMAA({ quality: 'HIGH' });
    this.addPass(gammaPass);
  },

  _addEvents(): void {
    miscutils.onResize(this._resize, this);
    events.on('webgl_render', this._render, this);
    events.on('webgl_render_active', (active: boolean) => {
      this.active = active;
      engineState.active = active;
    });
  },

  _resize(w: number, h: number): void {
    const res = threeutils.globalUniforms.resolution.value;
    this.renderer.setSize(res.x, res.y, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
  },

  _render(_time: number, delta: number): void {
    if (!this.active) return;
    this.renderer.info.reset();
    this.composer.render(delta);
  },
};
