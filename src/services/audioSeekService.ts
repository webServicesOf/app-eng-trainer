import { SentenceEntry } from '../types';
import { timeStretch } from '../utils/timeStretch';

class AudioSeekService {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;

  private _isPlaying: boolean = false;
  private _playbackRate: number = 1;
  private startOffset: number = 0; // where in the buffer playback started
  private startedAt: number = 0; // ctx.currentTime when playback started

  private onEndCallback: (() => void) | null = null;
  private onSentenceChange: ((sentenceIndex: number) => void) | null = null;
  private onWordChange: ((sentenceIndex: number, wordIndex: number) => void) | null = null;
  private trackingSentences: SentenceEntry[] = [];
  private lastReportedSentence: number = -1;
  private lastReportedWord: number = -1;
  public wordTimingOffset: number = 0;
  private playId: number = 0;
  private rafId: number = 0;

  private targetEndTime: number = 0;

  // Segment-chaining state
  private segments: SentenceEntry[] = [];
  private currentSegmentIdx: number = -1;
  private segmentMode: boolean = false;

  // Pause snapshot
  private pausedOffset: number = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext();
    }
    return this.ctx;
  }

  /** rAF-driven tracking loop */
  private trackingLoop = () => {
    if (!this._isPlaying) {
      this.rafId = 0;
      return;
    }
    this.pollTime();
    this.rafId = requestAnimationFrame(this.trackingLoop);
  };

  private startTrackingLoop(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(this.trackingLoop);
  }

  private stopTrackingLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private pollTime(): void {
    const t = this.getCurrentTime();

    // Segment-chaining mode
    if (this.segmentMode && this.currentSegmentIdx >= 0) {
      const seg = this.segments[this.currentSegmentIdx];
      if (seg?.end != null && t >= seg.end) {
        const nextIdx = this.currentSegmentIdx + 1;
        if (nextIdx < this.segments.length) {
          this.currentSegmentIdx = nextIdx;
          const nextSeg = this.segments[nextIdx];
          if (nextSeg?.start != null) {
            this.targetEndTime = nextSeg.end ?? 0;
            this.lastReportedSentence = -1;
            this.lastReportedWord = -1;
            if (this.onSentenceChange) this.onSentenceChange(nextIdx);
            this.playFromOffset(nextSeg.start, nextSeg.end ?? undefined);
          }
          return;
        } else {
          // All segments done
          this.stopCurrentSource();
          this._isPlaying = false;
          this.targetEndTime = 0;
          this.segmentMode = false;
          this.currentSegmentIdx = -1;
          this.stopTrackingLoop();
          this.clearTracking();
          if (this.onEndCallback) {
            this.onEndCallback();
            this.onEndCallback = null;
          }
          return;
        }
      }
    }

    // Non-segment: end-time check
    if (!this.segmentMode && this.targetEndTime > 0 && t >= this.targetEndTime) {
      this.stopCurrentSource();
      this._isPlaying = false;
      this.targetEndTime = 0;
      this.stopTrackingLoop();
      this.clearTracking();
      if (this.onEndCallback) {
        this.onEndCallback();
        this.onEndCallback = null;
      }
      return;
    }

    // Track sentence + word
    if (this.segmentMode && this.currentSegmentIdx >= 0) {
      const i = this.currentSegmentIdx;
      const s = this.segments[i];
      if (s && s.start != null && s.end != null) {
        if (i !== this.lastReportedSentence) {
          this.lastReportedSentence = i;
          this.lastReportedWord = -1;
          if (this.onSentenceChange) this.onSentenceChange(i);
        }
        this.trackWord(s, i, t);
      }
    } else if (this.trackingSentences.length > 0) {
      for (let i = this.trackingSentences.length - 1; i >= 0; i--) {
        const s = this.trackingSentences[i];
        if (s.start != null && t >= s.start) {
          if (i !== this.lastReportedSentence) {
            this.lastReportedSentence = i;
            this.lastReportedWord = -1;
            if (this.onSentenceChange) this.onSentenceChange(i);
          }
          this.trackWord(s, i, t);
          break;
        }
      }
    }
  }

  private trackWord(s: SentenceEntry, sentIdx: number, t: number): void {
    if (!this.onWordChange || s.start == null || s.end == null) return;
    const textWordCount = s.text.split(/\s+/).length;
    let wordIdx = -1;
    if (s.words && s.words.length > 0) {
      const adjustedT = t + this.wordTimingOffset;
      for (let w = Math.min(s.words.length, textWordCount) - 1; w >= 0; w--) {
        if (adjustedT >= s.words[w].start) {
          wordIdx = w;
          break;
        }
      }
    } else {
      const dur = s.end - s.start;
      const elapsed = t - s.start;
      wordIdx = Math.min(Math.floor((elapsed / dur) * textWordCount), textWordCount - 1);
    }
    wordIdx = Math.min(wordIdx, textWordCount - 1);
    if (wordIdx !== this.lastReportedWord && wordIdx >= 0) {
      this.lastReportedWord = wordIdx;
      this.onWordChange(sentIdx, wordIdx);
    }
  }

  private clearTracking(): void {
    this.trackingSentences = [];
    this.lastReportedSentence = -1;
    this.lastReportedWord = -1;
    this.onSentenceChange = null;
    this.onWordChange = null;
  }

  private stopCurrentSource(): void {
    if (this.sourceNode) {
      try { this.sourceNode.stop(); } catch { /* already stopped */ }
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
  }

  /** Immediately stop + invalidate any pending play */
  private cancelAndPause(): void {
    this.playId++;
    this.stopCurrentSource();
    this._isPlaying = false;
    this.stopTrackingLoop();
  }

  /** Core: play buffer from offset with sample-accurate seek.
   *  stopAt 지정 시 duration 예약으로 sample-accurate 정지 — rAF 폴링(≥16ms 지연)이
   *  끝을 감지하기 전에 다음 문장 첫머리가 흘러나오는 겹침 방지. 폴링은 전환/콜백만 담당.
   *  배속은 playbackRate로 하지 않는다(목소리 높이가 같이 변함). 재생할 구간만 늘이거나 줄인 버퍼를 1배로 튼다. */
  private playFromOffset(offset: number, stopAt?: number): void {
    const ctx = this.ensureContext();
    if (!this.buffer) return;

    this.stopCurrentSource();

    const end = stopAt != null && stopAt > 0 ? Math.min(stopAt, this.buffer.duration) : this.buffer.duration;
    const duration = Math.max(0, end - offset); // 원본 기준 초
    const clock = ctx.currentTime;
    const began = performance.now();
    const stretched = this._playbackRate === 1 ? null : this.stretch(ctx, this.buffer, offset, duration);
    // 변환하는 동안 ctx.currentTime이 멈춰 보일 수 있어 걸린 시간을 더한다 — 빠뜨리면 위치가 앞서 문장 끝이 잘린다
    const when = Math.max(ctx.currentTime, clock + (performance.now() - began) / 1000);

    const source = ctx.createBufferSource();
    source.buffer = stretched ?? this.buffer;
    source.connect(ctx.destination);

    // Handle natural end of source
    source.onended = () => {
      if (this.sourceNode === source) {
        // Only handle if this is still the active source
        // pollTime will handle end-of-segment/sentence logic
      }
    };

    if (stretched) source.start(when);
    else source.start(when, offset, duration);
    this.sourceNode = source;
    this.startOffset = offset;
    this.startedAt = when;
    this._isPlaying = true;
  }

  /** [offset, offset+duration) 구간을 현재 배속 길이로 바꾼 버퍼. 음높이는 그대로. 구간이 너무 짧으면 null. */
  private stretch(ctx: AudioContext, buffer: AudioBuffer, offset: number, duration: number): AudioBuffer | null {
    const from = Math.max(0, Math.round(offset * buffer.sampleRate));
    const to = Math.round((offset + duration) * buffer.sampleRate);
    const parts = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch).subarray(from, to));
    const out = timeStretch(parts, buffer.sampleRate, this._playbackRate);
    if (out[0].length === 0) return null;
    const result = ctx.createBuffer(out.length, out[0].length, buffer.sampleRate);
    out.forEach((data, ch) => result.getChannelData(ch).set(data));
    return result;
  }

  /** Start playback with playId race protection + autoplay policy */
  private async startPlay(offset: number, stopAt?: number): Promise<void> {
    const ctx = this.ensureContext();
    const id = ++this.playId;

    // Handle autoplay policy
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (this.playId !== id) return; // stale

    this.playFromOffset(offset, stopAt);
    this.startTrackingLoop();
  }

  load(blobUrl: string): Promise<void> {
    const ctx = this.ensureContext();
    return fetch(blobUrl)
      .then(res => res.arrayBuffer())
      .then(arrayBuf => ctx.decodeAudioData(arrayBuf))
      .then(decoded => {
        this.buffer = decoded;
      });
  }

  /** Decoded full-article buffer (for RecordCompare reference waveform slicing). */
  getBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  /** Current playback position in buffer seconds, or null when not playing (for cursor tracking). */
  getPosition(): number | null {
    if (!this._isPlaying || !this.ctx) return null;
    return this.getCurrentTime();
  }

  playSentence(
    start: number,
    end: number,
    onEnd?: () => void,
    onSentenceChange?: (index: number) => void,
    sentences?: SentenceEntry[],
    onWordChange?: (sentenceIdx: number, wordIdx: number) => void,
  ): void {
    this.cancelAndPause();
    this.clearTracking();
    this.segmentMode = false;
    this.targetEndTime = end;
    this.onEndCallback = onEnd || null;
    if (sentences) {
      this.trackingSentences = sentences;
      this.onSentenceChange = onSentenceChange || null;
      this.onWordChange = onWordChange || null;
    }
    this.startPlay(start, end);
  }

  playSegments(
    segments: SentenceEntry[],
    onEnd?: () => void,
    onSentenceChange?: (index: number) => void,
    onWordChange?: (sentenceIdx: number, wordIdx: number) => void,
  ): void {
    this.cancelAndPause();
    this.clearTracking();
    if (segments.length === 0) return;

    const firstSeg = segments[0];
    if (firstSeg.start == null || firstSeg.end == null) return;

    this.segmentMode = true;
    this.segments = segments;
    this.currentSegmentIdx = 0;
    this.targetEndTime = firstSeg.end;
    this.onEndCallback = onEnd || null;
    this.onSentenceChange = onSentenceChange || null;
    this.onWordChange = onWordChange || null;
    if (onSentenceChange) onSentenceChange(0);
    this.startPlay(firstSeg.start, firstSeg.end);
  }

  playCumulative(
    sentences: SentenceEntry[],
    upTo: number,
    onEnd?: () => void,
    onSentenceChange?: (index: number) => void,
    onWordChange?: (sentenceIdx: number, wordIdx: number) => void,
  ): void {
    const segs = sentences.slice(0, upTo + 1).filter(s => s.start != null && s.end != null);
    this.playSegments(segs, onEnd, onSentenceChange, onWordChange);
  }

  stop(): void {
    this.cancelAndPause();
    this.targetEndTime = 0;
    this.segmentMode = false;
    this.currentSegmentIdx = -1;
    this.segments = [];
    this.onEndCallback = null;
    this.pausedOffset = 0;
  }

  isPaused(): boolean {
    return !this._isPlaying && this.pausedOffset > 0;
  }

  pause(): void {
    if (!this._isPlaying) return;
    this.pausedOffset = this.getCurrentTime();
    this.playId++;
    this.stopCurrentSource();
    this._isPlaying = false;
    this.stopTrackingLoop();
    // Keep segment state for resume
  }

  resume(): void {
    if (this._isPlaying) return;
    // Restore targetEndTime for segment mode
    if (this.segmentMode && this.currentSegmentIdx >= 0) {
      const seg = this.segments[this.currentSegmentIdx];
      if (seg?.end != null) this.targetEndTime = seg.end;
    }
    this.startPlay(this.pausedOffset, this.targetEndTime > 0 ? this.targetEndTime : undefined);
  }

  setRate(rate: number): void {
    if (rate === this._playbackRate) return;
    const position = this.getCurrentTime(); // 바꾸기 전 배속으로 계산한 위치
    this._playbackRate = rate;
    // 재생 중이면 그 자리에서 새 배속으로 이어 튼다 (문장·구간 상태는 그대로)
    if (this._isPlaying && this.sourceNode) {
      this.playFromOffset(position, this.targetEndTime > 0 ? this.targetEndTime : undefined);
    }
  }

  getRate(): number {
    return this._playbackRate;
  }

  isPlaying(): boolean {
    return this._isPlaying;
  }

  getCurrentTime(): number {
    if (!this._isPlaying || !this.ctx) {
      return this.pausedOffset;
    }
    return this.startOffset + Math.max(0, this.ctx.currentTime - this.startedAt) * this._playbackRate;
  }

  dispose(): void {
    this.cancelAndPause();
    this.buffer = null;
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close();
    }
    this.ctx = null;
  }
}

export const audioSeekService = new AudioSeekService();
