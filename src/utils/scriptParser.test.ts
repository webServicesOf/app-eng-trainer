import { parseScript, splitSentences, suggestTitle, toEditableText } from './scriptParser';

const texts = (raw: string, mode?: 'auto' | 'line') => parseScript(raw, mode).sentences.map(s => s.text);

test('약어·소수점·인용은 자르지 않는다', () => {
  expect(splitSentences('Dr. Smith paid $3.50 at 9 a.m. on Monday. "Really?" she said. J. K. Rowling agreed!')).toEqual([
    'Dr. Smith paid $3.50 at 9 a.m. on Monday.', '"Really?" she said.', 'J. K. Rowling agreed!',
  ]);
  expect(splitSentences('We met at 5 p.m. Then we ate. Oh no. I forgot.')).toEqual(['We met at 5 p.m.', 'Then we ate.', 'Oh no.', 'I forgot.']);
  expect(splitSentences('hello there. how are you? well... maybe fine.')).toEqual(['hello there.', 'how are you?', 'well... maybe fine.']);
});

test('줄바꿈으로 잘린 문장을 다시 잇는다', () => {
  expect(texts('I went to the\nstore. Then I\ncame back.\n\nNew part here.')).toEqual(['I went to the store.', 'Then I came back.', 'New part here.']);
});

test('유튜브 스크립트: 시간 표시 제거', () => {
  const p = parseScript('0:00\nSo today we are\n0:03\n3초\ngoing to talk.\n1:02:05\n[Music] It matters.');
  expect(p.sentences.map(s => s.text)).toEqual(['So today we are going to talk.', 'It matters.']);
  expect(p.timestampsRemoved).toBe(true);
});

test('시간으로 시작하는 보통 문장은 지킨다', () => {
  expect(texts('7:30 is too early for me. I like 9.')).toEqual(['7:30 is too early for me.', 'I like 9.']);
});

test('SRT / VTT', () => {
  expect(texts('1\n00:00:01,000 --> 00:00:03,000\n<i>Hello</i> my\n\n2\n00:00:03,000 --> 00:00:05,000\nold friend.\n')).toEqual(['Hello my old friend.']);
  expect(texts('WEBVTT\nKind: captions\n\n00:01.000 --> 00:03.000\nHi there.')).toEqual(['Hi there.']);
});

test('영한 대역은 해석으로 붙는다', () => {
  const p = parseScript("I'm on it.\n제가 할게요.\nTake your time.\n천천히 하세요.");
  expect(p.sentences.map(s => [s.text, s.memo])).toEqual([["I'm on it.", '제가 할게요.'], ['Take your time.', '천천히 하세요.']]);
  const q = parseScript('Hi. Come in.\n\n안녕하세요. 들어오세요.');
  expect(q.sentences.map(s => s.memo)).toEqual(['안녕하세요.', '들어오세요.']);
});

test('화자 이름은 문장에서 분리', () => {
  const p = parseScript('Anna: Are you free?\nBen: Sure. What is up?');
  expect(p.sentences.map(s => [s.speaker, s.text])).toEqual([['Anna', 'Are you free?'], ['Ben', 'Sure.'], ['Ben', 'What is up?']]);
});

test('구두점 없는 글', () => {
  expect(texts('Break the ice\nCall it a day\nHit the books')).toEqual(['Break the ice', 'Call it a day', 'Hit the books']);
  const long = parseScript(Array(60).fill('word').join(' ')).sentences;
  expect(long).toHaveLength(5);
});

test('영어가 없거나 비면 빈 결과', () => {
  expect(texts('')).toEqual([]);
  expect(texts('안녕하세요.\n반갑습니다.')).toEqual([]);
});

test('제목 제안과 편집 왕복', () => {
  const s = parseScript("Anna: One two three four five six seven eight. Fine.\nBen: Okay.\n좋아.").sentences;
  expect(suggestTitle(s)).toBe('One two three four five six seven…');
  expect(parseScript(toEditableText(s), 'line').sentences).toEqual(s);
});
