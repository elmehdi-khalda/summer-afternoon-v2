import gsap from 'gsap';
import { events } from './events';

export interface DeferredPromise<T = void> extends Promise<T> {
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

if (typeof window !== 'undefined' && !window.requestIdleCallback) {
  window.requestIdleCallback = function (cb: IdleRequestCallback): number {
    return window.setTimeout(() => {
      const start = Date.now();
      cb({
        didTimeout: false,
        timeRemaining: () => Math.max(0, 5 - (Date.now() - start)),
      });
    }, 16);
  };
  window.cancelIdleCallback = function (id: number): void {
    clearTimeout(id);
  };
}

let _idleHandle: number | null = null;
const idleCallbacks: Array<(deadline: IdleDeadline) => void> = [];

function idleTick(deadline: IdleDeadline): void {
  if (idleCallbacks.length > 0) {
    _idleHandle = window.requestIdleCallback(idleTick);
  } else {
    _idleHandle = null;
  }

  for (let i = idleCallbacks.length - 1; i > -1 && deadline.timeRemaining() > 0; i--) {
    idleCallbacks[i](deadline);
  }
}

export function addToIdle(cb: (deadline: IdleDeadline) => void): void {
  idleCallbacks.push(cb);
  if (_idleHandle === null) {
    _idleHandle = window.requestIdleCallback(idleTick);
  }
}

export function removeFromIdle(cb: (deadline: IdleDeadline) => void): void {
  const index = idleCallbacks.indexOf(cb);
  if (index > -1) {
    idleCallbacks.splice(index, 1);
  }
}

export const miscutils = {
  deferred<T = void>(): DeferredPromise<T> {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    }) as DeferredPromise<T>;
    promise.resolve = resolve;
    promise.reject = reject;
    return promise;
  },

  debounce(fn: () => void, ms: number): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(fn, ms);
    };
  },

  wait(durationOrTarget: number | Record<string, unknown>, useTimeoutOrProp: boolean | string = false): Promise<void> {
    return new Promise((resolve) => {
      if (typeof durationOrTarget === 'number') {
        if (useTimeoutOrProp) {
          setTimeout(resolve, durationOrTarget * 1000);
        } else {
          gsap.delayedCall(durationOrTarget, resolve);
        }
      } else if (durationOrTarget && typeof useTimeoutOrProp === 'string') {
        const interval = setInterval(() => {
          if (durationOrTarget[useTimeoutOrProp] !== undefined) {
            clearInterval(interval);
            resolve();
          }
        }, 50);
      } else {
        console.warn('invalid wait');
        resolve();
      }
    });
  },

  nextFrame(cb?: () => void): Promise<void> {
    return new Promise((resolve) => {
      gsap.delayedCall(0, () => {
        if (cb) cb();
        resolve();
      });
    });
  },

  nextIdle(cb?: () => void): Promise<void> {
    return new Promise((resolve) => {
      const handler = () => {
        removeFromIdle(handler);
        if (cb) cb();
        resolve();
      };
      addToIdle(handler);
    });
  },

  taskIdle(fn: (done: () => void) => void, minRunMs = 2, maxWaitSec = 10): Promise<void> {
    return new Promise((resolve) => {
      const startTime = Date.now();
      let finished = false;
      const done = () => {
        removeFromIdle(tick);
        finished = true;
        resolve();
      };
      const tick = (deadline: IdleDeadline) => {
        const loopStart = Date.now();
        let now = loopStart;
        let elapsed = -1;
        while (!finished && elapsed < minRunMs && deadline.timeRemaining() > 0) {
          fn(done);
          now = Date.now();
          elapsed = now - loopStart;
        }
        if (!finished && now - startTime > maxWaitSec * 1000) {
          done();
        }
      };
      addToIdle(tick);
    });
  },

  onResize(cb: (width: number, height: number) => void, context: unknown = null): void {
    cb.call(context, clientScreen.w, clientScreen.h);
    events.on('resize', cb, context);
  },

  offResize(cb: (width: number, height: number) => void, context: unknown = null): void {
    events.off('resize', cb, context);
  },

  loadJson<T = unknown>(url: string): Promise<T | void> {
    return fetch(url)
      .then((res) => res.json() as Promise<T>)
      .catch(() => {
        console.log(`Load of ${url} failed.`);
      });
  },

  preload(urls: string[] = [], onProgress?: (progress: number) => void): Promise<void[]> {
    if (!urls || !urls.length) {
      if (onProgress) onProgress(1);
      return Promise.resolve([]);
    }
    const uniqueUrls = [...new Set(urls)];
    const total = uniqueUrls.length;
    let loaded = 0;

    const loadOne = async (url: string) => {
      try {
        const res = await fetch(url);
        if (res.ok) await res.blob();
      } catch (err) {
        console.warn(`${err} ${url}`);
      }
      const progress = ++loaded / total;
      if (onProgress) onProgress(progress);
    };

    return Promise.all(uniqueUrls.map((u) => loadOne(u)));
  },
};

// Shared screen reference updated by client module
export const clientScreen = {
  dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  aspectRatio: 1,
  width: 0,
  height: 0,
  w: 0,
  h: 0,
};
