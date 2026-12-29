import { SentenceEntry } from '../types';

export type SplitMode = 'auto' | 'line';

export interface ParsedScript {
  sentences: SentenceEntry[];
  timestampsRemoved: boolean;
  translations: number; // 해석으로 붙인 문장 수
  noPunctuation: boolean; // 마침표가 없어 말 덩어리로 나눴다 — 화면에서 안내
}

const CUE_TIMING = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{3}\s*-->/;
const LEADING_TIME = /^\s*[[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?[\])]?(?:\s*[-–—|]\s+|\s*)(?!\s*(?:am|pm|a\.m|p\.m)\b)/i;
// 유튜브 스크립트 패널을 복사하면 시간 옆에 딸려 오는 읽기용 문구 ("1분 5초", "1 minute, 5 seconds")
const SPOKEN_TIME = /^\s*(?:\d+\s*(?:시간|분|초|hours?|minutes?|seconds?)[\s,]*)+$/i;
// [Music]·[keyboard typing]·[Verse 1]·[pause] 같은 표시. 문장 안의 "[he]" 같은 짧은 보충은 남긴다
const NOISE_TAG = /\[[^\]\n가-힣]{3,40}\]|\[(?:음악|박수|웃음|환호|박수 및 환호)\]|\((?:sighs?|sighing|laughs?|laughing|laughter|chuckles?|music|applause|coughs?|gasps?|crying|sobs?|sniffles?|clears throat|phone ring(?:s|ing)|knocking|cheering|cheers|whispers?|whispering|screams?|groans?|giggles?|scoffs?|inhales|exhales|beat|pause|silence|indistinct[^)\n]{0,30})\)|[♪♫]/gi;
// 줄 머리의 한글 꼬리표 "[억양] Excuse me!" — 줄 끝의 "[늦었어]"는 해석이므로 남긴다
const KOREAN_TAG = /^(?:\s*\[[^\]\n]*[가-힣][^\]\n]*\])+/;
const MUSIC_CUE = /^\s*[♪♫].*\b(?:music|playing|theme|jingle|instrumental)\b.*[♪♫]\s*$/i;
// 글과 함께 복사되지만 학습할 문장이 아닌 줄
const EMAIL_HEADER = /^(?:From|Sent|To|Cc|Bcc|Subject|Date|Reply-To):\s/i;
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const FURNITURE = [
  /^(?:show )?transcript$/i, /^(?:\.{3}|…)?\s*(?:show )?(?:less|more)$/i, /^(?:간략히|더보기)$/,
  /^[※☞■][^A-Za-z]*[가-힣][^A-Za-z]*$/, // 숙제·안내 줄
  /^\((?:intro|outro|hook|bridge|verse|chorus|pre-?chorus|refrain|interlude|instrumental|solo)\s*\d*(?:\s*x\s*\d)?\)$/i,
  /^(?:fwd?|fw|re):\s/i, /^(?:tel|phone|mobile|cell|fax)\b[.:]?\s*[+(\d][\d\s().+-]{5,}$/i, /^[+(]?\d[\d\s().-]{7,}$/, /^\S+@\S+\.\w+$/, /^스크립트(?: 표시)?$/,
  /^[-–—\s]*\d{1,4}[-–—\s]*$/, /^p(?:age)?\.?\s*\d{1,4}$/i, // 쪽 번호
  /^sent from my \w+/i, /^-+\s*(?:original|forwarded) message/i, 
  /^(?:By|BY) (?:[A-Z][\w.'’-]*,?\s*(?:and\s+)?){1,5}(?:,?\s*\|?\s*(?:staff|senior|chief|contributing)\b.*|\s*[|·•]\s*.{1,60})?$/, // 기자 이름
  new RegExp(`^(?:(?:published|updated|posted)\\b.{0,20})?(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?(?:${MONTH}\\s+\\d{1,2}(?:,?\\s+\\d{4})?|\\d{1,2}\\s+${MONTH}\\s+\\d{4})(?:\\s*[|·•,-].*|\\s+at\\b.*)?$`, 'i'),
  /^\d+\s*min(?:ute)? read$/i, /^(?:©|\(c\)|copyright\b).{0,80}$/i, /^all rights reserved\.?$/i, /^advertisement$/i,
];
const CONTACT = /^(?:(?:tel|phone|mobile|cell|fax)\b[.:]?\s*)?[+(]?\d[\d\s().-]{6,}$|^\S+@\S+\.\w+$/i;
const QUOTE_INTRO = /^on .{6,120} wrote:$/i;
const isFurniture = (l: string) => FURNITURE.some(re => re.test(l));
const CHAPTER = /^(?:chapter|part)\s+\d+\b.{0,60}$/i;
const PAGE_PREFIX = /^p\.\s?\d{1,4}\s+/i;
const HANGUL = /[가-힣]/;
const SPEAKER = /^([A-Z][A-Za-z.'’]*(?: [A-Z][A-Za-z.'’]*){0,2}|[A-Z]):\s+(?=\S)/;
const BULLET = /^\s*(?:(?:[-*•–—]|\d{1,3}[.)])\s+|[①-⑳❶-❿]\s*)/;
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'inc', 'ltd', 'co', 'corp',
  'no', 'vol', 'fig', 'approx', 'dept', 'est', 'gen', 'gov', 'sen', 'rep', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'a.m', 'p.m', 'ph.d',
  'hr', 'hrs', 'min', 'mins', 'sec', 'secs', 'lb', 'lbs', 'oz', 'ft',
]);
// 'no.'·'mar.'처럼 일반 단어이기도 한 약어 — 뒤에 숫자가 올 때만 약어로 본다
const NUMERIC_ABBREVIATIONS = new Set(['no', 'mar', 'fig', 'vol', 'co', 'rep', 'gen', 'est', 'dec', 'jun', 'sep']);
// 문장 끝에도 자주 오는 약어 — 뒤가 대문자면 문장이 끝난 것으로 본다
const MAY_END_SENTENCE = new Set(['a.m', 'p.m', 'etc', 'inc', 'ltd', 'corp', 'ph.d', 'jr', 'sr', 'hr', 'hrs', 'min', 'mins', 'sec', 'secs', 'lb', 'lbs', 'oz', 'ft']);
// "the U.S. Department"와 "in the U.S. The …"를 가르는 문장 첫 단어
const INITIALISM = /^(?:[a-z]\.)+[a-z]$/; // U.S. · E.U. · D.C.
const SENTENCE_STARTER = /^["'“‘(]?(?:The|An?|It|He|She|We|They|I|You|My|Our|His|Her|Their|This|That|These|Those|There|Then|But|And|So|Or|In|On|At|If|When|While|After|Before|However|What|Why|How|Who|Where|Is|Are|Was|Do|Did|Can|Now|Yes|No|Let|For|As|To|With|Not|All|Some|One)\b/;

const count = (s: string, re: RegExp) => (s.match(re) || []).length;
const isKorean = (line: string) => count(line, /[가-힣]/g) > count(line, /[A-Za-z]/g);
const hasEnglish = (line: string) => /[A-Za-z]/.test(line);
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);

const KOREAN_SAID = /^[가-힣][^.!?]*(?:말했|말해|말하|물었|물어|외쳤|대답|속삭|소리쳤)/;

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
      // 짧은 대사는 따옴표가 닫힐 때까지 한 문장으로 둔다: "Yes! Thank you," said Mina.
      const current = t.slice(from, end);
      if (count(current, /["“”]/g) % 2 === 1) {
        const close = next.search(/["”]/);
        if (close >= 0 && wordsOf(current).length + wordsOf(next.slice(0, close)).length <= 18) continue;
      }
      const nextLower = /^["'“‘(]?[a-z]/.test(next);
      if (m[2] && KOREAN_SAID.test(next)) continue; // "안녕." 벤이 말했어요.
      if (nextLower && (m[2] || /…|\.{2,}/.test(m[1]))) continue; // "Really?" she said / well... maybe
      if (m[1] === '.') {
        const word = (t.slice(from, m.index).match(/(?:^|[\s"'“‘([-])([A-Za-z][\w.'’&]*)$/)?.[1] || '').toLowerCase();
        const nextStarts = SENTENCE_STARTER.test(next);
        if (/^[a-z]$/.test(word) && word !== 'i' && (!nextStarts || /^[A-Z]\./.test(next))) continue; // 이니셜 "J. Smith"
        if (ABBREVIATIONS.has(word) || INITIALISM.test(word)) {
          if (NUMERIC_ABBREVIATIONS.has(word)) { if (/^\d/.test(next)) continue; }
          else if (!((MAY_END_SENTENCE.has(word) || INITIALISM.test(word)) && nextStarts)) continue;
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

const CLAUSE_START = /^(?:and|but|so|because|then|when|if|which|now|well|okay|ok|while|although|after|before|or)$/i;
const SUBJECT_START = /^(?:i|i'm|i've|i'll|you|you're|we|we're|he|she|they|it|it's|there|there's|this|that's|let's|what|how|where)$/i;
const NEVER_LAST = /^(?:the|an?|to|of|for|in|on|at|with|my|your|his|her|our|their|and|but|so|then|because|when|if|that|what|which|i|we|you|he|she|they|is|are|was|were|be|or|as|from|by|how|where|did|do|does)$/i;

/** 문장 부호가 없는 글을 접속사·주어 앞에서 8~14단어로 나눈다 */
function chunkWords(text: string): string[] {
  const out: string[][] = [];
  let cur: string[] = [];
  for (const w of wordsOf(text)) {
    const last = cur[cur.length - 1] || '';
    const natural = (cur.length >= 7 && CLAUSE_START.test(w)) || (cur.length >= 9 && SUBJECT_START.test(w));
    const allowed = !NEVER_LAST.test(last);
    if ((natural && allowed) || (cur.length >= 14 && (allowed || cur.length >= 18))) { out.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length && cur.length < 4 && out.length) out[out.length - 1].push(...cur);
  else if (cur.length) out.push(cur);
  return out.map(c => c.join(' '));
}

const LINE_START = /^(?:let|let's|thanks|thank|hi|hello|please|first|second|next|finally|don't|remember|also|once|maybe|just|do|does|did|can|could|would|is|are|welcome|make|say|go|here)$/i;
const CONTINUES = /^(?:to|of|in|on|for|at|with|than|from|by|into|about|that)$/i;

/** 문장 부호 없는 자막 — 원래 줄이 끝나는 자리에서만 나눈다. 줄 길이로 판단할 수 없으면 낱말 기준 */
function groupLines(lines: string[]): string[] {
  const average = wordsOf(lines.join(' ')).length / lines.length;
  if (lines.length < 2 || average < 3 || average > 18) return chunkWords(lines.join(' '));
  const out: string[] = [];
  let cur: string[] = [];
  lines.forEach((line, i) => {
    cur.push(...wordsOf(line));
    const next = wordsOf(lines[i + 1] || '')[0];
    const n = cur.length;
    const natural = !!next && ((n >= 4 && (CLAUSE_START.test(next) || LINE_START.test(next))) || (n >= 6 && SUBJECT_START.test(next)));
    if (!next) out.push(cur.join(' '));
    else if ((!NEVER_LAST.test(cur[n - 1]) || (natural && /^you$/i.test(cur[n - 1]))) && (natural || (n >= 12 && !CONTINUES.test(next)) || n >= 18)) out.push(cur.join(' '));
    else if (n >= 24) out.push(...chunkWords(cur.join(' ')));
    else return;
    cur = [];
  });
  if (out.length > 1 && wordsOf(out[out.length - 1]).length < 3) out.push(out.splice(-2).join(' '));
  return out;
}

/** 한 줄에 영어와 해석이 같이 있으면 나눈다: "I'm late. (늦었어)" · "늦었어 - I'm late" */
function splitTranslation(l: string): { en: string; ko: string } | null {
  if (!HANGUL.test(l) || !/[A-Za-z]{2}/.test(l)) return null;
  const clean = (k: string) => k.replace(/^[\s([:=/|·-]+/, '').replace(/^([^(]*)\)+\s*$/, '$1').replace(/\]\s*$/, '').trim();
  const after = l.match(/^([^가-힣]*[A-Za-z][^가-힣]*?)\s*((?:[([]\s*)?[가-힣].*)$/);
  if (after && count(after[2], HANGUL_G) > count(after[2], /[A-Za-z]/g) * 2) {
    const en = after[1].replace(/\s*[-–—:=/|·]\s*$/, '').trim();
    // "I love 김치." 처럼 문장 속 한글 낱말이 아니라, 문장이 끝났거나 구분 기호·간격이 있을 때만
    const separated = /[.!?…"”)]$/.test(en) || en !== after[1].trim() || /^[([]/.test(after[2]) || /\s{2,}|\t/.test(l.slice(en.length, l.search(HANGUL)));
    if (separated || wordsOf(clean(after[2])).length >= 2) return { en, ko: clean(after[2]) };
  }
  const before = l.match(/^([^A-Za-z]*[가-힣][^A-Za-z]*?)(?:\s*[-–—:=/|(\t]\s*|\s{2,})([A-Za-z][^가-힣]*)$/);
  if (before) return { en: before[2].replace(/^([^(]*)\)\s*$/, '$1').trim(), ko: before[1].trim() };
  return null;
}
const HANGUL_G = /[가-힣]/g;

interface Line { text: string; korean: boolean; breakBefore: boolean; speaker?: string }

/** 붙여넣은 대본(일반 글·유튜브 스크립트·SRT/VTT·영한 대역)을 학습 문장으로 바꾼다. */
export function parseScript(raw: string, mode: SplitMode = 'auto'): ParsedScript {
  const src = raw.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').split('\n');
  const isSubtitle = src.some(l => CUE_TIMING.test(l));
  // "7:30 is too early." 같은 문장을 지키기 위해, 시간으로 시작하는 줄이 2개 이상일 때만 시간 표시로 본다
  const timedLines = src.filter(l => LEADING_TIME.test(l)).length;
  const stripTimes = !isSubtitle && timedLines >= 2 && timedLines >= src.filter(l => l.trim()).length * 0.2;
  const headerLines = src.filter(l => EMAIL_HEADER.test(l.replace(/^[>\s]+/, ''))).length;
  const pagePrefixes = src.filter(l => PAGE_PREFIX.test(l.trim())).length;
  const speakerLines = src.filter(l => SPEAKER.test(l.replace(LEADING_TIME, ''))).length;

  // 유튜브 챕터 제목: 시간 없이 끼어든 짧은 줄. 여러 줄 자막을 지우지 않도록 드물 때만 제목으로 본다
  const chapters = new Set<number>();
  if (stripTimes) {
    const kind = (l: string) => (!l.trim() ? 'blank' : SPOKEN_TIME.test(l) || !l.replace(LEADING_TIME, '').trim() ? 'time' : LEADING_TIME.test(l) ? 'timed' : 'text');
    const rows = src.map((l, i) => ({ i, l: l.trim(), k: kind(l) })).filter(r => r.k !== 'blank');
    const inline = rows.filter(r => r.k === 'timed').length > rows.filter(r => r.k === 'time').length;
    const punctuated = rows.some(r => /[.!?]$/.test(r.l));
    const found = rows.filter((r, j) => r.k === 'text' && wordsOf(r.l).length <= 8 && /^[A-Z0-9]/.test(r.l) && !/[.!?,…]$/.test(r.l)
      && (!j || !punctuated || /[.!?…"”\])]$/.test(rows[j - 1].l) || rows[j - 1].k === 'time')
      && (inline || (rows[j + 1]?.k === 'time' && rows[j - 1]?.k !== 'time')));
    if (found.length <= Math.max(1, timedLines * 0.5)) found.forEach(r => chapters.add(r.i));
  }
  const isMail = headerLines >= 2 || src.some(l => QUOTE_INTRO.test(l.trim()));
  let hasOwnText = false; // 메일에서 인용 앞에 새로 쓴 글이 있었는지
  let inQuote = false;
  let ended = false; // 메일 서명 구분선(--) 이후

  const lines: Line[] = [];
  let breakNext = false;
  let blankBreaks = 0;
  src.forEach((original, i) => {
    let l = original;
    if (chapters.has(i)) { breakNext = true; return; }
    if (isMail) {
      const bare = l.trim();
      if (/^--\s*$/.test(bare)) ended = true;
      if (QUOTE_INTRO.test(bare.replace(/^[>\s]+/, ''))) { inQuote = hasOwnText; breakNext = true; return; }
      const next = src.slice(i + 1).find(x => x.trim())?.trim() || '';
      const signature = CONTACT.test(next) && wordsOf(bare).length <= 4 && !/[.!?,]$/.test(bare);
      if (ended || (inQuote && /^>/.test(bare)) || signature) { breakNext = true; return; }
    }
    if (MUSIC_CUE.test(l)) { breakNext = true; return; }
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
    l = l.replace(NOISE_TAG, ' ').replace(KOREAN_TAG, ' ').replace(/^\s*>+\s?/, '').trim(); // '>>'·'>' = 화자 바뀜·메일 인용
    if (!l) { if (!isSubtitle) breakNext = true; return; }
    if (isFurniture(l) || (headerLines >= 2 && EMAIL_HEADER.test(l)) || (stripTimes && CHAPTER.test(l))) { breakNext = true; return; }
    if (pagePrefixes >= 2 && PAGE_PREFIX.test(l)) l = l.replace(PAGE_PREFIX, '');
    if (breakNext) blankBreaks++;
    let breakBefore = breakNext;
    breakNext = false;
    if (BULLET.test(l)) { l = l.replace(BULLET, '').replace(KOREAN_TAG, '').trim(); breakBefore = true; }
    let speaker: string | undefined;
    const sp = speakerLines >= 2 || (isSubtitle && /^[A-Z][A-Z .'’]+:/.test(l)) ? l.match(SPEAKER) : null;
    if (sp) { speaker = sp[1]; l = l.slice(sp[0].length); breakBefore = true; }
    const note = /^\(.*[가-힣].*\)$/.test(l); // 괄호로 묶인 한글 설명은 대사가 아니라 메모
    const pair = note ? null : splitTranslation(l);
    if (pair) {
      lines.push({ text: pair.en, korean: false, breakBefore: true, speaker }, { text: pair.ko, korean: true, breakBefore: false });
    } else if (/[A-Za-z0-9가-힣]/.test(l)) { hasOwnText = true; lines.push({ text: note ? l.slice(1, -1).trim() : l, korean: note || isKorean(l), breakBefore, speaker }); }
  });

  const english = lines.filter(l => !l.korean && hasEnglish(l.text));
  const totalWords = english.reduce((n, l) => n + wordsOf(l.text).length, 0);
  const terminals = english.reduce((n, l) => n + count(l.text, /[.!?…]+(?=["'”’)\]]*(?:\s|$))/g), 0);
  const unpunctuated = terminals === 0 || totalWords / terminals > 45;
  const linesLookWhole = english.length > 1
    && english.filter(l => /^["'“‘]?[A-Z0-9]/.test(l.text)).length >= english.length * 0.8
    && totalWords / english.length <= 16;
  // 가사: 구두점 없는 짧은 줄이 빈 줄로 묶여 있다
  const looksLikeVerse = !isSubtitle && !stripTimes && blankBreaks >= 1 && english.length >= 4 && totalWords / english.length <= 9;
  const oneLineOneSentence = mode === 'line' || (unpunctuated && (linesLookWhole || looksLikeVerse));

  type Draft = { text: string; memo?: string; speaker?: string };
  const drafts: Draft[] = [];
  let paragraph: string[] = [];
  let paragraphSpeaker: string | undefined;
  let blockStart = 0; // 직전 해석 이후 시작된 영어 문장 위치
  const flush = () => {
    if (!paragraph.length) return;
    const parts = unpunctuated ? groupLines(paragraph) : splitSentences(paragraph.join(' '));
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
    noPunctuation: unpunctuated && !oneLineOneSentence && drafts.length > 1,
  };
}

/** 제목을 비워 두면 첫 문장 앞부분을 제목으로 쓴다 */
export function suggestTitle(sentences: SentenceEntry[]): string {
  return wordsOf(sentences[0]?.text || '').slice(0, 8).join(' ').replace(/[.,!?;:…]+$/, '');
}

/** 편집 화면용 원문 복원 — 줄 단위 모드로 다시 읽으면 같은 문장이 나온다 */
export function toEditableText(sentences: SentenceEntry[]): string {
  return sentences
    .map(s => `${s.speaker ? `${s.speaker}: ` : ''}${s.text}${s.memo ? `\n${s.memo}` : ''}`)
    .join('\n');
}

const similarity = (a: string, b: string) => {
  const norm = (t: string) => wordsOf(t.toLowerCase().replace(/[^a-z0-9가-힣'\s]/g, ' '));
  const x = norm(a); const y = new Set(norm(b));
  if (!x.length || !y.size) return 0;
  return (2 * x.filter(w => y.has(w)).length) / (x.length + y.size);
};

/** 고치기 전 문장이 고친 뒤 몇 번째 문장이 됐는지 찾는다 (둘 다 0부터, 사라졌으면 -1). 저장 표시와 학습 위치를 옮길 때 쓴다. */
export function mapSentences(before: string[], after: string[]): number[] {
  const n = before.length; const m = after.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = before[i] === after[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const map: number[] = Array(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (before[i] === after[j]) map[i++] = j++;
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  // 그대로인 문장 사이에서, 조금 고친 문장을 가장 비슷한 문장과 잇는다
  for (let i = 0, low = 0; i < n; i++) {
    if (map[i] >= 0) { low = map[i] + 1; continue; }
    const high = map.slice(i).find(k => k >= 0) ?? m;
    let best = -1; let score = 0.5;
    for (let j = low; j < high; j++) { const v = similarity(before[i], after[j]); if (v >= score && v > (best < 0 ? 0 : score)) { best = j; score = v; } }
    if (best >= 0) { map[i] = best; low = best + 1; }
  }
  return map;
}
