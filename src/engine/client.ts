import UAParser from 'ua-parser-js';
import WebGL from 'three/examples/jsm/capabilities/WebGL.js';
import WebGPU from 'three/examples/jsm/capabilities/WebGPU.js';
import { events } from './events';
import { clientScreen, miscutils } from './misc';

const parser = new UAParser();
const UAInfo = parser.getResult();
const html = document.querySelector('html')!;

function parseVersion(versionStr: string): number {
  const parts = versionStr.split('.');
  return +`${parts[0]}.${parts[1] || ''}`;
}

export const client = {
  query: new Proxy(new URLSearchParams(window.location.search), {
    get: (searchParams, prop: string) => searchParams.get(prop),
  }) as unknown as Record<string, string | null>,
  language: (navigator.language || (navigator as unknown as { userLanguage?: string }).userLanguage || 'en').substr(0, 2),
  device: 'desktop' as 'desktop' | 'mobile' | 'tablet',
  visible: true,
  focused: true,
  os: {
    name: 'unknown',
    fullVersion: '0',
    version: 0,
  },
  browser: {
    name: 'unknown',
    fullVersion: '0',
    version: 0,
  },
  screen: clientScreen,
  capabilities: {
    webgl: WebGL.isWebGL2Available(),
    webgpu: WebGPU.isAvailable(),
    touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
    webcam: Boolean(navigator.mediaDevices?.getUserMedia),
    fullScreen: Boolean(document.fullscreenEnabled),
    geo: typeof navigator.geolocation !== 'undefined',
    imageBitmap: true,
  },
  electron: UAInfo.ua.toLowerCase().indexOf(' electron/') > -1,
  oldIphone: false,
};

const detectedDevice = (UAInfo.device.type || '').toLowerCase();
if (detectedDevice === 'mobile' || detectedDevice === 'tablet') {
  client.device = detectedDevice;
}

const detectedOS = (UAInfo.os.name || '').toLowerCase().replace(/(mobile|phone)+/g, '').trim();
switch (detectedOS) {
  case 'mac os':
  case 'ios':
  case 'windows':
  case 'android':
    client.os.name = detectedOS === 'mac os' ? 'mac' : detectedOS;
    client.os.fullVersion = UAInfo.os.version || client.os.fullVersion;
    client.os.version = parseVersion(client.os.fullVersion);
    break;
  case 'linux':
  case 'mint':
  case 'ubuntu':
  case 'debian':
  case 'suse':
  case 'fedora':
    client.os.name = 'linux';
    break;
}

if (client.device === 'desktop' && client.os.name === 'mac' && client.capabilities.touch) {
  client.device = 'tablet';
  client.os.name = 'ios';
}

if (client.device === 'mobile' && client.os.name === 'ios' && window.devicePixelRatio < 3) {
  client.oldIphone = true;
}

const browserName = (UAInfo.browser.name || '').toLowerCase().replace(/(mobile|phone)+/g, '').trim();
switch (browserName) {
  case 'chrome':
  case 'firefox':
  case 'safari':
  case 'edge':
  case 'opera':
  case 'ie':
  case 'facebook':
    client.browser.name = browserName;
    client.browser.fullVersion = UAInfo.browser.version || client.browser.fullVersion;
    client.browser.version = parseVersion(client.browser.fullVersion);
    break;
}

if (
  client.os.name === 'ios' ||
  client.browser.name === 'safari' ||
  (client.browser.name === 'firefox' && client.browser.version < 100)
) {
  client.capabilities.imageBitmap = false;
}

html.classList.add(client.language);
html.classList.add(client.device);
if (client.os.name !== 'unknown') html.classList.add(client.os.name);
if (client.browser.name !== 'unknown') html.classList.add(client.browser.name);

export function isMobileLayout(): boolean {
  if (client.device === 'mobile' || client.device === 'tablet') return true;
  return client.capabilities.touch && Math.min(window.innerWidth, window.innerHeight) <= 950;
}

export function isPortraitRotated(): boolean {
  return isMobileLayout() && window.innerHeight > window.innerWidth;
}

export function toGameViewportCoords(
  clientX: number,
  clientY: number,
  out: { x: number; y: number }
): { x: number; y: number } {
  if (isPortraitRotated()) {
    out.x = clientY;
    out.y = window.innerWidth - clientX;
  } else {
    out.x = clientX;
    out.y = clientY;
  }
  return out;
}

export function tryLockLandscapeOrientation(): void {
  if (!isMobileLayout()) return;
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientation && typeof orientation.lock === 'function') {
      orientation.lock('landscape').catch(() => {});
    }
  } catch {
    // Ignore unsupported orientation lock
  }
}

const isIOS = client.os.name === 'ios';

function resize(): void {
  const portraitForced = isPortraitRotated();
  const w = portraitForced ? window.innerHeight : window.innerWidth;
  const h = portraitForced ? window.innerWidth : window.innerHeight;
  client.screen.width = w;
  client.screen.height = h;
  client.screen.w = w;
  client.screen.h = h;
  client.screen.aspectRatio = w / h;

  if (isIOS && Math.min(window.screen.width, window.screen.height) !== window.innerHeight) {
    html.scrollTop = -1;
  }

  events.emit('resize', w, h);
}

const debouncedResize = miscutils.debounce(resize, isIOS ? 150 : 50);
window.addEventListener('resize', debouncedResize);
window.addEventListener('orientationchange', debouncedResize);
resize();
debouncedResize();

client.focused = document.hasFocus();
client.visible = document.visibilityState === 'visible';

function visibilityChange(): void {
  client.visible = document.visibilityState === 'visible';
  events.emit('visibility_change', client.visible);
}

function focusChange(): void {
  client.focused = document.hasFocus();
  events.emit('focus_change', client.focused);
}

document.addEventListener('visibilitychange', visibilityChange);
window.addEventListener('focus', focusChange);
window.addEventListener('blur', focusChange);
