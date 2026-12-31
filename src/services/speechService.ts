import { googleCloudTtsService } from './googleCloudTtsService';

export interface SpeakOptions {
  texts: string[];
  fromItem?: number;
  fromWord?: number;
  onWord: (item: number, word: number) => void;
  onEnd: () => void;
  onError: (message: string) => void;
}

// 장난감 음성(macOS Bells·Zarvox 등)은 목록에서 뺀다
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|pipe organ|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
const PREFERRED = [/natural/i, /premium|enhanced/i, /google us english/i, /samantha/i, /aria|jenny|guy/i, /daniel|google uk english/i];

const wordsOf = (s: string) => s.match(/\S+/g) || [];
/** n번째 단어의 글자 위치 */
function wordOffset(text: string, n: number): number {
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  for (let i = 0; (m = re.exec(text)) !== null; i++) if (i === n) return m.index;
  return 0;
}
const wordAt = (text: string, charIndex: number) => Math.max(0, wordsOf(text.slice(0, charIndex + 1)).length - 1);

/**
 * 대본 읽기. 기본은 브라우저 내장 음성(설정·로그인·비용 없음),
 * Google Cloud TTS 키가 있으면 그 음성을 쓰고 실패하면 내장 음성으로 이어 간다.
 */
class SpeechService {
  private run = 0; // 새 재생·정지마다 증가 — 이전 재생의 늦은 콜백을 무시
  private rate = 1;
  private voiceURI = '';
  private current: SpeakOptions | null = null;
  private position = { item: 0, word: 0 };
  private utterance: SpeechSynthesisUtterance | null = null; // 참조를 놓으면 Chrome이 끝 이벤트를 안 보냄
  private timer: ReturnType<typeof setInterval> | null = null;
  private cloudFailed = false;

  isSupported(): boolean {
    return this.hasCloud() || (typeof window !== 'undefined' && 'speechSynthesis' in window);
  }

  private hasCloud() { return !this.cloudFailed && !!googleCloudTtsService.getApiKey(); }

  /** 영어 음성 목록 — 자연스러운 음성이 앞 */
  getVoices(): SpeechSynthesisVoice[] {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const score = (v: SpeechSynthesisVoice) => {
      const i = PREFERRED.findIndex(p => p.test(v.name));
      return (i === -1 ? PREFERRED.length : i) * 2 + (v.lang.replace('_', '-') === 'en-US' ? 0 : 1);
    };
    return window.speechSynthesis.getVoices()
      .filter(v => /^en\b/i.test(v.lang.replace('_', '-')) && !NOVELTY.test(v.name))
      .sort((a, b) => score(a) - score(b));
  }

  onVoicesChanged(cb: () => void): () => void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => {};
    window.speechSynthesis.addEventListener?.('voiceschanged', cb);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', cb);
  }

  setVoice(uri: string) { this.voiceURI = uri; this.restart(); }

  setRate(rate: number) {
    if (rate === this.rate) return;
    this.rate = rate;
    googleCloudTtsService.setRate(rate);
    if (!this.hasCloud()) this.restart(); // 내장 음성은 재생 중 속도를 못 바꿈 → 지금 단어부터 다시
  }

  private restart() {
    if (this.current) this.speak({ ...this.current, fromItem: this.position.item, fromWord: this.position.word });
  }

  speak(options: SpeakOptions) {
    this.stop();
    this.cloudFailed = this.cloudFailed && !!googleCloudTtsService.getApiKey();
    this.current = options;
    void this.playItem(this.run, options, options.fromItem ?? 0, options.fromWord ?? 0);
  }

  stop() {
    this.run++;
    this.current = null;
    this.clearTimer();
    googleCloudTtsService.stop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    this.utterance = null;
  }

  private clearTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  private async playItem(run: number, o: SpeakOptions, item: number, word: number): Promise<void> {
    if (run !== this.run) return;
    if (item >= o.texts.length) { this.current = null; o.onEnd(); return; }
    const full = o.texts[item];
    const text = full.slice(wordOffset(full, word));
    const report = (w: number) => {
      if (run !== this.run) return;
      this.position = { item, word: word + w };
      o.onWord(item, word + w);
    };
    const next = () => { if (run === this.run) { this.clearTimer(); void this.playItem(run, o, item + 1, 0); } };
    report(0);

    if (this.hasCloud()) {
      try {
        googleCloudTtsService.setRate(this.rate);
        await googleCloudTtsService.speakWithHighlight(text, ci => report(wordAt(text, ci)), next);
        return;
      } catch (e) {
        if (run !== this.run) return;
        console.warn('[speech] cloud TTS failed, using built-in voice', e);
        this.cloudFailed = true;
        o.onError('Google Cloud 음성을 쓸 수 없어 기본 음성으로 읽습니다. 설정에서 API 키를 확인하세요.');
      }
    }
    this.playBuiltIn(run, o, text, report, next);
  }

  private playBuiltIn(run: number, o: SpeakOptions, text: string, report: (w: number) => void, next: () => void) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.current = null;
      o.onError('이 브라우저는 음성 읽기를 지원하지 않습니다. Chrome, Safari, Edge에서 열어 주세요.');
      o.onEnd();
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    const voices = this.getVoices();
    const voice = voices.find(v => v.voiceURI === this.voiceURI) || voices[0];
    if (voice) u.voice = voice;
    u.lang = voice?.lang || 'en-US';
    u.rate = this.rate;
    let sawBoundary = false;
    u.onboundary = e => {
      if (run !== this.run || (e.name && e.name !== 'word')) return;
      if (e.charIndex > 0) { sawBoundary = true; this.clearTimer(); }
      report(wordAt(text, e.charIndex));
    };
    u.onstart = () => {
      if (run !== this.run) return;
      // 단어 위치를 안 알려 주는 음성(주로 온라인·Android)은 글자 수로 어림해 표시
      const words = wordsOf(text);
      let total = 0;
      const ends = Array.from(words, w => (total += (w.length + 2) * 62 / this.rate));
      const startedAt = Date.now();
      let last = 0;
      this.clearTimer();
      this.timer = setInterval(() => {
        if (sawBoundary || run !== this.run) return;
        const elapsed = Date.now() - startedAt;
        if (elapsed < 700) return; // 실제 위치 알림을 먼저 기다린다
        const i = ends.findIndex(e => elapsed < e);
        const w = i === -1 ? words.length - 1 : i;
        if (w !== last) { last = w; report(w); }
      }, 60);
    };
    u.onend = next;
    u.onerror = e => {
      if (run !== this.run || e.error === 'interrupted' || e.error === 'canceled') return;
      this.clearTimer();
      this.current = null;
      o.onError(e.error === 'not-allowed' ? '재생 버튼을 한 번 눌러 주세요.' : '음성을 재생하지 못했습니다. 다시 눌러 주세요.');
      o.onEnd();
    };
    this.utterance = u;
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(this.utterance);
  }
}

export const speechService = new SpeechService();
