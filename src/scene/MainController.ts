import { Camera, Mesh, Scene } from 'three';
import { events, gsap } from '../engine/events';
import { globalEngine } from '../engine/globalEngine';
import { LoadableTexture } from '../engine/loaders';
import { DeferredPromise, miscutils } from '../engine/misc';
import { EffectComposer } from '../engine/postprocessing';
import { BaseScene } from '../engine/scene';
import { threeutils } from '../engine/threeUtils';
import { BaseShaderMaterial, IntroShaderMaterial } from '../shaders/materials';
import { EnvironmentScene } from './EnvironmentScene';

export class MainController {
  options?: unknown;
  state = 0;
  ready: DeferredPromise<void>;
  material!: BaseShaderMaterial;
  materialIntro!: IntroShaderMaterial;
  mainMesh!: Mesh;
  envScene!: EnvironmentScene;
  envComposer!: EffectComposer;

  constructor(options?: unknown) {
    this.options = options;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    this.initGlobalPlane();
    await this.initScenes();

    const rootScene = (globalEngine.renderPass as unknown as { scene: BaseScene }).scene;
    rootScene.beforeRenderCbs.push(() => {
      this.render();
    });

    events.on('webgl_overlay_animation', this.overlayAnimation, this);
    this.ready.resolve();
    events.emit('webgl_render_active', true);

    await globalEngine.initialSceneLoaded;
    this.introAnimation();
  }

  initGlobalPlane(): void {
    const triGeo = threeutils.triangle;
    this.material = new BaseShaderMaterial();
    this.materialIntro = new IntroShaderMaterial();

    this.mainMesh = new Mesh(triGeo, this.material);
    this.mainMesh.frustumCulled = false;
    this.mainMesh.name = 'Main triangle mesh';

    const rootScene = (globalEngine.renderPass as unknown as { scene: BaseScene }).scene;
    rootScene.add(this.mainMesh);

    this.mainMesh.material = this.materialIntro;
    rootScene._upload();
    this.mainMesh.material = this.material;
    rootScene._upload();
  }

  async initScenes(): Promise<void> {
    this.envScene = new EnvironmentScene(this);
    this.envComposer = threeutils.createComposer({
      scene: this.envScene as unknown as Scene & { camera: Camera },
    });

    await Promise.all([
      (this.materialIntro.uniforms.tIntro.value as LoadableTexture)._loaded,
      (this.materialIntro.uniforms.tLUT.value as LoadableTexture)._loaded,
      this.envScene.uploaded,
    ]);
  }

  render(): void {
    this.envComposer.render();
    if (this.state === 0) {
      this.mainMesh.material = this.materialIntro;
      this.materialIntro.uniforms.tScene.value = this.envComposer.readBuffer.texture;
    } else if (this.state === 1) {
      this.mainMesh.material = this.material;
      this.material.uniforms.tScene.value = this.envComposer.readBuffer.texture;
    }
  }

  overlayAnimation(value = 1): void {
    gsap.to(this.material.uniforms.uOverlayTransition, {
      value,
      duration: 1,
      ease: 'power2.inOut',
    });
  }

  async introAnimation(): Promise<void> {
    this.state = 0;
    this.envScene.playIntroAnimation();
    await gsap.to(this.materialIntro.uniforms.uTransition, {
      value: 1,
      duration: 4,
      ease: 'none',
    });
    this.state = 1;
  }
}
