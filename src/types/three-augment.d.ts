import type { Line3, UniformsGroup, Vector3 } from 'three';

declare module 'three' {
  interface ShaderMaterialParameters {
    uniformsGroups?: UniformsGroup[];
  }

  interface Triangle {
    closestPointToSegment(segment: Line3, target1?: Vector3 | null, target2?: Vector3 | null): number;
  }

  interface VideoTexture {
    update(): void;
  }
}

declare module 'three/examples/jsm/loaders/KTX2Loader.js' {
  interface KTX2Loader {
    init(): Promise<void>;
  }
}
