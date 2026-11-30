import { Color, Matrix4, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import { textureLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { ReflectorMesh, threeutils } from '../../engine/threeUtils';
import {
  blendmodes,
  cloudsChunk,
  colorutils,
  fit,
  fogChunk,
  fresnel,
  globalUBO,
  perturbnormal,
  sinenoise,
} from '../../shaders/chunks';

export type SeaSceneHost = BaseScene & {
  sky?: { mesh?: import('three').Mesh };
};

export class Sea {
  scene: SeaSceneHost;
  ready: DeferredPromise<void>;
  mesh!: ReflectorMesh;

  constructor(scene: SeaSceneHost) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  init(): void {
    const geo = new PlaneGeometry(1600, 1600);
    const savedSkyPos = new Vector3();

    const mesh = new ReflectorMesh(
      {
        textureSize: 256,
        mirrorCameraZoom: 0.8,
        onBeforeReflectorRender: () => {
          if (this.scene?.sky?.mesh) {
            savedSkyPos.copy(this.scene.sky.mesh.position);
            this.scene.sky.mesh.position.setScalar(0);
            this.scene.sky.mesh.scale.setScalar(100000);
          }
        },
        onAfterReflectorRender: () => {
          if (this.scene?.sky?.mesh) {
            this.scene.sky.mesh.position.copy(savedSkyPos);
            const baseScale = (this.scene.sky.mesh.userData.baseScale as number) || 2;
            this.scene.sky.mesh.scale.setScalar(baseScale);
          }
        },
      },
      geo,
      new ShaderMaterial({
        uniformsGroups: [threeutils.globalUBO],
        uniforms: {
          tMap1: { value: textureLoader.load('sea1-normal-highq.ktx2', 'repeat') },
          uColor: { value: new Color('#5a7aa2') },
          uColorFoam: { value: new Color('#ffffff') },
          tCloudsTop: { value: textureLoader.load('clouds_top-highq.png', 'repeat') },
          tReflection: { value: null },
          textureMatrix: { value: new Matrix4() },
          uReflectionResolution: { value: new Vector2() },
          uNormalStr: { value: 0.2 },
        },
        vertexShader: `
                uniform mat4 textureMatrix;

                ${globalUBO}

                varying vec4 vCoord;
                varying vec3 vNormal;
                varying vec3 wPos;
                varying vec3 vPos;
                varying vec2 vUv;

                void main() {
                    vUv = uv;
                    vNormal = normalize(normalMatrix * normal);

                    float up = (sin(time * 0.5 + 23.124) + sin(time * 0.15 + 3213.32)) * 0.2;
                    vec4 worldPos = modelMatrix * vec4(position, 1.0);
                    worldPos.y += up;
                    wPos = worldPos.xyz;
                    vCoord = textureMatrix * vec4(position, 1.0);

                    vec4 viewPos = viewMatrix * worldPos;
                    vPos = viewPos.xyz;
                    gl_Position = projectionMatrix * viewPos;
                }
            `,
        fragmentShader: `
                uniform sampler2D tCloudsTop;
                uniform sampler2D tMap1;
                uniform vec3 uColor;
                uniform vec3 uColorFoam;

                uniform sampler2D tReflection;
                uniform vec2 uReflectionResolution;
                uniform float uNormalStr;

                varying vec4 vCoord;
                varying vec3 vNormal;
                varying vec3 wPos;
                varying vec3 vPos;
                varying vec2 vUv;

                ${globalUBO}
                ${blendmodes}
                ${perturbnormal}
                ${fresnel}
                ${fit}
                ${sinenoise}
                ${colorutils}
                ${fogChunk}

                highp float rand(const in vec2 uv) {
                    const highp float a = 12.9898, b = 78.233, c = 43758.5453;
                    highp float dt = dot(uv.xy, vec2(a, b)), sn = mod(dt, 3.141592653589793);
                    return fract(sin(sn) * c);
                }

                vec4 getReflection(sampler2D tMap, vec2 tMapResolution, vec2 uv, float roughness) {
                    float framebufferLod = log2(tMapResolution.x) * roughness;
                    return texture2D(tMap, uv, framebufferLod);
                }

                void main() {
                    float az = abs(wPos.z);
                    float curveT = smoothstep(94.0, 210.0, az);
                    float roadCenter = 14.0 + curveT * (sin(wPos.z * 0.0041) * 22.0 + sin(wPos.z * 0.00173 + 1.7) * 16.0);
                    float coastCutoff = mix(52.0, roadCenter + 18.0, smoothstep(80.0, 125.0, az));
                    if (wPos.x < coastCutoff) discard;

                    vec3 normal = normalize(vNormal);
                    vec2 uv1 = wPos.xz * 0.004 + vec2(time * 0.001, time * 0.002);
                    vec3 normal1 = perturbNormal(-vPos, normal, tMap1, uv1, 1.4, 1.0);
                    vec2 uv2 = wPos.xz * 0.002 + vec2(time * 0.003 + 123.23, time * 0.001);
                    vec3 normal2 = perturbNormal(-vPos, normal, tMap1, uv2, 0.8, 1.0);
                    normal = min(normal1, normal2);

                    vec3 coord = vCoord.xyz / vCoord.w;
                    vec2 normalDistortion = coord.z * normal.xz * uNormalStr;
                    vec2 uvRef = (coord.xy - normalDistortion);
                    vec4 ref = getReflection(tReflection, uReflectionResolution, uvRef, 0.0);
                    vec3 col = mix(uColor, blendScreen(ref.rgb, uColor), fresnel(vPos, normal, 2.0));
                    float fooam = step(0.1, sinenoise1(wPos.xyz * vec3(1.2, 1.0, 0.2) + vec3(time * 0.6, 0.0, 0.0))) *
                    step(0.1, sinenoise1(wPos.xyz * vec3(1.1, 0.0, 0.2) + vec3(time * 1.1, 0.0, 0.0))) *
                    step(0.1, sinenoise1(wPos.xyz * vec3(1.1, 2.0, 0.05) + vec3(time * 1.05, 2.0, 0.0)));

                    ${cloudsChunk}

                    col *= fit(cloudsMult, 0.0, 1.0, 0.9, 1.0);
                    col = mix(col, uColorFoam * fit(cloudsMult, 0.0, 1.0, 0.7, 1.0), fooam);

                    addFog(col, length(-vPos));

                    gl_FragColor.rgb = col;
                    gl_FragColor.a = 1.0;
                }
            `,
      })
    );

    this.mesh = mesh;
    this.mesh.name = 'sea';
    this.mesh.position.set(500, -0.815, 0);
    this.mesh.rotation.x = Math.PI * -0.5;
    this.mesh.updateMatrixWorld(true);
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;

    this.scene.beforeRenderCbs.push(() => {
      const cam = this.scene.camera;
      this.mesh.position.set(Math.max(500, cam.position.x + 420), -0.815, cam.position.z);
      this.mesh.updateMatrixWorld(true);
    });

    this.scene.add(mesh);
    this.ready.resolve();
  }
}
