import { LOD, Material, Mesh, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';
import { BaseCameraInstance, createCamera, createFollowCamera, createOrbitCamera } from './cameras';
import { renderInfo } from './events';
import { engineState } from './globals';
import { LoadableTexture } from './loaders';
import { DeferredPromise, miscutils } from './misc';
import { createDummyRT } from './postprocessing';

let uploadRT: WebGLRenderTarget | null = null;

interface UploadVars {
  cull?: boolean;
  vis1?: boolean;
  vis2?: boolean;
  vis3?: boolean;
  vis4?: boolean;
  autoUpdate?: boolean;
}

type UploadMesh = Mesh & {
  __uploadVars?: UploadVars;
};

export interface BaseSceneOptions {
  orbit?: boolean;
  follow?: boolean;
  cameraType?: 'perspective' | 'orthographic';
}

export class BaseScene extends Scene {
  camera: BaseCameraInstance;
  beforeRenderCbs: Array<() => void> = [];
  _textures = new Set<LoadableTexture>();
  _lastUpdate = -1;
  ready: DeferredPromise<void>;
  uploaded: DeferredPromise<void>;

  constructor(options: BaseSceneOptions = {}) {
    super();
    if (options.orbit) {
      this.camera = createOrbitCamera(options.cameraType) as unknown as BaseCameraInstance;
    } else if (options.follow) {
      this.camera = createFollowCamera(options.cameraType) as unknown as BaseCameraInstance;
    } else {
      this.camera = createCamera(options.cameraType) as unknown as BaseCameraInstance;
    }

    this.matrixWorldAutoUpdate = true;
    this.matrixAutoUpdate = false;
    this.ready = miscutils.deferred<void>();
    this.ready.then(() => {
      this._upload();
    });
    this.uploaded = miscutils.deferred<void>();
  }

  async _upload(): Promise<void> {
    this.traverse((obj) => {
      const mesh = obj as UploadMesh;
      const mat = mesh.material as Material | undefined;
      if (mat && mat.isMaterial) {
        if (mesh.frustumCulled === true && mesh.geometry?.boundingSphere === null) {
          mesh.geometry.computeBoundingSphere();
        }
        const shaderMat = mat as ShaderMaterial;
        if (shaderMat.uniforms) {
          Object.values(shaderMat.uniforms).forEach((uniform) => {
            const val = uniform?.value as LoadableTexture | undefined;
            if (val && val.isTexture && val._loaded) {
              this._textures.add(val);
            }
          });
        } else {
          Object.values(mat as unknown as Record<string, unknown>).forEach((val) => {
            const tex = val as LoadableTexture | undefined;
            if (tex && tex.isTexture && tex._loaded) {
              this._textures.add(tex);
            }
          });
        }

        mesh.__uploadVars = {
          cull: mesh.frustumCulled,
          vis1: mesh.visible,
          vis2: mat.visible,
        };
        mesh.frustumCulled = false;
        mesh.visible = true;
        mat.visible = true;

        if (mesh.customDepthMaterial) {
          mesh.__uploadVars.vis3 = mesh.customDepthMaterial.visible;
          mesh.customDepthMaterial.visible = true;
        }
        if (mesh.customDistanceMaterial) {
          mesh.__uploadVars.vis4 = mesh.customDistanceMaterial.visible;
          mesh.customDistanceMaterial.visible = true;
        }
      } else if ((obj as LOD).isLOD) {
        const lod = obj as LOD & { __uploadVars?: UploadVars };
        lod.__uploadVars = { autoUpdate: lod.autoUpdate };
        lod.autoUpdate = false;
      }
    });

    const prevRT = engineState.renderer.getRenderTarget();
    if (!uploadRT) {
      uploadRT = createDummyRT();
    }

    engineState.renderer.setRenderTarget(uploadRT);
    engineState.renderer.render(this, this.camera as unknown as import('three').Camera);
    engineState.renderer.render(this, this.camera as unknown as import('three').Camera);
    engineState.renderer.setRenderTarget(prevRT);

    this.traverse((obj) => {
      const mesh = obj as UploadMesh;
      const mat = mesh.material as Material | undefined;
      if (mat && mat.isMaterial && mesh.__uploadVars) {
        mesh.frustumCulled = mesh.__uploadVars.cull!;
        mesh.visible = mesh.__uploadVars.vis1!;
        mat.visible = mesh.__uploadVars.vis2!;
        if (mesh.customDepthMaterial && mesh.__uploadVars.vis3 !== undefined) {
          mesh.customDepthMaterial.visible = mesh.__uploadVars.vis3;
        }
        if (mesh.customDistanceMaterial && mesh.__uploadVars.vis4 !== undefined) {
          mesh.customDistanceMaterial.visible = mesh.__uploadVars.vis4;
        }
      } else if ((obj as LOD).isLOD) {
        const lod = obj as LOD & { __uploadVars?: UploadVars };
        if (lod.__uploadVars?.autoUpdate !== undefined) {
          lod.autoUpdate = lod.__uploadVars.autoUpdate;
        }
      }
      if (mesh.__uploadVars) {
        delete mesh.__uploadVars;
      }
    });

    if (this._textures.size === 0) return;

    const textures = Array.from(this._textures);
    await Promise.all(textures.map((t) => t._loaded));
    await miscutils.taskIdle((done) => {
      const tex = textures.shift();
      if (tex) {
        engineState.renderer.initTexture(tex);
      }
      if (!textures.length) {
        done();
      }
    }, 0);

    this.uploaded.resolve();
  }

  override updateMatrixWorld(force?: boolean): void {
    if (this._lastUpdate !== renderInfo.time) {
      this._lastUpdate = renderInfo.time;
      this.camera._resize();
      this.camera._update();
      this.beforeRenderCbs.forEach((cb) => cb());
    }
    super.updateMatrixWorld(force);
  }

  dispose(): void {
    this.beforeRenderCbs = [];
    this._textures.forEach((tex) => tex?.dispose());
    this._textures.clear();

    this.traverse((obj) => {
      if ((obj as Scene).isScene) return;
      const mesh = obj as Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as Material | undefined;
      if (mat && mat.isMaterial) {
        const shaderMat = mat as ShaderMaterial;
        if (shaderMat.uniforms) {
          Object.values(shaderMat.uniforms).forEach((uniform) => {
            const tex = uniform?.value as LoadableTexture | undefined;
            if (tex && tex.isTexture) {
              tex.dispose();
            }
          });
        } else {
          Object.values(mat as unknown as Record<string, unknown>).forEach((val) => {
            const tex = val as LoadableTexture | undefined;
            if (tex && tex.isTexture) {
              tex.dispose();
            }
          });
        }
        mat.dispose();
      }
    });
  }
}
