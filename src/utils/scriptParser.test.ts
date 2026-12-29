import { parseScript, mapSentences, splitSentences, suggestTitle, toEditableText } from './scriptParser';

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
  expect(suggestTitle(s)).toBe('One two three four five six seven eight');
  expect(parseScript(toEditableText(s), 'line').sentences).toEqual(s);
});

test('효과음·화자 표시·머리말은 문장이 아니다', () => {
  expect(texts('1\n00:00:01,000 --> 00:00:02,000\n[keyboard typing]\n>> And then it broke.\n')).toEqual(['And then it broke.']);
  expect(texts('Transcript\n0:00\nHello there.\nChapter 2: The fix\n0:05\nWe fixed it.')).toEqual(['Hello there.', 'We fixed it.']);
});

test('뉴스 기사와 메일', () => {
  expect(texts('City Opens New Park Downtown\nBy Sarah Mitchell, Staff Reporter\nDecember 28, 2026 | 3 min read\n\nThe park opened on\nMonday. Kids love it.\n\n© 2026 Daily Herald.\nAll rights reserved.')).toEqual(['City Opens New Park Downtown', 'The park opened on Monday.', 'Kids love it.']);
  expect(texts('From: M W <m@example.com>\nSent: Monday\nTo: Tom\nSubject: Hi\n\n> Dear Tom,\n> How are you?\n\nSent from my iPhone')).toEqual(['Dear Tom, How are you?']);
  expect(texts('By the time we left, it was dark.\nMay I come in?')).toEqual(['By the time we left, it was dark.', 'May I come in?']);
});

test('같은 줄의 해석', () => {
  const memo = (raw: string) => parseScript(raw).sentences.map(s => [s.text, s.memo]);
  expect(memo("1. I'm running late. (늦을 것 같아)\n2. Break a leg!  행운을 빌어\n3) 이거 지금 할인중이에요 - this one is on sale\n4. Call it a day - 여기까지 하자")).toEqual([
    ["I'm running late.", '늦을 것 같아'], ['Break a leg!', '행운을 빌어'], ['this one is on sale', '이거 지금 할인중이에요'], ['Call it a day', '여기까지 하자'],
  ]);
  expect(memo('I love 김치 a lot.')).toEqual([['I love 김치 a lot.', undefined]]);
  expect(memo("A: Sit down.\n(Teacher's note: 억양 주의!)\nB: Thank you.")).toEqual([['Sit down.', "Teacher's note: 억양 주의!"], ['Thank you.', undefined]]);
});

test('가사는 줄 단위, 구두점 없는 말은 자연스러운 자리에서', () => {
  expect(texts("[Verse 1]\nyou said you'd call\naround at nine\n\n[Chorus]\nin the quiet sound\ni wait for you")).toEqual(["you said you'd call", 'around at nine', 'in the quiet sound', 'i wait for you']);
  const p = parseScript('so today i want to talk about how i prepared for the toefl speaking section and then what i did was record myself every day because it helps you hear your own mistakes');
  expect(p.noPunctuation).toBe(true);
  p.sentences.slice(0, -1).forEach(s => expect(s.text).not.toMatch(/ (?:the|i|and|to)$/));
});

test('약어·짧은 대사·쪽 번호', () => {
  expect(texts('It was funded by the U.S. Department of Labor. I work 15 hrs. per week in the U.S. The pay is fine.')).toEqual(['It was funded by the U.S. Department of Labor.', 'I work 15 hrs. per week in the U.S.', 'The pay is fine.']);
  expect(texts('p.1 Mina had a hat.\n- 2 -\np.2 "Yes! Thank you, Mr. Owl," said Mina. She ran.')).toEqual(['Mina had a hat.', '"Yes! Thank you, Mr. Owl," said Mina.', 'She ran.']);
});

test('고친 뒤에도 문장을 따라간다', () => {
  expect(mapSentences(['a b c d', 'p.2 The owl was kind', 'x y z', 'end'], ['The owl was kind', 'x y z', 'new one', 'end'])).toEqual([-1, 0, 1, 3]);
});
