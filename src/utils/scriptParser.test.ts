import { countJoins, parseScript, splitAtBreaks, mapSentences, splitSentences, suggestTitle, toEditableText, mergeRows, rebaseRows, splitRow, swapWord, timeKey, wordAs, toSentences } from './scriptParser';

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
  expect(parseScript(toEditableText(s), 'line', { editing: true, speakers: ['Anna', 'Ben'] }).sentences).toEqual(s);
});

test('효과음·화자 표시·머리말은 문장이 아니다', () => {
  expect(texts('1\n00:00:01,000 --> 00:00:02,000\n[keyboard typing]\n>> And then it broke.\n')).toEqual(['And then it broke.']);
  expect(texts('Transcript\n0:00\nHello there.\nChapter 2: The fix\n0:05\nWe fixed it.')).toEqual(['Hello there.', 'We fixed it.']);
});

test('뉴스 기사와 메일', () => {
  expect(texts('City Opens New Park Downtown\nBy Sarah Mitchell, Staff Reporter\nDecember 28, 2026 | 3 min read\n\nThe park opened on\nMonday. Kids love it.\n\n© 2026 Daily Herald.\nAll rights reserved.')).toEqual(['City Opens New Park Downtown', 'The park opened on Monday.', 'Kids love it.']);
  expect(texts('From: M W <m@example.com>\nSent: Monday\nTo: Tom\nSubject: Hi\n\n> Dear Tom,\n> How are you?\n\nSent from my iPhone')).toEqual(['Dear Tom,', 'How are you?']);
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

test('줄어든 말·B&B·E.U.·D.C.', () => {
  expect(texts("I haven't. My flight left. No, I can't. It is too late now.")).toEqual(["I haven't.", 'My flight left.', "No, I can't.", 'It is too late now.']);
  expect(texts('We ran a tiny B&B. The owner was kind. J. Smith came.')).toEqual(['We ran a tiny B&B.', 'The owner was kind.', 'J. Smith came.']);
  expect(texts('The U.S. and E.U. markets grew. Welcome to Washington, D.C. and the St. Regis.')).toEqual(['The U.S. and E.U. markets grew.', 'Welcome to Washington, D.C. and the St. Regis.']);
});

test('한글 꼬리표·번호·안내 줄', () => {
  expect(parseScript("① [억양] Excuse me!\n실례합니다!\n※ 숙제: 3번씩 따라 읽기\n② I'm late. [늦었어]").sentences.map(s => [s.text, s.memo])).toEqual([['Excuse me!', '실례합니다!'], ["I'm late.", '늦었어']]);
  expect(parseScript('"Hello, little one," said Ben. "Are you lost?"\n"안녕, 꼬마야." 벤이 말했어요. "길을 잃었니?"').sentences.map(s => s.memo)).toEqual(['"안녕, 꼬마야." 벤이 말했어요.', '"길을 잃었니?"']);
});

test('유튜브 챕터 제목과 여러 줄 자막', () => {
  expect(texts("Intro\n0:00\nGood morning.\n0:04\nLet us talk.\nWhy screens matter\n2 minutes, 5 seconds\n2:05\nThe problem is light.\n2:09\nTry it.\nShow less")).toEqual(['Good morning.', 'Let us talk.', 'Why screens matter', 'The problem is light.', 'Try it.']);
  expect(texts('0:00\nWe went to\nNew York City\n0:04\nand then to\nLos Angeles\n0:08\nto see my friend.')).toEqual(['We went to New York City and then to Los Angeles to see my friend.']);
});

test('구두점 없는 자막은 줄 끝에서 나눈다', () => {
  expect(texts("0:00\n[Music]\n0:04\nso today i want to show you how to greet a customer\n0:09\nfirst make eye contact and smile\n0:13\nthen say hi how can i help you\n0:18\nif they are just looking that is totally fine\n0:23\nlet me know if you need anything")).toHaveLength(5);
});

test('메일 인용·서명, 기자 줄, 자막 음악', () => {
  expect(texts('FW: Fwd: Your flat\nFrom: R G <r@example.com>\nTo: K\nSubject: Your flat\n\nHello Jin,\nThank you for\nyour reply.\n\nRobert Green\nTel. 555-010-7788\n\nOn Tue, Dec 22, 2026 at 4:41 PM Jin wrote:\n> My old mail.')).toEqual(['Hello Jin,', 'Thank you for your reply.']);
  expect(texts('City Opens Park\nBy Daniel Ortiz | Metro Desk\n\nThe park opened. Kids love it.')).toEqual(['City Opens Park', 'The park opened.', 'Kids love it.']);
  expect(parseScript('1\n00:00:01,000 --> 00:00:02,000\n♪ upbeat music ♪\n\n2\n00:00:03,000 --> 00:00:04,000\nMIKE: (sighs) Can you share your screen?').sentences.map(s => [s.speaker, s.text])).toEqual([['MIKE', 'Can you share your screen?']]);
  expect(texts('(Intro)\nhold me now\nunder the sky\n\n(Hook)\nwe run away\ntonight again')).toEqual(['hold me now', 'under the sky', 'we run away', 'tonight again']);
});

const shown = (raw: string) => parseScript(raw).rows.map(r => (r.off ? `~${r.text}` : r.text));

test('뺀 줄은 숨기지 않고, 읽을 내용은 빼지 않는다', () => {
  expect(shown('How old are you?\n22\nWhat year were you born?\n2004\nCool.')).toEqual(['How old are you?', '22', 'What year were you born?', '2004', 'Cool.']);
  expect(shown('Take this twice a day [after meals].\nWe land at [3 p.m.] today.\n[Honestly, it was fun.]')).toEqual(['Take this twice a day [after meals].', 'We land at [3 p.m.] today.', 'Honestly, it was fun.']);
  expect(shown('0:00\nWe packed the car at dawn.\n0:04\nMy brother forgot the map.\nTypical Kevin\n0:08\nSo we drove north anyway.\nShow less')).toEqual(['We packed the car at dawn.', 'My brother forgot the map.', 'Typical Kevin', 'So we drove north anyway.', '~Show less']);
  expect(shown('We were tired.\nOn Christmas morning my granddaughter wrote:\nI miss you.\n- 3 -\nWe cried.')).toEqual(['We were tired.', 'On Christmas morning my granddaughter wrote:', 'I miss you.', '~- 3 -', 'We cried.']);
});

test('따로 쓴 줄은 앞뒤 문장과 합치지 않는다', () => {
  expect(shown('Night Buses to Return on Route 14\nHannah Cho, Transport Correspondent\n\nNight bus service on Route 14 will return on Monday after a three-year break.\nImage source, Getty Images\nImage caption, A bus waits at Central Station\n\nRead more: Council budget explained\nThe transit agency will review the service in six months.')).toEqual([
    'Night Buses to Return on Route 14', 'Hannah Cho, Transport Correspondent', 'Night bus service on Route 14 will return on Monday after a three-year break.', 'Image source, Getty Images', 'Image caption, A bus waits at Central Station', 'Read more: Council budget explained', 'The transit agency will review the service in six months.']);
  expect(shown('Thank you for your kind reply. My daughter\nhelped me write this letter, and we hope that\nJinsoo will visit us in the spring.')).toEqual(['Thank you for your kind reply.', 'My daughter helped me write this letter, and we hope that Jinsoo will visit us in the spring.']);
  expect(shown('we open at nine every day\nplease wait to be seated\nno outside food or drinks\nask us about the daily special')).toHaveLength(4);
});

test('수업 자료', () => {
  const p = parseScript("■ 7주차 – 병원 영어 ■\n[워밍업]\n1) What seems to be the problem? (어디가 불편하세요?)\n2) I have a sore throat. / 목이 아파요\nDoctor: Any allergies?\nPatient: No.\nPatient: OK (고개 끄덕이며)\n* 중요: take medicine = 약을 먹다\nQ: What's your temperature?\nA: 38.5\nVocabulary\nsore 아픈\nfever 열\n★ Review ★\nGet well soon!!");
  expect(p.rows.filter(r => r.off).map(r => r.text)).toEqual(['■ 7주차 – 병원 영어 ■', '[워밍업]']);
  expect(p.sentences.map(s => [s.speaker, s.text, s.memo])).toEqual([
    [undefined, 'What seems to be the problem?', '어디가 불편하세요?'], [undefined, 'I have a sore throat.', '목이 아파요'], ['Doctor', 'Any allergies?', undefined], ['Patient', 'No.', undefined],
    ['Patient', 'OK', '고개 끄덕이며'], [undefined, 'take medicine', '약을 먹다'], ['Q', "What's your temperature?", undefined], ['A', '38.5', undefined], [undefined, 'Vocabulary', undefined],
    [undefined, 'sore', '아픈'], [undefined, 'fever', '열'], [undefined, '★ Review ★', undefined], [undefined, 'Get well soon!!', undefined]]);
});

test('화자 표시는 그 줄에만', () => {
  const who = (raw: string) => parseScript(raw).sentences.map(s => [s.speaker, s.text]);
  expect(who('Q: Why now?\nA: Because we are No. 1.\nChorus members will join us at 5 p.m. Please stay.\nNote: parking is free after 6 p.m.\nThank you.')).toEqual([['Q', 'Why now?'], ['A', 'Because we are No. 1.'], [undefined, 'Chorus members will join us at 5 p.m.'], [undefined, 'Please stay.'], [undefined, 'Note: parking is free after 6 p.m.'], [undefined, 'Thank you.']]);
  expect(who('Q. What about you?\nA. I got a C. Music helps me too.')).toEqual([['Q', 'What about you?'], ['A', 'I got a C.'], ['A', 'Music helps me too.']]);
  expect(who("1\n00:00:02,600 --> 00:00:05,000\nSARAH: Morning, everyone.\nLet's start.\n\n2\n00:00:05,100 --> 00:00:08,000\nThe API (the old one) still fails on\nFriday.")).toEqual([['SARAH', 'Morning, everyone.'], [undefined, "Let's start."], [undefined, 'The API (the old one) still fails on Friday.']]);
});

test('말 중간에서 끊긴 자동 자막', () => {
  const raw = "0:00\nhey everyone welcome back to the channel\n0:03\ntoday we're going to talk about how to\n0:06\nhandle a complaint from a customer the\n0:09\nfirst thing you want to do is just listen\n0:12\ndon't interrupt them even if you think\n0:15\nthey're wrong once they're done you can\n0:18\nsay i'm really sorry about that let me\n0:21\nsee what i can do for you and then\n0:24\noffer a refund or a replacement\n0:27\n[Music]\n0:30\nthanks so much for watching\n0:33\nsee you next time";
  const p = texts(raw);
  p.forEach(x => { expect(x.split(' ').length).toBeLessThanOrEqual(18); expect(x).not.toMatch(/ (?:the|can|me|then|to)$/); });
  expect(p.join(' ')).toBe(raw.split('\n').filter(l => !/^(?:\d|\[)/.test(l)).join(' ')); // 빠진 말 없음
});

test('가사 머리표와 괄호 가사', () => {
  expect(shown("(Verse 1)\nstreetlights hum a lazy tune\n(but you don't call)\n\nPre-Chorus\nand i keep waiting\n\n(Chorus) x2\nstay with me (stay with me)\n\nOutro:\n(oh oh oh)\ngoodbye")).toEqual(['~(Verse 1)', 'streetlights hum a lazy tune', "(but you don't call)", '~Pre-Chorus', 'and i keep waiting', '~(Chorus) x2', 'stay with me (stay with me)', '~Outro:', '(oh oh oh)', 'goodbye']);
});

test('저장한 대본을 고칠 때는 아무것도 빼지 않는다', () => {
  const raw = '22\nIntro\n[Picture]\nSARAH: Hi.\nNote: ok.';
  expect(parseScript(raw, 'line', { editing: true, speakers: ['SARAH'] }).sentences.map(s => s.text)).toEqual(['22', 'Intro', '[Picture]', 'Hi.', 'Note: ok.']);
});

test('일정 줄과 문장 속 대괄호는 남긴다', () => {
  expect(shown('Here is the schedule:\nMay 3 - arrive in Seoul\nMay 5 - play golf\nPlease turn off [or silence] your phone.\nI love [music] class.\nDecember 28, 2026 | 3 min read\nThis email and any attachments are confidential.')).toEqual(['Here is the schedule:', 'May 3 - arrive in Seoul', 'May 5 - play golf', 'Please turn off [or silence] your phone.', 'I love [music] class.', '~December 28, 2026 | 3 min read', '~This email and any attachments are confidential.']);
});

test('글을 고쳐도 손으로 나누고 합치고 뺀 것은 남는다', () => {
  const rows = (raw: string) => parseScript(raw).rows;
  const show = (x: { text: string; off?: boolean }[]) => x.map(q => (q.off ? `~${q.text}` : q.text));
  const base = rows('One is here. Two is here. Three is here. Four is here. Five is here.');
  let e = mergeRows(base, 0, 1);                    // One+Two
  e = splitRow(e, 1, 2);                            // Three is / here.
  e = e.map(x => (x.text === 'Four is here.' ? { ...x, off: true } : x));
  expect(show(e)).toEqual(['One is here. Two is here.', 'Three is', 'here.', '~Four is here.', 'Five is here.']);
  const typed = rebaseRows(base, e, rows('Zero is here. One is here. Two is here. Three is here. Four is here! Five is here. Thanks.'));
  expect(show(typed.rows)).toEqual(['Zero is here.', 'One is here. Two is here.', 'Three is', 'here.', '~Four is here!', 'Five is here.', 'Thanks.']);
  expect(typed.lost).toBe(0);
  const changed = rebaseRows(base, e, rows('One was here. Two is here. Three is here. Four is here. Five is here.'));
  expect(show(changed.rows)).toEqual(['One was here.', 'Two is here.', 'Three is', 'here.', '~Four is here.', 'Five is here.']);
  expect(changed.lost).toBe(1);
  // 한 번 옮긴 뒤 다시 옮겨도 자리가 맞는다
  expect(show(rebaseRows(rows('Zero is here. One is here. Two is here. Three is here. Four is here! Five is here. Thanks.'), typed.rows, base).rows)).toEqual(show(e));
});

test('합쳤다가 같은 자리에서 나누면 해석이 돌아온다', () => {
  const base = parseScript('A dog ran up.\n개가 달려왔어요.\n"Woof!"\n"멍!"').rows;
  const back = splitRow(mergeRows(base, 0, 1), 0, 4);
  expect(back.map(x => [x.text, x.memo])).toEqual([['A dog ran up.', '개가 달려왔어요.'], ['"Woof!"', '"멍!"']]);
});

test('숫자로 시작하는 해석과 확인란', () => {
  const memo = (raw: string) => parseScript(raw).sentences.map(q => [q.text, q.memo]);
  const two = [['The meeting is at two.', '2시에 회의예요']];
  expect(memo('The meeting is at two.  2시에 회의예요')).toEqual(two);
  expect(memo('The meeting is at two. 2시에 회의예요')).toEqual(two);
  expect(memo('The meeting is at two. (2시에 회의예요)')).toEqual(two);
  expect(memo('The meeting is at two - 2시에 회의예요')).toEqual([['The meeting is at two', '2시에 회의예요']]);
  expect(memo("I'd like to book a table for four.  4명 자리 예약하고 싶어요")).toEqual([["I'd like to book a table for four.", '4명 자리 예약하고 싶어요']]);
  expect(memo('Good night.\n잘 자요\n숙제: 3번 읽기\n엄마 확인 (   )')).toEqual([['Good night.', '잘 자요']]);
});

test('초대장 항목과 마침표가 드문 자막', () => {
  expect(parseScript('Date: May 3\nTime: 2 p.m.\nPlace: Seoul').sentences.map(q => [q.speaker, q.text])).toEqual([[undefined, 'Date: May 3'], [undefined, 'Time: 2 p.m.'], [undefined, 'Place: Seoul']]);
  const p = texts('0:00\nHello everyone.\n0:02\nso today i want to show you my morning\n0:05\nfirst i wake up at six and drink water\n0:09\nthen i go for a short walk outside\n0:13\nafter that i make breakfast for my kids\n0:17\nand we talk about the day');
  expect(p).toEqual(['Hello everyone.', 'so today i want to show you my morning', 'first i wake up at six and drink water', 'then i go for a short walk outside', 'after that i make breakfast for my kids', 'and we talk about the day']);
});

test('대문자로 시작하는 공지 줄', () => {
  expect(shown('가게 공지\nThank you for shopping with us\nShare this with your friends\nSubscribe to our monthly box and save ten percent\nRead the label before you wash it\nAll sales are final\nSign up at the counter today!')).toEqual(['~가게 공지', 'Thank you for shopping with us', 'Share this with your friends', 'Subscribe to our monthly box and save ten percent', 'Read the label before you wash it', 'All sales are final', 'Sign up at the counter today!']);
});

test('화살표 해석, 합계, 방 번호', () => {
  const memo = (raw: string) => parseScript(raw).sentences.map(q => [q.text, q.memo]);
  expect(memo('Half off today. → 50% 할인')).toEqual([['Half off today.', '50% 할인']]);
  expect(memo('Half off today! → 50% 할인')).toEqual([['Half off today!', '50% 할인']]);
  expect(memo('The meeting is at two → 2시에 회의예요')).toEqual([['The meeting is at two', '2시에 회의예요']]);
  expect(memo('Half off today. 50% 할인')).toEqual([['Half off today.', '50% 할인']]);
  expect(texts('Total: $20.50\nTotal: $3.00')).toEqual(['Total: $20.50', 'Total: $3.00']);
  expect(texts('Pick up your badge in Rm. 204. Then come back.')).toEqual(['Pick up your badge in Rm. 204.', 'Then come back.']);
});

test('일부러 줄을 바꾼 가사와 문자 메시지', () => {
  expect(texts('hey hey we\'re not done yet\n(not done yet)\n\nthe city\'s loud but i\'m louder\nooh-ooh, ooh-ooh\n1, 2, 3, go!\ni said "stay" you said "maybe"\nfade out'))
    .toEqual(["hey hey we're not done yet", '(not done yet)', "the city's loud but i'm louder", 'ooh-ooh, ooh-ooh', '1, 2, 3, go!', 'i said "stay" you said "maybe"', 'fade out']);
  expect(texts("Hi! Thanks for your message.\nWe open at 9:00 and close at 6:30 on weekdays\nSunday hours: 10:00 - 4:00\nNote: we are closed on public holidays.\n2 for $5 this week only!!\nyour cake will be ready by 3 pm tomorrow 🎂\nCall us at 010-1234-5678 if anything changes\nBest,\nMin's Bakery"))
    .toEqual(['Hi!', 'Thanks for your message.', 'We open at 9:00 and close at 6:30 on weekdays', 'Sunday hours: 10:00 - 4:00', 'Note: we are closed on public holidays.', '2 for $5 this week only!!', 'your cake will be ready by 3 pm tomorrow 🎂', 'Call us at 010-1234-5678 if anything changes', 'Best,', "Min's Bakery"]);
  // 폭에 맞춰 접힌 글은 그대로 잇는다
  expect(texts('The big brown\ndog ran up the\nhill and sat down.\nLily saw the\nred ball by\nthe old tree.')).toEqual(['The big brown dog ran up the hill and sat down.', 'Lily saw the red ball by the old tree.']);
  expect(texts('The new ferry line that opened\nlast week carried more people\nthan the city had expected, and\nmany riders said they waited an\nhour. City staff promised extra\nboats before summer.')).toHaveLength(2);
});

test('한글 줄을 앞 문장과 합치면 해석이 되고, 뺀 줄은 두 번 나오지 않는다', () => {
  const m = mergeRows([{ text: 'Half off today.' }, { text: '→ 오십 퍼센트 할인' }, { text: 'Come in.' }], 0, 1);
  expect(m.map(q => [q.text, q.memo])).toEqual([['Half off today.', '오십 퍼센트 할인'], ['Come in.', undefined]]);
  const base = [{ text: 'It had the mitten.' }, { text: '[Picture]', off: true }, { text: '"Good boy, Max!" Lily said.' }, { text: 'Bye now.' }];
  const back = splitRow(mergeRows(base, 0, 2), 0, 4);
  expect(back.map(q => q.text)).toEqual(base.map(q => q.text));
  const after = [...base.slice(0, 3), { text: 'Bye for now.' }];
  expect(rebaseRows(base, back, after).rows.map(q => q.text)).toEqual(after.map(q => q.text));
});

test('접힌 줄은 잇고, 가사·목록·일정은 줄마다 나눈다 (한쪽을 고치다 다른 쪽을 깨지 않기)', () => {
  const schedule = ['Here is the schedule:', 'May 3 - arrive in Seoul', 'May 5 - play golf', 'May 9 - fly home'];
  expect(texts(`My knee is much\nbetter now, so I can walk for an hour without any\nproblem.\n${schedule.join('\n')}`))
    .toEqual(['My knee is much better now, so I can walk for an hour without any problem.', ...schedule]);
  expect(texts("Welcome to our shop. We are glad that you\ncame today.\n\nToday's specials\ngarlic bread\ntomato soup with basil\niced lemon tea\n\nPlease ask our staff if you have any\nfood allergies."))
    .toEqual(['Welcome to our shop.', 'We are glad that you came today.', "Today's specials", 'garlic bread', 'tomato soup with basil', 'iced lemon tea', 'Please ask our staff if you have any food allergies.']);
  expect(texts("woah, woah\nDon't you know? I tried.\nwe drove all night to the sea\nand never said a word\n\nWhat if we stay?\nwhat if we stay\nstay, stay, stay!\nradio's playing our song.\nuntil the battery dies"))
    .toEqual(['woah, woah', "Don't you know?", 'I tried.', 'we drove all night to the sea', 'and never said a word', 'What if we stay?', 'what if we stay', 'stay, stay, stay!', "radio's playing our song.", 'until the battery dies']);
  expect(texts("0:00\nHi, I'm Jo.\n0:16\nThree things to try:\ngo twice a week\npack your bag at night\n0:22\nstop after forty minutes\n0:26\nI did this for a year and, honestly, it\n0:30\nworked better than any program I paid for."))
    .toEqual(["Hi, I'm Jo.", 'Three things to try:', 'go twice a week', 'pack your bag at night', 'stop after forty minutes', 'I did this for a year and, honestly, it worked better than any program I paid for.']);
});

test('해석 앞 화살표를 남기지 않는다', () => {
  expect(parseScript('It takes 5 min. ▶ 5분 걸려요\nHalf off today.\n→ 50% 할인').sentences.map(q => [q.text, q.memo])).toEqual([['It takes 5 min.', '5분 걸려요'], ['Half off today.', '50% 할인']]);
  expect(texts('We went hiking Mt. Halla.')).toEqual(['We went hiking Mt. Halla.']);
});

test('가사 머리말이 있으면 줄마다 나누고, 이어 붙인 줄은 수를 알려 준다', () => {
  expect(texts('Verse\nMama said, "Slow down."\ni never do\nrunning red lights, chasing you\nbut who\'s counting?\nnot me,\nnot tonight.\nOutro\nsee ya'))
    .toEqual(['Mama said, "Slow down."', 'i never do', 'running red lights, chasing you', "but who's counting?", 'not me,', 'not tonight.', 'see ya']);
  const order = parseScript('Just to confirm, your order will be ready on\nFriday afternoon. I will ask my brother\nMichael to drop it off at your office on\nMain Street around 3 p.m. if that works.\n\nYour order\n2 chocolate cakes\na dozen croissants\none sourdough loaf');
  expect(order.sentences.map(q => q.text)).toEqual(['Just to confirm, your order will be ready on Friday afternoon.', 'I will ask my brother Michael to drop it off at your office on Main Street around 3 p.m. if that works.', 'Your order', '2 chocolate cakes', 'a dozen croissants', 'one sourdough loaf']);
  expect(countJoins(order.rows)).toBe(3);
  expect(parseScript('across from  ~의 맞은편\nlook for ~을 찾다').sentences.map(q => [q.text, q.memo])).toEqual([['across from', '~의 맞은편'], ['look for', '~을 찾다']]);
});

test('접힌 줄의 단서와 줄바꿈대로 나누기', () => {
  expect(texts('I live in a small city near\nSeoul with my parents.')).toEqual(['I live in a small city near Seoul with my parents.']);
  expect(texts('I like it and thats the main reason i support it\nThat\'s my opinion.')).toEqual(['I like it and thats the main reason i support it', "That's my opinion."]);
  expect(texts('Feed the cat twice a day please\nShe likes the fish flavor.')).toHaveLength(2);
  expect(parseScript('next to\nbetween A and B\nfree on\nhow about\nA: Sorry, I have to visit my grandmother in\nDaegu. How about Sunday?\nB: Great. See you then.').sentences.map(q => q.text))
    .toEqual(['next to', 'between A and B', 'free on', 'how about', 'Sorry, I have to visit my grandmother in Daegu.', 'How about Sunday?', 'Great.', 'See you then.']);
  const order = parseScript('Just to confirm, your order will be ready on\nFriday afternoon. I will ask my brother\nMichael to drop it off at your office.\n\nLet me know if you want to add anything else\nThanks\nMin');
  expect(order.sentences.map(q => q.text)).toEqual(['Just to confirm, your order will be ready on Friday afternoon.', 'I will ask my brother Michael to drop it off at your office.', 'Let me know if you want to add anything else', 'Thanks', 'Min']);
  expect(countJoins(parseScript('Skywatchers may see a\nbright comet this week.\n"What a chance," Dr.\nPatel said.').rows)).toBe(2);
  const { rows } = parseScript('Mama said, "Slow down."\ni never do\nrunning red lights, chasing you\nbut who\'s counting?');
  expect(splitAtBreaks(rows, 1).map(q => q.text)).toEqual(['Mama said, "Slow down."', 'i never do', 'running red lights, chasing you', "but who's counting?"]);
});

test('접혀 넘어온 전화번호, 섞인 자막, 나눈 뒤의 수정', () => {
  expect(shown('For urgent orders, text Mike at\n555-0188.')).toEqual(['For urgent orders, text Mike at 555-0188.']);
  expect(shown('See you soon.\nMike\n010-1234-5678')).toContain('~010-1234-5678');
  const mixed = texts('I think online classes are useful. You can replay them.\nso um like i said before the main thing is time because you dont have to commute and you can study at home in your pajamas which is honestly great\nThat\'s why I prefer them.\nThank you.');
  expect(mixed.slice(-2)).toEqual(["That's why I prefer them.", 'Thank you.']);
  expect(Math.max(...mixed.map(q => q.split(' ').length))).toBeLessThanOrEqual(20);
  const before = parseScript('We are done.\nThe database was slow and\nthe team checked it until\nit recovered.').rows;
  const after = parseScript('We are done.\nThe database was slow and\nthe team checked it until\nit came back.').rows;
  const split = splitAtBreaks(before, 1);
  expect(countJoins(before)).toBe(2);
  expect(countJoins(split)).toBe(0);
  expect(rebaseRows(before, split, after)).toMatchObject({ lost: 0, rows: [{ text: 'We are done.' }, { text: 'The database was slow and' }, { text: 'the team checked it until' }, { text: 'it came back.' }] });
});

test('접혀서 넘어온 숫자를 지우거나 끊지 않는다', () => {
  expect(shown('My birthday is on May\n5. I will be ten years old.')).toEqual(['My birthday is on May 5.', 'I will be ten years old.']);
  expect(shown('The party is on June\n12. Bring a gift.\nMy room number is\n304. See you there.')).toEqual(['The party is on June 12.', 'Bring a gift.', 'My room number is 304.', 'See you there.']);
  expect(shown('Call the on-call phone at +1\n(415) 555-\n0137 right away.')).toEqual(['Call the on-call phone at +1 (415) 555-0137 right away.']);
  expect(shown('The tickets cost\n£8. Come early.')).toEqual(['The tickets cost £8.', 'Come early.']);
  expect(shown('The budget is $1,\n200 for this quarter.')).toEqual(['The budget is $1,200 for this quarter.']);
  expect(shown('Things to do\n1. Call Mom')).toEqual(['Things to do', 'Call Mom']);
  expect(shown('Steps\n4. Mix it\n5. Bake it')).toEqual(['Steps', 'Mix it', 'Bake it']);
  expect(shown('TOEFL Speaking Task 2 - Dorm policy\nThe woman disagrees with the new rule.')).toEqual(['TOEFL Speaking Task 2 - Dorm policy', 'The woman disagrees with the new rule.']);
});

test('나눈 문장의 위치와 합친 문장의 줄바꿈', () => {
  expect(mapSentences(['Hello.', 'You have to walk for like five minutes my tips', 'Bye.'], ['Hello.', 'You have to', 'walk for like five minutes', 'my tips', 'Bye.'])).toEqual([0, 1, 4]);
  const { rows } = parseScript('We are done.\nThe database was slow and\nthe team checked it.');
  const merged = mergeRows(rows, 0, 1);
  expect(merged[0].breaks).toEqual([8]);
  expect(splitAtBreaks(merged, 0).map(q => q.text)).toEqual(['We are done. The database was slow and', 'the team checked it.']);
});

// 같은 글을 여러 폭으로 접어도 낱말이 빠지지 않고 거의 같은 문장이 나와야 한다
const samples = [
  
"Hello Jin, thank you for your message. Please call us at 010-1234-5678 before Friday, May 7, 2027 if anything changes. Our office is in Rm. 204 on the 3rd floor. The tickets cost $1,200 for 4 people, and kids under 12 are free. We open at 9:30 a.m. and close at 6 p.m. every day.",
  "My birthday is on May 5. I will be 10 years old. My room number is 304. See you there at 3:30. Bring 2 bags and 15 cards. Send a note to kim@example.com or visit https://example.com/help for details. Thanks for reading this far.",
  "Dr. Smith moved to the U.S. in 1999. He met Mr. Lee on March 3, 2001 in Seoul. They sold 2,000 books at £8.50 each. By 2010 it was over. \"What a year,\" said Lee. \"I will never forget it.\" The office at 45 Hill St. closed on Dec. 31.",
  "If the server goes down again, call the on-call phone at +1 (415) 555-0137 right away. We will move the release from March 3 to April 10. The date is April 10, not March 10. Note: the budget is up 5% to $24,000. Page 7 has more. Read p. 12 too.",
  "I live in a small city near Seoul with my parents. On Monday I met my brother Michael and his friend Anna at Mario's Cafe. A man came in. He asked for two coffees - one hot, one iced. We talked until 11:45 and then I went home by bus No. 7.",
];
const wrapText = (t: string, width: number) => t.split(' ').reduce((out: string[], w) => {
  const line = out[out.length - 1];
  if (line && `${line} ${w}`.length > width) return [...out, w];
  return [...out.slice(0, -1), line ? `${line} ${w}` : w];
}, ['']).join('\n');

test('어떤 폭으로 접힌 글에서도 내용을 빼지 않는다', () => {
  let same = 0; let total = 0;
  samples.forEach(sample => {
    const whole = texts(sample);
    for (let width = 14; width <= 80; width++) {
      const { rows } = parseScript(wrapText(sample, width));
      expect(rows.filter(r => r.off)).toEqual([]);
      expect(rows.map(r => (r.speaker ? `${r.speaker}:` : '') + r.text).join('').replace(/\s/g, '')).toBe(sample.replace(/\s/g, ''));
      if (width < 30) continue;
      total += whole.length;
      same += whole.filter(x => rows.some(r => r.text === x)).length;
    }
  });
  expect(same / total).toBeGreaterThan(0.99);
});

test('낱말이나 숫자 가운데서 바뀐 줄을 잇는다', () => {
  expect(shown('The meeting is at 10:\n30. See you there.')).toEqual(['The meeting is at 10:30.', 'See you there.']);
  expect(shown('That comes to $24.\n50 with tax.')).toEqual(['That comes to $24.50 with tax.']);
  expect(shown('Prices rose 2.\n5 percent.')).toEqual(['Prices rose 2.5 percent.']);
  expect(shown('We ship on 12/\n03 at noon.')).toEqual(['We ship on 12/03 at noon.']);
  expect(shown('Please read the infor-\nmation pack before our meet-\ning on Friday.\nIt is a well-\nknown problem.')).toEqual(['Please read the information pack before our meeting on Friday.', 'It is a well-known problem.']);
  expect(shown('My sister now lives at 15 Oak\nStreet near the old station.')).toEqual(['My sister now lives at 15 Oak Street near the old station.']);
  expect(shown('I saw room 3.\n5 people came.')).toEqual(['I saw room 3.', '5 people came.']);
});

test('글 끝의 번호 목록이 앞의 접힌 줄을 막지 않는다', () => {
  expect(shown('Mom bought two\napples and ten\noranges. They cost three\ndollars - not too\nmuch!\n1. apple 사과\n2. orange 오렌지')).toEqual(['Mom bought two apples and ten oranges.', 'They cost three dollars - not too much!', 'apple', 'orange']);
});

test('구두점과 빈칸 어디에서 줄이 바뀌어도 내용을 빼지 않는다', () => {
  const squash = (s: string) => s.replace(/\s/g, '');
  samples.forEach(sample => {
    for (let i = 1; i < sample.length - 1; i++) {
      const space = sample[i] === ' ';
      if (!space && (!/[-:.,/]/.test(sample[i]) || !/[A-Za-z0-9]/.test(sample[i + 1]) || /https?:|@/.test(sample.slice(Math.max(0, i - 20), i + 20)))) continue;
      const { rows } = parseScript(`${sample.slice(0, space ? i : i + 1)}\n${sample.slice(i + 1)}`);
      expect(rows.filter(r => r.off)).toEqual([]);
      expect(squash(rows.map(r => r.text).join(''))).toBe(squash(sample));
    }
  });
});

test('줄 끝 하이픈은 지우고, 하이픈을 쓰는 낱말은 남긴다', () => {
  const join = (w: string) => { const k = w.indexOf('-') + 1; return shown(`We saw the ${w.slice(0, k)}\n${w.slice(k)} here today.`)[0].slice(11, -12); };
  ['after-noon', 'sub-marine', 'sav-ings', 're-turn', 'de-velopment', 'Grand-pa', 'dead-line', 'with-in', 'com-puters', 'on-line', 'birth-day', 'part-ner', 'high-er'].forEach(w => expect(join(w)).toBe(w.replace('-', '')));
  ['well-known', 'long-term', 'user-friendly', 'gluten-free', 'check-in', 'e-mail', 'part-time', 'ice-cold', 'on-call', 'up-to-date', 'oh-oh', 'T-shirt', 'twenty-five', 'mid-January'].forEach(w => expect(join(w)).toBe(w));
  expect(shown('I was going to-\nand then he left.')).toEqual(['I was going to- and then he left.']);
  expect(parseScript('One windy after-\nnoon, he left.').hyphenated).toEqual([{ head: 'after-', hyphen: 'after-noon', solid: 'afternoon', kept: false }]);
});

test('주소와 줄임말 뒤의 숫자를 바꾸거나 지우지 않는다', () => {
  expect(shown('Send it to maria.lopez@\nsunnybakery.com when ready.')).toEqual(['Send it to maria.lopez@sunnybakery.com when ready.']);
  expect(shown('Visit www.\ncoupang.com or mail help@shop\n.com today.')).toEqual(['Visit www.coupang.com or mail help@shop.com today.']);
  expect(shown('Read https://example.com/guides/\ndeployment today.')).toEqual(['Read https://example.com/guides/deployment today.']);
  expect(shown('Go to www.example.com.\nThen call me.')).toEqual(['Go to www.example.com.', 'Then call me.']);
  expect(shown('The deadline is on Mar.\n3. Details follow.')).toEqual(['The deadline is on Mar. 3.', 'Details follow.']);
  expect(shown('She is ranked No.\n1. We are proud.')).toEqual(['She is ranked No. 1.', 'We are proud.']);
  expect(shown('Please write to us at 221 Maple\nStreet, Apt. 4, Concord, New\nHampshire 03301.\n3 - 4 people\n5 cars\n6 bikes')[0]).toContain('221 Maple Street, Apt. 4, Concord, New Hampshire 03301.');
});

test('자막 형식이 달라도 시간 표시만 지우고 내용은 남긴다', () => {
  const time = (i: number) => `${Math.floor(i / 20)}:${String((i * 3) % 60).padStart(2, '0')}`;
  const cue = (i: number) => `00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:59,000`;
  const squash = (s: string) => s.replace(/[\s-]/g, '');
  samples.forEach(sample => [16, 22, 28, 40, 55].forEach(width => {
    const cut = wrapText(sample, width).split('\n');
    [
      cut.map((l, i) => `${time(i)}\n${l}`).join('\n'),
      cut.map((l, i) => `${time(i)} ${l}`).join('\n'),
      cut.map((l, i) => `${i + 1}\n${cue(i)}\n${l}`).join('\n\n'),
    ].forEach(input => {
      const { rows } = parseScript(input);
      expect(rows.filter(r => r.off)).toEqual([]);
      expect(squash(rows.map(r => (r.speaker ? `${r.speaker}:` : '') + r.text).join(''))).toBe(squash(sample));
    });
  }));
  expect(shown('0:18\nit is a 20-\n0:21\nminute job.\n0:24\nThanks.')).toEqual(['it is a 20-minute job.', 'Thanks.']);
});

test('말이 끊긴 줄표와 대사 속 시각', () => {
  expect(shown("0:01\nListen to me-\n0:03\nplease don't hang up.")).toEqual(["Listen to me- please don't hang up."]);
  expect(shown("Listen to me-\nplease don't hang up.")).toEqual(["Listen to me- please don't hang up."]);
  expect(shown('0:01\nif you only knew what I-\n0:03\nnever mind.')).toEqual(['if you only knew what I- never mind.']);
  expect(shown('0:00\nso our shop opens at\n0:04\n7:30\n0:07\nand closes at nine').join(' ')).toBe('so our shop opens at 7:30 and closes at nine');
  expect(shown('0:00\nhello\n0:04\n0:05\nyou there\n0:07\nand bye').join(' ')).toBe('hello you there and bye');
  expect(shown("We're open Mon.-Fri. from 7 a.m. to noon.")).toEqual(["We're open Mon.-Fri. from 7 a.m. to noon."]);
  expect(shown('Dear students,\nThank you for coming today.')).toEqual(['Dear students,', 'Thank you for coming today.']);
});

test('이은 낱말의 모양을 바꾼다', () => {
  expect(swapWord([{ text: 'An icecream, icecreams.' }], 'icecream', 'ice-cream')[0].text).toBe('An ice-cream, icecreams.');
  expect(shown('My house-\nboat is old. The houseboat sank.')).toEqual(['My houseboat is old.', 'The houseboat sank.']);
});

test('시간표의 시각은 남기고 자막의 시간 표시만 지운다', () => {
  const table = 'Saturday class schedule\n9:00\nWarm-up questions\n10:30\nRole play: at the airport';
  expect(shown(table)).toEqual(['Saturday class schedule', '9:00 Warm-up questions', '10:30 Role play: at the airport']);
  expect(parseScript(table, 'auto', { times: 'strip' }).rows.map(r => r.text)).toEqual(['Saturday class schedule', 'Warm-up questions', 'Role play: at the airport']);
  expect(shown('The library will open at\n9:00\non weekdays and at\n10:30\non Saturdays.')).toEqual(['The library will open at 9:00 on weekdays and at 10:30 on Saturdays.']);
  expect(shown('0:05\nso we went\n0:10\nto the sea\n0:15\ntoday')).toEqual(['so we went to the sea today']);
  expect(shown('12:05\nso we went home\n12:09\nand slept')).toEqual(['so we went home and slept']);
  expect(parseScript('12:05\nso we went home', 'auto').timed).toBe(false);
});

test('흔한 낱말끼리는 하이픈을 남기고, 한 줄에 한 문장에서는 줄을 잇지 않는다', () => {
  expect(shown('We had a little get-\ntogether today.')).toEqual(['We had a little get-together today.']);
  expect(shown('We ate a big break-\nfast today.')).toEqual(['We ate a big breakfast today.']);
  expect(shown('i tried to call you but-\nbut the line was dead')).toEqual(['i tried to call you but-', 'but the line was dead']);
  expect(parseScript('one infor-\nmation two', 'line').rows.map(r => r.text)).toEqual(['one infor-', 'mation two']);
  expect(shown('See README.\nmd and class.sunny\n.com today.')).toEqual(['See README.md and class.sunny.com today.']);
});

test('시간표가 섞인 글에서도 낱말을 잇고 일정을 나눈다', () => {
  const items = ['9:00 Warm-up questions', '10:30 Role play at the airport', '11:45 Wrap-up and homework'];
  const squash = (x: string) => x.replace(/\s/g, '');
  samples.forEach(sample => [18, 24, 33, 47, 60, 68, 80].forEach(width => [items.join('\n'), items.map(x => x.replace(' ', '\n')).join('\n')].forEach(table => {
    const { rows } = parseScript(`Class news\n${table}\n\n${wrapText(sample, width)}`);
    expect(rows.filter(r => r.off)).toEqual([]);
    expect(squash(rows.map(r => (r.speaker ? `${r.speaker}:` : '') + r.text).join(''))).toBe(squash(`Class news${items.join('')}${sample}`));
  })));
  const plan = '9:00 - 9:20 Small talk about your week-\nend\n9:20 - 9:50 Role play: at the air-\nport';
  expect(shown(plan)).toEqual(['9:00 - 9:20 Small talk about your weekend', '9:20 - 9:50 Role play: at the airport']);
  expect(parseScript(plan, 'auto', { times: 'strip' }).rows.map(r => r.text)).toEqual(['Small talk about your weekend', 'Role play: at the airport']);
  expect(shown('0:00\nso we\n0:03\n6:00 head home\n0:06\nand sleep').join(' ')).toBe('so we 6:00 head home and sleep');
  expect(timeKey('9:00 A\n10:30 B')).not.toBe(timeKey('7:00 A\n8:30 B'));
});

test('하이픈에서 잘린 문장을 합치고, 낱말을 띄어 쓰게 바꿔도 줄바꿈 자리가 맞는다', () => {
  const merged = mergeRows([{ text: 'about your week-' }, { text: 'end was fun and good', breaks: [2] }], 0, 1);
  expect(merged[0]).toMatchObject({ text: 'about your weekend was fun and good', breaks: [4] });
  expect(splitAtBreaks(merged, 0).map(r => r.text)).toEqual(['about your weekend was', 'fun and good']);
  expect(swapWord([{ text: 'the meetingnobody noticed it', breaks: [2] }], 'meetingnobody', wordAs({ head: 'meeting-', hyphen: 'meeting-nobody', solid: 'meetingnobody', kept: false }, 'apart'))[0]).toMatchObject({ breaks: [3] });
  const roll = { head: 'roll-', hyphen: 'roll-back', solid: 'rollback', kept: false };
  const apart = swapWord([{ text: 'the rollback plan can roll back' }], 'rollback', wordAs(roll, 'apart'));
  expect(toSentences(apart)[0].text).toBe('the roll back plan can roll back');
  expect(swapWord(apart, wordAs(roll, 'apart'), 'rollback')[0].text).toBe('the rollback plan can roll back');
});

test('일정 속 시각과 문장 속 시각, 시간 범위, 메일 서명', () => {
  const strip = (t: string) => parseScript(t, 'auto', { times: 'strip' }).rows.map(r => r.text);
  expect(strip('Friday rehearsal schedule\n18:00 load in\n18:30 sound check\n19:00 doors open')).toEqual(['Friday rehearsal schedule', 'load in', 'sound check', 'doors open']);
  expect(shown('Doors open at\n6:30\nDinner is served at\n7:00\nPlease come early.')).toEqual(['Doors open at 6:30', 'Dinner is served at 7:00', 'Please come early.']);
  expect(shown('We eat from 10:00 to\n11:30 in the yard. Then we rest until\n12:30 at home.')).toEqual(['We eat from 10:00 to 11:30 in the yard.', 'Then we rest until 12:30 at home.']);
  expect(shown('The lunch rush runs from 11:30\n- 1:30 this week.')).toEqual(['The lunch rush runs from 11:30 - 1:30 this week.']);
  expect(shown('0:00 - 0:03 Hello there\n0:03 - 0:06 my friend')).toEqual(['Hello there my friend']);
  expect(shown("1 p.m. We go home at\n2 o'clock.")).toEqual(["1 p.m. We go home at 2 o'clock."]);
  expect(shown('My sis-\nter-in-law has an up-\nto-date list.')).toEqual(['My sister-in-law has an up-to-date list.']);
  const mail = parseScript('Please call me soon. I will wait.\n\nBest regards,\nThomas Reed\nRetired Engineer').rows;
  expect(mail.filter(r => r.off).map(r => r.text)).toEqual(['Retired Engineer']);
});

test('줄표 앞뒤나 PM 앞에서 줄이 바뀐 범위', () => {
  const kept = [
    ['The sync moved to 3:00 PM\n– 4:30 PM on Friday.', 'The sync moved to 3:00 PM – 4:30 PM on Friday.'],
    ['We meet from 3:00\nPM - 4:30\nPM on Friday.', 'We meet from 3:00 PM - 4:30 PM on Friday.'],
    ['Prices start at $20\n- $35 per box.', 'Prices start at $20 - $35 per box.'],
    ['Our new year hours are 8\n- 4, Monday\n- Friday.', 'Our new year hours are 8 - 4, Monday - Friday.'],
    ['Roads close from 8 a.m.\n- noon.', 'Roads close from 8 a.m. - noon.'],
  ];
  kept.forEach(([raw, want]) => expect(shown(raw)).toEqual([want]));
  // 목록은 그대로 나눈다
  expect(shown('Bring these on May 3\n- 2 pens\n- 1 book')).toEqual(['Bring these on May 3', '2 pens', '1 book']);
  // 자막의 시간 표시는 범위에 섞이지 않는다
  expect(shown('0:01\nit shows the 8:10\n0:05\n- 8:25 window for my bus').join(' ')).toBe('it shows the 8:10 - 8:25 window for my bus');
  const strip = parseScript('18:00 load in\n19:00 doors open\n8 p.m. - 9 p.m. merch table\n9 p.m. first set', 'auto', { times: 'strip' });
  expect(strip.rows.map(r => r.text)).toEqual(['load in', 'doors open', 'merch table', 'first set']);
});

test('메일 서명은 이름을 남기고 직함부터 뺀다. 본문은 빼지 않는다', () => {
  const off = (t: string) => parseScript(t).rows.filter(r => r.off).map(r => r.text);
  expect(off('It is done.\nBest regards,\nJiwon Park\nSenior Manager, APAC Sales\nNexSales Inc.')).toEqual(['Senior Manager, APAC Sales', 'NexSales Inc.']);
  expect(off('The build is green.\nThanks,\nCheck the logs\nRestart the worker')).toEqual([]);
  expect(off('It is nice.\nThank you,\nI love the card\nSee you soon')).toEqual([]);
});

test('제목 아래의 8 p.m. 일정, 단위가 붙은 범위, 주소가 든 서명', () => {
  const strip = (t: string) => parseScript(t, 'auto', { times: 'strip' }).rows.map(r => r.text);
  expect(strip('Show\n8 p.m. first set\n9:30 pm second set\n10 PM encore')).toEqual(['Show', 'first set', 'second set', 'encore']);
  expect(strip('Sunday\n11 a.m. to noon brunch\n8 p.m. first set')).toEqual(['Sunday', 'brunch', 'first set']);
  expect(shown('Evening class\n7\np.m. to 8 p.m. Speaking\n8 p.m. Writing workshop')).toEqual(['Evening class', '7 p.m. to 8 p.m. Speaking', '8 p.m. Writing workshop']);
  expect(shown('The fee is 30,000 won\n- 45,000 won per person.')).toEqual(['The fee is 30,000 won - 45,000 won per person.']);
  expect(shown('We need 3 eggs\n- 2 cups of milk\n- 1 spoon')).toEqual(['We need 3 eggs', '2 cups of milk', '1 spoon']);
  const mail = parseScript('It is done.\nWith warm regards,\nEleanor Whitfield\nRetired Teacher\n123 Maple Street\nPortland, ME 04101').rows;
  expect(mail.filter(r => !r.off).map(r => r.text)).toEqual(['It is done.', 'With warm regards,', 'Eleanor Whitfield']);
});

test('마침표 없는 자막에서 주어와 동사, 이어지는 동사 앞은 끊지 않는다', () => {
  const rows = shown('0:01\nfood is about 300\n0:05\n- 400 and savings\n0:09\ngo out on January\n0:12\n5th every time').join(' | ');
  expect(rows).toContain('savings go out on January 5th');
});

test('폭에 맞춰 아무 데서나 줄이 바뀐 자막은 말 중간에서 끊지 않는다', () => {
  const cues = ['today we are going to practice for the', 'speaking test so the first question is', 'what do you usually do in your free', 'time well i usually go to the gym or i', 'hang out with my friends at a cafe near', 'my university and sometimes i just stay', 'home and watch dramas because i am too', 'tired after class'];
  const rows = shown(cues.map((l, i) => `0:${String(i * 3).padStart(2, '0')}\n${l}`).join('\n'));
  ['free time', 'hang out', 'near my university', 'stay home', 'too tired'].forEach(p => expect(rows.some(r => r.includes(p))).toBe(true));
  expect(shown('my name is jisoo and in my free\ntime i usually hang\nout with my friends and then we stay\nhome and watch a movie'))
    .toEqual(['my name is jisoo and in my free time i usually hang out with my friends', 'and then we stay home and watch a movie']);
});

test('끝이 낱말인 범위와 한국 주소가 든 서명', () => {
  expect(shown('Our stall is open Saturday\n- Sunday, 10 in the morning\n- sunset.')).toEqual(['Our stall is open Saturday - Sunday, 10 in the morning - sunset.']);
  const off = (t: string) => parseScript(t).rows.filter(r => r.off).map(r => r.text);
  expect(off('It is done.\nBest regards,\nJiwon Park\nSenior Manager\n5F, 12 Teheran-ro, Gangnam-gu\nSeoul 06236, Korea')).toEqual(['Senior Manager', '5F, 12 Teheran-ro, Gangnam-gu', 'Seoul 06236, Korea']);
  expect(off('It is done.\nLots of love,\nHelen Park\nHead Librarian\n200 Main St.\nGreenfield, MA 01301')).toEqual(['Head Librarian', '200 Main St.', 'Greenfield, MA 01301']);
});

test('목록 기호로 보고 지운 줄표는 앞 문장과 합치면 돌아온다', () => {
  const { rows } = parseScript('The shop sells rice\n- soup daily\nand more. Bye.\n- tea');
  expect(rows.map(r => r.text)).toEqual(['The shop sells rice', 'soup daily and more.', 'Bye.', 'tea']);
  const merged = mergeRows(rows, 0, 1);
  expect(merged[0].text).toBe('The shop sells rice - soup daily and more.');
  expect(splitRow(merged, 0, 4).map(r => r.text)).toEqual(rows.map(r => r.text));
  expect(toSentences(merged)[0]).not.toHaveProperty('dash');
});

test('from으로 시작한 범위, 한글 주소가 든 서명, 자막 속 숫자와 목적어', () => {
  expect(shown('The garden is open from spring\n- early autumn, Tuesday\n- Sunday, from sunrise\n- dusk. Come any day.')).toEqual(['The garden is open from spring - early autumn, Tuesday - Sunday, from sunrise - dusk.', 'Come any day.']);
  expect(shown('We open 10 a.m.\n- sunset.')).toEqual(['We open 10 a.m. - sunset.']);
  const mail = parseScript('It is done.\nBest regards,\nPark Minsu\nManager\n서울특별시 중구 세종대로 110, 3층').rows;
  expect(mail.filter(r => r.off).map(r => r.text)).toEqual(['Manager', '서울특별시 중구 세종대로 110, 3층']);
  const cues = ['then we move on to the chicken just season', 'it with salt and pepper and put it in the', 'oven for twenty to twenty', 'five minutes once everything is done'];
  const rows = shown(cues.map((l, i) => `0:0${i * 3}\n${l}`).join('\n'));
  ['season it with', 'twenty five minutes'].forEach(p => expect(rows.some(r => r.includes(p))).toBe(true));
});

test('한글 회사명이 든 서명, 목록 앞의 범위, 자막 속 구동사', () => {
  const signed = parseScript('Dear parents,\nPlease bring an umbrella.\n우산을 챙겨 주세요.\nBest,\nJisoo Kim\n써니 영어학원\n서울시 마포구 월드컵로 25 2층').rows;
  expect(signed.filter(r => r.off).map(r => r.text)).toEqual(['써니 영어학원', '서울시 마포구 월드컵로 25 2층']);
  expect(signed.find(r => r.text === 'Please bring an umbrella.')?.memo).toBe('우산을 챙겨 주세요.');
  // 해석을 단 편지는 그대로 둔다
  const letter = parseScript('See you.\n또 봐요.\nThank you,\n감사합니다\nAnna\n안나').rows;
  expect(letter.map(r => [r.text, r.memo])).toEqual([['See you.', '또 봐요.'], ['Thank you,', '감사합니다'], ['Anna', '안나']]);
  expect(shown('Office hours run from 9\n- 5 daily.\n- Bring your laptop\n- Restart the server')).toEqual(['Office hours run from 9 - 5 daily.', 'Bring your laptop', 'Restart the server']);
  const cues = ['my older brother spent six months in canada and', 'he told me that he picked up a lot of', 'expressions just by talking to his roommates every night'];
  expect(shown(cues.map((l, i) => `0:${18 + i * 3}\n${l}`).join('\n')).some(r => r.includes('picked up a lot of expressions'))).toBe(true);
});

test('한글 이름만 있는 서명이 본문을 지우지 않는다', () => {
  const kept = (t: string) => parseScript(t).rows.filter(r => !r.off).map(r => r.text);
  expect(kept('Please check the file.\nIt is done.\nThanks,\n박지원\n010-1234-5678')).toEqual(['Please check the file.', 'It is done.', 'Thanks,']);
  expect(kept('It is done.\nThanks,\n박지원 드림\n박지원 | 영업팀 과장\nSales Team, NexSales\nM. 010-1234-5678')).toEqual(['It is done.', 'Thanks,']);
  expect(kept('See you soon.\nLove,\nAunt Mary\n김지우 엄마\n행복초등학교 5학년 2반')).toEqual(['See you soon.', 'Love,', 'Aunt Mary']);
  expect(parseScript('See you.\n또 봐요.\nLove,\nMina\n미나').rows.map(r => r.memo)).toEqual(['또 봐요.', undefined, '미나']);
});

test('목록 앞에서 to로 끝난 줄을 잇고, 문장이 시작될 낱말을 옮긴다', () => {
  expect(shown('Practice from Monday to\nFriday\n- Listening\n- Speaking')).toEqual(['Practice from Monday to Friday', 'Listening', 'Speaking']);
  const rows = parseScript('People start.\nIgnoring it let me show you.').rows;
  expect(splitRow(mergeRows(rows, 0, 1), 0, 4).map(r => r.text)).toEqual(['People start. Ignoring it', 'let me show you.']);
});

test('맺음말 없는 한글 서명은 빼고, 해석은 남기고, 목록 앞의 시간 범위는 잇는다', () => {
  const kept = (t: string) => parseScript(t).rows.filter(r => !r.off).map(r => [r.text, r.memo]);
  expect(kept('Mr. Lee said the changes start in March.\n서울시립도서관 홍보팀\n이서연 기자\nseoyeon@example.com')).toEqual([['Mr. Lee said the changes start in March.', undefined]]);
  expect(kept('Please come again.\n김민수 드림\n행복베이커리 주식회사')).toEqual([['Please come again.', undefined]]);
  expect(kept('Good morning.\n좋은 아침')).toEqual([['Good morning.', '좋은 아침']]);
  expect(shown('Our new hours are Monday\n- Saturday, 9 a.m.\n- 7 p.m.\n- Fresh bread at 11\n- No pets inside')).toEqual(['Our new hours are Monday - Saturday, 9 a.m. - 7 p.m.', 'Fresh bread at 11', 'No pets inside']);
});

test('글 끝의 한글 서명은 해석으로 붙이지 않고, 진짜 해석은 남긴다', () => {
  const rowsOf = (t: string) => parseScript(t).rows.filter(r => !r.off).map(r => [r.text, r.memo]);
  expect(rowsOf('Dear parents,\nPlease bring an umbrella.\n우산을 챙겨 주세요.\n써니 영어학원\n김지수 원장')).toEqual([['Dear parents,', undefined], ['Please bring an umbrella.', '우산을 챙겨 주세요.']]);
  expect(rowsOf('We are closed on Sunday.\nPlease come again.\n\n행복베이커리 사장 김민수')).toEqual([['We are closed on Sunday.', undefined], ['Please come again.', undefined]]);
  expect(rowsOf('Please send feedback by Friday.\n\nJiwon Park | Senior Manager\nSales Team, NexSales\nM. 010-1234-5678')).toEqual([['Please send feedback by Friday.', undefined]]);
  expect(rowsOf('It is done.\nBest,\n김지수 드림\nJisoo')).toEqual([['It is done.', undefined], ['Best,', undefined], ['Jisoo', undefined]]);
  // 해석
  const off = (t: string) => parseScript(t).rows.filter(r => r.off).length;
  ['Good morning.\nGood night.\n\n좋은 아침\n좋은 밤', 'I like rain.\nIt rains cats and dogs.\n비가 억수같이 쏟아짐', 'Mom\n엄마\nhospital\n병원', 'I met Mr. Kim.\n김지수 원장', 'Thank you.\n고마워\nBye.\n잘 가'].forEach(t => expect(off(t)).toBe(0));
  expect(shown("My dad gets up at 6\n- 7 o'clock.\n- He drinks coffee.")).toEqual(["My dad gets up at 6 - 7 o'clock.", 'He drinks coffee.']);
});

test('해석이 달린 글 끝의 서명은 마지막 해석에 이어 붙이지 않는다', () => {
  const rowsOf = (t: string) => parseScript(t).rows.filter(r => !r.off).map(r => [r.text, r.memo]);
  expect(rowsOf('Thank you for your order.\n주문해 주셔서 감사합니다.\nPick it up after three.\n3시 이후에 찾아가세요.\n행복베이커리')).toEqual([['Thank you for your order.', '주문해 주셔서 감사합니다.'], ['Pick it up after three.', '3시 이후에 찾아가세요.']]);
  expect(rowsOf('I miss you very much.\n보고 싶구나.\n\n할머니가')).toEqual([['I miss you very much.', '보고 싶구나.']]);
  expect(rowsOf('My grandma cooks well.\n할머니는 요리를 잘하세요.\nI love her soup.\n\n서연이 엄마')).toEqual([['My grandma cooks well.', '할머니는 요리를 잘하세요.'], ['I love her soup.', undefined]]);
  expect(rowsOf('This is my mom.\n우리 엄마.\nThis is Seoul Station.\n서울역')).toEqual([['This is my mom.', '우리 엄마.'], ['This is Seoul Station.', '서울역']]);
});

test('짝이 맞는 해석 뒤에 하나 남은 한글 줄과 "이름 | 직함"은 서명이다', () => {
  const rowsOf = (t: string) => parseScript(t).rows.filter(r => !r.off).map(r => [r.text, r.memo]);
  const menu = [['Fresh bread every morning', '매일 아침 갓 구운 빵'], ['Free coffee for students', '학생 무료 커피']];
  expect(rowsOf(menu.map(p => p.join('\n')).join('\n') + '\n\n행복베이커리 사장 김민수')).toEqual(menu);
  expect(rowsOf(menu.map(p => p.join('\n')).join('\n') + '\n행복베이커리')).toEqual(menu);
  expect(rowsOf('My teacher is kind.\n우리 선생님은 친절해요.\nI like her.\n\n하늘초 3반 이서준')).toEqual([['My teacher is kind.', '우리 선생님은 친절해요.'], ['I like her.', undefined]]);
  expect(rowsOf('Hello there.\n안녕하세요.\nSee you.\n또 봐요.\nJiwon Park | Senior Manager')).toEqual([['Hello there.', '안녕하세요.'], ['See you.', '또 봐요.']]);
  // 두 줄로 접힌 해석과 낱말 목록은 그대로 둔다
  ['Free bread\n무료 빵\nBook your seat now\n좌석 예약은\n지금 바로', 'Apple\n사과\nPear\n배\nGrape\n포도'].forEach(t => expect(parseScript(t).rows.some(r => r.off)).toBe(false));
});

test('"이름 | 직함"은 해석이 있든 없든 서명이고, 제목이나 낱말표는 남긴다', () => {
  const off = (t: string) => parseScript(t).rows.filter(r => r.off).map(r => r.text);
  expect(off('Please check the schedule.\n일정을 확인하세요.\n김지수 | 원장')).toEqual(['김지수 | 원장']);
  expect(off('Please check the schedule.\nBest,\n김지수 | 원장')).toEqual(['김지수 | 원장']);
  expect(off('Fireworks close the night.\n마지막은 불꽃놀이입니다.\n이서연 | 지역부 기자')).toEqual(['이서연 | 지역부 기자']);
  expect(off('Thank you for your time.\nPark Minsu | Swim Coach')).toEqual(['Park Minsu | Swim Coach']);
  expect(off('Hello there.\n안녕하세요.\nNext Steps | Sales Team')).toEqual([]);
  expect(off('Words\napple | 사과\nMs. Kim | teacher\nMonday | Speaking')).toEqual([]);
});

test('마침표 없는 자막에서 굳은 표현과 구동사 가운데를 끊지 않는다', () => {
  const cues = (ls: string[]) => shown(ls.map((l, i) => `0:${String(i * 3).padStart(2, '0')}\n${l}`).join('\n')).join(' / ');
  const a = cues(['for teenagers in my opinion it does more harm than', 'good because a lot of students spend hours scrolling through', "other people's photos and compare them with their own lives", 'of course there are some benefits like', 'useful study tips however i think the time is lost']);
  ['spend hours', 'lives / of course there', 'tips / however i think'].forEach(t => expect(a).toContain(t));
  const b = cues(['our new delivery service starts next week and', 'you can order by phone or on our website any', 'time before noon we will bring it to your', 'door by five and if you are not home just', 'leave us a note about where to put it']);
  expect(b).toContain('if you are not home just leave us a note');
});

test('"낱말 | 낱말" 해석은 남기고, 되살린 한글 줄은 앞 문장의 해석이 된다', () => {
  const rows = parseScript('My mom is a doctor.\n엄마 | 의사\nMy dad is a cook.\n아빠 | 요리사').rows;
  expect(rows.map(r => [r.text, r.memo, !!r.off])).toEqual([['My mom is a doctor.', '엄마 | 의사', false], ['My dad is a cook.', '아빠 | 요리사', false]]);
  const signed = parseScript('Please check the schedule.\n김지수 | 원장').rows;
  expect(signed[1].off).toBe(true);
  expect(toSentences(mergeRows(signed.map(r => ({ ...r, off: false })), 0, 1))).toEqual([expect.objectContaining({ text: 'Please check the schedule.', memo: '김지수 | 원장' })]);
  expect(parseScript('On Friday I swim.\n금요일에는 수영해요\n\nMina Kim | Grade 5').rows.filter(r => r.off).map(r => r.text)).toEqual(['Mina Kim | Grade 5']);
});

test('"낱말 | 낱말" 짝으로 끝나는 글에서는 서명 줄만 뺀다', () => {
  const off = (t: string) => parseScript(t).rows.filter(r => r.off).map(r => r.text);
  const menu = 'Please choose your lunch\n점심을 골라\nSoup | Salad\n수프 | 샐러드\nTea | Coffee\n차 | 커피';
  expect(off(menu)).toEqual([]);
  expect(off(menu + '\n\n박선희 | 요리 강사')).toEqual(['박선희 | 요리 강사']);
  expect(off('This is a dog.\n개 | 동물\nThis is a rose.\n장미 | 식물\n\n서준 엄마 | 학부모')).toEqual(['서준 엄마 | 학부모']);
  expect(off('Dear parents,\nPlease check the schedule.\n일정을 확인하세요.\nBest,\n김지수 | 원장')).toEqual(['김지수 | 원장']);
});
