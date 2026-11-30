import { Color, DataTexture, FloatType, RGBAFormat, ShaderMaterial } from 'three';
import { renderInfo } from '../../engine/events';
import { createParticlesGPU, ParticlesGPUMesh } from '../../engine/gpuComputation';
import { geometryLoader, textureLoader } from '../../engine/loaders';
import { DeferredPromise, miscutils } from '../../engine/misc';
import { BaseScene } from '../../engine/scene';
import { threeutils } from '../../engine/threeUtils';
import { colorutils, fit, fogChunk, rotate, sinenoise, vertexanimation } from '../../shaders/chunks';

export class Birds {
  scene: BaseScene;
  ready: DeferredPromise<void>;
  mesh!: ParticlesGPUMesh;
  fakeTime!: { value: number };

  constructor(scene: BaseScene) {
    this.scene = scene;
    this.ready = miscutils.deferred<void>();
    this.init();
  }

  async init(): Promise<void> {
    const curveTex = textureLoader.loadCurves('birds-curve.bin', true, 1);
    const [birdGeo] = await Promise.all([
      geometryLoader.vertexAnimation('bird.bin'),
      curveTex._loaded,
    ]);

    const birdCount = 25;
    this.mesh = createParticlesGPU(
      { geometry: birdGeo, particles: birdCount },
      {
        uniforms: {
          tPositionsPrev: { value: null },
          uColor: { value: new Color('#dfdfdf') },
          ...(birdGeo.__vertexAnimationUniforms || {}),
        },
        vertexShader: `
                attribute vec2 texuv;
                attribute vec4 rand;

                uniform sampler2D tPositions;
                uniform sampler2D tPositionsPrev;

                ${rotate}
                ${vertexanimation}

                uniform sampler2D tPosition;
                uniform sampler2D tNormal;

                varying vec3 vNormal;
                varying vec3 vLDir;
                varying float vVar;
                varying vec4 vPos;

                void main() {
                    vec4 currentOffset = texture2D(tPositions, texuv);
                    vec4 prevOffset = texture2D(tPositionsPrev, texuv);

                    float timeoffset = rand.x * 10.0;
                    vec3 pos = getAnimData(tPosition, timeoffset);
                    vec3 n = getAnimData(tNormal, timeoffset);

                    vec3 dir = normalize(prevOffset.xyz - currentOffset.xyz);
                    mat3 rotX = rotateX(-dir.y);
                    mat3 rotY = rotateY(atan(dir.x, dir.z));
                    pos = rotY * rotX * pos;
                    n = rotY * rotX * n;

                    vNormal = normalize(normalMatrix * n);
                    vLDir = (viewMatrix * vec4(normalize(vec3(1.0)), 0.0)).xyz;
                    vVar = rand.y;
                    vPos = viewMatrix * vec4(pos + currentOffset.xyz, 1.0);
                    gl_Position = projectionMatrix * vPos;
                }
            `,
        fragmentShader: `
                ${colorutils}
                ${fit}
                ${fogChunk}

                uniform vec3 uColor;

                varying vec3 vLDir;
                varying vec3 vNormal;
                varying float vVar;
                varying vec4 vPos;

                void main() {
                    float sh = max(0.0, dot(normalize(vNormal), normalize(vLDir)));
                    sh = step(0.5, sh);

                    vec3 col = uColor * 0.95 + uColor * vVar * 0.05;
                    col = mix(col * 0.1, col, sh);

                    addFog(col, length(-vPos.xyz));

                    gl_FragColor.rgb = col;
                    gl_FragColor.a = 1.0;
                }
            `,
        transparent: false,
      }
    );

    this.mesh.name = 'birds';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.createComputation({ customVariables: true });

    const initialPosTex = (this.mesh.material as ShaderMaterial).uniforms.tPositions
      .value as DataTexture;
    const width = (initialPosTex.image as { width: number; height: number }).width;
    const height = (initialPosTex.image as { width: number; height: number }).height;
    const velData = new Float32Array(width * height * 4);
    for (let i = 3; i <= velData.length; i += 4) {
      velData[i] = Math.random();
    }
    const initialVelTex = new DataTexture(velData, width, height, RGBAFormat, FloatType);
    initialVelTex.needsUpdate = true;

    const velVar = this.mesh._computation.addVariable(
      'tVelocities',
      `
                uniform float dtRatio;
                uniform float uTime;
                uniform float uCurveWidth;
                uniform float uSnap;
                uniform sampler2D tCurve;

                ${sinenoise}
                ${fit}

                float hash11(float p) {
                    p = fract(p * .1031);
                    p *= p + 33.33;
                    p *= p + p;
                    return fract(p);
                }

                void main() {
                    vec2 vUv = gl_FragCoord.xy / resolution.xy;

                    float groups = 5.0;
                    float offset = floor(vUv.x / (1.0 / groups));
                    float hash = hash11(offset);
                    float direction = fit(floor(hash * 2.0), 0.0, 1.0, -1.0, 1.0);
                    float speed = 2.0 * direction * fit(hash, 0.0, 1.0, 0.75, 1.0);
                    float progress = uTime * speed + uCurveWidth * (1.0 / groups) * offset;
                    vec3 c1 = texture2D(tCurve, vec2(floor(mod(progress, uCurveWidth)) / uCurveWidth, 0.0)).rgb;
                    vec3 c2 = texture2D(tCurve, vec2(floor(mod(progress + 1.0, uCurveWidth)) / uCurveWidth, 0.0)).rgb;
                    vec3 target = mix(c1, c2, fract(progress));

                    vec4 prevVel = texture2D(tVelocities, vUv);

                    if (uSnap > 0.9) {
                        prevVel.xyz = target;
                    } else if (uSnap > 0.4) {
                        prevVel.xyz = vec3(0.0);
                    } else {
                        vec4 prevPos = texture2D(tPositions, vUv);

                        float nAmount = 0.005 * dtRatio;
                        prevVel.x += sinenoise1(prevPos.xyz + prevVel.w * 12.245243 + uTime * 0.05) * nAmount;
                        prevVel.y += sinenoise1(prevPos.xyz + prevVel.w * 532.564 + uTime * 0.1) * nAmount;
                        prevVel.z += sinenoise1(prevPos.xyz + prevVel.w * 645653.34523 + uTime * 0.025) * nAmount;

                        vec3 delta = (target - prevPos.xyz) * 0.000275;
                        prevVel.xyz += delta * dtRatio;

                        prevVel.xyz *= exp2(log2(0.99) * dtRatio);
                    }

                    gl_FragColor.rgb = prevVel.xyz;
                    gl_FragColor.a = prevVel.w;
                }
            `,
      initialVelTex
    );

    velVar.material.uniforms = {
      ...velVar.material.uniforms,
      ...threeutils.globalUniforms,
      uCurveWidth: { value: (curveTex.image as { width: number }).width },
      tCurve: { value: curveTex },
      uTime: { value: 0 },
      uSnap: { value: 0 },
    };

    const posVar = this.mesh._computation.addVariable(
      'tPositions',
      `
                uniform float dtRatio;
                uniform float uSnap;

                void main() {
                    vec2 vUv = gl_FragCoord.xy / resolution.xy;

                    vec4 prevPos = texture2D(tPositions, vUv);
                    vec4 prevVel = texture2D(tVelocities, vUv);

                    vec3 pos;

                    if (uSnap > 0.9) pos = prevVel.xyz;
                    else if (uSnap > 0.4) pos = prevPos.rgb;
                    else pos = prevPos.xyz + prevVel.xyz * dtRatio;

                    gl_FragColor.rgb = pos;
                    gl_FragColor.a = prevPos.w;
                }
            `,
      initialPosTex
    );

    posVar.material.uniforms = {
      uSnap: { value: 0 },
      ...posVar.material.uniforms,
      ...threeutils.globalUniforms,
    };

    this.mesh._computation.setVariableDependencies(velVar, [posVar, velVar]);
    this.mesh._computation.setVariableDependencies(posVar, [posVar, velVar]);
    this.mesh._computation.init();

    this.fakeTime = velVar.material.uniforms.uTime as { value: number };
    this.snap();

    this.mesh.afterCompute = () => {
      const mat = this.mesh.material as ShaderMaterial;
      mat.uniforms.tPositions.value = this.mesh._computation.getCurrentRenderTarget(posVar).texture;
      mat.uniforms.tPositionsPrev.value =
        this.mesh._computation.getAlternateRenderTarget(posVar).texture;
      this.fakeTime.value += renderInfo.delta * 1e-3;
    };

    this.scene.add(this.mesh);
    this.ready.resolve();
  }

  snap(): void {
    const velVar = this.mesh._computation.variables[0];
    const posVar = this.mesh._computation.variables[1];
    this.fakeTime.value = 0;
    velVar.material.uniforms.uSnap.value = 1;
    posVar.material.uniforms.uSnap.value = 1;
    this.mesh._computation.compute();
    this.mesh._computation.compute();
    velVar.material.uniforms.uSnap.value = 0.5;
    posVar.material.uniforms.uSnap.value = 0.5;
    this.mesh._computation.compute();
    this.mesh._computation.compute();
    velVar.material.uniforms.uSnap.value = 0;
    posVar.material.uniforms.uSnap.value = 0;
  }
}
