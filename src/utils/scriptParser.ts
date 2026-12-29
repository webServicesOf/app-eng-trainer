import { SentenceEntry } from '../types';

export type SplitMode = 'auto' | 'line';

export interface ParsedScript {
  sentences: SentenceEntry[];
  timestampsRemoved: boolean;
  translations: number; // 해석으로 붙인 문장 수
}

const CUE_TIMING = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{3}\s*-->/;
const LEADING_TIME = /^\s*[[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?[\])]?(?:\s*[-–—|]\s+|\s*)(?!\s*(?:am|pm|a\.m|p\.m)\b)/i;
// 유튜브 스크립트 패널을 복사하면 시간 옆에 딸려 오는 읽기용 문구 ("1분 5초", "1 minute, 5 seconds")
const SPOKEN_TIME = /^\s*(?:\d+\s*(?:시간|분|초|hours?|minutes?|seconds?)[\s,]*)+$/i;
const NOISE_TAG = /\[(?:music|applause|laughter|laughs|cheering|음악|박수|웃음)\]|[♪♫]/gi;
const SPEAKER = /^([A-Z][A-Za-z.'’]*(?: [A-Z][A-Za-z.'’]*){0,2}|[A-Z]):\s+(?=\S)/;
const BULLET = /^\s*(?:[-*•–—]|\d{1,3}[.)])\s+/;
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'inc', 'ltd', 'co', 'corp',
  'no', 'vol', 'fig', 'approx', 'dept', 'est', 'gen', 'gov', 'sen', 'rep', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'u.s', 'u.k', 'u.n', 'a.m', 'p.m', 'ph.d',
]);
// 'no.'·'mar.'처럼 일반 단어이기도 한 약어 — 뒤에 숫자가 올 때만 약어로 본다
const NUMERIC_ABBREVIATIONS = new Set(['no', 'mar', 'fig', 'vol', 'co', 'rep', 'gen', 'est', 'dec', 'jun', 'sep']);
// 문장 끝에도 자주 오는 약어 — 뒤가 대문자면 문장이 끝난 것으로 본다
const MAY_END_SENTENCE = new Set(['a.m', 'p.m', 'etc', 'u.s', 'u.k', 'u.n', 'inc', 'ltd', 'corp', 'ph.d', 'jr', 'sr']);
const WORDS_WITHOUT_PUNCTUATION = 12;

const count = (s: string, re: RegExp) => (s.match(re) || []).length;
const isKorean = (line: string) => count(line, /[가-힣]/g) > count(line, /[A-Za-z]/g);
const hasEnglish = (line: string) => /[A-Za-z]/.test(line);
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);

/** 마침표·물음표·느낌표 기준 문장 분리. 약어·소수점·인용문 뒤 이어지는 말은 자르지 않는다. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  const t = text.replace(/\s+/g, ' ').trim();
  const re = /([.!?…]+)(["'”’)\]]*)(?=\s|$)/g;
  let from = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const end = m.index + m[0].length;
    const next = t.slice(end).trimStart();
    if (next) {
      const nextLower = /^["'“‘(]?[a-z]/.test(next);
      if (nextLower && (m[2] || /…|\.{2,}/.test(m[1]))) continue; // "Really?" she said / well... maybe
      if (m[1] === '.') {
        const word = (t.slice(from, m.index).match(/([A-Za-z][A-Za-z.]*)$/)?.[1] || '').toLowerCase();
        const nextUpper = /^["'“‘(]?[A-Z]/.test(next);
        if (/^[a-z]$/.test(word) && word !== 'i') continue; // 이니셜 "J. Smith"
        if (ABBREVIATIONS.has(word)) {
          if (NUMERIC_ABBREVIATIONS.has(word)) { if (/^\d/.test(next)) continue; }
          else if (!(MAY_END_SENTENCE.has(word) && nextUpper)) continue;
        }
      }
    }
    out.push(t.slice(from, end).trim());
    from = end;
  }
  const rest = t.slice(from).trim();
  if (rest) out.push(rest);
  return out.filter(s => /[A-Za-z0-9가-힣]/.test(s));
}

function chunkWords(text: string): string[] {
  const words = wordsOf(text);
  const n = Math.max(1, Math.round(words.length / WORDS_WITHOUT_PUNCTUATION));
  const size = Math.ceil(words.length / n);
  return Array.from({ length: n }, (_, i) => words.slice(i * size, (i + 1) * size).join(' ')).filter(Boolean);
}

interface Line { text: string; korean: boolean; breakBefore: boolean; speaker?: string }

/** 붙여넣은 대본(일반 글·유튜브 스크립트·SRT/VTT·영한 대역)을 학습 문장으로 바꾼다. */
export function parseScript(raw: string, mode: SplitMode = 'auto'): ParsedScript {
  const src = raw.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').split('\n');
  const isSubtitle = src.some(l => CUE_TIMING.test(l));
  // "7:30 is too early." 같은 문장을 지키기 위해, 시간으로 시작하는 줄이 2개 이상일 때만 시간 표시로 본다
  const timedLines = src.filter(l => LEADING_TIME.test(l)).length;
  const stripTimes = !isSubtitle && timedLines >= 2 && timedLines >= src.filter(l => l.trim()).length * 0.2;
  const speakerLines = src.filter(l => SPEAKER.test(l.replace(LEADING_TIME, ''))).length;

  const lines: Line[] = [];
  let breakNext = false;
  src.forEach((original, i) => {
    let l = original;
    if (isSubtitle) {
      if (/^\s*(?:WEBVTT|Kind:|Language:|NOTE\b)/.test(l) || CUE_TIMING.test(l)) return;
      if (/^\s*\d+\s*$/.test(l) && CUE_TIMING.test(src[i + 1] || '')) return;
      l = l.replace(/<[^>]+>/g, '');
    }
    if (stripTimes) {
      if (SPOKEN_TIME.test(l)) return;
      l = l.replace(LEADING_TIME, '');
      if (!l.trim()) return; // 시간만 있던 줄 — 문장이 끝난 게 아니므로 끊지 않는다
    }
    l = l.replace(NOISE_TAG, ' ').trim();
    if (!l) { if (!isSubtitle) breakNext = true; return; }
    let breakBefore = breakNext;
    breakNext = false;
    if (BULLET.test(l)) { l = l.replace(BULLET, ''); breakBefore = true; }
    let speaker: string | undefined;
    const sp = speakerLines >= 2 ? l.match(SPEAKER) : null;
    if (sp) { speaker = sp[1]; l = l.slice(sp[0].length); breakBefore = true; }
    if (/[A-Za-z0-9가-힣]/.test(l)) lines.push({ text: l, korean: isKorean(l), breakBefore, speaker });
  });

  const english = lines.filter(l => !l.korean && hasEnglish(l.text));
  const totalWords = english.reduce((n, l) => n + wordsOf(l.text).length, 0);
  const terminals = english.reduce((n, l) => n + count(l.text, /[.!?…]+(?=["'”’)\]]*(?:\s|$))/g), 0);
  const unpunctuated = terminals === 0 || totalWords / terminals > 45;
  const linesLookWhole = english.length > 1
    && english.filter(l => /^["'“‘]?[A-Z0-9]/.test(l.text)).length >= english.length * 0.8
    && totalWords / english.length <= 16;
  const oneLineOneSentence = mode === 'line' || (unpunctuated && linesLookWhole);

  type Draft = { text: string; memo?: string; speaker?: string };
  const drafts: Draft[] = [];
  let paragraph: string[] = [];
  let paragraphSpeaker: string | undefined;
  let blockStart = 0; // 직전 해석 이후 시작된 영어 문장 위치
  const flush = () => {
    if (!paragraph.length) return;
    const text = paragraph.join(' ');
    const parts = unpunctuated ? chunkWords(text) : splitSentences(text);
    parts.forEach(p => drafts.push({ text: p, speaker: paragraphSpeaker }));
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.korean) {
      flush();
      const block = [l.text];
      while (lines[i + 1]?.korean) block.push(lines[++i].text);
      const targets = drafts.slice(blockStart);
      if (!targets.length) continue; // 영어보다 먼저 나온 한글(제목·설명)은 문장이 아니다
      const byLine = block.length === targets.length ? block : splitSentences(block.join(' '));
      if (byLine.length === targets.length) targets.forEach((d, k) => { d.memo = byLine[k]; });
      else targets[targets.length - 1].memo = block.join(' ');
      blockStart = drafts.length;
      continue;
    }
    if (!hasEnglish(l.text) && !paragraph.length) continue;
    if (oneLineOneSentence) { drafts.push({ text: l.text.replace(/\s+/g, ' '), speaker: l.speaker }); continue; }
    if (l.breakBefore) flush();
    if (!paragraph.length) paragraphSpeaker = l.speaker;
    paragraph.push(l.text);
  }
  flush();

  return {
    sentences: drafts.map((d, i) => ({
      index: i + 1,
      text: d.text,
      ...(d.memo ? { memo: d.memo } : {}),
      ...(d.speaker ? { speaker: d.speaker } : {}),
    })),
    timestampsRemoved: isSubtitle || stripTimes,
    translations: drafts.filter(d => d.memo).length,
  };
}

/** 제목을 비워 두면 첫 문장 앞부분을 제목으로 쓴다 */
export function suggestTitle(sentences: SentenceEntry[]): string {
  const words = wordsOf(sentences[0]?.text || '');
  const head = words.slice(0, 7).join(' ').replace(/[.,!?;:]+$/, '');
  return words.length > 7 ? `${head}…` : head;
}

/** 편집 화면용 원문 복원 — 줄 단위 모드로 다시 읽으면 같은 문장이 나온다 */
export function toEditableText(sentences: SentenceEntry[]): string {
  return sentences
    .map(s => `${s.speaker ? `${s.speaker}: ` : ''}${s.text}${s.memo ? `\n${s.memo}` : ''}`)
    .join('\n');
}
