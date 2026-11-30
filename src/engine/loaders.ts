import gsap from 'gsap';
import {
  AnimationClip,
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  BufferGeometryLoader,
  CompressedTexture,
  CurvePath,
  Data3DTexture,
  DataTexture,
  FileLoader,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InterpolateLinear,
  LinearFilter,
  LineCurve3,
  MeshNormalMaterial,
  NearestFilter,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  RepeatWrapping,
  RGBAFormat,
  Skeleton,
  SkinnedMesh,
  sRGBEncoding,
  Texture,
  TextureLoader,
  Vector3,
  Vector4,
  VectorKeyframeTrack,
  VideoTexture,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { WorkerPool } from 'three/examples/jsm/utils/WorkerPool.js';
import { client } from './client';
import { engineState } from './globals';
import { math } from './math';
import { DeferredPromise, miscutils } from './misc';

export interface LoadableTexture extends Texture {
  _url?: string;
  _loadMode?: string;
  _loaded?: DeferredPromise<void>;
  _videoLoadAsync?: Promise<Texture>;
}

export interface CurvesDataTexture extends DataTexture {
  _curves: Array<{ curve: CurvePath<Vector3>; geometry: BufferGeometry }>;
  _url: string;
  _closed: boolean;
  _pointDensity: number;
  _loaded: DeferredPromise<void>;
}

export interface InstancedPatchGeometry extends InstancedBufferGeometry {
  _colors?: InstancedBufferAttribute;
  _matrixArray: Float32Array;
  __vertexAnimationUniforms?: Record<string, { value: unknown; ignore?: boolean }>;
}

export interface VertexAnimGeometry extends BufferGeometry {
  __vertexAnimationUniforms?: Record<string, { value: unknown; ignore?: boolean }>;
}

class BitmapLoader {
  bitmapTextureCache = new Map<string, Promise<Texture>>();
  workerPool = new WorkerPool();

  constructor() {
    this.workerPool.setWorkerCreator(
      () => new Worker(new URL('../workers/bitmapWorker.ts', import.meta.url), { type: 'module' })
    );
  }

  loadAsync(url: string): Promise<Texture> {
    if (this.bitmapTextureCache.has(url)) {
      return this.bitmapTextureCache.get(url)!;
    }
    const promise = new Promise<Texture>((resolve, reject) => {
      this.workerPool.postMessage({ url }).then((msg: MessageEvent<{ bitmap?: ImageBitmap; error?: boolean }>) => {
        if (msg.data.error || !msg.data.bitmap) {
          reject(new Error(`fetch for "${url}" responded with 404: Not Found.`));
        } else {
          resolve(new Texture(msg.data.bitmap));
        }
      });
    });
    this.bitmapTextureCache.set(url, promise);
    return promise;
  }
}

const binFileLoader = new FileLoader();
binFileLoader.setPath('assets/geometries/');
binFileLoader.setResponseType('arraybuffer');

const textDecoder = new TextDecoder();
const TYPED_ARRAYS = [
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float32Array',
  'Float64Array',
];

interface DRACOLoaderInternal extends DRACOLoader {
  decodeGeometry(
    buffer: ArrayBuffer,
    taskConfig: {
      attributeIDs: Record<string, number>;
      attributeTypes: Record<string, string>;
      useUniqueIDs: boolean;
    }
  ): Promise<BufferGeometry>;
}

class CustomDRACOLoader extends DRACOLoader {
  constructor() {
    super();
    this.setDecoderPath('assets/libs/draco/');
    this.preload();
  }

  override loadAsync(url: string): Promise<BufferGeometry> {
    return (binFileLoader.loadAsync(url) as Promise<ArrayBuffer>)
      .then(async (buffer) => {
        const headerLength = parseInt(textDecoder.decode(buffer.slice(0, 10)), 10);
        const metadata = JSON.parse(textDecoder.decode(buffer.slice(10, 10 + headerLength))) as {
          attributes: Array<[string, number]>;
          userData?: Record<string, unknown>;
        };
        const payload = buffer.slice(10 + headerLength);
        const attributeIDs: Record<string, number> = {};
        const attributeTypes: Record<string, string> = {};

        metadata.attributes.forEach((attr, idx) => {
          const name = attr[0];
          attributeIDs[name] = idx;
          attributeTypes[name] = TYPED_ARRAYS[attr[1]];
        });

        const geometry = await (this as unknown as DRACOLoaderInternal).decodeGeometry(payload, {
          attributeIDs,
          attributeTypes,
          useUniqueIDs: true,
        });
        if (metadata.userData) {
          geometry.userData = metadata.userData;
        }
        return geometry;
      })
      .catch(() => {
        throw new Error(`${url} could not be loaded.`);
      });
  }
}

const _obj = new Object3D();
const instancedAttributes = ['scale', 'quaternion', 'position'];
const _v1 = new Vector3();
const _v2 = new Vector3();

export function createInstancedGeometry(
  baseGeo: BufferGeometry,
  instancesGeo: BufferGeometry
): InstancedPatchGeometry {
  const base = baseGeo.clone() as VertexAnimGeometry;
  const instances = instancesGeo.clone();
  const instanced = new InstancedBufferGeometry() as InstancedPatchGeometry;
  const firstAttr = Object.keys(instances.attributes)[0];
  instanced.instanceCount = instances.attributes[firstAttr].count;

  if (base.index) instanced.setIndex(base.index);
  for (const name in base.attributes) {
    instanced.setAttribute(name, base.attributes[name]);
  }
  for (const name in instances.attributes) {
    if (instancedAttributes.includes(name)) continue;
    const attr = instances.attributes[name];
    const instAttr = new InstancedBufferAttribute(attr.array, attr.itemSize, attr.normalized);
    if (name === 'color') {
      instanced._colors = instAttr;
    } else {
      instanced.setAttribute(name, instAttr);
    }
  }

  const matrices: number[] = [];
  for (let i = 0; i < instanced.instanceCount; i++) {
    _obj.scale.setScalar(1);
    _obj.quaternion.identity();
    _obj.position.setScalar(0);

    instancedAttributes.forEach((name) => {
      const attr = instances.attributes[name];
      if (!attr || name === 'color') return;
      if (name === 'scale') {
        if (attr.itemSize === 1) {
          _obj.scale.setScalar(attr.array[i]);
        } else {
          _obj.scale.fromArray(attr.array, i * 3);
        }
      } else if (name === 'quaternion') {
        _obj.quaternion.fromArray(attr.array, i * 4).normalize();
      } else if (name === 'position') {
        _obj.position.fromArray(attr.array, i * 3);
      }
    });

    _obj.updateMatrix();
    matrices.push(..._obj.matrix.toArray());
  }

  instanced._matrixArray = new Float32Array(matrices);
  if (base.__vertexAnimationUniforms) {
    instanced.__vertexAnimationUniforms = base.__vertexAnimationUniforms;
  }
  return instanced;
}

export function createInstancedGeometryPatches(
  baseGeo: BufferGeometry,
  instancesGeo: BufferGeometry,
  options: { maxPerPatch: number; maxDistance: number; name?: string }
): InstancedPatchGeometry[] {
  const attrNames = Object.keys(instancesGeo.attributes);
  const posAttr = instancesGeo.attributes.position;
  const count = posAttr.count;
  const remaining = Array.from(Array(count).keys());
  const visited: number[] = [];
  const patches: InstancedPatchGeometry[] = [];
  let currentIndex = 0;
  const currentPatch: number[] = [];

  while (remaining.length > 0) {
    visited.push(currentIndex);
    currentPatch.push(currentIndex);
    remaining.splice(remaining.indexOf(currentIndex), 1);
    _v1.fromBufferAttribute(posAttr, currentIndex);

    let closestIndex: number | null = null;
    let closestDistSq = Infinity;
    let withinDistance = false;

    remaining.forEach((candidate) => {
      _v2.fromBufferAttribute(posAttr, candidate);
      const distSq = _v2.distanceToSquared(_v1);
      if (distSq < closestDistSq) {
        closestIndex = candidate;
        closestDistSq = distSq;
      }
    });

    if (closestIndex !== null) {
      currentIndex = closestIndex;
      if (Math.sqrt(closestDistSq) < options.maxDistance) {
        withinDistance = true;
      }
    }

    if (
      currentPatch.length > 0 &&
      (currentPatch.length === options.maxPerPatch || !withinDistance || visited.length === count)
    ) {
      const patchGeo = new BufferGeometry();
      attrNames.forEach((name) => {
        const srcAttr = instancesGeo.attributes[name];
        const data = new Float32Array(srcAttr.itemSize * currentPatch.length);
        for (let p = 0; p < currentPatch.length; p++) {
          const offset = currentPatch[p] * srcAttr.itemSize;
          const values: number[] = [];
          for (let c = 0; c < srcAttr.itemSize; c++) {
            values.push(srcAttr.array[offset + c]);
          }
          data.set(values, p * srcAttr.itemSize);
        }
        patchGeo.setAttribute(name, new BufferAttribute(data, srcAttr.itemSize));
      });
      patches.push(createInstancedGeometry(baseGeo, patchGeo));
      currentPatch.length = 0;
    }
  }

  return patches;
}

function capitalizeFirstLetter(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function createVertexAnimation(srcGeo: BufferGeometry): VertexAnimGeometry {
  const userData = srcGeo.userData as { frames: number; fps: number };
  const keys = Object.keys(srcGeo.attributes);
  const frame1Attrs = keys.filter((k) => k.slice(-2) === '_1').map((k) => k.substring(0, k.length - 2));
  const animatedAttrs = keys.filter((k) => k.slice(-2) === '_2').map((k) => k.substring(0, k.length - 2));

  const outGeo = new BufferGeometry() as VertexAnimGeometry;
  if (srcGeo.index) outGeo.setIndex(srcGeo.index.clone());
  frame1Attrs.forEach((name) => {
    outGeo.setAttribute(name, srcGeo.attributes[`${name}_1`].clone());
  });

  const uniforms: Record<string, { value: unknown; ignore?: boolean }> = {};
  if (animatedAttrs.length > 0) {
    const vertexCount = srcGeo.attributes[`${animatedAttrs[0]}_1`].count;
    const totalPixels = vertexCount * userData.frames;
    const texSize = Math.max(2, math.ceilPowerOfTwo(totalPixels));
    const pixelCount = texSize * texSize;

    uniforms.uAnimInfo = {
      value: new Vector4(userData.fps, userData.frames, vertexCount, texSize),
      ignore: true,
    };

    const vIndices = new Float32Array(vertexCount);
    for (let i = 0; i < vIndices.length; i++) vIndices[i] = i;
    outGeo.setAttribute('vposition', new BufferAttribute(vIndices, 1));

    animatedAttrs.forEach((attrName) => {
      const data = new Float32Array(pixelCount * 4);
      for (let f = 0; f < userData.frames; f++) {
        const frameArr = srcGeo.attributes[`${attrName}_${f + 1}`].array;
        for (let v = 0; v < vertexCount; v++) {
          const dst = f * vertexCount * 4 + v * 4;
          const src = v * 3;
          data[dst + 0] = frameArr[src + 0];
          data[dst + 1] = frameArr[src + 1];
          data[dst + 2] = frameArr[src + 2];
          data[dst + 3] = 1;
        }
      }
      const tex = new DataTexture(data, texSize, texSize, RGBAFormat, FloatType);
      tex.needsUpdate = true;
      uniforms[`t${capitalizeFirstLetter(attrName)}`] = { value: tex };
    });
  }

  outGeo.__vertexAnimationUniforms = uniforms;
  return outGeo;
}

export function createCurves(
  srcGeo: BufferGeometry,
  pointDensity: number,
  closed: boolean
): Array<{ curve: CurvePath<Vector3>; geometry: BufferGeometry }> {
  const result: Array<{ curve: CurvePath<Vector3>; geometry: BufferGeometry }> = [];
  Object.keys(srcGeo.attributes).forEach((attrName) => {
    const attr = srcGeo.attributes[attrName];
    const points: Vector3[] = [];
    for (let i = 0; i < attr.count; i++) {
      points.push(
        new Vector3(attr.array[i * 3 + 0], attr.array[i * 3 + 1], attr.array[i * 3 + 2])
      );
    }
    const curve = new CurvePath<Vector3>();
    for (let i = 0; i < points.length - 1; i++) {
      curve.add(new LineCurve3(points[i], points[i + 1]));
    }
    if (closed) curve.autoClose = true;
    const sampled = curve.getPoints(Math.round(curve.getLength() * 10 * pointDensity));
    result.push({
      curve,
      geometry: new BufferGeometry().setFromPoints(sampled),
    });
  });
  return result;
}

const defaultMaterial = new MeshNormalMaterial();

export function createSkin(geometry: BufferGeometry, bonesGeometry: BufferGeometry): SkinnedMesh {
  const bones: Bone[] = [];
  const boneCount = bonesGeometry.attributes.position.count;
  for (let i = 0; i < boneCount; i++) {
    const bone = new Bone();
    bone.name = `bone_${i}`;
    bone.position.fromArray(bonesGeometry.attributes.position.array, i * 3);
    bone.quaternion.fromArray(bonesGeometry.attributes.quaternion.array, i * 4).normalize();
    bone.scale.fromArray(bonesGeometry.attributes.scale.array, i * 3);
    bones.push(bone);
  }

  const rootIndices: number[] = [];
  const hierarchyCount = bonesGeometry.attributes.hierarchy.count;
  for (let i = 0; i < hierarchyCount; i++) {
    const parentIdx = bonesGeometry.attributes.hierarchy.array[i] - 1;
    if (parentIdx === -1) {
      rootIndices.push(i);
    } else {
      bones[parentIdx].add(bones[i]);
    }
  }

  const skeleton = new Skeleton(bones);
  const mesh = new SkinnedMesh(geometry, defaultMaterial);
  rootIndices.forEach((idx) => mesh.add(skeleton.bones[idx]));
  mesh.bind(skeleton);
  mesh.normalizeSkinWeights();
  return mesh;
}

const animationAttributes = ['scale', 'quaternion', 'position'] as const;
const _v1Anim = new Vector3();
const _q1Anim = new Quaternion();
const _q2Anim = new Quaternion();
const _qCamAnim = new Quaternion();
const _qIdentityAnim = new Quaternion();

export class PointAnimation {
  _frames: number;
  _fps: number;
  _duration: number;
  _attribs: BufferGeometry['attributes'];
  _camTargetDistance = 1;
  _object: (Object3D & { isCamera?: boolean; basePosition?: Vector3; baseTarget?: Vector3; baseUp?: Vector3 }) | null =
    null;
  _animationVar = 0;
  _animation: gsap.core.Tween;

  constructor(geometry: BufferGeometry) {
    const userData = geometry.userData as { frames: number; fps: number };
    this._frames = userData.frames;
    this._fps = userData.fps;
    this._duration = this._frames / this._fps;
    this._attribs = geometry.attributes;
    this._animation = gsap.to(this, {
      _animationVar: 1,
      duration: this._duration,
      ease: 'none',
      paused: true,
      callbackScope: this,
      onUpdate: this._onUpdate,
    });
  }

  _onUpdate(): void {
    if (!this._object) return;
    const lastFrame = this._frames - 1;
    const framePos = math.clamp(lastFrame * this._animationVar, 0, lastFrame);
    const frameA = Math.floor(framePos);
    const frameB = Math.ceil(framePos);
    const alpha = Math.abs(framePos - frameA);

    if (this._object.isCamera) _qCamAnim.identity();

    animationAttributes.forEach((attrName) => {
      const attr = this._attribs[attrName];
      if (!attr || !this._object![attrName]) return;
      if (this._object!.isCamera && attrName === 'scale') return;

      if (attrName === 'scale') {
        if (attr.itemSize === 1) {
          this._object!.scale.setScalar(math.lerp(attr.array[frameA], attr.array[frameB], alpha));
        } else {
          this._object!.scale
            .fromArray(attr.array, frameA * 3)
            .lerp(_v1Anim.fromArray(attr.array, frameB * 3), alpha);
        }
      } else if (attrName === 'quaternion') {
        _q1Anim.fromArray(attr.array, frameA * 4).normalize();
        _q2Anim.fromArray(attr.array, frameB * 4).normalize();
        _q1Anim.slerp(_q2Anim, alpha);
        if (this._object!.isCamera) {
          _qCamAnim.copy(_q1Anim);
        } else {
          this._object!.quaternion.copy(_q1Anim);
        }
      } else if (attrName === 'position') {
        const target = this._object!.isCamera ? this._object!.basePosition! : this._object!.position;
        target
          .fromArray(attr.array, frameA * 3)
          .lerp(_v1Anim.fromArray(attr.array, frameB * 3), alpha);
      }
    });

    if (this._object.isCamera && !_qCamAnim.equals(_qIdentityAnim)) {
      this._object.baseTarget!
        .set(0, 0, -this._camTargetDistance)
        .applyQuaternion(_qCamAnim)
        .add(this._object.basePosition!);
      this._object.baseUp!.set(0, 1, 0).applyQuaternion(_qCamAnim);
    }
  }

  use(
    obj: Object3D & { isCamera?: boolean; basePosition?: Vector3; baseTarget?: Vector3; baseUp?: Vector3 },
    keepDistance = true
  ): this {
    this._object = obj;
    if (this._object.isCamera && keepDistance && this._object.baseTarget && this._object.basePosition) {
      this._camTargetDistance = _v1Anim
        .copy(this._object.baseTarget)
        .sub(this._object.basePosition)
        .length();
    }
    return this.progress(0);
  }

  play(): gsap.core.Tween {
    return this._animation.play();
  }

  pause(): gsap.core.Tween {
    return this._animation.pause();
  }

  progress(v = 0): this {
    this._animation.progress(v);
    return this;
  }

  restart(): gsap.core.Tween {
    return this._animation.restart();
  }
}

export function createSkinAnimation(name: string, animGeo: BufferGeometry): AnimationClip {
  const userData = animGeo.userData as { frames: number; fps: number };
  const frames = userData.frames;
  const boneCount = animGeo.attributes.position.count / frames;
  const duration = frames / userData.fps;
  const dt = duration / (frames - 1);
  const times = new Array(frames).fill(0).map((_, i) => i * dt);

  const trackData: Record<string, { size: number; arr: number[] }> = {};
  (['position', 'quaternion', 'scale'] as const).forEach((attrName) => {
    const arr = animGeo.attributes[attrName].array;
    const itemSize = animGeo.attributes[attrName].itemSize;
    for (let b = 0; b < boneCount; b++) {
      const trackName = `bone_${b}.${attrName}`;
      trackData[trackName] = { size: itemSize, arr: [] };
      for (let f = 0; f < frames; f++) {
        const frameStart = f * boneCount * itemSize;
        for (let c = 0; c < itemSize; c++) {
          trackData[trackName].arr.push(arr[frameStart + b * itemSize + c]);
        }
      }
    }
  });

  const tracks = Object.keys(trackData).map((trackName) => {
    const TrackClass = trackData[trackName].size === 4 ? QuaternionKeyframeTrack : VectorKeyframeTrack;
    return new TrackClass(trackName, times, trackData[trackName].arr, InterpolateLinear);
  });

  return new AnimationClip(name, duration, tracks);
}

const bufferGeometryLoader = new BufferGeometryLoader();
bufferGeometryLoader.setPath('assets/geometries/');

const customDracoLoader = new CustomDRACOLoader();
const fallbackGeometry = new BoxGeometry(0.5, 0.5, 0.5) as BufferGeometry & {
  isFallbackGeometry?: boolean;
};
fallbackGeometry.isFallbackGeometry = true;

export const geometryLoader = {
  _geometryCache: new Map<string, Promise<unknown>>(),

  _initLoad<T>(key: string, executor: (resolve: (value: T) => void) => void): Promise<T> {
    if (!this._geometryCache.has(key)) {
      this._geometryCache.set(key, new Promise<T>(executor));
    }
    return this._geometryCache.get(key) as Promise<T>;
  },

  load(file: string, mode = 'default'): Promise<BufferGeometry> {
    return this._initLoad(`${file}_<>_${mode}`, async (resolve) => {
      const ext = file.split('.').pop() || '';
      const lowerMode = mode.toLowerCase();
      try {
        const geo = ext.startsWith('bin')
          ? await customDracoLoader.loadAsync(file)
          : await bufferGeometryLoader.loadAsync(file);
        (geo as BufferGeometry & { _loadMode?: string })._loadMode = mode;
        if (lowerMode.includes('uv2') && !geo.hasAttribute('uv2') && geo.hasAttribute('uv')) {
          geo.setAttribute('uv2', geo.attributes.uv.clone());
        }
        resolve(geo);
      } catch (err) {
        console.log('Geometry loader', err);
        resolve(fallbackGeometry);
      }
    });
  },

  instanced(file: string, instancesFile: string, loaderFn: 'load' = 'load'): Promise<InstancedPatchGeometry> {
    return this._initLoad(`instanced_<>_${file}-${instancesFile}`, async (resolve) => {
      const [base, instances] = await Promise.all([this[loaderFn](file), this.load(instancesFile)]);
      resolve(createInstancedGeometry(base, instances));
    });
  },

  instancedPatches(
    file: string,
    instancesFile: string,
    { maxPerPatch = 25, maxDistance = 50 }: { maxPerPatch?: number; maxDistance?: number } = {},
    loaderFn: 'load' = 'load'
  ): Promise<InstancedPatchGeometry[]> {
    return this._initLoad(
      `instancedPatches_<>_${file}-${instancesFile}-${maxPerPatch}-${maxDistance}`,
      async (resolve) => {
        const [base, instances] = await Promise.all([this[loaderFn](file), this.load(instancesFile)]);
        resolve(
          createInstancedGeometryPatches(base, instances, {
            maxPerPatch,
            maxDistance,
            name: instancesFile,
          })
        );
      }
    );
  },

  vertexAnimation(file: string): Promise<VertexAnimGeometry> {
    return this._initLoad(`vertexanimation_<>_${file}`, async (resolve) => {
      const geo = await this.load(file);
      resolve(createVertexAnimation(geo));
    });
  },

  curves(
    file: string,
    closed = false,
    pointDensity = 1
  ): Promise<Array<{ curve: CurvePath<Vector3>; geometry: BufferGeometry }>> {
    return this._initLoad(`curves_<>_${file}_${closed}_${pointDensity}`, async (resolve) => {
      const geo = await this.load(file);
      resolve(createCurves(geo, pointDensity, closed));
    });
  },

  pointAnimation(file: string): Promise<PointAnimation> {
    return this._initLoad(`pointAnimation_<>_${file}}`, async (resolve) => {
      const geo = await this.load(file);
      resolve(new PointAnimation(geo));
    });
  },

  skin(meshFile: string, bonesFile: string): Promise<SkinnedMesh> {
    return this._initLoad(`skin_<>_${meshFile}-${bonesFile}`, async (resolve) => {
      const [meshGeo, bonesGeo] = await Promise.all([this.load(meshFile), this.load(bonesFile)]);
      resolve(createSkin(meshGeo, bonesGeo));
    });
  },

  skinAnimation(file: string): Promise<AnimationClip> {
    return this._initLoad(`skinanimation_<>_${file}`, async (resolve) => {
      const animGeo = await this.load(file);
      resolve(createSkinAnimation(file, animGeo));
    });
  },
};

export function createCurvesTexture(
  file: string,
  closed: boolean,
  pointDensity: number
): CurvesDataTexture {
  const tex = new DataTexture(
    new Float32Array(16),
    2,
    2,
    RGBAFormat,
    FloatType
  ) as CurvesDataTexture;
  tex._curves = [];
  tex._url = file;
  tex._closed = closed;
  tex._pointDensity = pointDensity;
  tex._loaded = miscutils.deferred();

  setTimeout(async () => {
    const curves = await geometryLoader.curves(file, closed, pointDensity);
    tex._curves = curves;
    const height = math.ceilPowerOfTwo(Math.max(2, curves.length));
    let width = 2;
    curves.forEach((entry) => {
      width = Math.max(width, entry.geometry.attributes.position.count);
    });
    width = math.clamp(math.ceilPowerOfTwo(width), 2, 2048);

    const data = new Float32Array(height * width * 4);
    curves.forEach((entry, row) => {
      const pts = entry.curve.getSpacedPoints(width);
      const rowOffset = width * row * 4;
      const step = 1 / (pts.length - 1);
      pts.forEach((pt, idx) => {
        const px = idx * 4;
        data[rowOffset + px + 0] = pt.x;
        data[rowOffset + px + 1] = pt.y;
        data[rowOffset + px + 2] = pt.z;
        data[rowOffset + px + 3] = step * idx;
      });
    });

    tex.image = { data, width, height } as unknown as ImageData;
    tex.needsUpdate = true;
    tex._loaded.resolve();
  }, 0);

  return tex;
}

class CustomVideoTexture extends VideoTexture {
  _autoplay: boolean;
  _videoLoadAsync: Promise<Texture>;

  constructor(url: string, autoplay = false) {
    const video = document.createElement('video');
    super(video);
    video.loop = true;
    video.muted = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.playsInline = true;

    const source = document.createElement('source');
    source.src = url;
    source.type = `video/${url.split('.').pop()?.startsWith('mp4') ? 'mp4' : 'webm'}`;
    video.appendChild(source);
    video.load();

    this._autoplay = autoplay;
    this._videoLoadAsync = new Promise<Texture>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('canplaythrough', onReady);
        video.removeEventListener('error', onError);
      };
      const onReady = () => {
        cleanup();
        resolve(this);
      };
      const onError = () => {
        cleanup();
        reject(new Error(`fetch for "${url}" responded with 404: Not Found.`));
      };
      video.addEventListener('canplaythrough', onReady);
      video.addEventListener('error', onError);
      if (video.readyState > 3) onReady();
    });
  }

  update(): void {
    if (this._autoplay && this.image.paused) {
      this.image.play().catch(() => {});
    }
    super.update();
  }

  override dispose(): void {
    this.image.pause();
    this.image.currentTime = 0;
    super.dispose();
  }
}

export const basisLoader = new KTX2Loader();
basisLoader.setTranscoderPath('assets/libs/basis/');
basisLoader.init();

const bitmapLoader = new BitmapLoader();
const basicLoader = new TextureLoader();
const baseOriginPath = window.location.origin + window.location.pathname;

const TEXTURE_FORMATS = {
  BASIS: 1,
  BITMAP: 2,
  IMAGE: 3,
  VIDEO: 6,
} as const;

const BITMAP_EXTENSIONS = ['png', 'jpg', 'jpeg'];
const DEFAULT_TEXTURE = 'uv/uvchecker-srgb.png';
const DEFAULT_TEXTURE_BASIS = 'uv/uvchecker-srgb.ktx2';

export const textureLoader = {
  _texturesCache: new Map<string, LoadableTexture>(),

  load(url = DEFAULT_TEXTURE, mode = 'default'): LoadableTexture {
    const cacheKey = `${url}_<>_${mode}`;
    if (this._texturesCache.has(cacheKey)) {
      return this._texturesCache.get(cacheKey)!;
    }

    const fullUrl = /^https?:\/\//.test(url) ? url : `${baseOriginPath}assets/images/${url}`;
    const ext = url.split('.').pop() || '';
    const lowerMode = mode.toLowerCase();

    let format: number;
    let texture: LoadableTexture;

    if (ext.startsWith('ktx2')) {
      format = TEXTURE_FORMATS.BASIS;
      texture = (lowerMode.includes('lut')
        ? new (Data3DTexture as unknown as new () => Data3DTexture)()
        : new CompressedTexture([], 0, 0)) as unknown as LoadableTexture;
    } else if (ext.startsWith('mp4') || ext.startsWith('webm')) {
      format = TEXTURE_FORMATS.VIDEO;
      texture = new CustomVideoTexture(fullUrl, lowerMode.includes('autoplay'));
    } else {
      if (client.capabilities.imageBitmap && BITMAP_EXTENSIONS.some((e) => ext.startsWith(e))) {
        format = TEXTURE_FORMATS.BITMAP;
      } else {
        format = TEXTURE_FORMATS.IMAGE;
      }
      texture = new Texture() as LoadableTexture;
    }

    this._texturesCache.set(cacheKey, texture);
    texture._url = url;
    texture._loadMode = mode;
    texture._loaded = miscutils.deferred();

    const encoding = lowerMode.includes('srgb') || url === DEFAULT_TEXTURE ? sRGBEncoding : texture.encoding;
    texture.encoding = encoding;

    setTimeout(async () => {
      let loaded: Texture | null = null;
      try {
        if (format === TEXTURE_FORMATS.BASIS) {
          loaded = await basisLoader.loadAsync(fullUrl);
        } else if (format === TEXTURE_FORMATS.VIDEO) {
          loaded = await texture._videoLoadAsync!;
        } else if (format === TEXTURE_FORMATS.BITMAP) {
          loaded = await bitmapLoader.loadAsync(fullUrl);
        } else {
          loaded = await basicLoader.loadAsync(fullUrl);
        }
      } catch (err) {
        console.warn('Texture load:', err);
        if (
          format !== TEXTURE_FORMATS.VIDEO &&
          !(texture as LoadableTexture & { isData3DTexture?: boolean }).isData3DTexture
        ) {
          texture.encoding = sRGBEncoding;
          if (format === TEXTURE_FORMATS.BASIS) {
            loaded = await basisLoader.loadAsync(`${window.location.origin}/assets/images/${DEFAULT_TEXTURE_BASIS}`);
          } else if (format === TEXTURE_FORMATS.BITMAP) {
            loaded = await bitmapLoader.loadAsync(`${window.location.origin}/assets/images/${DEFAULT_TEXTURE}`);
          } else {
            loaded = await basicLoader.loadAsync(`${window.location.origin}/assets/images/${DEFAULT_TEXTURE_BASIS}`);
          }
        }
      }

      if (loaded && texture !== loaded) {
        texture.copy(loaded);
      }

      if (lowerMode.includes('repeat')) {
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
      }
      if (lowerMode.includes('colordata')) {
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearFilter;
      } else if (lowerMode.includes('nearest')) {
        texture.magFilter = NearestFilter;
        texture.minFilter = NearestFilter;
      }
      if (
        lowerMode.includes('nearest') ||
        lowerMode.includes('colordata') ||
        lowerMode.includes('nomipmaps')
      ) {
        texture.generateMipmaps = false;
      }
      if (lowerMode.includes('lut')) {
        if (lowerMode.includes('luttetrahedral')) {
          texture.magFilter = NearestFilter;
          texture.minFilter = NearestFilter;
        } else {
          texture.magFilter = LinearFilter;
          texture.minFilter = LinearFilter;
        }
      }

      texture.encoding = encoding;
      texture.needsUpdate = true;
      texture._loaded?.resolve();
    }, 0);

    return texture;
  },

  loadProgressive<T extends Record<string, unknown>>(
    url: string,
    target: T,
    prop = 'value'
  ): Promise<LoadableTexture> {
    return new Promise(async (resolve) => {
      const current = target[prop] as LoadableTexture;
      if (current?._loaded) await current._loaded;
      const next = this.load(url, current?._loadMode);
      await next._loaded;
      (target as Record<string, unknown>)[prop] = next;
      resolve(next);
    });
  },

  loadCurves(file: string, closed = false, pointDensity = 1): CurvesDataTexture {
    const key = `curves_${file}_<>_${closed}_<>_${pointDensity}`;
    if (this._texturesCache.has(key)) {
      return this._texturesCache.get(key) as unknown as CurvesDataTexture;
    }
    const curvesTex = createCurvesTexture(file, closed, pointDensity);
    this._texturesCache.set(key, curvesTex as unknown as LoadableTexture);
    return curvesTex;
  },

  PMREM(url: string, type: 'equirectangular' | 'cubemap' = 'equirectangular'): Promise<unknown> {
    return new Promise(async (resolve) => {
      const tex = this.load(url);
      await tex._loaded;
      if (engineState.PMREMGenerator) {
        resolve(
          type === 'equirectangular'
            ? engineState.PMREMGenerator.fromEquirectangular(tex)
            : engineState.PMREMGenerator.fromCubemap(tex as unknown as import('three').CubeTexture)
        );
      } else {
        resolve(tex);
      }
    });
  },
};
