import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const matrix = new Matrix4();

interface BVHBuildRequest {
  position: Float32Array;
  index: Uint16Array | Uint32Array | null;
  matrixWorld: number[];
}

self.onmessage = (event: MessageEvent<BVHBuildRequest>) => {
  const { position, index, matrixWorld } = event.data;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  if (index) {
    geometry.setIndex(new BufferAttribute(index, 1));
  }

  matrix.fromArray(matrixWorld);
  geometry.applyMatrix4(matrix);

  const bvh = new MeshBVH(geometry);
  const serialized = MeshBVH.serialize(bvh, { cloneBuffers: false });
  const transfers: Transferable[] = [position.buffer, ...serialized.roots];
  if (serialized.index) {
    transfers.unshift(serialized.index.buffer);
  }

  self.postMessage({ serialized, position }, { transfer: transfers });
};
