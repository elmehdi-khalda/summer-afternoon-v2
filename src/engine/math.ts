import gsap from 'gsap';
import { MathUtils } from 'three';
import { ticker } from './events';

const easeMap = gsap.parseEase() as Record<string, (v: number) => number>;

export const math = {
  TWO_PI: Math.PI * 2,
  HALF_PI: Math.PI * 0.5,
  DEG2RAD: MathUtils.DEG2RAD,
  RAD2DEG: MathUtils.RAD2DEG,

  degrees(radians: number): number {
    return MathUtils.radToDeg(radians);
  },

  radians(degrees: number): number {
    return MathUtils.degToRad(degrees);
  },

  clamp(x: number, min = 0, max = 1): number {
    return MathUtils.clamp(x, min, max);
  },

  lerp(x: number, y: number, t: number): number {
    return MathUtils.lerp(x, y, t);
  },

  mix(x: number, y: number, t: number): number {
    return this.lerp(x, y, t);
  },

  lerpFPS(x: number, y: number, t: number): number {
    return this.lerp(x, y, this.lerpCoefFPS(t));
  },

  lerpCoefFPS(t: number): number {
    return this.damp(t, ticker.ratio());
  },

  damp(smoothing: number, dtRatio: number): number {
    return 1 - Math.exp(Math.log(1 - smoothing) * dtRatio);
  },

  frictionFPS(value: number): number {
    return this.friction(value, ticker.ratio());
  },

  friction(value: number, dtRatio: number): number {
    return Math.exp(Math.log(value) * dtRatio);
  },

  ratioFPS(): number {
    return ticker.ratio();
  },

  efit(x: number, a1: number, a2: number, b1: number, b2: number): number {
    return MathUtils.mapLinear(x, a1, a2, b1, b2);
  },

  fit(x: number, a1: number, a2: number, b1: number, b2: number): number {
    return this.efit(this.clamp(x, Math.min(a1, a2), Math.max(a1, a2)), a1, a2, b1, b2);
  },

  fit01(x: number, b1: number, b2: number): number {
    return this.fit(x, 0, 1, b1, b2);
  },

  fit10(x: number, b1: number, b2: number): number {
    return this.fit(x, 1, 0, b1, b2);
  },

  fit11(x: number, b1: number, b2: number): number {
    return this.fit(x, -1, 1, b1, b2);
  },

  step(edge: number, x: number): number {
    return x < edge ? 0 : 1;
  },

  linearstep(edge0: number, edge1: number, x: number): number {
    return this.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  },

  smoothstep(min: number, max: number, x: number): number {
    return MathUtils.smoothstep(x, min, max);
  },

  smootherstep(min: number, max: number, x: number): number {
    return MathUtils.smootherstep(x, min, max);
  },

  parabola(x: number, k: number): number {
    return Math.pow(4 * x * (1 - x), k);
  },

  pcurve(x: number, a: number, b: number): number {
    return (Math.pow(a + b, a + b) / (Math.pow(a, a) * Math.pow(b, b))) * Math.pow(x, a) * Math.pow(1 - x, b);
  },

  ease(t: number, name = 'linear'): number {
    return (easeMap[name] || easeMap.none)(t);
  },

  round(value: number, decimals = 0): number {
    const m = Math.pow(10, decimals);
    return Math.round(value * m) / m;
  },

  isPowerOfTwo(v: number): boolean {
    return MathUtils.isPowerOfTwo(v);
  },

  ceilPowerOfTwo(v: number): number {
    return MathUtils.ceilPowerOfTwo(v);
  },

  floorPowerOfTwo(v: number): number {
    return MathUtils.floorPowerOfTwo(v);
  },

  getShortestRotationAngle(current: number, target: number): number {
    let t = target % this.TWO_PI;
    t = t < 0 ? this.TWO_PI + t : t;
    const c = current % this.TWO_PI;
    const cNorm = c < 0 ? this.TWO_PI + c : c;
    if (Math.abs(t - cNorm) > Math.PI) {
      if (t > cNorm) {
        t -= this.TWO_PI;
      } else {
        t += this.TWO_PI;
      }
    }
    return current + t - cNorm;
  },

  latLonTo3D(lat: number, lon: number, radius: number): { x: number; y: number; z: number } {
    const phi = this.HALF_PI - this.radians(lat);
    const theta = this.radians(lon);
    return {
      x: radius * Math.sin(phi) * Math.sin(theta),
      y: radius * Math.cos(phi),
      z: radius * Math.sin(phi) * Math.cos(theta),
    };
  },

  uid(): string {
    return MathUtils.generateUUID();
  },
};
