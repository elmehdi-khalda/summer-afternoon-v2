import { Audio, AudioListener, FileLoader } from 'three';
import { events, gsap, renderInfo } from '../engine/events';
import { touchAllowsClickEvents } from '../engine/input';
import { math } from '../engine/math';
import { DeferredPromise, miscutils } from '../engine/misc';
import { BaseScene } from '../engine/scene';

const relativeURL = `${window.location.origin + window.location.pathname}assets/audio/`;
const fileLoader = new FileLoader();
fileLoader.setResponseType('arraybuffer');

type SyncAudio = Audio<GainNode> & {
  loopOffset: number;
  _progress: number;
  duration?: number;
};

interface AudioFileEntry {
  name: string;
  url: string;
}

export class AudioController {
  _defaultVolume: number;
  _multiplierVolume = 1;
  _scene: BaseScene;
  _boundStart: () => void;
  _hasStarted = false;
  _hasLoaded = false;
  _listener: AudioListener | null = null;
  _audios: Record<string, SyncAudio> = {};
  _syncLoops: SyncAudio[] = [];
  _syncGSAPOffset = 0;
  canPlaySound: DeferredPromise<void>;
  _visibleState = true;
  _muted = true;
  _filesPreloaded: DeferredPromise<void>;
  _filesBuffers: ArrayBuffer[] = [];
  _files: AudioFileEntry[];

  constructor(scene: BaseScene, defaultVolume = 1) {
    this._defaultVolume = defaultVolume;
    this._scene = scene;
    this._boundStart = this._start.bind(this);
    this.canPlaySound = miscutils.deferred<void>();

    events.on('visibility_change', this._onVisibilityChange, this);
    events.on('webgl_audio_mute_toggle', this._muteToggle, this);
    events.on('webgl_audio_play_sound', this.playSound, this);
    events.on('webgl_audio_overlay_volume', this.overlayVolume, this);

    this._filesPreloaded = miscutils.deferred<void>();
    this._files = [
      { name: 'forest', url: `${relativeURL}forest.mp3` },
      { name: 'beach', url: `${relativeURL}beach.mp3` },
      { name: 'steps', url: `${relativeURL}footsteps.mp3` },
      { name: 'song', url: `${relativeURL}song.mp3` },
      { name: 'click1', url: `${relativeURL}click1.mp3` },
    ];

    this._scene.uploaded.then(() => {
      Promise.all(
        this._files.map((f) => fileLoader.loadAsync(f.url) as Promise<ArrayBuffer>)
      ).then((buffers) => {
        this._filesBuffers = buffers;
        this._filesPreloaded.resolve();
      });
    });

    touchAllowsClickEvents(true);
    document.body.addEventListener('click', this._boundStart);
    events.on('touch_end', this._boundStart);
    events.on('keydown', this._boundStart);
  }

  async _start(): Promise<void> {
    if (!this._listener) {
      this._listener = new AudioListener();
      this._listener.setMasterVolume(0);
    }
    await this._listener.context.resume();
    if (this._hasStarted) return;

    this._hasStarted = true;
    touchAllowsClickEvents(false);
    document.body.removeEventListener('click', this._boundStart);
    events.off('touch_end', this._boundStart);
    events.off('keydown', this._boundStart);

    if (this._muted) {
      events.emit('webgl_audio_mute_toggle');
    }

    await Promise.all([this._createAudios(), miscutils.wait(0.5), this.canPlaySound]);

    this._audios.click1.setLoop(false).stop().setVolume(0.25);
    this._audios.steps.loopOffset = 0.125;
    this._syncLoops.push(this._audios.steps);
    this._hasLoaded = true;

    if (this._visibleState && !this._muted) {
      this._listener.gain.gain.setTargetAtTime(
        this._defaultVolume,
        this._listener.context.currentTime,
        1
      );
    }
  }

  async _createAudios(): Promise<void> {
    await this._filesPreloaded;
    const donePromise = miscutils.deferred<void>();
    let idx = 0;
    let decodedCount = 0;

    await miscutils.taskIdle((done) => {
      const current = idx++;
      if (current === this._files.length) {
        done();
        return;
      }
      const bufCopy = this._filesBuffers[current].slice(0);
      this._listener!.context.decodeAudioData(bufCopy, (audioBuffer) => {
        const audio = new Audio(this._listener!) as SyncAudio;
        this._audios[this._files[current].name] = audio;
        audio.setBuffer(audioBuffer);
        audio.setLoop(true);
        audio.setVolume(0);
        audio.play();
        if (++decodedCount === this._files.length) {
          donePromise.resolve();
        }
      });
    }, 0);

    await donePromise;
  }

  _onVisibilityChange(visible: boolean): void {
    if (!this._hasLoaded || !this._listener) return;
    if (visible) {
      if (!this._visibleState) {
        this._visibleState = true;
        if (!this._muted) {
          this._listener.gain.gain.setTargetAtTime(
            this._defaultVolume,
            this._listener.context.currentTime,
            2
          );
        }
      }
    } else if (this._visibleState) {
      this._visibleState = false;
      this._listener.gain.gain.setTargetAtTime(0, this._listener.context.currentTime, 0.5);
    }
  }

  _muteToggle(): void {
    this._muted = !this._muted;
    events.emit('webgl_audio_update_mute', this._muted);
    if (!this._hasLoaded || !this._listener) return;
    if (this._muted) {
      this._listener.gain.gain.setTargetAtTime(0, this._listener.context.currentTime, 0.25);
    } else {
      this._listener.gain.gain.setTargetAtTime(
        this._defaultVolume,
        this._listener.context.currentTime,
        0.5
      );
    }
  }

  _syncAudioWithGsap(): void {
    if (!this._listener) return;
    const diff = renderInfo.time - this._listener.context.currentTime;
    if (Math.abs(diff - this._syncGSAPOffset) > 0.025) {
      this._syncLoops.forEach((audio) => {
        audio.pause();
        const dur = audio.duration || audio.buffer?.duration || 1;
        audio._progress = ((renderInfo.time + audio.loopOffset) * audio.playbackRate) % dur;
        audio.play();
      });
      this._syncGSAPOffset = diff;
    }
  }

  playSound(name: string): void {
    if (this._audios[name]) {
      this._audios[name].stop().play(0);
    }
  }

  overlayVolume(target = 1): void {
    gsap.to(this, { _multiplierVolume: target, duration: 1.35 });
  }

  updatePlayerPosition(pos = [0, 0, 0], horizontalSpeed = 0, onFloor = true): void {
    if (!this._hasLoaded || !this._visibleState) return;
    this._syncAudioWithGsap();
    this._audios.song.setVolume(0.5 * this._multiplierVolume);

    // Hero tree & village zone: X in [-55, 38], Z in [-75, 75]
    const distTreeX = Math.max(0, -pos[0] - 55, pos[0] - 38);
    const distTreeZ = Math.max(0, Math.abs(pos[2]) - 75);
    const distFromTrees = Math.hypot(distTreeX, distTreeZ);
    // Tree proximity: 1.0 when near the trees, fading out smoothly over 40m, reaches 0.0 when >= 40m away
    const treeProximity = math.fit(distFromTrees, 0, 40, 1, 0);

    const mixVal = math.fit(pos[0], 35, 65, 0, 1);

    // Forest / bird audio fades to 0 and pauses when walking away from trees
    const forestWeight = (1 - mixVal) * treeProximity;
    const forestVol = forestWeight * this._multiplierVolume;
    this._audios.forest.setVolume(forestVol);
    if (forestVol <= 1e-4) {
      if (this._audios.forest.isPlaying) this._audios.forest.pause();
    } else if (!this._audios.forest.isPlaying) {
      this._audios.forest.play();
    }

    // Beach audio
    const beachWeight = mixVal;
    const beachVol = beachWeight * this._multiplierVolume;
    this._audios.beach.setVolume(beachVol);
    if (beachVol <= 1e-4) {
      if (this._audios.beach.isPlaying) this._audios.beach.pause();
    } else if (!this._audios.beach.isPlaying) {
      this._audios.beach.play();
    }

    this._audios.steps.setVolume(
      math.ease(math.fit(horizontalSpeed, 1e-3, 0.05, 0, 1) * (onFloor ? 1 : 0), 'power2.in')
    );
  }
}
