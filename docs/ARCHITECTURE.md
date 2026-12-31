# Architecture — eng-trainer

English shadowing trainer. Upload MP3 + sentences.json (from yt2mp3 pipeline), study with word-level audio seek, review via spaced repetition. Google Drive is SSOT.

## Tech Stack

- React 19 + TypeScript 4.9 (CRA / react-scripts)
- MUI 7 (Material UI)
- Zustand 5 (state management)
- Dexie (IndexedDB — MP3 cache)
- Google Drive API (persistence SSOT)
- Google OAuth 2.0 (@react-oauth/google)
- react-youtube (YouTube IFrame embed)
- wavesurfer.js (timestamp editor waveform)
- React Router 7
- Deployed on Vercel

## Directory Structure

```
src/
├── App.tsx                  # Routes, theme, GoogleOAuthProvider wrapper
├── components/
│   ├── GlobalAuthManager.tsx  # OAuth token lifecycle
│   ├── ReAuthDialog.tsx       # Re-auth prompt on token expiry
│   ├── ScriptDialog.tsx       # 대본 추가·수정: 붙여넣기 → 미리보기(나누기·합치기·빼기·넣기) → 저장
│   ├── PlayerBar.tsx          # 두 학습 화면 공용 재생 버튼
│   ├── HeaderButton.tsx       # 아이콘 + 이름 버튼 (학습 화면 상단, 홈 목록)
│   ├── TextSizeControl.tsx    # 글자 크기
│   └── ShortcutHelp.tsx       # 설정 안의 단축키 안내
├── screens/
│   ├── HomeScreen.tsx           # Deck list, upload, review management
│   ├── AudioLearningScreen.tsx  # Main study screen: audio seek + word highlight + YouTube sync
│   ├── SentenceLearningScreen.tsx # 대본 학습: 음성 파일 없이 브라우저 음성으로 읽어 줌
│   ├── TimestampEditorScreen.tsx  # Sentence boundary editor (wavesurfer)
│   └── SavedSentencesScreen.tsx   # Saved sentences deck
├── stores/
│   └── appStore.ts            # Zustand: useAppStore + useLearningStore
├── services/
│   ├── googleDriveService.ts    # Drive CRUD, index.json manifest, folder layout
│   ├── audioSeekService.ts      # WebAudio API: sentence/word-level playback
│   ├── database.ts              # Dexie IndexedDB (MP3 cache + legacy text articles)
│   ├── speechService.ts         # 대본 읽기 (브라우저 음성, 키가 있으면 Cloud TTS)
│   ├── googleCloudTtsService.ts # Cloud TTS
│   └── googleSheetsService.ts   # Sheets fetch (legacy)
├── utils/
│   ├── scriptParser.ts        # 붙여넣은 글 → 문장 (자막·메일·기사·영한 대역), 미리보기 편집 유지
│   ├── scriptSync.ts          # 기기 간 대본 병합 (sys/scripts.json)
│   ├── playlist.ts            # 영상·대본을 섞은 재생목록
│   └── youtube.ts             # 링크 → id, 제목
├── theme.ts                   # MUI 테마, 글자 크기 배율
└── types/
    └── index.ts               # All type definitions
scripts/
├── sync-env.sh
└── vercel-setup.sh
```

## Routes

| Path | Screen | Purpose |
|------|--------|---------|
| `/` | HomeScreen | Deck list, upload, review management |
| `/learn-audio/:id` | AudioLearningScreen | Audio seek + word highlight (primary) |
| `/learn/:id` | SentenceLearningScreen | 대본 학습 (`?sentence=`, `?sentences=`, `?playlist=`) |
| `/edit-timestamps/:id` | TimestampEditorScreen | Sentence boundary editor |
| `/saved` | SavedSentencesScreen | Saved sentences review |

## Data Flow

```
[Offline pipeline]
  YouTube → yt2mp3.sh → MP3 + WhisperX → sentences.json (with source URL)

[Upload]
  User uploads MP3 + JSON → saveAudioArticle() → Drive JSON + Drive MP3

[App load]
  loadIndex() → index.json (ArticleSummary[]) → SummaryArticle[] in store
  User opens article → loadFullArticle(id) → Drive JSON → FullArticle in store
                                             → IndexedDB MP3 cache hit or Drive MP3 download

[Study]
  audioSeekService plays MP3 segments with word-level tracking (requestAnimationFrame)
  OR YouTube mode: react-youtube IFrame + 100ms polling for sentence/word sync

[Save]
  User edits (hidden, review interval, memo, etc.) → dirty mark in store
  자동 저장: 편집 1초 뒤(탭을 숨길 때는 즉시) saveDirtyArticles({ auto: true }) → Drive JSON + index.json
  삭제만 확정 절차: 홈의 "N개 삭제 확정" → saveDirtyArticles()
```

## Key Types (CQRS-lite Discriminated Union)

```
StoreArticle = SummaryArticle | FullArticle

SummaryArticle (kind:'summary')
  ArticleBase + sentenceCount
  NO sentences field → compiler blocks accidental Drive write

FullArticle (kind:'loaded')
  ArticleBase + sentences[] + audioBlob?
  Safe to write to Drive

AudioArticle — persistence type (Drive JSON + IndexedDB). No kind field.
  Used only at Drive I/O boundary.

SentenceEntry: { index, text, start?, end?, words?: WordTimestamp[], memo?, hidden? }
WordTimestamp: { word, start, end }

SubDeck: article sentence range reference with own review schedule
SubDeckReview: { startIndex, endIndex, reviewInterval, nextReviewDate, ... }
ArticleSummary: index.json serialization type (string dates)
```

**Write guard**: `drive.saveArticle()` throws on empty sentences (최후 방어). `saveDirtyArticles` skips SummaryArticle (sentences.length === 0).

## State Management

Single file: `src/stores/appStore.ts`

**useAppStore** (global):
- `audioArticles: StoreArticle[]` — discriminated union array
- `subDecks: SubDeck[]`
- OAuth state: `accessToken`, `isAuthenticated`, `needsReAuth`
- Dirty tracking: `dirtyAudioIds: Set<string>`, `pendingDeleteIds: Set<string>`
- Clean snapshots: `cleanAudioIntervals: Map<string, number>` for dirty comparison via `snapshotArticle()`
- Actions: `loadAudioArticles`, `loadFullArticle`, `saveAudioArticle`, `saveDirtyArticles`, `patchArticleSummary`, `syncScripts`, `markReviewDone`, `cycleReviewInterval`, etc.
- index.json·playlists.json의 읽기와 쓰기는 모두 `enqueueIndexWrite` 큐를 거친다 — 큐 밖에서 읽으면 방금 저장 중인 학습 위치를 옛 목록으로 덮는다

**useLearningStore** (screen-local):
- `currentIndex`, `isCumulative`, `windowSize`

## External Dependencies & Integrations

**Google Drive** (SSOT):
- Folder: `eng-trainer/data/` — `{id}.json` (article meta + sentences), `{id}.mp3` (audio)
- Folder: `eng-trainer/sys/` — settings
- `index.json` — manifest for lazy loading (self-healing via `rebuildIndex()`)

**Google OAuth 2.0**:
- Client ID via `REACT_APP_GOOGLE_CLIENT_ID` env var
- `GlobalAuthManager` handles token lifecycle, `ReAuthDialog` handles expiry

**IndexedDB** (Dexie):
- MP3 blob cache (avoids re-downloading from Drive)
- Legacy text articles (Google Sheets flow)

**Vercel**:
- Deployment target
- Env files: `.env`, `.env.development`, `.env.production`
- `CI=true` → warnings are build failures (clean unused imports before commit)

**YouTube** (optional per-article):
- Articles with `source` URL get YouTube toggle in AudioLearningScreen
- `react-youtube` IFrame + 100ms `player.getCurrentTime()` polling for sync

## AudioLearningScreen Behavior

Primary study screen (`/learn-audio/:id`). Plays MP3 (WebAudio) or YouTube IFrame with word-level highlight synced to playback.

**Playback**: 문장 단위 (단일: 현재 1문장 / 누적: 윈도우 연속). 전체재생 없음(의도적 제거).

**Keyboard** (letter 키는 `e.code`):
- `↓` 누적/단일 토글 · `←` 1탭 처음부터 / 더블탭(350ms) 이전 · `→` 다음 · `Space` 재생/정지
- `S`(KeyS) 문장 저장 · `B`(KeyB) 글자 가리기 · `Y`(KeyY) YouTube/MP3 토글 · `↑`/`R` 처음부터

**Progress bar**: 클릭 → 해당 위치 문장으로 이동 (`handleProgressJump`: 재생 정지 + 커서 이동, 숨김 문장은 가장 가까운 표시 문장으로, YouTube 모드는 영상 seek + pause).

**Resume & edit persistence** — 두 종류를 분리 (`plainOpenRef`로 remap 모드=저장덱/subdeck 제외):
- *자동 편집* (current index → `lastIndex`): **dirty/Save 버튼과 무관** (`snapshotArticle`에서 제외). 홈이동/아티클전환/언마운트 시 `persistLastIndex`가 `index.json`에 이 아티클 `lastIndex`만 surgical write(조용히, 경고 없음). 앱 종료/백그라운드는 `visibilitychange(hidden)`/`pagehide` best-effort (하드 종료 시 async 미완 가능).
- *의도적 편집* (hidden, 문장 저장, 복습 주기, 재생목록): dirty 추적 → 자동 저장. 저장 실패 시 홈에 "다시 저장". 저장 안 된 편집이 있으면 `beforeunload` 경고.
- 새로고침 직전 위치는 `sessionStorage pos:<id>`가 우선.
- 문장 일부만 여는 모드(`sentences=`, `start/end`)에서 고친 내용은 `toRealIndex`로 전체 문장에 반영한다 — 일부만 저장하면 원본이 잘린다.

**Blind mode**: 단어를 가리되, 재생 중 읽는 단어만 글자를 보여 준다(영상·대본 화면 공통).

**배속**: MP3는 `utils/timeStretch.ts`(WSOLA)로 재생할 구간의 길이만 바꿔 1배로 튼다 — `playbackRate`를 쓰면 목소리 높이가 변한다. 위치 계산은 원본 초 기준.

**버튼 숨기고 문장만 보기**: 헤더·진행바·패드를 숨기고 글자를 키움. "버튼 보이기"만 남음. 단축키·녹음 패널 유지. `minimalMode` pref, 패드 표시 설정(`showControls`)과 별개.

**Hide toggle**: `hidden: true/false` on sentence → dirty → 자동 저장. Hidden list dialog로 view/unhide.

**MediaSession** (`services/mediaSession.ts`): 잠금화면 미디어키 → 키보드와 동일 shared handler. 무음 `<audio>` 앵커로 세션 점유(Web Audio 단독은 잠금 위젯 안 뜸). ⚠️ Android 실측 미완.

**YouTube** (article `source`에 URL 있을 때만): 설정에서 toggle · `react-youtube` IFrame · 100ms `getCurrentTime()` polling으로 문장/단어 sync · 문장/단어 클릭 `seekTo` · 설정의 "유튜브에서 열기"로 외부 YouTube 앱 deep link (첫 문장 start 지점).

## 대본 경로 (유튜브 영상 없이 글만)

- 저장: IndexedDB `articles` + Drive `sys/scripts.json` 병합(`updatedAt` 최신 우선, 삭제 시각 기록). 로그인 없이도 이 기기에서 동작. 부분 수정은 `localDB.patchArticle`(여러 탭 안전).
- `parseScript`는 `rows`(미리보기 줄)와 `sentences`를 돌려준다. **자동으로 뺀 줄은 `off: true`로 rows에 남겨 화면에 보여 준다** — 말없이 지우는 규칙을 추가하지 않는다. 예외는 시간 표시와 효과음 표시로, 제거했다는 문구를 띄운다. 시간은 '시간 넣기'로 되살릴 수 있다.
- 저장된 대본을 고칠 때(`editing`)는 어떤 줄도 자동으로 빼지 않는다.
- 줄바꿈 처리 순서: 갈라진 범위 잇기(`joinRanges`) → 시간표 판정(`isTimetable`)·정리(`layTimetable`) → 낱말·숫자·주소 가운데서 바뀐 줄 잇기(`glueLines`) → 뺄 줄 고르기 → 문단 잇기(`continues`) → 문장 나누기(`splitSentences`). 시간 표시를 알아보기 전에 줄을 이으면 시간이 문장에 섞인다.
- 미리보기 편집: 줄 앞의 줄표를 목록 기호로 지우면 `PreviewRow.dash`에 남기고, `mergeRows`로 앞 문장과 합치면 되살린다. ‘시작 낱말 옮기기’는 `mergeRows` 뒤에 `splitRow`를 한 번에 부른다.
- 글 끝의 서명: 맺음말(`CLOSING`)이 있으면 그 아래의 첫 영어 이름만 남기고 뺀다. 맺음말이 없으면 끝에서부터 서명 모양인 줄을 모아 단서(`KOREAN_SIGN`·연락처·주소)가 있는 줄부터 빼고, 본문에 해석이 하나도 없는데 끝에만 짧은 한글 줄이 있으면 그것도 뺀다. 본문에 해석이 있으면 영어 줄 바로 아래의 한 줄은 해석으로 남긴다. 뺀 한글 줄을 ‘넣기’로 되살리면 따로 말할 문장이 아니라 앞 영어 문장의 해석이 된다. 바로 뒤에는 ‘해석 다시 빼기’로 되돌릴 수 있다(다른 편집을 하면 버튼이 사라진다). 해석이 달린 글에서 영어 줄 바로 아래의 "낱말 | 낱말"은 서명이 아니라 해석으로 보며, 맺음말 바로 아래는 예외다.
- 마침표 없는 자막은 `segmentWords`가 나눈다. 말 중간에서 바뀐 줄이 40% 이상이면(`trusted = false`) 줄 끝을 근거로 쓰지 않고 낱말의 관계만 본다. 규칙으로 짐작하는 것이라, 아무렇게나 접힌 자막에서는 끊은 자리의 15~33%가 말 중간에 놓인다(직접 만든 글로 잰 값).
- `SentenceEntry.breaks`(낱말 자리)는 이어 붙인 줄바꿈이다. 미리보기에 ↵로 보이고 '줄바꿈대로 나누기'(`splitAtBreaks`)가 쓴다.
- 글만으로 정할 수 없는 것은 화면에서 한 번에 되돌리게 한다: 줄 끝에서 이은 낱말(`hyphenated`, `swapWord`: 붙이기·하이픈·띄어 쓰기), 줄 앞의 시간(`timed`, `times` 옵션. 선택은 `timeKey`로 그 글에만 적용).
- '한 줄에 한 문장'은 줄을 잇지 않는다. 자막은 낱말 가운데서 줄을 바꾸지 않으므로 하이픈을 지우지 않는다.
- 규칙을 바꾸면 `scriptParser.test.ts`의 접기 검사(폭·구두점·자막 형식 세 가지·시간표가 섞인 글·범위)로 빠지는 내용이 없는지 확인한다.
- 미리보기에서 손으로 고친 결과는 `rebaseRows`가 글이 바뀐 뒤에도 그대로인 줄에 다시 입힌다.
- 수정 저장 시 저장 문장·건너뛰기·학습 위치는 `mapSentences`로 문장을 따라 옮긴다.

## Safety Notes for Modification

- 함수 수정 시: 모든 분기(YouTube/Audio, loaded/summary) 전수 검사
- `StoreArticle` discriminated union: kind 체크 없이 sentences 접근하면 컴파일 에러 (의도됨)
- Dirty tracking: 수정 후 `snapshotArticle()` 비교 로직 확인
- Drive write guard: sentences 비어있으면 throw — summary 상태에서 저장 시도 방지
- wavesurfer: backend 'WebAudio' 필수 (MediaElement은 seek 부정확)
- 키보드 단축키: `e.code` 사용 (한글 IME에서 `e.key` 실패)
- 커밋 전 unused import 제거 (Vercel CI=true)

---

이 앱 수정 시 vault의 proj-EnglishIdentityTrainer/ docs도 참조할 것 (taxonomy, blueprint, book/lecture pipeline docs).
