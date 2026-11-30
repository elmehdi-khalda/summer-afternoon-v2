import {
  BloomEffect,
  DepthOfFieldEffect,
  EffectComposer as PostEffectComposer,
  EffectPass,
  FXAAEffect,
  GaussianBlurPass,
  GodRaysEffect,
  KawaseBlurPass,
  KernelSize,
  SelectiveBloomEffect,
  SMAAEffect,
  SMAAPreset,
} from 'postprocessing';
import {
  Camera,
  Color,
  DepthTexture,
  HalfFloatType,
  LinearEncoding,
  Object3D,
  OrthographicCamera,
  Scene,
  sRGBEncoding,
  Texture,
  UnsignedByteType,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { engineState, globalUniforms } from './globals';
import { miscutils } from './misc';

const effectCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
let dummyRT: WebGLRenderTarget | null = null;

export function createComposerRT(options: { samples?: number; depthBuffer?: boolean } = {}): WebGLRenderTarget {
  return new WebGLRenderTarget(2, 2, {
    type: engineState.HDR ? HalfFloatType : UnsignedByteType,
    encoding: engineState.HDR ? LinearEncoding : sRGBEncoding,
    samples: options.samples || 0,
    depthBuffer: options.depthBuffer !== false,
  });
}

export function createDummyRT(): WebGLRenderTarget {
  const rt = createComposerRT();
  rt.setSize = () => {};
  rt.dispose = () => {};
  return rt;
}

export function createComposer(
  options: {
    samples?: number;
    depthBuffer?: boolean;
    renderToScreen?: boolean;
    depthTexture?: boolean;
    autoResize?: boolean;
    scene?: Scene & { camera: Camera };
  } = {}
): EffectComposer & { _autoResize?: () => void } {
  const composer = new EffectComposer(engineState.renderer, createComposerRT(options)) as EffectComposer & {
    _autoResize?: () => void;
  };
  composer.renderTarget1.texture.name = 'EffectComposer.rt1';
  composer.renderToScreen = options.renderToScreen || false;

  if (options.depthTexture === true) {
    composer.writeBuffer.depthTexture = new DepthTexture(2, 2);
    composer.readBuffer.depthTexture = new DepthTexture(2, 2);
  }

  if (options.autoResize !== false) {
    const res = globalUniforms.resolution.value;
    composer._autoResize = () => composer.setSize(res.x, res.y);
    miscutils.onResize(composer._autoResize);
  }

  if (options.scene && typeof options.scene === 'object') {
    composer.addPass(new RenderPass(options.scene, options.scene.camera));
  }

  return composer;
}

export class PostprocessingPass extends Pass {
  isPostprocessingPass = true;
  isGammaCorrectionPass = false;
  _effectComposer: PostEffectComposer;

  constructor() {
    super();
    this._effectComposer = new PostEffectComposer(engineState.renderer);
    this._effectComposer.inputBuffer.dispose();
    this._effectComposer.outputBuffer.dispose();
    if (!dummyRT) dummyRT = createDummyRT();
    this._effectComposer.inputBuffer = dummyRT;
    this._effectComposer.outputBuffer = dummyRT;
    this._effectComposer.autoRenderToScreen = false;
  }

  override setSize(width: number, height: number): void {
    for (const pass of this._effectComposer.passes) {
      pass.setSize(width, height);
    }
  }

  override render(
    _renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number
  ): void {
    this._effectComposer.inputBuffer = readBuffer;
    this._effectComposer.outputBuffer = writeBuffer;
    this._effectComposer.render(deltaTime);
  }

  addGammaCorrection(): EffectPass {
    const pass = new EffectPass(effectCamera);
    pass.renderToScreen = true;
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = true;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addFXAA(): EffectPass {
    const pass = new EffectPass(effectCamera, new FXAAEffect());
    pass.renderToScreen = true;
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = true;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addSMAA(options: { quality?: keyof typeof SMAAPreset } = {}): EffectPass {
    const presetKey = (options.quality?.toUpperCase() || 'HIGH') as keyof typeof SMAAPreset;
    const pass = new EffectPass(effectCamera, new SMAAEffect({ preset: SMAAPreset[presetKey] }));
    pass.renderToScreen = true;
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = true;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addKawaseBlur(options: { kernelSize?: KernelSize } = {}): KawaseBlurPass {
    const pass = new KawaseBlurPass(options);
    (pass.blurMaterial as unknown as { kernelSize: KernelSize }).kernelSize =
      typeof options.kernelSize === 'number' ? options.kernelSize : KernelSize.MEDIUM;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addGaussianBlur(options: ConstructorParameters<typeof GaussianBlurPass>[0] = {}): GaussianBlurPass {
    const pass = new GaussianBlurPass(options);
    this._effectComposer.addPass(pass);
    return pass;
  }

  addBloom(options: ConstructorParameters<typeof BloomEffect>[0] = {}): EffectPass {
    const pass = new EffectPass(effectCamera, new BloomEffect({ ...options, mipmapBlur: true }));
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = false;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addSelectiveBloom(
    scene: Scene & { camera: Camera },
    objects: Object3D | Object3D[],
    depthTexture: Texture,
    options: ConstructorParameters<typeof SelectiveBloomEffect>[2] = {}
  ): EffectPass {
    if (!scene || !objects || !depthTexture) {
      throw new Error('Selective Bloom requires scene, objects and depth texture.');
    }
    const effect = new SelectiveBloomEffect(scene, scene.camera, { ...options, mipmapBlur: true });
    effect.selection.set(Array.isArray(objects) ? objects : [objects]);
    const pass = new EffectPass(effectCamera, effect);
    pass.needsDepthTexture = false;
    pass.setDepthTexture(depthTexture);
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = false;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addGodRays(
    camera: Camera,
    lightSource: Object3D,
    depthTexture: Texture,
    options: ConstructorParameters<typeof GodRaysEffect>[2] = {}
  ): EffectPass {
    if (!camera || !lightSource || !depthTexture) {
      throw new Error('Godrays requires scene camera, light source and depth texture.');
    }
    const effect = new GodRaysEffect(camera, lightSource as unknown as import('three').Mesh, {
      kernelSize: KernelSize.SMALL,
      ...options,
    });
    const pass = new EffectPass(camera, effect);
    pass.needsDepthTexture = false;
    pass.setDepthTexture(depthTexture);
    effect.blurPass.kernelSize = options.kernelSize || KernelSize.SMALL;
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = false;
    this._effectComposer.addPass(pass);
    return pass;
  }

  addDOF(
    camera: Camera & { target?: import('three').Vector3 },
    depthTexture: Texture,
    options: ConstructorParameters<typeof DepthOfFieldEffect>[1] & { cameraTarget?: boolean } = {}
  ): EffectPass {
    if (!camera || !depthTexture) {
      throw new Error('DOF requires scene camera and depth texture.');
    }
    const effect = new DepthOfFieldEffect(camera, {
      resolutionScale: 0.5,
      worldFocusDistance: 4,
      worldFocusRange: 10,
      bokehScale: 5,
      ...options,
    });
    const pass = new EffectPass(camera, effect);
    if (options.cameraTarget && camera.target) {
      effect.target = camera.target;
    }
    pass.needsDepthTexture = false;
    pass.setDepthTexture(depthTexture);
    (pass.fullscreenMaterial as unknown as { encodeOutput: boolean }).encodeOutput = false;
    this._effectComposer.addPass(pass);
    return pass;
  }

  override dispose(): void {
    this._effectComposer.dispose();
  }
}

export { Color, EffectComposer };
