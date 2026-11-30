import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  FloatType,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearEncoding,
  Mesh,
  NearestFilter,
  NoToneMapping,
  PlaneGeometry,
  Points,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Texture,
  TextureDataType,
  TextureFilter,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  Wrapping,
} from 'three';
import { engineState, globalUniforms } from './globals';
import { math } from './math';

export interface GPUVariable {
  name: string;
  initialValueTexture: DataTexture;
  material: ShaderMaterial;
  dependencies: GPUVariable[] | null;
  renderTargets: WebGLRenderTarget[];
  wrapS: Wrapping | null;
  wrapT: Wrapping | null;
  minFilter: TextureFilter;
  magFilter: TextureFilter;
}

export class GPUComputationRenderer {
  variables: GPUVariable[] = [];
  currentTextureIndex = 0;

  setDataType: (type: TextureDataType) => this;
  addVariable: (variableName: string, computeFragmentShader: string, initialValueTexture: DataTexture) => GPUVariable;
  setVariableDependencies: (variable: GPUVariable, dependencies: GPUVariable[] | null) => void;
  init: () => string | null;
  compute: () => void;
  getCurrentRenderTarget: (variable: GPUVariable) => WebGLRenderTarget;
  getAlternateRenderTarget: (variable: GPUVariable) => WebGLRenderTarget;
  dispose: () => void;
  addResolutionDefine: (material: ShaderMaterial) => void;
  createShaderMaterial: (computeFragmentShader: string, uniforms?: Record<string, { value: unknown }>) => ShaderMaterial;
  createRenderTarget: (
    sizeXTexture?: number,
    sizeYTexture?: number,
    wrapS?: Wrapping | null,
    wrapT?: Wrapping | null,
    minFilter?: TextureFilter | null,
    magFilter?: TextureFilter | null
  ) => WebGLRenderTarget;
  createTexture: () => DataTexture;
  renderTexture: (input: Texture, output: WebGLRenderTarget) => void;
  doRenderTarget: (material: ShaderMaterial, output: WebGLRenderTarget) => void;

  constructor(sizeX: number, sizeY: number, renderer: WebGLRenderer) {
    let dataType: TextureDataType = FloatType;
    const scene = new Scene();
    const camera = new Camera();
    camera.position.z = 1;

    const passThruUniforms = {
      passThruTexture: { value: null as Texture | null },
    };

    const getPassThroughVertexShader = () => 'void main()\t{\tgl_Position = vec4( position, 1.0 );}';
    const getPassThroughFragmentShader = () =>
      'uniform sampler2D passThruTexture;void main() {\tvec2 uv = gl_FragCoord.xy / resolution.xy;\tgl_FragColor = texture2D( passThruTexture, uv );}';

    const addResolutionDefine = (material: ShaderMaterial) => {
      material.defines.resolution = `vec2( ${sizeX.toFixed(1)}, ${sizeY.toFixed(1)} )`;
    };

    const createShaderMaterial = (
      computeFragmentShader: string,
      uniforms: Record<string, { value: unknown }> = {}
    ) => {
      const material = new ShaderMaterial({
        uniforms,
        vertexShader: getPassThroughVertexShader(),
        fragmentShader: computeFragmentShader,
      });
      addResolutionDefine(material);
      return material;
    };

    const passThruShader = createShaderMaterial(getPassThroughFragmentShader(), passThruUniforms);
    const mesh = new Mesh(new PlaneGeometry(2, 2), passThruShader);
    scene.add(mesh);

    this.addResolutionDefine = addResolutionDefine;
    this.createShaderMaterial = createShaderMaterial;

    this.setDataType = (type: TextureDataType) => {
      dataType = type;
      return this;
    };

    this.addVariable = (
      variableName: string,
      computeFragmentShader: string,
      initialValueTexture: DataTexture
    ) => {
      const material = createShaderMaterial(computeFragmentShader);
      const variable: GPUVariable = {
        name: variableName,
        initialValueTexture,
        material,
        dependencies: null,
        renderTargets: [],
        wrapS: null,
        wrapT: null,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
      };
      this.variables.push(variable);
      return variable;
    };

    this.setVariableDependencies = (variable: GPUVariable, dependencies: GPUVariable[] | null) => {
      variable.dependencies = dependencies;
    };

    this.createRenderTarget = (
      w?: number,
      h?: number,
      wrapS?: Wrapping | null,
      wrapT?: Wrapping | null,
      minFilter?: TextureFilter | null,
      magFilter?: TextureFilter | null
    ) => {
      return new WebGLRenderTarget(w || sizeX, h || sizeY, {
        wrapS: wrapS || ClampToEdgeWrapping,
        wrapT: wrapT || ClampToEdgeWrapping,
        minFilter: minFilter || NearestFilter,
        magFilter: magFilter || NearestFilter,
        format: RGBAFormat,
        type: dataType,
        depthBuffer: false,
      });
    };

    this.createTexture = () => {
      const data = new Float32Array(sizeX * sizeY * 4);
      const texture = new DataTexture(data, sizeX, sizeY, RGBAFormat, FloatType);
      texture.needsUpdate = true;
      return texture;
    };

    this.doRenderTarget = (material: ShaderMaterial, output: WebGLRenderTarget) => {
      const currentRenderTarget = renderer.getRenderTarget();
      const currentXrEnabled = renderer.xr.enabled;
      const currentShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const currentOutputEncoding = renderer.outputEncoding;
      const currentToneMapping = renderer.toneMapping;

      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.outputEncoding = LinearEncoding;
      renderer.toneMapping = NoToneMapping;

      mesh.material = material;
      renderer.setRenderTarget(output);
      renderer.render(scene, camera);
      mesh.material = passThruShader;

      renderer.xr.enabled = currentXrEnabled;
      renderer.shadowMap.autoUpdate = currentShadowAutoUpdate;
      renderer.outputEncoding = currentOutputEncoding;
      renderer.toneMapping = currentToneMapping;
      renderer.setRenderTarget(currentRenderTarget);
    };

    this.renderTexture = (input: Texture, output: WebGLRenderTarget) => {
      passThruUniforms.passThruTexture.value = input;
      this.doRenderTarget(passThruShader, output);
      passThruUniforms.passThruTexture.value = null;
    };

    this.init = () => {
      if (!renderer.capabilities.isWebGL2 && !renderer.extensions.has('OES_texture_float')) {
        return 'No OES_texture_float support for float textures.';
      }
      if (renderer.capabilities.maxVertexTextures === 0) {
        return 'No support for vertex shader textures.';
      }

      for (let i = 0; i < this.variables.length; i++) {
        const variable = this.variables[i];
        variable.renderTargets[0] = this.createRenderTarget(
          sizeX,
          sizeY,
          variable.wrapS,
          variable.wrapT,
          variable.minFilter,
          variable.magFilter
        );
        variable.renderTargets[1] = this.createRenderTarget(
          sizeX,
          sizeY,
          variable.wrapS,
          variable.wrapT,
          variable.minFilter,
          variable.magFilter
        );
        this.renderTexture(variable.initialValueTexture, variable.renderTargets[0]);
        this.renderTexture(variable.initialValueTexture, variable.renderTargets[1]);

        const material = variable.material;
        const uniforms = material.uniforms;
        if (variable.dependencies !== null) {
          for (let d = 0; d < variable.dependencies.length; d++) {
            const depVar = variable.dependencies[d];
            if (depVar.name !== variable.name) {
              let found = false;
              for (let k = 0; k < this.variables.length; k++) {
                if (depVar.name === this.variables[k].name) {
                  found = true;
                  break;
                }
              }
              if (!found) {
                return `Variable dependency not found. Variable=${variable.name}, dependency=${depVar.name}`;
              }
            }
            uniforms[depVar.name] = { value: null };
            material.fragmentShader = `uniform sampler2D ${depVar.name};` + material.fragmentShader;
          }
        }
      }

      this.currentTextureIndex = 0;
      return null;
    };

    this.compute = () => {
      const currentIdx = this.currentTextureIndex;
      const nextIdx = this.currentTextureIndex === 0 ? 1 : 0;

      for (let i = 0; i < this.variables.length; i++) {
        const variable = this.variables[i];
        if (variable.dependencies !== null) {
          const uniforms = variable.material.uniforms;
          for (let d = 0; d < variable.dependencies.length; d++) {
            const depVar = variable.dependencies[d];
            uniforms[depVar.name].value = depVar.renderTargets[currentIdx].texture;
          }
        }
        this.doRenderTarget(variable.material, variable.renderTargets[nextIdx]);
      }

      this.currentTextureIndex = nextIdx;
    };

    this.getCurrentRenderTarget = (variable: GPUVariable) => {
      return variable.renderTargets[this.currentTextureIndex];
    };

    this.getAlternateRenderTarget = (variable: GPUVariable) => {
      return variable.renderTargets[this.currentTextureIndex === 0 ? 1 : 0];
    };

    this.dispose = () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      for (let i = 0; i < this.variables.length; i++) {
        const variable = this.variables[i];
        variable.initialValueTexture?.dispose();
        for (let r = 0; r < variable.renderTargets.length; r++) {
          variable.renderTargets[r].dispose();
        }
      }
    };
  }
}

function createParticlesGeometry({
  geometry,
  particles,
  textureSize,
}: {
  geometry: BufferGeometry | 'points';
  particles: number;
  textureSize: number;
}): BufferGeometry {
  const isPoints = geometry === 'points';
  let outGeo: BufferGeometry;

  if (isPoints) {
    outGeo = new BufferGeometry();
    outGeo.setAttribute('position', new BufferAttribute(new Float32Array(particles * 3), 3));
  } else {
    const cloned = geometry.clone();
    const inst = new InstancedBufferGeometry();
    inst.instanceCount = particles;
    if (cloned.index) inst.setIndex(cloned.index);
    for (const key in cloned.attributes) {
      inst.setAttribute(key, cloned.attributes[key]);
    }
    outGeo = inst;
  }

  const rand: number[] = [];
  const texuv: number[] = [];
  const halfPixel = (1 / textureSize) * 0.5;

  for (let i = 0; i < particles; i++) {
    rand.push(Math.random(), Math.random(), Math.random(), Math.random());
    const u = (i % textureSize) / textureSize + halfPixel;
    const v = Math.floor(i / textureSize) / textureSize + halfPixel;
    texuv.push(u, v);
  }

  const AttrClass = isPoints ? BufferAttribute : InstancedBufferAttribute;
  outGeo.setAttribute('rand', new AttrClass(new Float32Array(rand), 4));
  outGeo.setAttribute('texuv', new AttrClass(new Float32Array(texuv), 2));
  return outGeo;
}

function createParticlesTexture({
  textureSize,
  initialPositions,
}: {
  textureSize: number;
  initialPositions: Vector3[];
}): DataTexture {
  const data = new Float32Array(textureSize * textureSize * 4);
  initialPositions.forEach((pos, i) => {
    const idx = i * 4;
    data[idx + 0] = pos.x;
    data[idx + 1] = pos.y;
    data[idx + 2] = pos.z;
    data[idx + 3] = Math.random();
  });
  const texture = new DataTexture(data, textureSize, textureSize, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

export interface ParticlesGPUMesh extends InstancedMesh {
  isParticlesGPU: boolean;
  _computation: GPUComputationRenderer;
  _computationPositionsVar?: GPUVariable;
  afterCompute?: (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void;
  createComputation: (options?: {
    customVariables?: boolean;
    fragmentShader?: string;
    uniforms?: Record<string, { value: unknown }>;
    afterCompute?: (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void;
    autoCompute?: boolean;
  }) => void;
}

export function createParticlesGPU(
  {
    geometry = 'points',
    particles,
    initialPositions = [],
  }: {
    geometry?: BufferGeometry | 'points';
    particles?: number;
    initialPositions?: Vector3[];
  } = {},
  materialOptions: ConstructorParameters<typeof ShaderMaterial>[0] & {
    uniforms?: Record<string, { value: unknown }>;
  } = {}
): ParticlesGPUMesh {
  const count = particles || initialPositions.length || 1024;
  const textureSize = Math.max(2, math.ceilPowerOfTwo(count));
  const geo = createParticlesGeometry({ geometry, particles: count, textureSize });
  const initialTex = createParticlesTexture({ textureSize, initialPositions });

  const mat = new ShaderMaterial({
    ...materialOptions,
    uniforms: {
      uSize: { value: 200 },
      uColor: { value: new Color('#ffffff') },
      tPositions: { value: initialTex },
      ...globalUniforms,
      ...materialOptions.uniforms,
    },
    vertexShader:
      materialOptions.vertexShader ||
      `
      attribute vec2 texuv;
      uniform vec2 resolution;
      uniform sampler2D tPositions;
      uniform float uSize;
      void main() {
        vec3 pos = texture2D(tPositions, texuv).rgb;
        vec3 vPos = (viewMatrix * vec4(pos, 1.0)).xyz;
        gl_PointSize = uSize / length(vPos.xyz) * (resolution.y / 1300.0);
        gl_Position = projectionMatrix * vec4(vPos, 1.0);
      }
      `,
    fragmentShader:
      materialOptions.fragmentShader ||
      `
      uniform vec3 uColor;
      void main() {
        gl_FragColor.rgb = uColor;
        gl_FragColor.a = smoothstep(0.5, 0.45, length(gl_PointCoord.xy - 0.5));
      }
      `,
    transparent: materialOptions.transparent ?? true,
  });

  const BaseClass = (geometry === 'points' ? Points : InstancedMesh) as typeof InstancedMesh;
  class ParticlesGPUImpl extends BaseClass {
    isParticlesGPU = true;
    _computation!: GPUComputationRenderer;
    _computationPositionsVar?: GPUVariable;
    afterCompute?: (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void;

    constructor() {
      super(geo, mat, count);
      this.name = 'GPU Particles';
      this.frustumCulled = false;
    }

    createComputation(
      options: {
        customVariables?: boolean;
        fragmentShader?: string;
        uniforms?: Record<string, { value: unknown }>;
        afterCompute?: (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void;
        autoCompute?: boolean;
      } = {}
    ): void {
      const posTex = (this.material as ShaderMaterial).uniforms.tPositions.value as DataTexture;
      this._computation = new GPUComputationRenderer(
        posTex.image.width,
        posTex.image.height,
        engineState.renderer
      );

      const caps = engineState.renderer.capabilities as unknown as { floatRenderTarget?: boolean };
      if (!caps.floatRenderTarget) {
        this._computation.setDataType(HalfFloatType);
      }

      if (!options.customVariables && options.fragmentShader) {
        this._computationPositionsVar = this._computation.addVariable(
          'tPositions',
          options.fragmentShader,
          posTex
        );
        this._computation.setVariableDependencies(this._computationPositionsVar, [
          this._computationPositionsVar,
        ]);
        this._computationPositionsVar.material.uniforms = {
          ...this._computationPositionsVar.material.uniforms,
          ...options.uniforms,
        };
        this._computation.init();
      }

      if (options.afterCompute) {
        this.afterCompute = options.afterCompute;
      }
      if (options.autoCompute !== false) {
        this.onBeforeRender = this.compute.bind(this);
      }
    }

    compute(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
      this._computation.variables.forEach((v) => {
        const uModel = v.material.uniforms.uModelMatrix;
        const uView = v.material.uniforms.uViewMatrix;
        const uProj = v.material.uniforms.uProjMatrix;
        if (uModel) (uModel.value as { copy: (m: unknown) => void }).copy(this.matrixWorld);
        if (uView) (uView.value as { copy: (m: unknown) => void }).copy(camera.matrixWorldInverse);
        if (uProj) (uProj.value as { copy: (m: unknown) => void }).copy(camera.projectionMatrix);
      });

      this._computation.compute();
      const matShader = this.material as ShaderMaterial;
      if (matShader.uniforms.tPositions && this._computationPositionsVar) {
        matShader.uniforms.tPositions.value = this._computation.getCurrentRenderTarget(
          this._computationPositionsVar
        ).texture;
      }
      if (this.afterCompute) {
        this.afterCompute(renderer, scene, camera);
      }
    }
  }

  return new ParticlesGPUImpl() as unknown as ParticlesGPUMesh;
}
