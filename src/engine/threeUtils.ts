import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  DirectionalLight,
  FloatType,
  InstancedMesh,
  LinearEncoding,
  LinearFilter,
  LinearMipmapLinearFilter,
  LOD,
  Material,
  MathUtils,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  NearestFilter,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  Raycaster,
  RGBADepthPacking,
  Scene,
  ShaderMaterial,
  Sphere,
  Spherical,
  sRGBEncoding,
  Texture,
  UniformsGroup,
  UnsignedByteType,
  HalfFloatType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { client } from './client';
import { renderInfo } from './events';
import { engineState, globalUBO, globalUniforms, plane, triangle } from './globals';
import { PlaneInteraction } from './input';
import { math } from './math';
import { createComposer, createComposerRT, createDummyRT, PostprocessingPass } from './postprocessing';

const _v1Cull = new Vector3();
const _boxCull = new Box3();
const _matCull = new Matrix4();

export function frustumcullInstanced(mesh: InstancedMesh): void {
  mesh.geometry.computeBoundingSphere();
  const instanceMatrix = mesh.instanceMatrix;
  const positions: number[][] = [];
  let maxScale = 0;
  _boxCull.makeEmpty();

  for (let i = 0; i < instanceMatrix.count; i++) {
    const slice: number[] = [];
    for (let k = 0; k < 16; k++) {
      slice.push(instanceMatrix.array[i * 16 + k]);
    }
    _matCull.fromArray(slice);
    _v1Cull.setFromMatrixPosition(_matCull);
    positions.push(_v1Cull.toArray());
    _boxCull.expandByPoint(_v1Cull);
    _v1Cull.setFromMatrixScale(_matCull);
    maxScale = Math.max(maxScale, Math.max(_v1Cull.x, Math.max(_v1Cull.y, _v1Cull.z)));
  }

  _boxCull.getCenter(mesh.geometry.boundingSphere!.center);
  let maxDistSq = 0;
  for (let i = 0; i < positions.length; i++) {
    maxDistSq = Math.max(
      maxDistSq,
      mesh.geometry.boundingSphere!.center.distanceToSquared(_v1Cull.fromArray(positions[i]))
    );
  }

  mesh.geometry.boundingSphere!.radius =
    Math.sqrt(maxDistSq) + mesh.geometry.boundingSphere!.radius * maxScale;
  mesh.frustumCulled = true;
}

export const threeutils = {
  plane,
  triangle,
  globalUBO: globalUBO as UniformsGroup,
  globalUniforms,
  planeInteraction: new PlaneInteraction(),
  createComposerRT,
  createComposer,
  createDummyRT,
  frustumcullInstanced,
};

export function checkFloatRenderTarget(): boolean {
  const rt = new WebGLRenderTarget(1, 1, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    type: FloatType,
  });
  const testScene = new Scene();
  const testMat = new ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position, 1.0); }',
    fragmentShader:
      'void main() { gl_FragColor.rgb = vec3(0.0, 1.0 / 10.0, 1.0 / 20.0); gl_FragColor.a = 1.0; }',
  });
  testScene.add(new Mesh(triangle, testMat));

  const prevTarget = engineState.renderer.getRenderTarget();
  engineState.renderer.setRenderTarget(rt);
  engineState.renderer.render(testScene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));

  const pixels = new Float32Array(4);
  engineState.renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, pixels);
  engineState.renderer.setRenderTarget(prevTarget);
  rt.dispose();
  testMat.dispose();

  return !(pixels[0] !== 0 || pixels[1] < 0.1 || pixels[2] < 0.05 || pixels[3] < 1);
}

const _v1Lod = new Vector3();
const _v2Lod = new Vector3();

export class LODExtended extends LOD {
  _hideDistance: number;
  _currentLevel = 0;

  constructor({ hideDistance = Infinity }: { hideDistance?: number } = {}) {
    super();
    this._hideDistance = hideDistance;
    this.matrixWorldAutoUpdate = false;
  }

  override addLevel(object: Object3D, distance = 0, hysteresis = 0): this {
    const mesh = object as Mesh;
    if (mesh.geometry && !mesh.geometry.boundingSphere) {
      mesh.geometry.computeBoundingSphere();
    }
    return super.addLevel(object, distance, hysteresis);
  }

  override raycast(raycaster: Raycaster, intersects: import('three').Intersection[]): void {
    if (!this.levels.length) return;
    const scale = Math.max(..._v1Lod.setFromMatrixScale(this.matrixWorld).toArray());
    const mesh0 = this.levels[0].object as Mesh;
    _v1Lod.setFromMatrixPosition(this.matrixWorld).add(mesh0.geometry.boundingSphere!.center);
    const dist = raycaster.ray.origin.distanceTo(_v1Lod) - mesh0.geometry.boundingSphere!.radius * scale;
    this.getObjectForDistance(dist)?.raycast(raycaster, intersects);
  }

  override update(camera: Camera): void {
    if (!this.levels.length) return;
    _v1Lod.setFromMatrixPosition(camera.matrixWorld);
    const scale = Math.max(..._v2Lod.setFromMatrixScale(this.matrixWorld).toArray());
    const mesh0 = this.levels[0].object as Mesh;
    _v2Lod.setFromMatrixPosition(this.matrixWorld).add(mesh0.geometry.boundingSphere!.center);
    const camZoom = (camera as PerspectiveCamera).zoom || 1;
    const dist = (_v1Lod.distanceTo(_v2Lod) - mesh0.geometry.boundingSphere!.radius * scale) / camZoom;

    this.levels[0].object.visible = true;
    let i = 1;
    const len = this.levels.length;
    for (; i < len; i++) {
      let levelDist = this.levels[i].distance;
      if (this.levels[i].object.visible) {
        levelDist -= levelDist * this.levels[i].hysteresis;
      }
      if (dist >= levelDist) {
        this.levels[i - 1].object.visible = false;
        this.levels[i].object.visible = true;
      } else {
        break;
      }
    }

    this._currentLevel = i - 1;
    if (this._currentLevel === len - 1 && dist > this._hideDistance) {
      i = 0;
    }
    for (; i < len; i++) {
      this.levels[i].object.visible = false;
    }
  }
}

const _v0CSM = new Vector3();
const depthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });

function setOrthographicFrustum(cam: OrthographicCamera, size: number): void {
  cam.left = -size;
  cam.right = size;
  cam.top = size;
  cam.bottom = -size;
  cam.updateProjectionMatrix();
}

export class FollowCSMLight extends DirectionalLight {
  _scene: Scene & { camera: Camera & { target: Vector3 } };
  _camera: Camera & { target: Vector3 };
  _offset: Vector3;
  _forwardOffset: number;
  _shadowMapSize: number;
  _lastLightUpdate = -1;
  csmMaps: WebGLRenderTarget[] = [];
  csmMatrix = new Matrix4();

  constructor({
    color = '#ffffff',
    intensity = 1,
    scene = null,
    positionOffset = new Spherical(2, Math.PI * 0.2, 0),
    forwardOffset = 5,
    castShadow = true,
    shadowMapSize = 2048,
    shadowSize = 12,
    csm = true,
    csmMapSize = Math.min(
      client.device === 'mobile' ? 4096 : 8192,
      engineState.renderer.capabilities.maxTextureSize
    ),
    csmBoundingSphere = new Sphere(new Vector3(), 1),
    csmNear = 1,
    csmLODLevel = 1,
    cameraLayer = 30,
    skipCSMMeshes = [],
  }: {
    color?: string;
    intensity?: number;
    scene?: (Scene & { camera: Camera & { target: Vector3 } }) | null;
    positionOffset?: Spherical;
    forwardOffset?: number;
    castShadow?: boolean;
    shadowMapSize?: number;
    shadowSize?: number;
    csm?: boolean;
    csmMapSize?: number;
    csmBoundingSphere?: Sphere;
    csmNear?: number;
    csmLODLevel?: number;
    cameraLayer?: number;
    skipCSMMeshes?: Object3D[];
  } = {}) {
    super(color, intensity);
    if (!scene) throw new Error('Follow CSM light requires a scene');

    this.name = 'followCSM';
    this._scene = scene;
    this._camera = scene.camera;
    this._offset = new Vector3().setFromSpherical(positionOffset);
    this._forwardOffset = forwardOffset;
    this._shadowMapSize = shadowMapSize;
    this.castShadow = castShadow;
    this.shadow.mapSize.width = shadowMapSize;
    this.shadow.mapSize.height = shadowMapSize;
    setOrthographicFrustum(this.shadow.camera, shadowSize);

    if (csm) {
      this.csmMaps = new Array(csmLODLevel)
        .fill(null)
        .map(
          () =>
            new WebGLRenderTarget(csmMapSize, csmMapSize, {
              minFilter: NearestFilter,
              magFilter: NearestFilter,
            })
        );

      const csmCam = new OrthographicCamera();
      const sph = new Spherical().copy(positionOffset);
      sph.radius = Math.max(sph.radius, csmBoundingSphere.radius);
      csmCam.position.copy(csmBoundingSphere.center).add(_v0CSM.setFromSpherical(sph));
      csmCam.lookAt(csmBoundingSphere.center);
      csmCam.near = csmNear;
      csmCam.far = sph.radius * 2 - csmNear;
      setOrthographicFrustum(csmCam, sph.radius);
      csmCam.updateMatrixWorld();
      csmCam.layers.set(cameraLayer);

      this.csmMatrix.set(
        0.5, 0, 0, 0.5,
        0, 0.5, 0, 0.5,
        0, 0, 0.5, 0.5,
        0, 0, 0, 1
      );
      this.csmMatrix.multiply(csmCam.projectionMatrix);
      this.csmMatrix.multiply(csmCam.matrixWorldInverse);

      type CSMMesh = Mesh & {
        __prevMaterial?: Material | Material[];
        __prevAutoUpdate?: boolean;
      };

      this._scene.traverse((obj) => {
        const mesh = obj as CSMMesh;
        if (
          mesh.material &&
          (mesh.material as Material).isMaterial &&
          (mesh.visible || (mesh.parent as LOD | null)?.isLOD) &&
          mesh.castShadow &&
          !skipCSMMeshes.some((s) => s === mesh)
        ) {
          mesh.__prevMaterial = mesh.material;
          mesh.material = mesh.customDepthMaterial || depthMaterial;
          mesh.layers.enable(cameraLayer);
        }
        if ((obj as LOD).isLOD) {
          (obj as CSMMesh).__prevAutoUpdate = (obj as LOD).autoUpdate;
          (obj as LOD).autoUpdate = false;
        }
      });

      const prevRT = engineState.renderer.getRenderTarget();
      const prevAutoClear = engineState.renderer.autoClear;
      const prevColor = new Color();
      engineState.renderer.getClearColor(prevColor);
      const prevAlpha = engineState.renderer.getClearAlpha();

      for (let level = 0; level < this.csmMaps.length; level++) {
        this._scene.traverse((obj) => {
          if ((obj as LOD).isLOD) {
            (obj as LOD).levels.forEach((l, idx) => {
              l.object.visible = idx === level;
            });
          }
        });
        engineState.renderer.setRenderTarget(this.csmMaps[level]);
        engineState.renderer.autoClear = false;
        engineState.renderer.setClearColor('#ffffff', 1);
        engineState.renderer.clear(true, true, false);
        engineState.renderer.render(this._scene, csmCam);
      }

      engineState.renderer.setClearColor(prevColor, prevAlpha);
      engineState.renderer.autoClear = prevAutoClear;
      engineState.renderer.setRenderTarget(prevRT);

      this._scene.traverse((obj) => {
        const mesh = obj as CSMMesh;
        if ((obj as LOD).isLOD) {
          (obj as LOD).autoUpdate = mesh.__prevAutoUpdate!;
          delete mesh.__prevAutoUpdate;
        }
        if (!mesh.material || !(mesh.material as Material).isMaterial) return;
        if (mesh.__prevMaterial) {
          mesh.material = mesh.__prevMaterial;
          delete mesh.__prevMaterial;
        }
        if (mesh.layers.test({ mask: 1 << cameraLayer } as import('three').Layers)) {
          mesh.layers.disable(cameraLayer);
        }
        const shaderMat = mesh.material as ShaderMaterial;
        if (shaderMat.uniforms?.csmMap) {
          if ((mesh.parent as LOD | null)?.isLOD) {
            const lodIdx = (mesh.parent as LOD).levels.findIndex((l) => l.object === mesh);
            if (lodIdx > -1) {
              shaderMat.uniforms.csmMap.value =
                this.csmMaps[this.csmMaps.length > lodIdx ? lodIdx : 0].texture;
            }
          } else {
            shaderMat.uniforms.csmMap.value = this.csmMaps[0].texture;
          }
        }
        if (shaderMat.uniforms?.csmMatrix?.value) {
          (shaderMat.uniforms.csmMatrix.value as Matrix4).copy(this.csmMatrix);
        }
        if (shaderMat.uniforms?.csmOptions?.value) {
          (shaderMat.uniforms.csmOptions.value as Vector4).set(
            csmMapSize,
            1,
            shadowSize * 0.75,
            shadowSize
          );
        }
        if (shaderMat.uniforms?.csmTarget?.value) {
          shaderMat.uniforms.csmTarget.value = this.target.position;
        }
      });
    }
  }

  override updateMatrixWorld(force?: boolean): void {
    if (this._lastLightUpdate !== renderInfo.time) {
      this._lastLightUpdate = renderInfo.time;
      this.target.position.copy(this._camera.target);
      this.target.position.addScaledVector(
        _v0CSM.copy(this._camera.target).sub(this._camera.position).normalize(),
        this._forwardOffset
      );
      this.target.updateMatrixWorld();
      this.position.copy(this.target.position).add(this._offset);

      if (engineState.adaptiveMultiplier < 0.9) {
        if (this.shadow.mapSize.width > this._shadowMapSize * 0.5) {
          this.shadow.mapSize.width = this._shadowMapSize * 0.5;
          this.shadow.mapSize.height = this._shadowMapSize * 0.5;
          this.shadow.map?.dispose();
          (this.shadow as unknown as { map: WebGLRenderTarget | null }).map = null;
        }
      } else if (this.shadow.mapSize.width < this._shadowMapSize) {
        this.shadow.mapSize.width = this._shadowMapSize;
        this.shadow.mapSize.height = this._shadowMapSize;
        this.shadow.map?.dispose();
        (this.shadow as unknown as { map: WebGLRenderTarget | null }).map = null;
      }
    }
    super.updateMatrixWorld(force);
  }
}

export class BlurRenderer {
  _width: number;
  _height: number;
  _passes: number;
  _composer: ReturnType<typeof createComposer>;
  _blurPass: PostprocessingPass;

  constructor(width: number, height: number, passes: number) {
    this._width = width;
    this._height = height;
    this._passes = passes;
    this._composer = createComposer({ depthBuffer: false, autoResize: false });
    this._composer.setSize(width, height);
    this._composer.renderTarget1.dispose();
    this._composer.renderTarget2.dispose();
    this._blurPass = new PostprocessingPass();
    this._blurPass.addKawaseBlur({ kernelSize: math.clamp(passes, 0, 5) });
    this._composer.addPass(this._blurPass);
    this._blurPass._effectComposer.render(0);
  }

  render(rt: WebGLRenderTarget): void {
    this._composer.writeBuffer = rt;
    this._composer.readBuffer = rt;
    this._composer.render(renderInfo.delta);
  }

  dispose(): void {
    this._blurPass.dispose();
    this._composer.dispose();
  }
}

const MIPS_DATA = {
  position: [
    -1, -1, 0, 0.3333333730697632, -1, 0, -1, 1, 0, 0.3333333730697632, 1, 0, 0.3333333730697632, -1, 0, 1,
    -1, 0, 0.3333333730697632, 0, 0, 1, 0, 0, 0.3333333730697632, 0, 0, 0.6666666865348816, 0, 0,
    0.3333333730697632, 0.5, 0, 0.6666666865348816, 0.5, 0, 0.3333333730697632, 0.5, 0, 0.5000000596046448,
    0.5, 0, 0.3333333730697632, 0.75, 0, 0.5000000596046448, 0.75, 0, 0.3333333730697632, 0.75, 0,
    0.4166666865348816, 0.75, 0, 0.3333333730697632, 0.875, 0, 0.4166666865348816, 0.875, 0,
    0.3333333730697632, 0.875, 0, 0.3750000596046448, 0.875, 0, 0.3333333730697632, 0.9375, 0,
    0.3750000596046448, 0.9375, 0, 0.3333333730697632, 0.9375, 0, 0.3541666865348816, 0.9375, 0,
    0.3333333730697632, 0.96875, 0, 0.3541666865348816, 0.96875, 0, 0.3333333730697632, 0.96875, 0,
    0.3437500596046448, 0.96875, 0, 0.3333333730697632, 0.984375, 0, 0.3437500596046448, 0.984375, 0,
    0.3333333730697632, 0.984375, 0, 0.3385416865348816, 0.984375, 0, 0.3333333730697632, 0.9921875, 0,
    0.3385416865348816, 0.9921875, 0, 0.3333333730697632, 0.9921875, 0, 0.3359375596046448, 0.9921875, 0,
    0.3333333730697632, 0.99609375, 0, 0.3359375596046448, 0.99609375, 0, 0.3333333730697632, 0.99609375, 0,
    0.3346354365348816, 0.99609375, 0, 0.3333333730697632, 0.998046875, 0, 0.3346354365348816, 0.998046875, 0,
    0.3333333730697632, 0.998046875, 0, 0.3339844346046448, 0.998046875, 0, 0.3333333730697632, 0.9990234375,
    0, 0.3339844346046448, 0.9990234375, 0,
  ],
  uv: [
    0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0.6666666865348816, 0, 0, 1, 0.6666666865348816, 1, 0.6666666865348816, 0,
    1, 0, 0.6666666865348816, 0.5, 1, 0.5, 0.6666666865348816, 0.5, 0.8333333730697632, 0.5,
    0.6666666865348816, 0.75, 0.8333333730697632, 0.75, 0.6666666865348816, 0.75, 0.75, 0.75,
    0.6666666865348816, 0.875, 0.75, 0.875, 0.6666666865348816, 0.875, 0.7083333730697632, 0.875,
    0.6666666865348816, 0.9375, 0.7083333730697632, 0.9375, 0.6666666865348816, 0.9375, 0.6875, 0.9375,
    0.6666666865348816, 0.96875, 0.6875, 0.96875, 0.6666666865348816, 0.96875, 0.6770833730697632, 0.96875,
    0.6666666865348816, 0.984375, 0.6770833730697632, 0.984375, 0.6666666865348816, 0.984375, 0.671875,
    0.984375, 0.6666666865348816, 0.9921875, 0.671875, 0.9921875, 0.6666666865348816, 0.9921875,
    0.6692708730697632, 0.9921875, 0.6666666865348816, 0.99609375, 0.6692708730697632, 0.99609375,
    0.6666666865348816, 0.99609375, 0.66796875, 0.99609375, 0.6666666865348816, 0.998046875, 0.66796875,
    0.998046875, 0.6666666865348816, 0.998046875, 0.6673177480697632, 0.998046875, 0.6666666865348816,
    0.9990234375, 0.6673177480697632, 0.9990234375,
  ],
  index: [
    1, 3, 0, 2, 0, 3, 5, 7, 4, 6, 4, 7, 9, 11, 8, 10, 8, 11, 13, 15, 12, 14, 12, 15, 17, 19, 16, 18, 16, 19,
    21, 23, 20, 22, 20, 23, 25, 27, 24, 26, 24, 27, 29, 31, 28, 30, 28, 31, 33, 35, 32, 34, 32, 35, 37, 39,
    36, 38, 36, 39, 41, 43, 40, 42, 40, 43, 45, 47, 44, 46, 44, 47,
  ],
};

export class MipsRenderer {
  _mipLevels: number;
  _reflectorRT: WebGLRenderTarget;
  _renderTarget1: WebGLRenderTarget;
  _renderTarget2: WebGLRenderTarget;
  _clearColor = new Color('#000000');
  _oldClearColor = new Color();
  _camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  _mipMaterial: ShaderMaterial;
  _mipMesh: Mesh;
  _mipMergeMesh: Mesh;
  _blurPass: boolean;
  _blurRenderer?: BlurRenderer;

  constructor(options: { bicubicMipLevels?: number }, rt: WebGLRenderTarget, blurPass: boolean) {
    this._mipLevels = Math.min(12, options.bicubicMipLevels || 8);
    this._reflectorRT = rt;
    this._renderTarget1 = new WebGLRenderTarget(Math.floor(rt.width * 1.5), Math.floor(rt.height), {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
      type: engineState.HDR ? HalfFloatType : UnsignedByteType,
      encoding: engineState.HDR ? LinearEncoding : sRGBEncoding,
    });
    this._renderTarget2 = this._renderTarget1.clone();
    this._mipMaterial = new ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() {
          gl_FragColor.rgb = texture2D(tDiffuse, vUv).rgb;
          gl_FragColor.a = 1.0;
        }
      `,
      blending: AdditiveBlending,
    });

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(MIPS_DATA.position), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(MIPS_DATA.uv), 2));
    geo.setIndex(new BufferAttribute(new Uint16Array(MIPS_DATA.index), 1));

    this._mipMesh = new Mesh(geo, this._mipMaterial);
    this._mipMesh.frustumCulled = false;
    this._mipMergeMesh = new Mesh(triangle, this._mipMaterial);
    this._mipMergeMesh.frustumCulled = false;

    this._blurPass = blurPass;
    if (this._blurPass) {
      this._blurRenderer = new BlurRenderer(this._renderTarget1.width, this._renderTarget1.height, 0);
    }
    engineState.renderer.compile(this._mipMesh, this._camera);
  }

  render(renderer: WebGLRenderer): void {
    renderer.getClearColor(this._oldClearColor);
    const oldAlpha = renderer.getClearAlpha();
    renderer.setClearColor(this._clearColor, 1);

    for (let i = 0; i < this._mipLevels; i++) {
      renderer.setRenderTarget(i % 2 === 0 ? this._renderTarget1 : this._renderTarget2);
      if (i < 2) renderer.clear();
      this._mipMaterial.uniforms.tDiffuse.value =
        i === 0
          ? this._reflectorRT.texture
          : i % 2 === 0
            ? this._renderTarget2.texture
            : this._renderTarget1.texture;
      this._mipMesh.geometry.setDrawRange(i * 6, i * 6 + 6);
      renderer.render(this._mipMesh, this._camera);
    }

    const dst = this._mipLevels % 2 === 0 ? this._renderTarget1 : this._renderTarget2;
    const src = this._mipLevels % 2 === 0 ? this._renderTarget2 : this._renderTarget1;
    this._mipMaterial.uniforms.tDiffuse.value = src.texture;
    renderer.setRenderTarget(dst);
    renderer.render(this._mipMergeMesh, this._camera);
    if (this._blurPass && this._blurRenderer) {
      this._blurRenderer.render(dst);
    }
    renderer.setClearColor(this._oldClearColor, oldAlpha);
  }
}

export class ReflectorMesh extends Mesh {
  _textureMatrix: Matrix4;
  _reflectedRT: Texture;
  _clipBias: number;
  _mirrorCameraZoom: number;
  _meshNormal: Vector3;
  _onBeforeReflectorRender?: (self: ReflectorMesh) => void;
  _onAfterReflectorRender?: (self: ReflectorMesh) => void;
  camera: PerspectiveCamera;
  _cameraLayer: number;

  constructor(
    options: {
      bicubicMips?: boolean;
      bicubicBlurPass?: boolean;
      bicubicMipLevels?: number;
      blurPasses?: number;
      textureSize?: number;
      samples?: number;
      clipBias?: number;
      mirrorCameraZoom?: number;
      meshNormal?: Vector3;
      cameraLayer?: number;
      reflectedMeshes?: Object3D[];
      onBeforeReflectorRender?: (self: ReflectorMesh) => void;
      onAfterReflectorRender?: (self: ReflectorMesh) => void;
    } = {},
    geometry: BufferGeometry,
    material: ShaderMaterial
  ) {
    const useBicubicMips = options.bicubicMips === true;
    const useBicubicBlur = options.bicubicBlurPass !== false;
    const blurPasses = !useBicubicMips && typeof options.blurPasses === 'number' ? options.blurPasses : 0;
    const textureMatrix = new Matrix4();
    const texSize =
      options.textureSize && MathUtils.isPowerOfTwo(options.textureSize) ? options.textureSize : 1024;

    const rt = new WebGLRenderTarget(texSize, texSize, {
      minFilter: useBicubicMips ? LinearFilter : LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: !useBicubicMips,
      samples: options.samples || 0,
      type: engineState.HDR ? HalfFloatType : UnsignedByteType,
      encoding: engineState.HDR ? LinearEncoding : sRGBEncoding,
    });

    const mips = useBicubicMips ? new MipsRenderer(options, rt, useBicubicBlur) : null;
    const blur = blurPasses > 0 ? new BlurRenderer(texSize, texSize, blurPasses) : null;
    const reflectedTex = useBicubicMips ? mips!._renderTarget1.texture : rt.texture;

    const resVec = useBicubicMips
      ? new Vector2(mips!._renderTarget1.width, mips!._renderTarget1.height)
      : new Vector2(texSize, texSize);

    (
      [
        ['tReflection', reflectedTex],
        ['textureMatrix', textureMatrix],
        ['uReflectionResolution', resVec],
      ] as const
    ).forEach(([name, value]) => {
      if (material.uniforms[name]) {
        material.uniforms[name].value = value;
        (material.uniforms[name] as { ignore?: boolean }).ignore = true;
      } else {
        material.uniforms[name] = { value, ignore: true } as unknown as import('three').IUniform;
      }
    });

    super(geometry, material);
    this._textureMatrix = textureMatrix;
    this._reflectedRT = reflectedTex;
    this._clipBias = options.clipBias || 0;
    this._mirrorCameraZoom = options.mirrorCameraZoom || 1;
    this._meshNormal = options.meshNormal || new Vector3(0, 0, 1);
    this._onBeforeReflectorRender = options.onBeforeReflectorRender;
    this._onAfterReflectorRender = options.onAfterReflectorRender;
    this.camera = new PerspectiveCamera();
    this._cameraLayer = options.cameraLayer || 31;

    if (options.reflectedMeshes?.length) {
      options.reflectedMeshes.forEach((obj) => this.addReflectedObject(obj));
    }

    const reflectorPlane = new Plane();
    const normal = new Vector3();
    const reflectorWorldPos = new Vector3();
    const cameraWorldPos = new Vector3();
    const rotationMatrix = new Matrix4();
    const lookAtPos = new Vector3(0, 0, -1);
    const clipPlane = new Vector4();
    const view = new Vector3();
    const target = new Vector3();
    const q = new Vector4();
    const virtualCamera = this.camera;

    this.onBeforeRender = (renderer, scene, camera) => {
      reflectorWorldPos.setFromMatrixPosition(this.matrixWorld);
      cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
      rotationMatrix.extractRotation(this.matrixWorld);
      normal.copy(this._meshNormal);
      normal.applyMatrix4(rotationMatrix);

      view.subVectors(reflectorWorldPos, cameraWorldPos);
      if (view.dot(normal) > 0) return;

      view.reflect(normal).negate();
      view.add(reflectorWorldPos);

      rotationMatrix.extractRotation(camera.matrixWorld);
      lookAtPos.set(0, 0, -1);
      lookAtPos.applyMatrix4(rotationMatrix);
      lookAtPos.add(cameraWorldPos);

      target.subVectors(reflectorWorldPos, lookAtPos);
      target.reflect(normal).negate();
      target.add(reflectorWorldPos);

      virtualCamera.copy(camera as PerspectiveCamera);
      virtualCamera.position.copy(view);
      virtualCamera.up.set(0, 1, 0);
      virtualCamera.up.applyMatrix4(rotationMatrix);
      virtualCamera.up.reflect(normal);
      virtualCamera.lookAt(target);
      virtualCamera.zoom *= this._mirrorCameraZoom;
      virtualCamera.updateMatrixWorld();
      virtualCamera.updateProjectionMatrix();
      virtualCamera.layers.set(this._cameraLayer);

      textureMatrix.set(
        0.5, 0, 0, 0.5,
        0, 0.5, 0, 0.5,
        0, 0, 0.5, 0.5,
        0, 0, 0, 1
      );
      textureMatrix.multiply(virtualCamera.projectionMatrix);
      textureMatrix.multiply(virtualCamera.matrixWorldInverse);
      textureMatrix.multiply(this.matrixWorld);

      reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPos);
      reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
      clipPlane.set(
        reflectorPlane.normal.x,
        reflectorPlane.normal.y,
        reflectorPlane.normal.z,
        reflectorPlane.constant
      );

      const proj = virtualCamera.projectionMatrix;
      q.x = (Math.sign(clipPlane.x) + proj.elements[8]) / proj.elements[0];
      q.y = (Math.sign(clipPlane.y) + proj.elements[9]) / proj.elements[5];
      q.z = -1;
      q.w = (1 + proj.elements[10]) / proj.elements[14];
      clipPlane.multiplyScalar(2 / clipPlane.dot(q));
      proj.elements[2] = clipPlane.x;
      proj.elements[6] = clipPlane.y;
      proj.elements[10] = clipPlane.z + 1 - this._clipBias;
      proj.elements[14] = clipPlane.w;

      this.visible = false;
      this._onBeforeReflectorRender?.(this);

      const currentRT = renderer.getRenderTarget();
      const currentXr = renderer.xr.enabled;
      const currentShadowAutoUpdate = renderer.shadowMap.autoUpdate;

      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(rt);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, virtualCamera);

      if (useBicubicMips && mips) {
        mips.render(renderer);
      } else if (blurPasses > 0 && blur) {
        blur.render(rt);
      }

      renderer.xr.enabled = currentXr;
      renderer.shadowMap.autoUpdate = currentShadowAutoUpdate;
      renderer.setRenderTarget(currentRT);

      const viewport = (camera as PerspectiveCamera & { viewport?: Vector4 }).viewport;
      if (viewport !== undefined) {
        renderer.state.viewport(viewport);
      }

      this.visible = true;
      this._onAfterReflectorRender?.(this);
    };
  }

  addReflectedObject(obj: Object3D): void {
    obj.layers.enable(this._cameraLayer);
  }

  removeReflectedObject(obj: Object3D): void {
    obj.layers.disable(this._cameraLayer);
  }
}
