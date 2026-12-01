import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { textureLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { threeutils } from '../../engine/threeUtils';
import { eases, falloff, fit, flowmap, globalUBO } from '../../shaders/chunks';

export class Sky {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  mesh!: Mesh;

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const radius = 320;
    const geo = new SphereGeometry(radius, 32, 24);
    const mesh = new Mesh(
      geo,
      new ShaderMaterial({
        uniformsGroups: [threeutils.globalUBO],
        uniforms: {
          tMap: { value: textureLoader.load('sky-srgb-highq.png', 'srgb-repeat') },
          tFlow: { value: textureLoader.load('skyflow-highq.ktx2', 'repeat') },
          uColorHorizon: { value: new Color('#caf0fe') },
          uColorHorizonOverlay: { value: new Color('#d8eeff') },
          uColorSky: { value: new Color('#248fd5') },
          uColorClouds: { value: new Color('#ffe5c4') },
        },
        vertexShader: `
                varying vec2 vUv;
                varying vec3 wPos;

                void main() {
                    vUv = uv;
                    wPos = position;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
        fragmentShader: `
                uniform sampler2D tMap;
                uniform sampler2D tFlow;
                uniform vec3 uColorHorizon;
                uniform vec3 uColorHorizonOverlay;
                uniform vec3 uColorSky;
                uniform vec3 uColorClouds;
                uniform vec3 uColorSun;
                varying vec2 vUv;
                varying vec3 wPos;

                ${globalUBO}
                ${eases}
                ${flowmap}
                ${fit}
                ${falloff}

                void main() {
                    float limits = smoothstep(0.0, 0.025, vUv.y) * smoothstep(1.0, 1.0 - 0.025, vUv.y);
                    float clouds = applyFlowmap(tMap, vUv * vec2(2.0, 1.0) + vec2(time * 0.001 + 0.135, 0.0), tFlow, vUv, 0.2, vec2(0.125, 0.075) * limits).r;

                    float normY = wPos.y / 320.0;
                    vec3 color = mix(uColorHorizon, uColorSky, power1InOut(fit(normY, -0.05, 0.35, 0.0, 1.0)));
                    float cloudFade = smoothstep(-0.02, 0.06, normY);
                    color = mix(color, uColorClouds, power2Out(clouds) * cloudFade);
                    color = mix(color, uColorHorizonOverlay, fit(normY, -0.04, 0.06, 1.0, 0.0));
                    if (normY < -0.04) {
                        color = uColorHorizonOverlay;
                    }

                    gl_FragColor.rgb = color;
                    gl_FragColor.a = 1.0;
                }
            `,
        side: BackSide,
        depthWrite: false,
      })
    );

    this.mesh = mesh;
    this.mesh.name = 'sky';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.userData.baseScale = 1;

    this.scene.beforeRenderCbs.push(() => {
      mesh.position.copy(this.scene.camera.position);
    });

    this.scene.add(mesh);
    this.ready.resolve();
  }
}
