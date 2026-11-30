declare module 'three/examples/jsm/capabilities/WebGPU.js' {
  const WebGPU: {
    isAvailable: () => boolean;
    getErrorMessage: () => HTMLElement;
  };
  export default WebGPU;
}

declare module 'three/examples/jsm/utils/WorkerPool.js' {
  export class WorkerPool {
    pool: number;
    constructor(pool?: number);
    setWorkerCreator(creator: () => Worker): void;
    setWorkerLimit(limit: number): void;
    postMessage(msg: unknown, transfer?: Transferable[]): Promise<MessageEvent>;
    dispose(): void;
  }
}
