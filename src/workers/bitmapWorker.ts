import { ImageBitmapLoader } from 'three';

const loader = new ImageBitmapLoader();
loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });

self.onmessage = (event: MessageEvent<{ url: string }>) => {
  loader.load(
    event.data.url,
    (bitmap) => {
      self.postMessage({ bitmap }, { transfer: [bitmap] });
    },
    undefined,
    () => {
      self.postMessage({ error: true });
    }
  );
};
