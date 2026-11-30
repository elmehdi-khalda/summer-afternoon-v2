import { Vector3 } from 'three';

const _v0 = new Vector3();
const _v1 = new Vector3();

export const noises = {
  sineNoise1(x: number, y: number, z: number): number {
    _v0.set(x, y, z);
    let sum = 0;
    sum += Math.sin(_v0.dot(_v1.set(1.5, 3.4598, 1.234)));
    sum += Math.sin(_v0.dot(_v1.set(3.12, -3.234, 4.221)));
    sum += Math.sin(_v0.dot(_v1.set(0.355, 2.3, -1.375)));
    sum += Math.sin(_v0.dot(_v1.set(-0.156, -3.34, -0.4566)));
    sum += Math.sin(_v0.dot(_v1.set(-4.1235, -0.485, -1.45)));
    sum += Math.sin(_v0.dot(_v1.set(2.54, -0.879, -2.123)));
    return sum / 6;
  },
};
