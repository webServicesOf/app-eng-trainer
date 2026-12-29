import { SentenceEntry } from '../types';

export type SplitMode = 'auto' | 'line';

/** 미리보기 한 줄. off = 학습할 글이 아닌 것 같아 자동으로 뺀 줄 — 화면에 보여 주고 되살릴 수 있게 한다 */
export interface PreviewRow {
  text: string; memo?: string; speaker?: string; off?: boolean;
  from?: [number, number]; // 손대기 전 미리보기의 몇 번째 줄에서 왔는지 (없으면 제자리)
  breaks?: number[]; // 원래 줄이 바뀌던 자리(몇 번째 낱말 앞) — '줄바꿈대로 나누기'에 쓴다
  dash?: string; // 목록 기호로 보고 지운 줄표 — 앞 문장과 합치면 되살린다: "10 a.m. / - sunset"
  parts?: PreviewRow[]; // 합치기 전 줄들 — 같은 자리에서 다시 나누면 해석까지 되돌린다
}

/** 줄 끝 하이픈에서 이은 낱말의 두 모양. kept = 하이픈을 남겼다 */
export interface HyphenWord { head: string; hyphen: string; solid: string; kept: boolean }

export interface ParsedScript {
  rows: PreviewRow[];
  sentences: SentenceEntry[];
  timestampsRemoved: boolean;
  timed: boolean; // 줄 앞에 시간이 있는 글 — 시간을 넣고 뺄 수 있게 한다
  translations: number; // 해석으로 붙인 문장 수
  noiseRemoved: boolean; // [Music] 같은 효과음 표시를 지웠다
  hyphenated: HyphenWord[]; // 줄 끝 하이픈에서 이어 붙인 낱말 — 틀릴 수 있어 화면에서 바꿀 수 있게 한다
  noPunctuation: boolean; // 마침표가 없어 말 덩어리로 나눴다 — 화면에서 안내
}

const CUE_TIMING = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{3}\s*-->/;
const LEADING_TIME = /^\s*[[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?[\])]?(?:\s*[-–—|]\s+|\s*)(?!\s*(?:am|pm|a\.m|p\.m)\b)/i;
// 유튜브 스크립트 패널을 복사하면 시간 옆에 딸려 오는 읽기용 문구 ("1분 5초", "1 minute, 5 seconds")
const SPOKEN_TIME = /^\s*(?:\d+\s*(?:시간|분|초|hours?|minutes?|seconds?)[\s,]*)+$/i;
// 문장 안에서도 지우는 표시는 소리·장면 낱말이 든 것뿐이다. "[after meals]"·"[he]"처럼 읽을 내용은 남긴다
const SOUND = '(?:music|applause|laugh(?:s|ing|ter)?|cheer(?:s|ing)?|typing|ring(?:s|ing)|knock(?:s|ing)?|sigh(?:s|ing)?|cough(?:s|ing)?|gasps?|inaudible|crosstalk|silence|pause|beat|chuckl(?:es?|ing)|cry(?:ing)?|sob(?:s|bing)?|sniffles?|footsteps|beep(?:s|ing)?|buzz(?:es|ing)?|honk(?:s|ing)?|bark(?:s|ing)?|foreign|noise|whisper(?:s|ing)?|screams?|groans?|giggles?|scoffs?|clears throat|blank_audio)';
const NOISE_TAG = new RegExp(`\\[(?:[\\w-]+ ){0,2}${SOUND}(?: \\w+){0,1}\\]|\\[slide \\d+\\]|\\[(?:음악|박수|웃음|환호|박수 및 환호)\\]|\\((?:sighs?|sighing|laughs?|laughing|laughter|chuckles?|(?:\\w+ )?music(?: playing)?|applause|coughs?|gasps?|crying|sobs?|sniffles?|clears throat|phone ring(?:s|ing)|knocking|cheering|cheers|whispers?|whispering|screams?|groans?|giggles?|scoffs?|inhales|exhales|beat|pause|silence|indistinct[^)\\n]{0,30})\\)|[♪♫]`, 'gi');
// 줄 머리의 한글 꼬리표 "[억양] Excuse me!" — 줄 끝의 "[늦었어]"는 해석이므로 남긴다
const KOREAN_TAG = /^(?:\s*\[[^\]\n]*[가-힣][^\]\n]*\])+/;
const LYRIC_HEAD = /^[[(]?(?:intro|outro|hook|bridge|verse|(?:pre|post)?-?\s?chorus|refrain|interlude|instrumental|solo)\s*\d*[\])]?\s*:?\s*(?:\(?x\s*\d\)?)?$/i;
const MUSIC_CUE = /^\s*[♪♫].*\b(?:music|playing|theme|jingle|instrumental)\b.*[♪♫]\s*$/i;
// 글과 함께 복사되지만 학습할 문장이 아닌 줄
const EMAIL_HEADER = /^(?:From|Sent|To|Cc|Bcc|Subject|Date|Reply-To):\s/i;
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const MONTH_END = new RegExp(`\\b${MONTH}$`, 'i');
const FURNITURE = [
  /^(?:show )?transcript$/i, /^(?:\.{3}|…)?\s*(?:show )?(?:less|more)$/i, /^search (?:in video|transcript)$/i, /^get outlook for \w+$/i, /^https?:\/\/\S+$/i,
  /^this (?:e-?mail|message)\b.*\b(?:confidential|privileged|intended)\b/i, /^(?:introduction|conclusion)$/i, /^(?:간략히|더보기)$/, /^(?:\d+\s?절|후렴|간주|전주)$/,
  /^[※☞■][^A-Za-z]*[가-힣][^A-Za-z]*$/, /^(?:숙제|과제|준비물|이름|날짜|(?:엄마|아빠|부모님|선생님)\s?확인)\s*[:：(]/, // 숙제·안내 줄
  /^(?:fwd?|fw|re):\s/i, /^(?:tel|phone|mobile|cell|fax)\b[.:]?\s*[+(\d][\d\s().+-]{5,}$/i, /^[+(]?\d[\d\s().-]{7,}$/, /^\S+@\S+\.\w+$/, /^스크립트(?: 표시)?$/,
  /^[-–—]\s*\d{1,4}\s*[-–—]$/, /^p(?:age)?\.?\s*\d{1,4}$/i, // 쪽 번호
  /^sent from my \w+/i, /^-+\s*(?:original|forwarded) message/i, 
  /^(?:By|BY) (?:[A-Z][\w.'’-]*,?\s*(?:and\s+)?){1,5}(?:,?\s*\|?\s*(?:staff|senior|chief|contributing)\b.*|\s*[|·•]\s*.{1,60})?$/, // 기자 이름
  new RegExp(`^(?:(?:published|updated|posted)\\b.{0,20})?(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?(?:${MONTH}\\s+\\d{1,2}(?:,?\\s+\\d{4})?|\\d{1,2}\\s+${MONTH}\\s+\\d{4})(?:\\s*[|·•].{0,60}|\\s*(?:[,–—-]|at)?\\s*\\d{1,2}[:.]\\d{2}.{0,20})?$`, 'i'),
  /^\d+\s*min(?:ute)? read$/i, /^(?:©|\(c\)|copyright\b).{0,80}$/i, /^all rights reserved\.?$/i, /^advertisement$/i,
];
const CONTACT = /^(?:(?:(?:tel|phone|mobile|cell|fax)\b[.:]?|[mtphf][.:])\s*)?[+(]?\d[\d\s().-]{6,}$|^(?:(?:e-?mail|e)[.:]\s*)?\S+@\S+\.\w+$/i;
const QUOTE_INTRO = /^on (?=.*(?:\d{4}|\d{1,2}:\d{2}|@)).{6,160} wrote:$/i; // 날짜나 주소가 있을 때만 — "On the last night he wrote:"는 본문
const CHAT_STAMP = /^[A-Z][\w.'-]*(?: [A-Z][\w.'-]*){0,2}\s+\[?\d{1,2}:\d{2}\s?(?:AM|PM)\]?$/i; // 메신저의 "Jake 10:32 AM"
const isFurniture = (l: string) => LYRIC_HEAD.test(l) || FURNITURE.some(re => re.test(l));
const PAGE_PREFIX = /^p\.\s?\d{1,4}\s+/i;
const HANGUL = /[가-힣]/;
const SPEAKER = /^([A-Z][A-Za-z.'’]*(?: [A-Z][A-Za-z.'’]*){0,2}|[A-Z]):\s+(?=\S)/;
const NOT_SPEAKER = /^(?:notes?|warning|tips?|ps|example|remember|vocabulary|question|answer|summary|read more|image caption|image source|date|time|place|when|where|location|venue|address|phone|email|subject|dress code|price|cost|hours|menu|total|subtotal|tax|tip|photo|related|source|credit)$/i;
const QA = /^([QA])[.)]\s+(?=\S)/;
const BULLET = /^\s*(?:(?:[-*•–—]|\d{1,3}[.)])\s+|[①-⑳❶-❿]\s*)/;
const NUMBERED = /^\s*(\d{1,3})[.)]\s+/;
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'inc', 'ltd', 'co', 'corp',
  'no', 'vol', 'fig', 'approx', 'dept', 'est', 'gen', 'gov', 'sen', 'rep', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'a.m', 'p.m', 'ph.d',
  'hr', 'hrs', 'min', 'mins', 'sec', 'secs', 'lb', 'lbs', 'oz', 'ft', 'rm', 'apt', 'mt', 'p', 'pp',
]);
// 'no.'·'mar.'처럼 일반 단어이기도 한 약어 — 뒤에 숫자가 올 때만 약어로 본다
const NUMERIC_ABBREVIATIONS = new Set(['p', 'pp', 'no', 'mar', 'fig', 'vol', 'co', 'rep', 'gen', 'est', 'dec', 'jun', 'sep']);
// 문장 끝에도 자주 오는 약어 — 뒤가 대문자면 문장이 끝난 것으로 본다
const MAY_END_SENTENCE = new Set(['a.m', 'p.m', 'etc', 'inc', 'ltd', 'corp', 'ph.d', 'jr', 'sr', 'hr', 'hrs', 'min', 'mins', 'sec', 'secs', 'lb', 'lbs', 'oz', 'ft']);
// "the U.S. Department"와 "in the U.S. The …"를 가르는 문장 첫 단어
const INITIALISM = /^(?:[a-z]\.)+[a-z]$/; // U.S. · E.U. · D.C.
const SENTENCE_STARTER = /^["'“‘(]?(?:The|An?|It|He|She|We|They|I|You|My|Our|His|Her|Their|This|That|These|Those|There|Then|But|And|So|Or|In|On|At|If|When|While|After|Before|However|What|Why|How|Who|Where|Is|Are|Was|Do|Did|Can|Now|Yes|No|Let|For|As|To|With|Not|All|Some|One)\b/;

// 문장 가운데서는 대문자로 쓰지 않는 낱말 — 앞줄에 마침표가 없어도 새 문장이다
const KOREAN_ADDRESS = /[가-힣]+(?:로|길|동|읍|면)\s*\d|\d+\s*(?:층|호|번지)|(?:시|도)\s+[가-힣]+(?:구|군|시)(?:\s|$)/;
/** 한글 서명이라는 단서: "김민수 드림", "김지수 원장", "김민준 아빠", "행복아파트 101동" */
const SIGN_OFF = /(?:드림|올림|배상)$|^[가-힣]{2,4}(?:\s[가-힣]{2,4})?\s*\|\s*[가-힣][가-힣\s]{1,14}$|^(?:주식회사|\(주\))|주식회사$/;
const KOREAN_SIGN = new RegExp(`${SIGN_OFF.source}|\\d+\\s*(?:동|호|반)$|^사랑하는\\s|^[가-힣]{2,4}\\s(?:엄마|아빠|어머니|아버지|학부모|선생님|교사|강사|원장|실장|팀장|과장|차장|부장|대리|사원|매니저|대표|기자|교수)$`);
const KOREAN_ORG = /(?:학원|회사|병원|학교|대학교|도서관|교회|센터|은행|베이커리|아파트|팀|부|과|점)$/;
const CLOSING = /^(?:thanks|many thanks|thank you|yours|yours truly|yours sincerely|sincerely yours|best|best wishes|regards|(?:with )?(?:(?:my|our) )?(?:kind(?:est)?|best|warm(?:est)?|many) (?:regards|thanks)|(?:with|lots of|much) (?:love|thanks|gratitude)|all the best|respectfully|yours faithfully|sincerely|cheers|love)[.!]?$/i; // 편지 맺음말
const ALWAYS_STARTS = /^["“‘(]?(?:He|She|We|They|You|It|My|Our|His|Her|Their|This|That|These|Those|There|Then|But|And|So|Or|If|When|While|After|Before|However|What|Why|How|Who|Where|Please|Could|Can|Would|Do|Did|Is|Are|Let|Let's|Thanks|Thank|Sorry|The|An|In|On|At|For|To|With|Some|All|Now|Yes|No(?!\.\s*\d))\b|^A (?=[a-z])/;

const count = (s: string, re: RegExp) => (s.match(re) || []).length;
const isKorean = (line: string) => count(line, /[가-힣]/g) > count(line, /[A-Za-z]/g);
const hasEnglish = (line: string) => /[A-Za-z]/.test(line);
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);

const SAID = /^(?:[A-Z][a-z]+|[Tt]he [a-z]+|[Hh]e|[Ss]he|I) (?:said|asked|cried|shouted|replied|whispered|yelled|called|answered)\b/;
const ZONE_OR_DATE = /^(?:[ECMP][SD]?T|GMT|UTC|KST|JST|Mon|Tue|Wed|Thu|Fri|Sat|Sun)/;
const LETTER_NOUN = /(?:^|\s)(?:an?|plan|option|vitamin|type|grade|part|section|class|team|line)\s+[A-Z]$/i;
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
      if (m[2] && (KOREAN_SAID.test(next) || SAID.test(next))) continue; // "안녕." 벤이 말했어요.
      if (nextLower && (m[2] || /…|\.{2,}/.test(m[1]))) continue; // "Really?" she said / well... maybe
      if (/^(?:\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*(?:[-–—~]|to)\s*)?\d{1,2}(?::\d{2})?\s*[ap]\.m\.$/i.test(current)) continue; // "1 p.m. We go home" — 시각만으로는 문장이 아니다
      if (m[1] === '.') {
        const word = (t.slice(from, m.index).match(/(?:^|[\s"'“‘([-])([A-Za-z][\w.'’&]*)$/)?.[1] || '').toLowerCase();
        const nextStarts = SENTENCE_STARTER.test(next);
        if (/^[a-z]$/.test(word) && !LETTER_NOUN.test(t.slice(from, m.index)) && word !== 'i' && (!nextStarts || /^[A-Z]\./.test(next))) continue; // 이니셜 "J. Smith"
        if (/^[ap]\.m$/.test(word) && /^["'“‘(]?[A-Z]/.test(next) && !ZONE_OR_DATE.test(next)) { /* 5 p.m. Please stay. — 문장 끝 */ }
        else if (!nextStarts && (/^(?:mon|tues?|wed|thu(?:rs?)?|fri)$/.test(word) || /\.\s?[-–]\s?(?:sat|sun)$/i.test(t.slice(from, m.index)))) continue; // Mon.-Fri. from 7
        else if (ABBREVIATIONS.has(word) || INITIALISM.test(word)) {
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
const SUBJECT_START = /^(?:i|i'm|i've|i'll|you|you're|we|we're|he|she|they|it|it's|there|there's|this|that's|let's|here's|what|how|where|nobody|everybody|everyone|someone|somebody)$/i;
const NEVER_LAST = /^(?:the|an?|to|of|for|in|on|at|with|my|your|his|her|our|their|and|but|so|then|because|when|if|that|what|which|i|we|you|he|she|they|is|are|was|were|be|or|as|from|by|how|where|did|do|does|can|could|will|would|should|may|might|must|have|has|had|been|not|very|just|really|i'm|you're|we're|they're|don't|doesn't|didn't|can't|won't|let|even|near|into|about|than|between|through|during|without|around|any|every|some|until|since)$/i;

const LINE_START = /^(?:let|let's|thanks|thank|hi|hello|please|first|second|next|finally|don't|remember|also|once|maybe|just|do|does|did|can|could|would|is|are|welcome|make|say|go|here|see|keep|call|try|use|check|write|ask)$/i;
// 접속사나 주어 뒤에 바로 오는 동사: "keep it short and / put the date first", "savings / go out"
const BARE_VERB = /^(?:watch|mix|stir|pour|bake|bring|listen|learn|practice|open|close|pay|save|move|play|put|make|get|give|take|bring|use|keep|call|try|go|come|do|say|see|look|start|stop|turn|leave|send|write|read|ask|tell|check|add|wait|run|let|have|need|want|feel|help|work|eat|drink|sleep|buy)$/i;
const STREET = /^(?:Street|St|Road|Rd|Avenue|Ave|Lane|Drive|Boulevard|Blvd|Hill|Square|Park|Station|Airport|Hospital|University)\b(?!\s+(?:is|was|has)\b)/;
const PLACE_HEAD = /\s(?:New|North|South|West|East|San|Santa|Los|Las|Saint|Mount|Lake|Fort)$/;
const NEEDS_OBJECT = /^(?:clear|lost|lose|bite|spend|spent|prefer|hit|answer|finish|finished|solve|join|enjoy|reach|freeze|heat|chop|wash|clean|remove|hold|follow|share|visit|check|season|recommend|handle|love|loves|pack|pick|cut|cook|choose|include|includes|explain|describe|say|rent|catch|save|read|add|cost|costs|started|tried|put|make|get|give|take|bring|use|need|show|tell|buy|send)$/i;
// 문장을 여는 말: "today | we are going to", "after six months | i could"
const OPENER = /^(?:personally|honestly|frankly|luckily|unfortunately|surprisingly|today|tonight|yesterday|tomorrow|first|next|then|once|sometimes|maybe|honestly|basically|actually|usually|now|finally|later|instead|anyway|otherwise|well|okay|ok|alright|so)$/i;
// 뒤에 말이 더 와야 하는 낱말
const HALF_WAY = /^(?:sounds?|tastes?|smells?|get|gets|getting|see|sees|saw|stay|stays|be|being|become|became|whatever|whoever|wherever|just|really|usually|always|also|very|too|sometimes|never|still|not|don't|about|around|over|another|every|each|some|any|more|most|only|even|sure|like|both|other|own|new|big|small|little|quick|good|great|real|whole|same|different|short|long|few|two|three|four|five|six|seven|eight|nine|ten|looks?|feels?|seems?|starting|started|want|wants|wanted|need|needs|going|trying|before|after|until|once|unless|since|while|although|near|under|between|during|without|than|not|no|who|these|those|don’t|doesn't|didn't|can't|won't)$/i;
// 뒤에 명사가 오는 형용사
const ADJECTIVE = /^(?:longer|shorter|bigger|smaller|higher|lower|older|younger|newer|stronger|cheaper|easier|harder|larger|north|south|east|west|first|single|double|second|third|only|best|worst|better|favorite|favourite|happy|sad|nice|bad|old|young|high|low|full|main|early|late|hot|cold|easy|hard|simple|important|special|online|american|english|korean|local|public|free|real|next|last|previous|entire|certain|several|many|much|few|hundred|thousand|million|\w{3,}(?:ful|ous|ible|able|ical|less))$/i;
const NUMBER_WORD = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|percent)$/i;
const DETERMINER = /^(?:a|an|the|my|your|his|her|our|their|its|this|that|these|those|no|some|any|every|each)$/i;
/** 가운데서 끊지 않는 굳은 표현 */
const FIXED = new Set(('right now|right away|by the time|of course|at least|at all|at once|at home|at work|at night|at first|at last|in fact|in general|in particular|in advance|in person|in public|in time|on time|on purpose|on average|'
  + 'for free|for sure|for now|for example|for instance|so far|so that|such as|as well|as well as|as soon as|as long as|as far as|as much as|as many as|as if|even though|even if|even when|rather than|instead of|because of|due to|according to|'
  + 'a lot of|a lot|a bit|a little|a few|a couple of|kind of|sort of|lots of|plenty of|a number of|most of|some of|one of|all of|each of|none of|part of|out of|up to|next to|close to|'
  + 'how much|how many|how much time|how long|how often|how far|no one|each other|one another|every day|every single|all day|all night|all the time|all the way|the same|the other|the rest|'
  + 'last night|last week|last month|last year|next week|next month|next year|this morning|this week|this year|high school|middle school|part time|full time|free time|exam season|go for|went for|going for|for a walk|keep track|keep track of|take care of|make sense|work phone|morning rush|rush hour|coffee shop|credit card|phone number|'
  + 'little by little|step by step|day by day|one by one|again and again|more and more|back and forth|sooner or later|more or less').split('|'));
const PHRASAL_VERB = /^(?:switch|head|back|blow|burn|calm|cheer|cool|dress|eat|follow|freak|heat|help|hurr|join|kick|knock|lay|lock|mess|miss|pack|print|rul|save|scroll|settl|shop|sit|slow|speak|speed|step|stress|swap|tid|us|wait|zip|figur|find|found|pick|set|sett|turn|work|check|clean|sign|log|show|end|start|open|clos|shut|break|br[ou]k|bring|brought|call|carr|catch|caught|com|came|cut|cutt|driv|drop|dropp|fall|fell|fill|get|gett|got|giv|gave|go|went|grow|grew|hand|hang|hold|held|keep|kept|leav|left|let|lett|lin|look|mak|made|mov|pass|pay|paid|point|pull|push|put|putt|roll|run|runn|ran|send|sent|sort|stand|stood|stay|stick|stuck|tak|took|talk|tear|tear|think|thought|throw|threw|try|tri|us|wak|woke|walk|warm|wash|wear|worn|wind|wound|wip|writ|wrote)(?:e|es|s|ed|ied|ies|y|ing|en)?$/i;
const PARTICLE = /^(?:out|up|down|off|back|away|home|time)$/i;
const CONTINUES = /^(?:near|to|of|in|on|for|at|with|than|from|by|into|about|that|or|me|him|them|us|is|are|was|were)$/i;

/** 문장 부호 없는 글 나누기 — 줄이 끝나는 자리, 접속사·주어 앞, 11단어 안팎이 되는 자리를 함께 따져 전체가 가장 자연스러운 조합을 고른다 */
function segmentWords(lines: string[]): string[] {
  const words: string[] = [];
  const lineEnd = new Set<number>();
  lines.forEach(l => { words.push(...wordsOf(l)); lineEnd.add(words.length); });
  const n = words.length;
  // 자동 자막은 폭에 맞춰 아무 데서나 줄이 바뀐다("in my free / time"). 말 중간에서 바뀐 줄이 많으면 줄 끝을 근거로 쓰지 않는다
  const ends = Array.from(lineEnd).filter(i => i > 0 && i < n);
  // 줄이 "the first rule", "my tips"로 시작하면 새 말일 때가 많다
  const opensNoun = (i: number) => /^(?:the|my|our)$/i.test(words[i]) && !NEVER_LAST.test(words[i - 1]) && !HALF_WAY.test(words[i - 1]) && !NEEDS_OBJECT.test(words[i - 1]) && !BARE_VERB.test(words[i - 1]);
  let trusted = true;
  const midPhrase = ends.filter(i => NEVER_LAST.test(words[i - 1]) || CONTINUES.test(words[i]) || PARTICLE.test(words[i])).length;
  const natural = ends.filter(i => !NEVER_LAST.test(words[i - 1]) && (CLAUSE_START.test(words[i]) || SUBJECT_START.test(words[i]) || LINE_START.test(words[i]) || opensNoun(i))).length;
  if (midPhrase >= ends.length * 0.4 && midPhrase > natural) trusted = false;
  const boundary = (i: number) => { // words[i] 앞에서 자르는 비용
    if (i === n) return 0;
    const a = words[i - 1]; const b = words[i];
    const atEnd = trusted && lineEnd.has(i);
    const after = words[i + 1] || '';
    const opens = (SUBJECT_START.test(after) && ((OPENER.test(b) && !(/^[a-z]/.test(b) && /^(?!I\b)[A-Z]/.test(after))) || /^\d{1,2}:\d{2}$/.test(b))) || (/^once$/i.test(b) && /^(?:everything|the|that|this|you|it|we|they|i|he|she|your|my)$/i.test(after)); // "yourself first | Here's"의 first는 뒤 문장을 열지 않는다
    const starts = opens || CLAUSE_START.test(b) || SUBJECT_START.test(b) || /^(?:please|never|thanks|welcome)$/i.test(b) || (/^let$/i.test(b) && /^me$/i.test(after)) || (BARE_VERB.test(b) && /^(?:this|it|him|me|them)$/i.test(after) && !/^(?:to|can|could|will|would|should|must|might|may|not|don't|and|or|i|you|we|they)$/i.test(a)) || (atEnd && LINE_START.test(b));
    let cost = trusted ? 2 : 4;
    if (!trusted && lineEnd.has(i)) cost -= starts ? 1.5 : opensNoun(i) ? 1.25 : 0.5;
    if (!trusted && starts) cost -= 2;
    if (!atEnd && OPENER.test(a) && SUBJECT_START.test(b)) cost += 4; // today | we are
    if (HALF_WAY.test(a) && !(atEnd && starts)) cost += 4; // a quick | dinner
    if (/^(?:it|there|he|she|they)$/i.test(a) && !starts) cost += 4; // it | costs
    if (/^(?:it|this|that|you|there)$/i.test(b) && (CLAUSE_START.test(after) || !after)) cost += 5; // love | it but
    if (/^(?:back then|pull requests?)$/i.test(`${a} ${b}`)) cost += 6;
    if (/^(?:every|last|next|this|one)$/i.test(words[i - 2] || '') && SUBJECT_START.test(b) && !atEnd) cost += 4; // every november | she calls
    if (/^(?:a|an)$/i.test(b) && !atEnd) cost += 3; // grab | a quick dinner
    if (/^(?:and|or)$/i.test(b) && !atEnd && !SUBJECT_START.test(after) && !CLAUSE_START.test(after) && !BARE_VERB.test(after) && !DETERMINER.test(after) && !OPENER.test(after) && !/(?:ed|ing|ly)$/i.test(after)) cost += 4.5; // salt | and pepper
    if (/^(?:says?|said|told|tells|thinks)$/i.test(b) && !atEnd) cost += 5; // my teacher | says
    if (/^(?:helps?|helped|lets?|makes?|made|tells?|told|shows?|showed|asks?|asked|gives?|gave|teach|taught)$/i.test(words[i - 2] || '') && /^(?:me|you|him|her|us|them|it)$/i.test(a) && !/^(?:and|but|so|because|then|now|okay)$/i.test(b)) cost += /^(?:how|what|where|why|when|if)$/i.test(b) ? 2 : 5; // helped me | get hired
    if (/^(?:show|tell|give|ask|teach|help|let|send|thank)$/i.test(a) && /^(?:you|me|him|her|us|them)$/i.test(b)) cost += 6; // show | you
    if (/^back$/i.test(b) && /^then$/i.test(after)) cost += 6;
    if ((NUMBER_WORD.test(a) || /^\d+$/.test(a)) && /^(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|times|people|percent)$/i.test(b)) cost += 6; // thirty | minutes
    if (/^(?:takes?|took|costs?|needs?)$/i.test(a) && /^(?:more|less)$/i.test(b)) cost += 5; // it takes | more than
    if (/^never$/i.test(b) && /^(?:i|you|we|they|he|she|it)$/i.test(a)) cost += 6; // you | never drop
    if (/^only$/i.test(a) && /^(?:then|when|if|after)$/i.test(b)) cost += 6; // only | then
    if (/^(?:behind|beside|beneath|above|below|inside|outside|across|along|against|toward|towards|under|near|between|among)$/i.test(a) && DETERMINER.test(b)) cost += 5; // behind | the counter
    if (/^school$/i.test(a) && /^(?:friends?|students?|teachers?|days|year)$/i.test(b)) cost += 6; // high school | friends
    if (/^how$/i.test(words[i - 2] || '') && /^(?:far|long|many|much|often|fast|well|good|big|hard|easy)$/i.test(a)) cost += 6; // how far | i can
    if (/^(?:will|can|could|would|should|must|might|won't|can't|couldn't|wouldn't|shouldn't)$/i.test(b) && !SUBJECT_START.test(after) && !atEnd) cost += 4; // the new bus line | will start
    if (/^(?:will|can|could|would|should|must|might)$/i.test(after) && !starts && !atEnd && (ADJECTIVE.test(words[i - 2] || '') || HALF_WAY.test(words[i - 2] || ''))) cost += 4; // the new bus | line will
    if (/^(?:make|makes|making|made|be|is|am|are|not)$/i.test(a) && /^sure$/i.test(b)) cost += 6; // making | sure
    if (/^(?:knowing|showing|learning|asking|deciding|wondering|explaining)$/i.test(a) && /^(?:what|how|where|why|who|when|if)$/i.test(b)) cost += 5; // knowing | when
    if (/^(?:throw|throws|threw|throwing|put|give|gave|take|took|run|walk|go|went)$/i.test(a) && /^away$/i.test(b)) cost += 6; // throw | away
    if (atEnd && /^(?:will|can|could|would|should|must|might)$/i.test(b) && !SUBJECT_START.test(after)) cost += 4; // residents ↵ can ride
    if (/^(?:if|when|once|unless)$/i.test(words[i - 3] || '') && SUBJECT_START.test(words[i - 2] || '') && !atEnd) cost += 5; // if you're shy | try this
    if (/^(?:went|came|got|became|started|ended|turned|looked|felt|seemed|grew|fell)$/i.test(b) && !atEnd) cost += 5; // my grades | went up
    if (/^(?:up|out|off|down|on|away|back)$/i.test(a) && ADJECTIVE.test(b) && /^(?:throw|throws|threw|throwing|set|pick|turn|put|clean|clear|give|take|bring|write|fill)$/i.test(words[i - 2] || '')) cost += 6; // throw away | old data
    if (NUMBER_WORD.test(a) && /^[a-z]{3,}s$/.test(b)) cost += 4; // two | schools
    if (/^(?:don't|doesn't|didn't|isn't|aren't|wasn't|weren't)$/i.test(b) && !SUBJECT_START.test(after) && !atEnd) cost += 3; // a thousand requests | don't hit
    if ([[1, 1], [2, 1], [1, 2], [3, 1], [1, 3], [2, 2]].some(([x, y]) => i >= x && FIXED.has(words.slice(i - x, i + y).join(' ').toLowerCase()))) cost += 6; // right | now
    if (PHRASAL_VERB.test(a) && /^(?:out|up|down|off|away|back|over|through)$/i.test(b)) cost += 5; // figuring | out
    if (/^how$/i.test(words[i - 3] || '') && /^(?:much|many)$/i.test(words[i - 2] || '') && !atEnd) cost += 8; // how much time | we spent
    if (/^(?:if|when|once|unless)$/i.test(words[i - 4] || '') && SUBJECT_START.test(words[i - 3] || '') && /(?:n['’]t|not|never)$/i.test(words[i - 2] || '') && !atEnd) cost += 5; // if i don't plan | i end up
    if (/^(?:next|last|this|every)$/i.test(a) && /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|morning|afternoon|evening|night|week|weekend|month|year|spring|summer|fall|winter)$/i.test(b)) cost += 6; // next | monday
    if (/^[a-z]{3,}ing$/i.test(a) && !/^(?:morning|evening|nothing|something|anything|everything|during|meeting|building|wedding|feeling|spring|thing|king|string|ceiling)$/i.test(a) && DETERMINER.test(b) && !SUBJECT_START.test(b) && !atEnd) cost += 5; // reviewing | my notes
    if (/^away$/i.test(b)) cost += 5; // put my work phone | away
    if (/^used$/i.test(b) && /^to$/i.test(after)) cost += 6; // my mother | used to make
    if (/^only$/i.test(a) && /^(?:i|we|you|they|he|she|it)$/i.test(words[i - 2] || '')) cost += 6; // we only ↵ make
    if ([4, 5].some(k => /^(?:if|when|once|unless)$/i.test(words[i - k] || '') && SUBJECT_START.test(words[i - k + 1] || '')) && (BARE_VERB.test(b) || /^(?:just|please|don't)$/i.test(b))) cost += 5; // if you are not home | just leave
    if (/^just$/i.test(a) && /^[a-z]+$/.test(b)) cost += 5; // just ↵ leave us
    if (/['’](?:ll|ve|re|d)$/i.test(a)) cost += 5; // you'll | see
    if (/^(?:right|just|soon|shortly|long)$/i.test(a) && /^(?:after|before)$/i.test(b)) cost += 6; // right | after
    const phrase = words.slice(i, i + 4).join(' ');
    if (/^(?:on the other hand|for example|for instance|in my opinion|as a result|in addition|first of all|after that|in the end|at first|of course|even so|by the way|on top of that|however|therefore)\b/i.test(phrase) && !NEVER_LAST.test(a)) cost -= 4; // in a classroom | on the other hand
    if (/(?:on the other hand|for example|for instance|in my opinion|as a result|in addition|first of all|in the end|of course|on top of that|however|therefore|by the way)$/i.test(words.slice(Math.max(0, i - 4), i).join(' ')) && !atEnd) cost += 4;
    if (/^so$/i.test(b) && /^(?:many|much)$/i.test(after)) cost += 4; // saved us | so many times
    if (/^it$/i.test(b) && /^let$/i.test(after)) cost += 5; // ignoring | it let me
    if (/^(?:is|are|was|were)$/i.test(b) && !atEnd) cost += 4; // the first one | is
    if (/^(?:before|after)$/i.test(b) && /^(?:bed|class|work|school|breakfast|lunch|dinner)$/i.test(after) && !atEnd) cost += 4; // thirty minutes | before bed
    if (/^(?:starts?|started|stops?|stopped|keeps?|kept|enjoy|avoid)$/i.test(a) && /ing$/i.test(b)) cost += 5; // people start | ignoring
    if (/^(?:up|out|off|down|on)$/i.test(a) && DETERMINER.test(b) && /^(?:sets?|setting|picks?|picked|turns?|turned|puts?|cleans?|cleaned|fills?|filled|finds?|found|figures?|figured|writes?|wrote|tries|tried|try|takes?|took|gives?|gave|makes?|made|brings?|brought)$/i.test(words[i - 2] || '') && !atEnd) cost += 4; // set up | our pipeline
    if (/^an?$/i.test(words[i - 2] || '') && !starts && !atEnd) cost += 2; // an iced | coffee
    if (/^(?:and|or)$/i.test(b) && ADJECTIVE.test(after)) cost += 3; // clean | and simple
    if (/^is$/i.test(after) && /^(?:about|around)?$/i.test(/^\d/.test(words[i + 2] || '') ? '' : words[i + 2] || 'x') && /^[a-z]{3,}$/i.test(b) && !DETERMINER.test(a) && !ADJECTIVE.test(a)) cost -= 4; // of the month | rent is 1,200
    if (NUMBER_WORD.test(a) && NUMBER_WORD.test(b)) cost += 8; // twenty | five
    if (/^(?:it|you|them|this|that)$/i.test(b) && /^(?:to|with|in|on|for|at|from|into|up|out|off|down|over|by|as|and|or|so|again|before|after|every|each|once|twice|until)$/i.test(after)) cost += 6; // season | it with
    if (/^(?:see|show|shows|know|knows|tell|ask|understand|remember|learn|about|is|exactly)$/i.test(a) && /^(?:what|how|where|why|who|when|if)$/i.test(b)) cost += 5; // let me see | what i can do
    if (/^(?:all|everything|anything|something|whatever|person|people|thing|things|way|place|reason)$/i.test(a) && SUBJECT_START.test(b) && !atEnd) cost += 3; // all | you need
    if (/^(?:before|after)$/i.test(b) && !SUBJECT_START.test(after) && !/ing$|^(?:the|my|your|a|that|this|class|work|school|lunch|dinner|bed)$/i.test(after)) cost += 4; // made this | before do not
    if (/^(?:please|am|i'm|let's)$/i.test(a)) cost += 6; // please | send
    if (BARE_VERB.test(a) && /^(?:a|an|the|my|your|his|her|our|their|these|those|some|me|us|him|her|them|everything)$/i.test(b)) cost += 4; // mix | the flour
    if (lineEnd.has(i) && /^(?:is|are|was|were)$/i.test(after) && /^[a-z]{3,}$/i.test(b) && !starts && !atEnd && !DETERMINER.test(a) && !HALF_WAY.test(a) && !ADJECTIVE.test(a) && !NEVER_LAST.test(a) && !NEEDS_OBJECT.test(a)) cost -= 3; // the month | rent is
    if (ADJECTIVE.test(a) && !starts) cost += 3; // my favorite | part
    if (/^there$/i.test(b) && !/^(?:is|are|was|were|will|has|have|isn't|aren't)$/i.test(after)) cost += 6; // no people | there
    if (/^(?:during|along|through|across|behind|above|below|inside|outside|around|over|under|without|within|against|toward|towards|between|per|ago|faster|better|again|together|there|here|too|either|very)$/i.test(b) && !opens) cost += 3;
    if (/^(?:and|or)$/i.test(b) && /^(?:my|your|his|her|our|their|the|a|an|some)$/i.test(after)) cost += 1.5; // your face | and your voice
    if (/^(?:a|an|the|my|your|his|her|our|their|this|that|these|those|no|in|on|at|of|for|with)$/i.test(words[i - 2] || '') && !starts && !/(?:ing|ly)$/.test(b)) cost += 1; // the small | beach
    if (/^(?:it|you|this|that|there)$/i.test(b) && BARE_VERB.test(a)) cost += 5; // bake | it
    if (/^(?:that|which|this)$/i.test(b) && !atEnd) cost += 1;
    if (/^(?:how|what|where|when|why|if|think|know|sure|because|and|but|or|before|after)$/i.test(a) && SUBJECT_START.test(b)) cost += 5; // before | I go
    if (/^(?:how|what|where)$/i.test(b) && !atEnd) cost += 2; // about | how to handle
    if (atEnd) cost -= 1.5;
    if (starts) cost -= !atEnd ? 1 : LINE_START.test(b) ? 2.5 : 3.5;
    if (/^me$/i.test(a) && /^let$/i.test(words[i - 2] || '')) cost += 6; // let me | see
    if (NEVER_LAST.test(a) && !(/^you$/i.test(a) && starts)) cost += 6;
    if (CONTINUES.test(b)) cost += 3;
    if (/^[$₩€£]?\d[\d.,]*$/.test(a) || (MONTH_END.test(a) && /^\d/.test(b))) cost += 5; // 1,200 | dollars, January | 5th
    if (/^[-–—]$/.test(a)) cost += 5; // 300 - | 400
    if (/^[$₩€£]?\d/.test(b) && /^(?:takes?|took|costs?|about|around|only|another|like|just|last|next|over|under|every)$/i.test(a)) cost += 5; // it takes | 10 minutes
    if (/^(?:go|goes|going|gone|went|come|comes|coming|came|get|gets|getting|got|puts?|putting|find|found|sets?|setting|stood|sat|woke|free|gave|gives?|giving|took|takes?|taking|grew|grown|ran|runs?|running|brought|broke|broken|kept|(?:pick|turn|hang|stay|work|head|sit|stand|wake|clean|call|look|show|sign|start|end|open|close|check|write|move|back|fill|warm|cool|slow|speed|break|bring|keep|grow|dress|mess|line|log|shut|cut)(?:s|ed|ing)?|hung)$/i.test(a) && PARTICLE.test(b)) cost += 4; // go | out
    if (/^(?:and|or)$/i.test(b) && BARE_VERB.test(words[i + 1] || '')) cost += 3; // keep it short | and put
    if (BARE_VERB.test(b) && /[a-z]{2}s$/i.test(a) && !/(?:ss|us|is|'s|’s|always|sometimes|thanks|yes|minutes|hours|days|weeks|times|emails)$/i.test(a)) cost += 5; // savings | go out
    if (/^(?:think|thinks|thought|guess|believe|know|knew|hope|means?|said|says)$/i.test(a) && SUBJECT_START.test(b)) cost += 4; // why I think | we should
    if (NEEDS_OBJECT.test(a)) cost += 4; // put | the deadline
    if (/^(?:it|this|that|there)$/i.test(a) && (/,$/.test(words[i - 2] || '') || CLAUSE_START.test(words[i - 2] || ''))) cost += 6; // honestly, it | worked
    if (SUBJECT_START.test(b) && !atEnd && words.slice(Math.max(0, i - 3), i).some(w => /^the$/i.test(w))) cost += 4; // the first thing | you want
    return cost;
  };
  const best = Array(n + 1).fill(Infinity); const from = Array(n + 1).fill(0);
  best[0] = 0;
  for (let i = 1; i <= n; i++) {
    const edge = boundary(i);
    for (let len = 1; len <= Math.min(i, 20); len++) {
      const cost = best[i - len] + edge + ((len - 11) / (trusted ? 5 : 6)) ** 2 + (len < 4 ? 5 : 0) + (len > 16 ? (len - 16) * (trusted ? 1 : 1.5) : 0);
      if (cost < best[i]) { best[i] = cost; from[i] = i - len; }
    }
  }
  const out: string[] = [];
  for (let i = n; i > 0; i = from[i]) out.unshift(words.slice(from[i], i).join(' '));
  return out;
}

/** 한 줄에 영어와 해석이 같이 있으면 나눈다: "I'm late. (늦었어)" · "늦었어 - I'm late" */
function splitTranslation(l: string): { en: string; ko: string } | null {
  if (!HANGUL.test(l) || !/[A-Za-z]{2}/.test(l)) return null;
  const clean = (k: string) => k.replace(/^[\s([:=/|·-]+/, '').replace(/^([^(]*)\)+\s*$/, '$1').replace(/\]\s*$/, '').trim();
  // 단어장 "sore 아픈"
  const vocab = l.match(/^([A-Za-z][A-Za-z'’-]*(?: [A-Za-z'’-]+)?)\s+([가-힣][가-힣\s,~]*)$/);
  if (vocab && !/^(?:i|you|we|he|she|they)\b/i.test(vocab[1])) return { en: vocab[1], ko: vocab[2].trim() };
  // 화살표는 늘 영어와 해석을 가르는 기호다: "Half off today. → 50% 할인"
  const arrow = l.split(/\s*(?:→|⇒|➡️?|▶️?|=>|->)\s*/).filter(Boolean);
  if (arrow.length === 2 && HANGUL.test(arrow[0]) !== HANGUL.test(arrow[1])) {
    const [ko, en] = HANGUL.test(arrow[0]) ? arrow : [arrow[1], arrow[0]];
    if (isKorean(ko) && /[A-Za-z]{2}/.test(en)) return { en, ko: clean(ko) };
  }
  const after = l.match(/^([^가-힣]*[A-Za-z][^가-힣]*?)\s*((?:[([]\s*)?(?:[~～]\s*)?(?:[$₩€£]?\d[\d.,:~-]*(?:%\s*)?)?[가-힣].*)$/); // "at two. 2시에 회의"의 2는 해석 쪽
  if (after && count(after[2], HANGUL_G) > count(after[2], /[A-Za-z]/g) * 2) {
    const en = after[1].replace(/\s*[-–—:=/|·]\s*$/, '').trim();
    // "I love 김치." 처럼 문장 속 한글 낱말이 아니라, 문장이 끝났거나 구분 기호·간격이 있을 때만
    const separated = /[.!?…"”)]$/.test(en) || en !== after[1].trim() || /^[([~～]/.test(after[2]) || /\s{2,}|\t/.test(l.slice(en.length, l.length - after[2].length));
    if (separated || wordsOf(clean(after[2])).length >= 2) return { en, ko: clean(after[2]) };
  }
  const before = l.match(/^([^A-Za-z]*[가-힣][^A-Za-z]*?)(?:\s*[-–—:=/|(\t]\s*|\s{2,})([A-Za-z][^가-힣]*)$/);
  if (before) return { en: before[2].replace(/^([^(]*)\)\s*$/, '$1').trim(), ko: before[1].trim() };
  return null;
}
const HANGUL_G = /[가-힣]/g;
const ARROW_HEAD = /^[\s→⇒➡▶\ufe0f=>:-]+/; // 해석 줄 머리의 화살표

interface Line { text: string; kind: 'en' | 'ko' | 'off'; breakBefore: boolean; speaker?: string; item?: boolean; dash?: string }

const endsSentence = (t: string) => /[.!?…]["'”’)\]]*$/.test(t) || /[\ud83c-\ud83e][\udc00-\udfff]\ufe0f?$/.test(t); // 이모지로 끝난 줄도 끝난 문장
const startsLower = (t: string) => /^["'“‘(]?[a-z]/.test(t);

// 줄 끝 하이픈은 대개 낱말을 자른 자리다(infor-/mation). 원래 하이픈을 쓰는 모양일 때만 남긴다(well-/known, gluten-/free)
const HYPHEN_HEAD = /(?:^|[\s\-"'“‘(])(?:open|ice|[b-hj-np-z]|well|self|non|half|long|short|high|low|old|new|full|part|real|hard|easy|good|best|ever|never|ill|semi|anti|multi|cross|mid|user|decision|problem|check|hands|sign|log|follow|north|south|two|three|four|five|six|seven|eight|nine|one|first|second|third|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)-$/i;
const HYPHEN_TAIL = /^(?:free|friendly|based|made|making|term|known|paced|in|up|off|of|the|and|old|year|years|style|class|level|seller|selling|carb|speaking|looking|working|minute|hour|week|month|mile|sized|mail|quality|specific|related|driven|oriented|law|huh|call|cold|new|effective|efficient|founders?|workers?|minded|headed|handed|haired|eyed|blown|dried|baked|rich|heavy|saving|consuming|priced|quality|wide)\b/;
const SUFFIX = /^(?:er|est|ern|ness|ing|ish|ly|al|ity|ment|tion|sion|able|ible|ous|ive|ed|en|es|ary|dle|ner|nar|light|lights|way|ways|night|noon|line|lines|land|bye|theless|self|selves)\b/;
// 하이픈 없이 한 낱말로 쓰는 앞토막: with-/in, birth-/day, some-/time
const CLOSED_HEAD = /(?:^|\s)(?:with|some|any|every|birth|yester|sun|mon|tues|wednes|thurs|fri|satur|holi|life|home|through|over|under|be|al|un|web|week|day|cer|cap|moun|ob|cur|foun|main|re|cot|but|les|rea|sea|gar|hid|kit|chil|wo|hap|lis|sud|gol)-$/i;
// 말이 끊긴 자리("I was going to- / and then")는 낱말을 자른 자리가 아니다
const NEW_CLAUSE = /^(?:and|but|so|or|then|i|i'm|you|he|she|we|they|it|the|a|this|that|what|wait|no|yes|please|never|stop|don't|just|hey|oh|listen|let|let's|not|me|my|your|nobody|maybe|sorry|everybody|everyone|somebody|someone|nothing|thanks|there|here|now|well|because|if|when|where|how|why)(?=[\s,.!?]|$)/i;
const ENDED_WORD = /(?:^|\s)(?:I|what|you|him|them|they|don't|didn't|can't|won't|please|wait|just|that|this|about|because|really)-$/i;
const SPLIT_PAIR = /(?:^|\s)(?:al-so|(?:some|any|every|no|else)-(?:what|how|where|when))\b/i; // al-/so는 끊긴 말이 아니라 한 낱말
// 홀로는 낱말이 아닌 앞토막
const WORD_PIECE = /(?:^|\s)(?:re|al|un|de|dis|com|con|sub|infor|impor|inter|ques|cer|moun|cur|foun|les|chil|hap|lis|gol|exer|expe|appoint)-$/i;
const HYPHEN_PREFIX = /(?:^|\s)(?:[A-Z]|mid|post|pre|non|anti|pro|ex|all|trans|un)-$/i;
const URL_TAIL = /(?:^|[\s(<])(?:https?:\/\/|www\.)\S*$|\S@\S*$/i;
const TLD = /^\.?(?:com|org|net|edu|gov|kr|io|co|ai|app|uk|me|tv)\b/;
const isUrlPiece = (t: string) => /^[^\s]*[@/][^\s]*|^[\w-]+\.[a-z]{2,}/i.test(t);
// 양쪽이 모두 흔한 낱말이면 원래 하이픈을 쓰던 낱말로 본다(get-/together, much-/loved). 한 낱말로 굳은 짝은 뺀다
const COMMON_HEADS = new Set('on get much well self long short high low old new full part real hard easy good best ever never open ice hand home blue red green black white dark light bright deep wide close near big small slow fast quick clean clear fresh free half mid one two three four five six seven eight nine ten first second third last next great little early late hot cold warm cool dry wet soft heavy strong sweet sour kind broken single double state world city family brother sister mother father time money work job book paper water sun rain wind snow fire air land sea tree sugar salt fat gluten milk meat health heart mind eye ear face hair head foot leg arm back front left right top bottom side middle user computer phone web data code test bug price cost risk award record prize peace love hate life death man woman child baby dog cat bird horse check sign log drop pick set follow break take make look build start stop run turn sit stand sing dance play show tell think read write eat drink sleep wake walk drive fly buy sell pay grown worn made done known seen'.split(' '));
const COMMON_TAILS = new Set('only rate worth loved together friendly based made making known paced year minute hour week month mile sized quality level specific related driven oriented call cold effective efficient minded headed handed haired eyed blown dried baked rich heavy saving consuming priced looking speaking working selling winning breaking changing building growing moving running lasting standing coming going paid used built needed awaited earned deserved kept lived educated dressed behaved done written spoken cooked cut grown fashioned term scale range distance depth round proof wide ready alone along down away style class cream fry clean key hot dark long high low deep fast slow hearted tempered sighted winded edged ended faced legged colored coloured flavored shaped rise front back side half part source end prem site premise'.split(' '));
const SOLID_PAIRS = new Set('weekend airport classroom bedroom upstairs downstairs something homework birthday newspaper railway airproof backbreaking backdown backhanded backside birdcall bookmaking bookselling breakaway breakdown breakfast catcall easygoing everlasting fireproof fireside footback freestanding getaway haircut halfback handmade hardback headlong heartbreaking homemade homemaking homesite horseback landside latecoming legend lifelong lifesaving lightheaded lighthearted midrange moneysaving nearside nearsighted openhanded paperback papermaking peacemaking playback playmaking redheaded rainproof runaway runback seaside setback shortcoming shorthanded shortsighted showdown sidelong slowdown snowproof softhearted standalone sundown sunproof sunrise takeaway takedown timesaving topside turndown walkaway waterfront waterproof waterside website whiteback windproof workaway homecoming worldwide citywide kindhearted warmhearted coldhearted workaround turnaround'.split(' '));
/** 줄 끝에서 잘린 낱말을 이은 결과. 이을 자리가 아니면 null */
function glueWord(prev: string, next: string, spoken: boolean): string | null {
  const word = next.split(/\s/)[0];
  if (/^[A-Z]/.test(next)) return HYPHEN_PREFIX.test(prev) || HYPHEN_TAIL.test(word.toLowerCase()) ? prev + next : null;
  const echo = (prev.match(/([A-Za-z]+)-$/) || ['', ''])[1].toLowerCase();
  if (echo === word.toLowerCase().replace(/[^a-z]/g, '') && /^(?:oh|ooh|ah|la|na|ha|he|hey|bye|no|yes|yeah|uh|hum|ding|knock|tick|choo|da|do|doo|sh|shh|wo|woo|woah|whoa|night|blah|chop|so)$/.test(echo)) return prev + next; // oh-/oh
  if (echo && echo === word.toLowerCase().replace(/[^a-z]/g, '')) return null; // "you but- / but the line was dead"
  const pair = `${prev.split(/\s+/).pop()}${word}`;
  if (SPLIT_PAIR.test(pair)) return prev.slice(0, -1) + next;
  if (/^(?:to-(?:go|do)|late-night|copy-paste|re-sign|no-(?:brainer|show|fly))\b/i.test(pair)) return prev + next;
  if (SOLID_PAIRS.has(pair.toLowerCase().replace(/[^a-z]/g, ''))) return prev.slice(0, -1) + next;
  if (NEW_CLAUSE.test(next) || ENDED_WORD.test(prev)) return null;
  if (isUrlPiece(word)) return prev + next;
  const head = (prev.match(/([A-Za-z]+)-$/) || ['', ''])[1].toLowerCase();
  if (/[A-Za-z]+-[A-Za-z]+-$/.test(prev)) return prev + next; // state-of-/the
  // sis-/ter-in-law는 첫 토막만 보고, up-/to-date처럼 이음말이 오면 하이픈을 남긴다
  const plain = word.toLowerCase().split('-')[0].replace(/[^a-z]+$/, '');
  if (/-/.test(word) && /^(?:to|and|in|on|of|the|or|a|by|for|up|at|as)$/.test(plain)) return prev + next;
  const compound = COMMON_HEADS.has(head) && COMMON_TAILS.has(plain);
  const keep = !SUFFIX.test(word) && !SOLID_PAIRS.has(head + plain) && (compound || (HYPHEN_HEAD.test(prev) || (HYPHEN_TAIL.test(word) && !CLOSED_HEAD.test(prev))));
  if (keep) return prev + next;
  return spoken && !WORD_PIECE.test(prev) ? null : prev.slice(0, -1) + next; // 자막은 낱말 가운데서 줄을 바꾸지 않는다: "Listen to me- / please"
}
/** 낱말이나 숫자 가운데서 바뀐 줄을 잇는다. 이을 자리가 아니면 null */
function glue(prev: string, next: string, spoken: boolean): string | null {
  // 주소·이메일은 가운데 빈칸이 들어가면 못 쓴다
  if (URL_TAIL.test(prev)) {
    if (/[@=&?_-]$/.test(prev) && /^[\w%]/.test(next)) return prev + next;
    if (/\/$/.test(prev) && /^[a-z\d%]/.test(next) && !NEW_CLAUSE.test(next) && !/^(?:to|for|if|when|before|after|by|in|on|at|with|is|are)\b/.test(next)) return prev + next;
    if (/www\.[\w-]+$/i.test(prev) && /^[\w-]+\.[a-z]{2,}/.test(next)) return prev + next; // www.city/tram.example
    if (/(?:^|[\s/(])www\.$/i.test(prev) && /^\w/.test(next)) return prev + next;
    if (/\.$/.test(prev) ? TLD.test(next) : /^\.[a-z]{2,}/.test(next)) return prev + next;
  }
  if (/\d\s?[ap]\.$/i.test(prev) && /^m\./i.test(next)) return prev + next; // 7 a./m.
  if (/[\w)]\.$/.test(prev) && /^(?:md|ya?ml|json|jsx?|tsx?|py|txt|pdf|csv|html?|css|png|jpe?g|zip|docx?|xlsx?|pptx?|mp[34])\b/.test(next)) return prev + next; // README./md
  if (/[a-z\d]$/.test(prev) && /^\.(?:com|net|org|kr|co\.kr|io|edu|gov)\b/.test(next)) return prev + next; // class.sunny/.com
  if (/\bU\.$/.test(prev) && /^[SK]\./.test(next)) return prev + next;
  if (/[$₩€£]\d+\.$/.test(prev) && /^\d+[MBK]\b/.test(next)) return prev + next;
  if (/[A-Za-z]\/$/.test(prev) && !URL_TAIL.test(prev) && /^[A-Za-z]/.test(next)) return prev + next; // and/ or
  if (/\b[A-Z]\d+-$/.test(prev) && /^[A-Z]?\d/.test(next)) return prev + next; // Q1-/Q2
  if (/[A-Za-z]-$/.test(prev) && /^[A-Za-z]/.test(next)) return glueWord(prev, next, spoken);
  if (/(?:^|\s)(?:[A-Z]+|mid|post|pre)-$/i.test(prev) && /^\d/.test(next)) return prev + next; // mid-/2027, COVID-/19
  if (/[$₩€£]$/.test(prev) && /^\d/.test(next)) return prev + next;
  if (/[a-z]\.$/.test(prev) && /^(?:com|org|net|edu|gov|co\.kr)\b/.test(next)) return prev + next; // example./com
  if (/\b(?:to|at|email|mail|contact)\s+[\w.-]+\.$/i.test(prev) && /^[\w.-]+@[\w-]+\./.test(next)) return prev + next; // margaret./wilson@example.com
  if (/\d-$/.test(prev) && /^[a-z]/.test(next)) return prev + next; // 20-/minute
  if (/\d[-–/]$/.test(prev) && /^\d/.test(next)) return prev + next;
  if (/\d,$/.test(prev) && /^\d{3}\b/.test(next)) return prev + next;
  if (/(?:^|\s)\d{1,2}:$/.test(prev) && /^\d{2}\b(?!:)/.test(next)) return prev + next;
  if (/[$₩€£]\d[\d,]*\.$/.test(prev) && /^\d{2}\b/.test(next)) return prev + next;
  if (/\d\.$/.test(prev) && /^\d+\s?(?:%|percent|million|billion|trillion|dollars|km|kg|miles?|points?)/i.test(next)) return prev + next;
  return null;
}
/** 줄 앞의 시간 표시를 지운다. "0:00 - 0:03 Hello"처럼 범위면 통째로 */
const stripTime = (l: string) => l.replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—~]\s*(?=\d{1,2}:\d{2})/, '').replace(LEADING_TIME, '');
// 시간 표시처럼 생겼지만 읽을 내용인 줄의 앞에 붙이는 표시 (입력에 있던 같은 글자는 먼저 지운다)
const KEEP = '\u200b';
/** 토막 난 줄을 앞줄에 붙인다. 자막에서는 사이에 낀 시간 표시·빈 줄을 건너뛴다 */
function glueLines(src: string[], isSubtitle: boolean, stripTimes: boolean, words: HyphenWord[]): string[] {
  const out: string[] = [];
  let last = -1; // 바로 앞 본문 줄의 자리
  const spoken = isSubtitle || stripTimes;
  const whole = ` ${src.join(' \n ').toLowerCase().replace(/[^a-z'’\-\s]/g, ' ')} `;
  const has = (w: string) => whole.includes(` ${w.toLowerCase()} `);
  src.forEach((line, i) => {
    const between = isSubtitle
      ? !line.trim() || CUE_TIMING.test(line) || (/^\s*\d+\s*$/.test(line) && CUE_TIMING.test(src[i + 1] || ''))
      : stripTimes && (!line.replace(LEADING_TIME, '').trim() || SPOKEN_TIME.test(line));
    if (between) { out.push(line); return; }
    const next = (stripTimes ? stripTime(line) : line).replace(KEEP, '').trim();
    // "0:18 a.m. and close" — 앞줄이 숫자로 끝났으면 0:18은 시간 표시다
    const halfDay = stripTimes && last >= 0 && /\d$/.test(out[last].trimEnd()) && line.match(/^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}\s+([ap]\.?m\b.*)$/i);
    let joined = last < 0 ? null : halfDay ? `${out[last].trimEnd()} ${halfDay[1]}` : glue(out[last].trimEnd(), next, spoken);
    const head = last >= 0 ? out[last].trimEnd().match(/[A-Za-z][A-Za-z'’-]*-$/)?.[0] : undefined;
    const tail = next.match(/^[A-Za-z][A-Za-z'’-]*(?=$|[\s.,!?;:"”)…])/)?.[0];
    if (joined !== null && !spoken && head && tail && !URL_TAIL.test(out[last].trimEnd())) {
      const hyphen = head + tail;
      const solid = head.slice(0, -1) + tail;
      const start = out[last].trimEnd().slice(0, -head.length);
      if (has(hyphen) !== has(solid)) joined = start + (has(hyphen) ? hyphen : solid) + next.slice(tail.length);
      if (!words.some(w => w.hyphen === hyphen)) words.push({ head, hyphen, solid, kept: joined.startsWith(start + hyphen) });
    }
    if (joined === null) { out.push(line); last = out.length - 1; } else out[last] = joined;
  });
  return out;
}

const seconds = (l: string) => (l.match(/\d{1,2}(?::\d{2})+/)?.[0] || '').split(':').reduce((n, x) => n * 60 + Number(x), 0);
/** 뒤에 말이 더 와야 하는 줄: "Doors open at" */
// "8 p.m. first set", "9:30 AM - 10:15 AM Standup"
const AMPM_TIME = /^\s*\d{1,2}(?::\d{2})?\s*[ap]\.?m\b\.?(?:\s*(?:[-–—~]|to)\s*(?:noon\b|midnight\b|\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\b\.?)?))?\s*(?:[-–—|:]\s+)?/i;
const startsWithTime = (l = '') => LEADING_TIME.test(l) || AMPM_TIME.test(l);
const dropItemTime = (l: string) => l.replace(AMPM_TIME.test(l) ? AMPM_TIME : ITEM_TIME, '');
/** i번째 줄이 일정의 시작인지 */
const isItemAt = (src: string[], i: number): boolean => {
  const [l, prev = ''] = [src[i], src[i - 1]];
  if (!startsWithTime(l) || inSentence(src, i)) return false;
  if (!AMPM_TIME.test(l)) return true;
  const rest = dropItemTime(l).trim();
  const isTitle = !(src[i - 2] || '').trim() && /^[A-Z]/.test(prev.trim()) && wordsOf(prev).length <= 4; // Show / 8 p.m. first set
  return !/^(?:is|was|on|and|or|to|in|at|for|but|every|sharp|until|today|tomorrow|tonight)\b|^[,.;?!]/.test(rest) && (/^["'“‘(]?[A-Z]/.test(rest) || !prev.trim() || endsSentence(prev) || startsWithTime(prev) || isTitle);
};
const RANGE_POINT = '(?:noon|midnight|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const RANGE_LEFT = new RegExp(`(?:\\b${RANGE_POINT}\\s\\d{1,2}|\\d(?:st|nd|rd|th|[%kKmM])?|\\d\\s*[ap]\\.?m\\.?|\\b${RANGE_POINT})$`, 'i');
const RANGE_RIGHT = new RegExp(`^\\s*[-–—]\\s+(?:[$£€₩]?\\d|(?:${RANGE_POINT}|adults?|older|up|present|now|today|sunrise|sunset|dawn|dusk|morning|afternoon|evening|night|close|closing|late)\\b)`, 'i');
/** 줄표 앞에서 줄이 바뀐 범위인지: "from 11:30 / - 1:30", "$20 / - $35", "Monday / - Friday" */
// 단위가 같으면 범위다: "30,000 won / - 45,000 won"
const sameUnit = (above: string, l: string) => {
  const unit = above.trim().match(/\d\s+([a-z]{2,})$/i)?.[1].toLowerCase();
  return !!unit && l.match(/^\s*[-–—]\s+[$£€₩]?\d[\d.,]*\s+([a-z]+)/i)?.[1].toLowerCase() === unit;
};
// "from spring / - early autumn"
const FROM_TAIL = /\b(?:from|between)\s+(?!.*\b(?:to|until|till|and)\b|.*\s[-–—]\s)[^,.!?:;]{1,30}$/i;
const isRange = (above = '', l = '') => (FROM_TAIL.test(above.trim()) && /^\s*[-–—]\s+[a-z0-9]/i.test(l)) || ((RANGE_LEFT.test(above.trim()) || sameUnit(above, l)) && RANGE_RIGHT.test(l) && (!/^\s*\d{1,2}:\d{2}$/.test(above) || /^\s*[-–—]\s+\d{1,2}:\d{2}/.test(l)));
/** 줄표 앞뒤에서 갈라진 범위를 한 줄로 잇는다. 목록의 "- 3 eggs / - 2 cups"는 그대로 둔다 */
function joinRanges(src: string[]): string[] {
  const out: string[] = [];
  const isDash = (l = '') => /^\s*[-–—]\s/.test(l);
  let chained = false; // 바로 윗줄이 범위로 이어졌는지
  src.forEach((l, i) => {
    const above = out[out.length - 1] || '';
    const wasChained = chained;
    chained = false;
    // "Saturday / - Sunday, 10 in the morning / - sunset." 마지막 줄에서만 문장이 끝난다
    const lastOfRun = isDash(src[i + 1]) && !isDash(src[i + 2]) && endsSentence((src[i + 1] || '').trim()) && !endsSentence(l.trim());
    const finished = endsSentence(above.trim()) && !/[ap]\.m\.$/i.test(above.trim()); // "6 - 7 o'clock. / - He drinks coffee."는 목록이다
    if (wasChained && !finished && isDash(l) && !isDash(src[i + 1]) && endsSentence(l.trim())) { out[out.length - 1] = `${above.trimEnd()} ${l.trim()}`; return; }
    // "Monday - Saturday, 9 a.m. / - 7 p.m. / - Fresh bread": 시각 하나만 든 줄은 목록이 아니라 범위의 끝이다
    const clock = /^\s*[-–—]\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\b\.?|o['’]clock\.?)\s*$/i;
    const closesTime = clock.test(l) && !clock.test(src[i + 1] || '') && wordsOf(above).length >= 3 && /\d\s*[ap]\.?m\.?$|\b(?:at|by|around|about|from|between)\s\d{1,2}(?::\d{2})?$/i.test(above.trim());
    const listed = BULLET.test(above) || (!closesTime && !(FROM_TAIL.test(above.trim()) && endsSentence(l.trim())) && isDash(src[i + 1]) && !((/,/.test(l) || wordsOf(l).length >= 4) && (isRange(l, src[i + 1]) || lastOfRun)));
    if (/\S\s(?:to|until|till)$/i.test(above.trim()) && !BULLET.test(l) && l.trim() && wordsOf(l).length <= 3 && /^\s*(?:[-–—•*]|\d+[.)])\s/.test(src[i + 1] || '')) { out[out.length - 1] = `${above.trimEnd()} ${l.trim()}`; return; }
    const openTime = /^\s*\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*[-–—]\s*$/i.test(above) && /^\s*\d{1,2}:\d{2}/.test(l);
    const meridiem = /\b\d{1,2}(?::\d{2})?$/.test(above.trim()) && l.match(/^\s*((?:[AP]M\b|[ap]\.m\.|[ap]m\b)\S*)\s*(.*)$/); // 3:00 / PM
    const loneDash = /^\s*[-–—]\s*$/.test(l) && isRange(above, `${l.trim()} ${(src[i + 1] || '').trim()}`);
    const afterDash = /\s[-–—]$/.test(above) && isRange(above.replace(/\s*[-–—]$/, ''), `- ${l.trim()}`);
    // 줄 길이로 접힌 글인지 판단하므로, 줄을 통째로 붙이지 않고 PM만 윗줄로 올린다
    if (meridiem && /^(?:[-–—]|to)(?:\s|$)/.test(meridiem[2])) { out[out.length - 1] = `${above.trimEnd()} ${l.trim()}`; return; }
    if (meridiem) {
      out[out.length - 1] = `${above.trimEnd()} ${meridiem[1]}`;
      if (meridiem[2]) out.push(meridiem[2]);
      return;
    }
    if (openTime || loneDash || afterDash || (!listed && isRange(above, l))) { out[out.length - 1] = `${above.trimEnd()} ${l.trim()}`; chained = isDash(l); }
    else out.push(l);
  });
  return out;
}
const awaitsMore = (l = '') => NEVER_LAST.test(l.trim().split(/\s+/).pop() || '');
/** i번째 줄 앞의 시각이 앞 문장에 이어지는지. "18:00 load in"처럼 앞줄도 일정이면 아니다 */
const inSentence = (src: string[], i: number): boolean => {
  if (/\b(?:at|to|by|from|until|till|before|after|between|around)$/i.test((src[i - 1] || '').trim())) return true; // 시각 앞에 오는 말
  if (i < 1 || startsWithTime(src[i - 1]) || !(awaitsMore(src[i - 1]) || /[-–—,]\s*$/.test(src[i - 1]))) return false;
  const stamp = i > 1 && LEADING_TIME.test(src[i - 2]) && !src[i - 2].replace(LEADING_TIME, '').trim(); // 앞줄의 일정이 시작된 시각
  return !stamp || inSentence(src, i - 2);
};
/** 수업 시간표·일정(9:00, 10:30 …)인지. 자막은 0:00 근처에서 시작하거나 몇 초 간격이라 5분 단위로 떨어지지 않는다 */
function isTimetable(src: string[]): boolean {
  const stamps = src.filter((l, i) => LEADING_TIME.test(l) && !inSentence(src, i));
  if (stamps.some(l => /^\s*[[(]?\d{1,2}:\d{2}[:.,]\d/.test(l))) return false;
  const at = stamps.map(seconds);
  if (!stamps.length) return true; // 모두 문장 속 시각
  return (at[0] >= 60 || /^\s*\d{1,2}:\d{2}\s+to\s+\d{1,2}:\d{2}\b/.test(stamps[0])) && at.every((t, i) => t % 5 === 0 && t < 24 * 60 && (!i || Math.abs(t - at[i - 1]) >= 10));
}
const ITEM_TIME = /^\s*[[(]?\d{1,2}:\d{2}[\])]?(?:\s*(?:[-–—~]|to)\s*\d{1,2}:\d{2})?\s*(?:[-–—|:]\s+)?/;
/** 시간표를 일정마다 한 줄로 정리한다. 문장 속에서 줄 앞에 온 시각("open at / 9:00")은 건드리지 않는다 */
function layTimetable(src: string[], drop: boolean): string[] {
  const out: string[] = [];
  const isTime = (l = '') => startsWithTime(l) && !dropItemTime(l).trim();
  for (let i = 0; i < src.length; i++) {
    const [line, next = ''] = [src[i], src[i + 1]];
    if (!isItemAt(src, i)) { out.push(line); continue; }
    const alone = isTime(line);
    const joined = alone && next.trim() && !startsWithTime(next) && (/^\s*["'“‘(]?[A-Z]/.test(next) || !(src[i - 1] || '').trim() || isTime(src[i - 2]));
    if (alone ? !joined : !/^["'“‘(]?[A-Za-z0-9]/.test(dropItemTime(line))) { out.push(line); continue; }
    const text = joined ? `${line.trim()} ${next.trim()}` : line;
    out.push('', drop ? dropItemTime(text) : text);
    if (joined) i++;
    // 일정이 다음 줄로 이어지지 않으면 거기서 끊는다
    const after = src[i + 1] || '';
    if (/^\s*["'“‘(]?[A-Z0-9]/.test(after) && !awaitsMore(text) && !/[-–—,]$/.test(text.trim())) out.push('');
  }
  return out;
}
/** 시간이 따로 한 줄인 자막에서, 시간 바로 다음 줄이 "3:30. Bring two bags"처럼 시각으로 시작하면 대사다 */
function keepSpokenTimes(src: string[]): string[] {
  const alone = (l: string) => LEADING_TIME.test(l) && !l.replace(LEADING_TIME, '').trim();
  const own = src.filter(alone).length;
  if (own < 2 || own < src.filter(l => LEADING_TIME.test(l)).length * 0.6) return src;
  let stamped = false; // 바로 윗줄이 시간 표시였는지
  return src.map((l, i) => {
    if (!LEADING_TIME.test(l)) { stamped = false; return l; }
    // 시각만 있는 줄("7:30")도 앞뒤 시간 표시 사이에 들지 않으면 대사다
    const next = src[i + 1] || '';
    const spokenTime = !alone(l) || (stamped && ((!next || alone(next)) && (seconds(l) < seconds(src[i - 1]) || (!!next && seconds(l) > seconds(next)))));
    stamped = alone(l) && !spokenTime;
    return spokenTime ? KEEP + l : l;
  });
}

/** 대본 창에서 이미 저장한 대본을 고칠 때는 아무 줄도 자동으로 빼지 않는다 */
interface ParseOptions { editing?: boolean; speakers?: string[]; times?: 'keep' | 'strip' }

/** 붙여넣은 대본(일반 글·유튜브 스크립트·SRT/VTT·영한 대역)을 학습 문장으로 바꾼다. */
export function parseScript(raw: string, mode: SplitMode = 'auto', { editing = false, speakers = [], times }: ParseOptions = {}): ParsedScript {
  const rawLines = raw.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').split('\n');
  // 자막의 시간 표시(0:05)는 범위의 앞부분이 아니다
  const isCaption = rawLines.some(l => CUE_TIMING.test(l)) || (rawLines.filter(l => LEADING_TIME.test(l)).length >= 2 && !isTimetable(rawLines));
  const pasted = editing || mode === 'line' || isCaption ? rawLines : joinRanges(rawLines);
  // [00:12.40] 꼴 시간이 붙은 가사는 한 줄이 한 마디다
  const isLyrics = !editing && pasted.filter(l => /^\s*\[\d{1,2}:\d{2}[.:]\d{2,3}\]/.test(l)).length >= Math.max(3, pasted.filter(l => l.trim()).length * 0.5);
  const byLine = mode === 'line' || isLyrics;
  const isSubtitle = !editing && pasted.some(l => CUE_TIMING.test(l));
  const filled = pasted.filter(l => l.trim()).length;
  // "7:30 is too early." 같은 문장을 지키기 위해, 시간으로 시작하는 줄이 2개 이상일 때만 시간 표시로 본다
  // "8 p.m."으로 시작하는 줄은 시간표에서만 센다. 자막의 시간 표시는 0:12 꼴이다
  const clockLines = pasted.filter(l => LEADING_TIME.test(l)).length;
  const timetable = isTimetable(pasted);
  const items = pasted.filter((l, i) => isItemAt(pasted, i));
  const timedLines = clockLines + (timetable ? items.filter(l => AMPM_TIME.test(l)).length : 0);
  // 긴 메일 속의 일정 몇 줄도 알아본다: "9:30 Drive to the lighthouse"
  const isAgenda = items.length >= 2 && timetable && items.every(l => /^["'“‘(]?[A-Z]/.test(dropItemTime(l)));
  const timed = !editing && !isSubtitle && timedLines >= 2 && (timedLines >= filled * 0.2 || isAgenda);
  const isTable = timed && (timetable || times === 'keep');
  const stripTimes = timed && !isTable; // 자막의 시간 표시
  const spoken = isSubtitle || stripTimes; // 자막은 줄이 말 중간에서 끊긴다
  const hyphenated: HyphenWord[] = [];
  const laid = isTable ? layTimetable(pasted, times === 'strip') : stripTimes ? keepSpokenTimes(pasted) : pasted;
  const src = editing || byLine ? laid : glueLines(laid, isSubtitle, stripTimes, hyphenated);
  const headerLines = src.filter(l => EMAIL_HEADER.test(l.replace(/^[>\s]+/, ''))).length;
  const pagePrefixes = src.filter(l => PAGE_PREFIX.test(l.trim())).length;
  const speakerOf = (l: string) => {
    const m = l.match(SPEAKER);
    return m && !NOT_SPEAKER.test(m[1]) ? m : null;
  };
  const speakerLines = src.filter(l => speakerOf(l.replace(LEADING_TIME, ''))).length;
  const chatStamps = src.filter(l => CHAT_STAMP.test(l.trim())).length;
  const numbered = src.map((l, i) => ({ i, n: Number(l.match(NUMBERED)?.[1] || 0) })).filter(x => x.n);
  const dashes = src.filter(l => /^\s*[-–—]\s+/.test(l)).length;
  const qaLines = src.filter(l => QA.test(l.trim())).length;
  const isMail = !editing && (headerLines >= 2 || src.some(l => QUOTE_INTRO.test(l.trim())));

  // 유튜브 챕터 제목처럼 시간 없이 끼어든 짧은 줄. 짧은 대사일 수도 있으므로 빼지 않고 따로 한 문장으로 둔다
  const standalone = new Set<number>();
  if (stripTimes) {
    const kind = (l: string) => (SPOKEN_TIME.test(l) || !l.replace(LEADING_TIME, '').trim() ? 'time' : LEADING_TIME.test(l) ? 'timed' : 'text');
    const rows = src.map((l, i) => ({ i, l: l.trim(), k: kind(l) })).filter(r => r.l);
    const inline = rows.filter(r => r.k === 'timed').length > rows.filter(r => r.k === 'time').length;
    const punctuated = rows.some(r => endsSentence(r.l));
    rows.forEach((r, j) => {
      if (r.k !== 'text' || wordsOf(r.l).length > 8 || !/^[A-Z0-9]/.test(r.l) || /[.!?,…]$/.test(r.l)) return;
      const prev = rows[j - 1];
      if (prev && prev.k !== 'time' && punctuated && !endsSentence(prev.l)) return;
      if (inline || (rows[j + 1]?.k === 'time' && prev?.k !== 'time')) standalone.add(r.i);
    });
  }

  let hasOwnText = false; // 메일에서 인용 앞에 새로 쓴 글이 있었는지
  let inQuote = false;
  let ended = false; // 메일 서명 구분선(--) 이후
  let noiseRemoved = false;
  let previous = ''; // 바로 앞의 비어 있지 않은 줄
  const lines: Line[] = [];
  let breakNext = false;
  let blankBreaks = 0;
  const off = (text: string) => { lines.push({ text, kind: 'off', breakBefore: true }); breakNext = true; };

  // "Best regards," 과 이름 뒤의 직함·회사·연락처는 서명이다. "Thanks, / Check the logs"는 본문이므로 모두 이름처럼 대문자로 시작할 때만
  const lastClosing = spoken || editing || byLine ? -1 : src.map(l => l.trim()).reduce((at, l, i) => (/,$/.test(l) && /^[A-Z]/.test(l) && CLOSING.test(l.slice(0, -1)) ? i : at), -1);
  const signed = lastClosing < 0 ? [] : src.slice(lastClosing + 1).filter(l => l.trim());
  const isNameLike = (l: string) => wordsOf(l).length <= (/\d.*,|,.*\d/.test(l) ? 12 : 7) && (/^[A-Z]/.test(l) || /^#?\d+[A-Za-z]{0,2}(?:-\d+)?,?\s+[\dA-Z]/.test(l)) && // 5F, 12 Teheran-ro
     (!/[.!?,:]$/.test(l) || /\b(?:Inc|Ltd|Co|Corp|Jr|Sr|Ph\.?D|St|Ave|Rd|Blvd|Dr|Ln|Apt|Ste|Bldg|Fl)\.$/.test(l))
    && wordsOf(l).every(w => /^[^a-z]/.test(w) || /^(?:[a-z]+-(?:ro|gil|gu|dong|si|do),?|of|the|and|for|at|in|de|van|von)$/.test(w));
  const hasContact = signed.some(l => CONTACT.test(l.trim()) || KOREAN_ADDRESS.test(l));
  const translated = signed.length === 2 && src.slice(0, lastClosing).some(l => isKorean(l));
  const koreanSigned = hasContact || signed.some(l => SIGN_OFF.test(l.trim())) || (signed.length > 1 && /^\s*[A-Z]/.test(signed[0]) && !translated);
  const isKoreanName = (l: string) => koreanSigned && isKorean(l) && wordsOf(l).length <= 5 && !/[.!?~]$|(?:요|다|죠|까)$/.test(l);
  const isSigned = signed.length > 1 && signed.length <= 9 && (/^[A-Z]/.test(signed[0].trim()) || isKoreanName(signed[0].trim())) && src.slice(0, lastClosing).some(l => /[.!?]\s*$/.test(l))
    && signed.every(l => CONTACT.test(l.trim()) || isFurniture(l.trim()) || KOREAN_ADDRESS.test(l) || isKoreanName(l.trim()) || isNameLike(l.trim()));
  // 맺음말 바로 아래의 이름은 편지의 일부로 남긴다
  const nameAt = src.findIndex((l, i) => i > lastClosing && /^\s*[A-Z]/.test(l) && !CONTACT.test(l.trim()));
  const hasName = nameAt >= 0 && (/^\s*[A-Z]/.test(signed[0]) || !/,|\b(?:team|dept|department|division|inc|ltd|corp|co)\b/i.test(src[nameAt])); // 한글 이름 아래의 "Sales Team, NexSales"는 이름이 아니다
  const signatureFrom = !isSigned ? Infinity : hasName ? nameAt + 1 : lastClosing + 1;

  // 맺음말 없이 글 끝에 붙은 서명. 끝에서부터 서명 모양인 줄을 모으고, 서명이라는 단서가 있는 줄부터 뺀다
  let tailFrom = src.length;
  if (!spoken && !editing && !byLine && !isSigned) {
    const isPlace = (l: string) => CONTACT.test(l) || KOREAN_ADDRESS.test(l);
    const isShortKorean = (l: string) => isKorean(l) && wordsOf(l).length <= 5 && !/[.!?~]$|(?:요|다|죠|까)$/.test(l);
    const isClue = (l: string) => isPlace(l) || (isShortKorean(l) && KOREAN_SIGN.test(l));
    let at = src.length;
    while (at > 0 && (!src[at - 1].trim() || isPlace(src[at - 1].trim()) || isShortKorean(src[at - 1].trim()) || isNameLike(src[at - 1].trim()))) at--;
    const lines = src.map(l => l.trim());
    const blank = lines.reduce((last, l, i) => (!l && lines.slice(i).some(Boolean) ? i : last), -1);
    const block = lines.slice(blank + 1).filter(Boolean);
    // 빈 줄 뒤의 덩어리가 연락처까지 갖췄으면 영어 이름부터, 아니면 한글 단서가 있는 줄부터
    let from = blank >= at - 1 && blank > 0 && block.length >= 2 && block.length <= 8 && block.some(l => CONTACT.test(l)) ? blank + 1
      : lines.findIndex((l, i) => i >= at && isKorean(l) && (isClue(l) || KOREAN_ORG.test(l)));
    // 해석이 달린 글에서 영어 줄 바로 아래의 "낱말 | 낱말"은 해석이다. 맺음말 아래라면 서명이다
    const isMeaning = (at2: number) => at2 > 0 && /^[가-힣]{1,6}\s*\|/.test(lines[at2]) && !!lines[at2 - 1] && !isKorean(lines[at2 - 1]) && !CLOSING.test(lines[at2 - 1].replace(/[,.!]$/, '')) 
      && (lines.slice(0, at2).some(l => isKorean(l)) || lines.some((l, i) => i > at2 + 1 && /^[가-힣]+\s*\|/.test(l) && !!lines[i - 1] && !isKorean(lines[i - 1])));
    while (from >= 0 && isMeaning(from)) { // 그 아래에 서명이 더 있으면 거기부터 뺀다
      const seen = from;
      from = lines.findIndex((l, i) => i > seen && isKorean(l) && (isClue(l) || KOREAN_ORG.test(l)));
    }
    // 본문에는 해석이 하나도 없는데 끝에만 짧은 한글 줄이 있으면("행복베이커리 사장 김민수") 해석이 아니라 서명이다. 문장을 옮긴 말투나 줄 수가 맞는 해석은 남긴다
    const firstKorean = lines.findIndex(l => isKorean(l));
    const ending = firstKorean < 0 ? [] : lines.slice(firstKorean).filter(Boolean);
    const english = lines.slice(0, Math.max(firstKorean, 0)).filter(Boolean);
    const isLabel = (l: string) => isShortKorean(l) && wordsOf(l).length <= 4 && !/(?:음|함|임|짐|됨|기|해|어|아|지|네|자|야|니)$/.test(l) && !wordsOf(l).some(w => /(?:을|를|에서|에게|처럼|보다|까지|부터)$/.test(w));
    const loneLabel = english.length >= 2 && english.filter(l => /[.!?]$/.test(l)).length >= 2 && /[.!?]$/.test(english[english.length - 1]) && ending.length > 0 && ending.length <= 2 && ending.length < english.length && ending.every(isLabel);
    // "보고 싶구나. / (빈 줄) / 할머니가": 끝난 해석 뒤에 빈 줄을 두고 온 짧은 한글 한 줄
    const afterKorean = blank > 0 && block.length === 1 && isShortKorean(block[0]) && wordsOf(block[0]).length <= 4 && isKorean(lines[blank - 1]) && /[.!?~]$/.test(lines[blank - 1]);
    // 해석이 모두 영어 바로 아랫줄에 있는 글에서, 빈 줄로 떨어진 "서연이 엄마"
    const apart = blank > 0 && block.length === 1 && (isClue(block[0]) || isLabel(block[0])) && lines.slice(0, blank).some(l => isKorean(l)) && lines.slice(0, blank).every((l, i) => !isKorean(l) || (i > 0 && !!lines[i - 1]));
    if (from < 0 && loneLabel) from = firstKorean;
    if (from < 0 && (afterKorean || apart)) from = blank + 1;
    // "Pick it up after three. / 3시 이후에 찾아가세요. / 행복베이커리": 영어 한 줄에 해석 한 줄씩인 글에서 해석이 끝난 다음 줄
    const lastAt = lines.reduce((at2, l, i) => (l ? i : at2), -1);
    const trailing = (from < 0 || from === lastAt) && lastAt >= 3 && isLabel(lines[lastAt]) && isKorean(lines[lastAt - 1]) && /[.!?~]$/.test(lines[lastAt - 1]) && !!lines[lastAt - 2] && !isKorean(lines[lastAt - 2])
      && lines.slice(0, lastAt).every((l, i) => !isKorean(l) || !isKorean(lines[i - 1] || ''));
    if (trailing) from = lastAt;
    // 영어 한 줄에 해석 한 줄씩 짝이 맞는데 끝에 한글 줄이 하나 남으면, 해석에 마침표가 없어도 서명이다
    const dense = lines.filter(Boolean);
    const paired = dense.slice(0, -1);
    const firstPair = paired.findIndex(l => isKorean(l)) - 1;
    const spare = (from < 0 || from === lastAt) && firstPair >= 0 && isLabel(lines[lastAt]) && paired.length - firstPair >= 4 && (paired.length - firstPair) % 2 === 0
      && paired.slice(firstPair).every((l, i) => isKorean(l) === (i % 2 === 1)) && !/[가-힣](?:은|는|을|를|에|의|로|고|와|과|및)$/.test(paired[paired.length - 1]);
    if (spare) from = lastAt;
    const card = from < 0 && lastAt >= 1 && /^[A-Z][\w.'-]+(?: [A-Z][\w.'-]+){1,2}\s*\|\s*(?=.*\b(?:Manager|Engineer|Director|Teacher|Designer|Developer|Analyst|Assistant|Professor|Editor|Officer|Consultant|Head|CEO|CTO|CFO|Founder|President|Coordinator|Specialist|Scientist|Researcher|Student|Intern|Coach|Nurse|Doctor|Owner|Chef|Principal|Tutor|Instructor|Trainer|Writer|Artist|Architect|Lawyer|Attorney|Accountant|Representative|Associate|Partner|Producer|Planner|Secretary|Staff|Supervisor|Administrator|Technician|Pastor|Librarian|Reporter|Agent|Advisor|Counselor|Chair|Member|Volunteer|PM|VP)\b|.*\bLead$|.*\b(?:Grade|Class|Year) \d|.*\b\d(?:st|nd|rd|th) [Gg]rade)[A-Z\d][\w ,&/-]{1,40}$/.test(lines[lastAt]); // Jiwon Park | Senior Manager
    if (card) from = lastAt;
    const tail = from < 0 ? [] : lines.slice(from).filter(Boolean);
    const body = from < 0 ? [] : lines.slice(0, from).filter(Boolean);
    const last = body[body.length - 1] || '';
    const translated = body.some(l => isKorean(l));
    const sure = tail.some(l => isPlace(l) || SIGN_OFF.test(l));
    // 해석을 단 글에서 영어 줄 바로 아래의 한 줄은 해석일 수 있다
    const signs = (loneLabel && from <= firstKorean) || ((afterKorean || apart) && from === blank + 1) || trailing || spare || card || (tail.some(isClue) && (sure || (translated ? isKorean(last) : tail.length >= 2 || body.length >= 2)));
    if (signs && tail.length <= 8 && (spare || card || body.some(l => /[.!?,]$/.test(l)))) tailFrom = from;
  }

  src.forEach((original, i) => {
    if ((i >= tailFrom || i >= signatureFrom || (signatureFrom < Infinity && i > lastClosing && isKorean(original))) && original.trim()) { off(original.trim()); return; }
    let l = original;
    const bare = l.trim();
    const before = previous;
    const above = (src[i - 1] || '').trim(); // 바로 윗줄 (빈 줄이면 '')
    if (bare) previous = bare;
    if (editing) {
      l = bare;
      if (!l) { breakNext = true; return; }
    } else {
      if (isMail && bare) {
        const next = src.slice(i + 1).find(x => x.trim())?.trim() || '';
        if (/^--$/.test(bare)) { ended = true; return; }
        if (QUOTE_INTRO.test(bare.replace(/^[>\s]+/, ''))) { inQuote = hasOwnText; off(bare); return; }
        const signature = CONTACT.test(next) && wordsOf(bare).length <= 4 && !/[.!?,]$/.test(bare);
        if (ended || (inQuote && /^>/.test(bare)) || signature) { off(bare); return; }
      }
      if (isSubtitle) {
        if (/^\s*(?:WEBVTT|Kind:|Language:|NOTE\b)/.test(l) || CUE_TIMING.test(l)) return;
        if (/^\s*\d+\s*$/.test(l) && CUE_TIMING.test(src[i + 1] || '')) return;
        l = l.replace(/<[^>]+>/g, '');
      }
      if (stripTimes) {
        if (SPOKEN_TIME.test(l)) return;
        l = stripTime(l).replace(KEEP, '');
        if (!l.trim()) return; // 시간만 있던 줄 — 문장이 끝난 게 아니므로 끊지 않는다
      }
      if (MUSIC_CUE.test(l)) { noiseRemoved = true; breakNext = true; return; }
      const shown = l.replace(/^\s*>+\s?/, '').trim();
      const whole = shown.match(/^\[([^\]]+)\]$/); // 줄 전체가 대괄호
      // 글에서는 줄의 맨 앞뒤에 있는 표시만 지운다 — "turn off [or silence] your phone"은 읽을 내용
      const quiet = l.replace(NOISE_TAG, (tag, ...args) => {
        const at = args[args.length - 2] as number;
        const atEdge = /^[>\s]*(?:[A-Z][\w .'’]{0,24}:\s*)?$/.test(l.slice(0, at)) || !l.slice(at + tag.length).trim();
        return spoken || atEdge || /[♪♫]/.test(tag) ? ' ' : tag;
      });
      if (quiet !== l) noiseRemoved = true;
      if (whole && quiet.trim() === l.trim()) {
        if (!HANGUL.test(whole[1]) && (/[.!?]$/.test(whole[1]) || wordsOf(whole[1]).length >= 5)) l = whole[1];
        else { off(shown); return; }
      } else l = quiet.replace(/^\s*>+\s?/, '').replace(KOREAN_TAG, ' ').trim(); // '>>'·'>' = 화자 바뀜·메일 인용
      if (!l) { if (!isSubtitle) breakNext = true; return; }
      // 문장이 접히면서 다음 줄로 넘어온 전화번호·날짜·숫자는 본문이다: "text Mike at / 555-0188."
      const said = lines[lines.length - 1];
      const underTime = stripTimes && (LEADING_TIME.test(original) || (LEADING_TIME.test(above) && !above.replace(LEADING_TIME, '').trim())); // 시간이 붙은 줄은 대사다
      const carried = ((isSubtitle || underTime) && said?.kind === 'en' && !endsSentence(said.text)) || (!spoken && !endsSentence(above) && (NEVER_LAST.test(above.split(/\s+/).pop() || '') || /\b(?:call|text|email|visit|see|number|before|after)$|\+\d{1,3}$|\(\d+\)$|\d-$/i.test(above) || (!!above && /\d-$/.test(l))));
      if (!carried && (isFurniture(l) || (chatStamps >= 2 && CHAT_STAMP.test(l)) || (stripTimes && /^chapter\s+\d+\b/i.test(l) && !endsSentence(l)) || (headerLines >= 2 && EMAIL_HEADER.test(l)) || (/^\d{1,4}$/.test(l) && !/\?["'”’]?$/.test(before)))) { off(shown); return; }
      if (pagePrefixes >= 2 && PAGE_PREFIX.test(l)) l = l.replace(PAGE_PREFIX, '');
    }
    if (breakNext) blankBreaks++;
    let breakBefore = breakNext || standalone.has(i);
    breakNext = standalone.has(i);
    // 목록 번호는 1이거나 앞뒤 번호가 있다. 아니면 접혀서 넘어온 본문의 숫자다: "on May / 5. I will be ten."
    const n = Number(l.match(NUMBERED)?.[1] || 0);
    const at = numbered.findIndex(x => x.i === i);
    const lone = n > 1 ? numbered[at - 1]?.n !== n - 1 && numbered[at + 1]?.n !== n + 1 : dashes === 1 && /^\s*[-–—]\s+[a-z]/.test(l); // 줄표도 하나뿐이면 문장 속 줄표
    // "on Mar. / 3.", "ranked No. / 1." 은 순서와 상관없이 본문의 숫자다
    const numberAwaited = n > 0 && wordsOf(above).length >= 3 && (/\s(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Rm|Vol|Ch|Fig|Apt|pp?)\.$/.test(above) || /[a-z] No\.$/.test(above) || MONTH_END.test(above));
    const wrappedMark = numberAwaited || (!BULLET.test(above) && !/^\s*[-–—]\s/.test(src[i + 1] || '') && isRange(above, l) && !(/^\s*[-–—]\s+[A-Z]/.test(l) && /(?:[a-z]{3,}|\d)[.!?]$/.test(above))) || (lone && !!above && !endsSentence(above) && !/:$/.test(above));
    const item = !editing && BULLET.test(l) && !wrappedMark;
    const dash = item && above && !/[:!?]$/.test(above) ? l.match(/^\s*([-–—])\s/)?.[1] : undefined;
    if (item) { l = l.replace(BULLET, '').replace(KOREAN_TAG, '').trim(); breakBefore = true; }
    // "중요: take medicine = 약을 먹다"
    if (/^[가-힣\s]{1,8}:\s*[A-Za-z][^가-힣]*[가-힣]/.test(l)) l = l.replace(/^[가-힣\s]{1,8}:\s*/, '');
    let speaker: string | undefined;
    const named = speakerOf(l);
    const sp = (named && (editing ? speakers.includes(named[1]) : speakerLines >= 2 || (isSubtitle && /^[A-Z][A-Z .'’]+:/.test(l))) && named)
      || (!editing && qaLines >= 2 && l.match(QA)) || null;
    if (sp) { speaker = sp[1]; l = l.slice(sp[0].length); breakBefore = true; }
    const note = /^\(.*[가-힣].*\)$/.test(l); // 괄호로 묶인 한글 설명은 대사가 아니라 메모
    const pair = note ? null : splitTranslation(l);
    if (pair) {
      lines.push({ text: pair.en, kind: 'en', breakBefore: true, speaker, item: true }, { text: pair.ko, kind: 'ko', breakBefore: false });
      hasOwnText = true;
    } else if (/[A-Za-z0-9가-힣]/.test(l)) {
      lines.push({ text: note ? l.slice(1, -1).trim() : l, kind: note || isKorean(l) ? 'ko' : 'en', breakBefore, speaker, item, ...(dash ? { dash } : {}) });
      hasOwnText = true;
    }
  });

  const english = lines.filter(l => l.kind === 'en' && hasEnglish(l.text));
  const totalWords = english.reduce((n, l) => n + wordsOf(l.text).length, 0);
  const average = totalWords / Math.max(1, english.length);
  const terminals = english.reduce((n, l) => n + count(l.text, /[.!?…]+(?=["'”’)\]]*(?:\s|$))/g), 0);
  const unpunctuated = terminals === 0 || totalWords / terminals > 45;
  const linesLookWhole = english.length > 1 && average <= 16
    && (english.filter(l => /^["'“‘]?[A-Z0-9]/.test(l.text)).length >= english.length * 0.8
      // 줄을 나눠 적은 목록·공지·가사: 말 중간에서 끊긴 줄이 드물다
      || (!spoken && english.filter((l, i) => NEVER_LAST.test(l.text.split(/\s+/).pop() || '') || (i > 0 && /^[a-z]/.test(l.text) && PARTICLE.test(l.text.split(/\s+/)[0]))).length <= english.length * 0.2));
  const looksLikeVerse = !spoken && blankBreaks >= 1 && english.length >= 4 && average <= 9;
  const oneLineOneSentence = byLine || (unpunctuated && (linesLookWhole || looksLikeVerse));
  const separateLines = english.length >= 4 && english.filter(l => /^["'“‘(]?[A-Z0-9]/.test(l.text)).length >= english.length * 0.9; // 접힌 산문이라면 소문자로 시작하는 줄이 섞인다
  const widest = Math.max(0, ...english.map(l => l.text.length));
  // 줄바꿈이 일부러 한 것인지 폭 때문에 접힌 것인지는 줄마다 따진다
  const midPhrase = (ls: Line[]) => ls.filter(l => NEVER_LAST.test(l.text.split(/\s+/).pop() || '')).length;
  // 빈 줄로 둘러싸인 목록·메뉴: 짧은 줄이 셋 이상이고 마침표가 하나도 없다
  const listed = new Set<Line>();
  if (!spoken) {
    let block: Line[] = [];
    const close = () => {
      if (block.length >= 3 && block.every(l => !endsSentence(l.text) && !/,$/.test(l.text) && wordsOf(l.text).length <= 6) && (midPhrase(block) === 0 || block.every(l => startsLower(l.text)))) block.forEach(l => listed.add(l));
      block = [];
    };
    lines.forEach((l, i) => {
      const paired = lines[i + 1]?.kind === 'ko'; // "free on ~에 시간 있는" — 해석이 달린 표현도 목록의 한 줄
      if (l.kind === 'off' || (l.breakBefore && (l.speaker || !paired))) close();
      if (l.kind === 'en') block.push(l);
    });
    close();
  }
  // "Three things to try:" 다음의 짧은 줄들. 뒤가 소문자로 이어지면 접힌 문장이다
  lines.forEach((l, i) => {
    if (l.kind !== 'en' || !/:$/.test(l.text)) return;
    let j = i + 1;
    while (lines[j]?.kind === 'en' && wordsOf(lines[j].text).length <= 5 && !endsSentence(lines[j].text) && !midPhrase([lines[j]])) j++;
    const next = lines[j];
    if (j - i <= 2 || (!spoken && next?.kind === 'en' && !next.breakBefore && startsLower(next.text))) return;
    for (let k = i + 1; k < j; k++) { lines[k].breakBefore = true; listed.add(lines[k]); }
    if (next) next.breakBefore = true;
  });
  const openPairs = lines.slice(1).map((l, i) => [lines[i], l]).filter(([a, b]) => a.kind === 'en' && b.kind === 'en' && !b.breakBefore && !endsSentence(a.text) && !listed.has(b));
  const prose = english.filter(l => !listed.has(l)); // 목록 줄은 문단을 판단하는 근거로 쓰지 않는다
  const startsUpper = (t: string) => /^["'“‘(]?[A-Z0-9]/.test(t);
  // 문자 메시지·일정: 마침표 없이 끝난 줄 다음이 대부분 대문자로 시작한다 → 대문자로 시작하는 줄만 새 문장
  const upperBreaks = !spoken && openPairs.length >= 3 && midPhrase(prose) <= prose.length * 0.2
    && openPairs.filter(([, b]) => startsUpper(b.text)).length >= openPairs.length * 0.6;
  // 가사: 산문이라면 대문자로 시작할 자리(빈 줄·마침표 다음)가 소문자로 시작한다 → 모든 줄이 새 문장
  const heads = lines.filter((l, i) => l.kind === 'en' && !listed.has(l) && !l.item && hasEnglish(l.text) && (!i || l.breakBefore || lines[i - 1].kind !== 'en' || endsSentence(lines[i - 1].text)));
  const lyricHeads = editing ? 0 : src.filter(l => /verse|chorus|hook|bridge|outro|refrain/i.test(l) && LYRIC_HEAD.test(l.trim())).length;
  const verse = !spoken && english.length >= 4 && average <= 9 && (lyricHeads > 0 || (midPhrase(prose) <= prose.length * 0.2 && heads.filter(l => startsLower(l.text)).length >= Math.max(2, heads.length * 0.4)));

  /** 앞줄과 이어진 글인지. 폭에 맞춰 접힌 줄만 잇고, 따로 쓴 줄(제목·사진 설명·낱말)은 나눈다 */
  const continues = (prev: string, line: Line) => {
    const next = line.text;
    if (!spoken && /^(?:Dear|Hi|Hello)\s[\w .'’]{1,30},$/.test(prev) && /^[A-Z]/.test(next)) return false; // 메일 인사말
    if (!spoken && /^(?:thanks|many thanks|best|best wishes|(?:kind|best|warm)?\s?regards|sincerely|cheers|love|yours)(?: truly| sincerely)?,$/i.test(prev) && /^[A-Z]/.test(next) && wordsOf(next).length <= 4) return false; // 메일 서명
    if (count(prev, /["“”]/g) % 2 === 1) return true;
    const last = prev.split(/\s+/).pop() || '';
    if (endsSentence(prev)) {
      const word = last.replace(/[.]+$/, '').replace(/^["'“‘(]+/, '').toLowerCase();
      const abbreviation = /\.$/.test(prev) && (ABBREVIATIONS.has(word) || INITIALISM.test(word));
      return abbreviation && (startsLower(next) || !MAY_END_SENTENCE.has(word));
    }
    // 접히면서 넘어온 숫자: "cost / £8.", "on March / 3 at noon.", "(02) / 555-0142"
    if (/^[$₩€£(]?\d/.test(next) && !listed.has(line) && (/\d[-,]$|\(\d+\)$|\+\d{1,3}$/.test(prev) || MONTH_END.test(prev) || /^[$₩€£]?\d[\d.,:]*%?[.!?](?:\s|$)/.test(next))) return true;
    if (/^(?:[$₩€£]\d|\d{1,2}:\d{2}\b)/.test(next) && !listed.has(line) && wordsOf(prev).length >= 3 && !/\d$/.test(prev) && (/^\S+(?:\s+[a-z]|$)/.test(next))) return true; // costs / $1,250.50 in total
    if (/^[-–—]\s/.test(next) && !line.item) return true;
    if (verse) return false;
    if (!spoken && (CLOSING.test(prev) || CLOSING.test(next))) return false;
    if (!spoken && /^[A-Z].*,$/.test(prev) && CLOSING.test(prev.slice(0, -1)) && /^[A-Z][a-z]+(?:\s+[A-Z][a-z]*\.?){0,2}$/.test(next)) return false; // Thank you, / Anna
    if ((/\s[A-Z][a-z]+$/.test(prev) && STREET.test(next)) || (PLACE_HEAD.test(prev) && /^[A-Z][a-z]/.test(next))) return true; // 221 Maple / Street, New / Hampshire
    if (upperBreaks && !splitSentences(prev)[1] && startsUpper(next)) return NEVER_LAST.test(last) || /[,;–—-]$/.test(prev);
    if (!spoken && !unpunctuated && !NEVER_LAST.test(last) && !/[,;:–—-]$/.test(prev) && (ALWAYS_STARTS.test(next) || (/^(?:me|us|him|them)$/i.test(last) && /^I\b/.test(next)))) return false;
    if (spoken || unpunctuated || startsLower(next) || NEVER_LAST.test(last) || /[,;–—-]$/.test(prev)) return true;
    if (!separateLines && wordsOf(prev).length >= 4 && /\s[A-Z][a-z]+$/.test(prev) && /[a-z]/.test(prev.split(/\s+/)[1][0]) && /^[A-Z][a-z]+(?:[,.]|\s+[a-z])/.test(next)) return true; // 221 Maple / Street, Apt. 4
    if (splitSentences(prev).length > 1) return true; // 줄 가운데서 문장이 끝나고 새 문장이 시작됐다 = 접힌 글
    // 폭 때문에 접힌 줄이라면 다음 줄 첫 낱말이 앞줄에 들어갈 자리가 없었어야 한다
    return !separateLines && widest >= 28 && prev.length + 1 + next.split(/\s+/)[0].length > widest * 0.92;
  };

  const rows: PreviewRow[] = [];
  const drafts: PreviewRow[] = [];
  const add = (row: PreviewRow) => { rows.push(row); drafts.push(row); };
  let paragraph: string[] = [];
  let paragraphSpeaker: string | undefined;
  let paragraphDash: string | undefined;
  let blockStart = 0; // 직전 해석 이후 시작된 영어 문장 위치
  const flush = () => {
    if (!paragraph.length) return;
    // 마침표가 없거나 드문 글: 마침표 자리는 지키고, 긴 덩어리만 줄 끝을 참고해 더 나눈다
    const ends = new Set<number>();
    paragraph.reduce((n, l) => { const e = n + wordsOf(l).length; ends.add(e); return e; }, 0);
    let start = 0;
    const parts = splitSentences(paragraph.join(' ')).flatMap(p => {
      const words = wordsOf(p);
      const from = start;
      start += words.length;
      if (!unpunctuated && !((spoken || !endsSentence(p)) && words.length > 25)) return [p];
      const pieces: string[][] = [[]];
      words.forEach((w, k) => { pieces[pieces.length - 1].push(w); if (ends.has(from + k + 1)) pieces.push([]); });
      return segmentWords(pieces.filter(x => x.length).map(x => x.join(' ')));
    });
    let at = 0;
    parts.forEach((p, k) => {
      const size = wordsOf(p).length;
      const breaks = Array.from(ends).map(e => e - at).filter(e => e > 0 && e < size);
      at += size;
      add({ text: p, speaker: paragraphSpeaker, ...(k === 0 && paragraphDash ? { dash: paragraphDash } : {}), ...(breaks.length ? { breaks } : {}) });
    });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind === 'off') { flush(); rows.push({ text: l.text, off: true }); continue; }
    if (l.kind === 'ko') {
      flush();
      const unmark = (t: string) => t.replace(ARROW_HEAD, '');
      const block = [unmark(l.text)];
      while (lines[i + 1]?.kind === 'ko') block.push(unmark(lines[++i].text));
      const targets = drafts.slice(blockStart);
      if (!targets.length) { block.forEach(text => rows.push({ text, off: true })); continue; } // 영어보다 먼저 나온 한글(제목·설명)
      const byLine = block.length === targets.length ? block : splitSentences(block.join(' '));
      if (byLine.length === targets.length) targets.forEach((d, k) => { d.memo = byLine[k]; });
      else targets[targets.length - 1].memo = block.join(' ');
      blockStart = drafts.length;
      continue;
    }
    if (oneLineOneSentence) { add({ text: l.text.replace(/\s+/g, ' '), speaker: l.speaker }); continue; }
    if (l.breakBefore || listed.has(l) || (paragraph.length && !continues(paragraph[paragraph.length - 1], l))) flush();
    if (!paragraph.length) { paragraphSpeaker = l.speaker; paragraphDash = l.dash; }
    paragraph.push(l.text);
  }
  flush();

  return {
    rows,
    sentences: toSentences(rows),
    timestampsRemoved: spoken || (isTable && times === 'strip'),
    translations: drafts.filter(d => d.memo).length,
    timed: timed && items.length > 0, // 접혀서 줄 앞에 온 시각뿐이면 뺄 시간이 아니다
    noiseRemoved,
    hyphenated,
    noPunctuation: unpunctuated && !oneLineOneSentence && drafts.length > 1,
  };
}

/** 영어 문장에 합치는 한글 줄은 학습할 문장이 아니라 해석이다 */
const isTranslation = (r: PreviewRow, rows: PreviewRow[]) => isKorean(r.text) && rows.some(x => !isKorean(x.text));
/** 합칠 영어 줄들. 목록 기호로 보고 지운 줄표를 되살린다 */
const bodies = (rows: PreviewRow[]) => rows.filter(r => !isTranslation(r, rows)).map((r, i) => (i && r.dash ? { ...r, text: `${r.dash} ${r.text}`, breaks: (r.breaks || []).map(b => b + 1) } : r));
const joinBreaks = (rows: PreviewRow[]): number[] | undefined => {
  let at = 0;
  let before = '';
  const all = bodies(rows).flatMap(r => {
    if (before && glue(before, r.text, false) !== null) at--;
    before = r.text;
    const own = (r.breaks || []).map(b => b + at);
    at += wordsOf(r.text).length;
    return own;
  });
  return all.length ? all : undefined;
};
// 줄바꿈 자리가 어긋나지 않게, 하이픈에서 잘린 낱말을 이으면 낱말 수가 줄어드는 만큼 breaks도 joinBreaks에서 맞춘다
const joinText = (rows: PreviewRow[]) => bodies(rows).map(r => r.text).reduce((all, t) => glue(all, t, false) ?? `${all} ${t}`);
const joinRows = (rows: PreviewRow[]): PreviewRow => (rows.length === 1 ? rows[0] : {
  ...rows[0],
  text: joinText(rows),
  memo: rows.map(r => (isTranslation(r, rows) ? r.text.replace(ARROW_HEAD, '') : r.memo)).filter(Boolean).join(' ') || undefined,
  from: [rows[0].from![0], rows[rows.length - 1].from![1]],
  breaks: joinBreaks(rows),
  parts: rows,
});
const withOrigin = (rows: PreviewRow[]) => rows.map((r, i): PreviewRow => (r.from ? r : { ...r, from: [i, i] }));

/** 미리보기에서 i번째 줄을 앞의 k번째 줄과 합친다 */
export function mergeRows(input: PreviewRow[], k: number, i: number): PreviewRow[] {
  const rows = withOrigin(input);
  const flat = [rows[k], rows[i]].flatMap(r => r.parts || [r]);
  return rows.map((r, n) => (n === k ? joinRows(flat) : r)).filter((_, n) => n !== i);
}

/** i번째 줄을 word번째 낱말 앞에서 나눈다. 해석은 합치기 전 자리면 원래대로, 아니면 뒤 문장에 둔다 */
export function splitRow(input: PreviewRow[], i: number, word: number): PreviewRow[] {
  const rows = withOrigin(input);
  const row = rows[i];
  let pieces: PreviewRow[] | null = null;
  for (let k = 1, seen = 0; row.parts && k < row.parts.length; k++) {
    if (!isTranslation(row.parts[k - 1], row.parts)) seen = wordsOf(joinText(row.parts.slice(0, k))).length;
    if (seen === word) pieces = [joinRows(row.parts.slice(0, k)), joinRows(row.parts.slice(k))];
  }
  if (!pieces) {
    const words = wordsOf(row.text);
    const { parts, breaks, dash, ...rest } = row;
    const side = (ns: number[]) => (ns.length ? { breaks: ns } : {});
    pieces = [
      { ...rest, ...(dash ? { dash } : {}), text: words.slice(0, word).join(' '), memo: undefined, ...side((breaks || []).filter(k => k < word)) },
      { ...rest, text: words.slice(word).join(' '), ...side((breaks || []).filter(k => k > word).map(k => k - word)) },
    ];
  }
  // 합칠 때 건너뛴 '뺀 줄'이 원래 자리(두 조각 사이)로 돌아가게 한다
  return [...rows.slice(0, i), ...pieces, ...rows.slice(i + 1)].sort((x, y) => x.from![0] - y.from![0]);
}

/** 이어 붙인 문장을 원래 줄바꿈 자리에서 모두 나눈다 */
export function splitAtBreaks(input: PreviewRow[], i: number): PreviewRow[] {
  return [...(input[i].breaks || [])].sort((a, b) => b - a).reduce((rows, word) => splitRow(rows, i, word), input);
}

/** 줄 앞 시간을 넣고 뺀 선택이 어느 글의 것인지 알아보는 열쇠 */
export const timeKey = (text: string) => text.split('\n').filter(startsWithTime).slice(0, 2).join('|');

/** 글을 고쳐 미리보기가 새로 만들어졌을 때, 손으로 나누고 합치고 뺀 것을 그대로인 줄에 다시 입힌다. lost = 옮기지 못한 곳 수 */
export function rebaseRows(before: PreviewRow[], edited: PreviewRow[], after: PreviewRow[]): { rows: PreviewRow[]; lost: number } {
  const rows = withOrigin(edited);
  const map = mapSentences(before.map(r => r.text), after.map(r => r.text));
  const replaced = new Map<number, PreviewRow[]>(); // 새 줄 번호 → 그 자리에 들어갈 줄들
  let lost = 0;
  for (let i = 0; i < rows.length;) {
    let [a, b] = rows[i].from!;
    let j = i + 1;
    while (j < rows.length && rows[j].from![0] <= b) { b = Math.max(b, rows[j].from![1]); j++; }
    const group = rows.slice(i, j);
    i = j;
    const only = group.length === 1 && a === b && group[0].text === before[a]?.text ? group[0] : null;
    if (only && !!only.off === !!before[a].off) continue; // 손대지 않은 줄
    const to = map[a];
    if (only && to >= 0) { replaced.set(to, [{ ...after[to], off: only.off, from: [to, to] }]); continue; }
    let same = to >= 0;
    for (let k = a; k <= b; k++) if (map[k] !== to + k - a || before[k].text !== after[map[k]]?.text) same = false;
    const split = a === b && to >= 0 && before[a].breaks?.length === group.length - 1 && !group.some(g => g.off || g.parts);
    if (!same && split && after[to].breaks?.length === before[a].breaks?.length) {
      // 줄바꿈대로 나눈 문장의 낱말을 고쳤을 때는 고친 글을 같은 자리에서 다시 나눈다
      replaced.set(to, splitAtBreaks([after[to]], 0).map(x => ({ ...x, from: [to, to] as [number, number] })));
      continue;
    }
    if (!same) { lost++; continue; }
    const shift = (r: PreviewRow): PreviewRow => ({ ...r, from: [r.from![0] + to - a, r.from![1] + to - a], ...(r.parts ? { parts: r.parts.map(shift) } : {}) });
    replaced.set(to, group.map(shift));
    for (let k = a + 1; k <= b; k++) replaced.set(to + k - a, []);
  }
  return { rows: replaced.size ? after.flatMap((r, i) => replaced.get(i) ?? [{ ...r, from: [i, i] as [number, number] }]) : after, lost };
}

// 띄어 쓴 두 낱말 사이의 빈칸. 다시 붙일 때 글에 원래 있던 "roll back"까지 바꾸지 않게 구별해 두고, 저장할 때 보통 빈칸으로 바꾼다
const GAP = ' \u2060'; // 빈칸 + 보이지 않는 표시
export type WordForm = 'solid' | 'hyphen' | 'apart';
export const wordAs = (w: HyphenWord, form: WordForm) => (form === 'solid' ? w.solid : form === 'hyphen' ? w.hyphen : `${w.head.slice(0, -1)}${GAP}${w.hyphen.slice(w.head.length)}`);
/** 이은 낱말의 모양을 미리보기 전체에서 바꾼다 (icecream ↔ ice-cream ↔ ice cream). 줄바꿈 자리는 낱말 수에 맞춰 옮긴다 */
export function swapWord(rows: PreviewRow[], from: string, to: string): PreviewRow[] {
  const word = new RegExp(`(^|[^A-Za-z'’-])${from}(?![A-Za-z-])`, 'g');
  const MARK = '\u0001';
  return rows.map(r => {
    const marked = r.breaks ? wordsOf(r.text).map((w, i) => (r.breaks!.includes(i) ? MARK + w : w)).join(' ') : r.text;
    const words = marked.replace(word, (_, before) => before + to).split(' ');
    return {
      ...r,
      text: words.join(' ').split(MARK).join(''),
      ...(r.breaks ? { breaks: words.map((w, i) => (w.startsWith(MARK) ? i : -1)).filter(i => i > 0) } : {}),
      ...(r.parts ? { parts: swapWord(r.parts, from, to) } : {}),
    };
  });
}

/** 아직 이어 붙어 있는 줄바꿈 수 */
export const countJoins = (rows: PreviewRow[]) => rows.reduce((n, r) => n + (r.off ? 0 : r.breaks?.length || 0), 0);

/** 미리보기 줄 → 저장할 문장 */
export function toSentences(rows: PreviewRow[]): SentenceEntry[] {
  return rows.filter(r => !r.off).map((r, i) => ({
    index: i + 1,
    text: r.text.split(GAP).join(' '),
    ...(r.memo ? { memo: r.memo } : {}),
    ...(r.speaker ? { speaker: r.speaker } : {}),
    ...(r.breaks?.length ? { breaks: r.breaks } : {}),
  }));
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
    // 둘로 나눈 문장은 첫 조각을 따라간다
    if (low < high && before[i].startsWith(`${after[low]} `)) { map[i] = low++; continue; }
    let best = -1; let score = 0.5;
    for (let j = low; j < high; j++) { const v = similarity(before[i], after[j]); if (v >= score && v > (best < 0 ? 0 : score)) { best = j; score = v; } }
    if (best >= 0) { map[i] = best; low = best + 1; }
  }
  return map;
}
