import { create } from 'zustand';
import {
  GoogleSheetsConfig,
  AudioArticle,
  ArticleSummary,
  StoreArticle,
  SummaryArticle,
  FullArticle,
  SubDeck,
  Playlist,
  SentenceEntry,
  AppState,
  LearningState
} from '../types';
import { localDB } from '../services/database';
import { GoogleSheetsService } from '../services/googleSheetsService';
import { GoogleDriveService, DriveAuthError } from '../services/googleDriveService';
import { readUiPref, writeUiPref } from '../utils/uiPrefs';
import { isOwnScript, mergeScripts, readDeleted, writeDeleted } from '../utils/scriptSync';

interface AppStore extends AppState {
  // OAuth state
  accessToken: string | null;
  isAuthenticated: boolean;
  needsReAuth: boolean;
  triggerLogin: (() => void) | null;

  // Audio articles (Drive-backed, discriminated union)
  audioArticles: StoreArticle[];

  // SubDecks
  subDecks: SubDeck[];

  // Playlists (Drive sys/playlists.json SSOT)
  playlists: Playlist[];
  playlistsDirty: boolean; // 편집됨 — Save 버튼으로만 Drive 반영 (다른 편집과 동일 규칙)
  pendingDeletePlaylistIds: Set<string>; // pendingDeleteIds와 동일 패턴 — Save 전까지 흐림 표시

  // Dirty tracking — IDs of articles with unsaved review changes
  dirtyAudioIds: Set<string>;
  pendingDeleteIds: Set<string>;
  saveFailed: boolean; // 자동 저장 실패 — 홈에서 다시 시도 버튼 표시
  cleanAudioIntervals: Map<string, number>; // Drive-saved intervals for dirty comparison
  cleanSubDeckIntervals: Map<string, number>; // Drive-saved subdeck intervals
  cleanAudioSnapshots: Map<string, string>; // JSON snapshot of mutable fields per article

  // Actions
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;

  // Article actions
  loadArticles: () => Promise<void>;
  fetchArticlesFromSheets: () => Promise<void>;
  deleteArticle: (id: string) => Promise<void>;
  updateLastAccessed: (id: string) => Promise<void>;
  syncScripts: () => Promise<void>; // 직접 추가한 대본 ↔ Drive 병합 (로그인 안 했으면 아무 일도 안 함)

  // Audio article actions (Drive SSOT, CQRS-lite)
  loadAudioArticles: () => Promise<void>;
  loadFullArticle: (id: string) => Promise<void>; // on-demand full JSON load → SummaryArticle → FullArticle
  saveAudioArticle: (article: AudioArticle) => Promise<void>; // upload flow (new article)
  deleteAudioArticle: (id: string) => Promise<void>;
  /** dirty → Drive. 편집은 자동 저장(auto)이 맡고, 삭제는 사용자가 확정할 때만 처리한다.
   *  deleteIds = 이 영상만 지금 삭제 (다른 삭제 예정 항목은 건드리지 않음) */
  saveDirtyArticles: (opts?: { auto?: boolean; deleteIds?: string[] }) => Promise<void>;
  patchArticleSummary: (id: string, patch: Partial<ArticleSummary>) => Promise<void>; // 제목·접근 시각처럼 목록 정보만 바꿀 때
  getFullArticle: (id: string) => FullArticle | undefined; // type-safe accessor
  diagnoseCorrupted: () => Promise<void>; // console diagnostic

  // SubDeck actions
  loadSubDecks: () => Promise<void>;
  createSubDeck: (parentId: string, title: string, startIndex: number, endIndex: number) => Promise<void>;
  deleteSubDeck: (id: string) => Promise<void>;

  // Playlist actions
  loadPlaylists: () => Promise<void>;
  setPlaylists: (playlists: Playlist[]) => void; // state + dirty 마크 (Drive 반영은 saveDirtyArticles)
  togglePlaylistDelete: (id: string) => void; // pending 삭제 토글 — 실제 삭제는 saveDirtyArticles
  toggleStarArticle: (id: string) => void; // 최상단 고정 토글 — lastIndex와 동일하게 index.json 조용히 patch
  setPlaylistCursor: (plId: string, articleId: string) => Promise<void>; // 최근 학습 영상 커서 — 조용히 write

  // Review actions
  markReviewDone: (type: 'article' | 'audio' | 'subdeck' | 'saved-sentences', id: string) => Promise<void>;
  cycleReviewInterval: (type: 'article' | 'audio' | 'subdeck' | 'saved-sentences', id: string, silent?: boolean, to?: number) => Promise<void>; // to 없으면 다음 단계로

  // Saved state (Drive SSOT)
  updateSavedSentenceIndices: (articleId: string, indices: number[]) => void;
  toggleSavedDeck: (articleId: string, subDeckId?: string) => void;
  updateArticleSentences: (articleId: string, sentences: SentenceEntry[]) => void;
  updateArticleSource: (articleId: string, source: string) => void;
  setResumeCursor: (articleId: string, index: number) => void;
  persistLastIndex: (articleId: string, index: number) => Promise<void>;

  // OAuth actions
  setAccessToken: (token: string | null, expiresIn?: number) => void;
  loadAccessToken: () => void;
  logout: () => void;
  setNeedsReAuth: (needs: boolean) => void;
  setTriggerLogin: (fn: (() => void) | null) => void;
  retryAfterReAuth: () => Promise<void>;

  // Google Sheets config actions
  setGoogleSheetsConfig: (config: GoogleSheetsConfig) => void;
  loadGoogleSheetsConfig: () => void;
  clearGoogleSheetsConfig: () => void;
}

/** Snapshot mutable fields of StoreArticle for dirty comparison */
function snapshotArticle(a: StoreArticle): string {
  return JSON.stringify({
    ri: a.reviewInterval || 0,
    nr: a.nextReviewDate ? new Date(a.nextReviewDate).toDateString() : null, // 주기가 같아도 '복습 완료'는 저장 대상
    sd: a.savedAsDeck || false,
    si: (a.savedSentenceIndices || []).slice().sort(),
    sr: a.savedSentenceReview || null,
    sdr: (a.subDeckReviews || [])
      .filter(r => r.saved || r.reviewInterval || r.nextReviewDate) // exclude empty entries
      .map(r => ({ s: r.startIndex, e: r.endIndex, ri: r.reviewInterval, nr: r.nextReviewDate ? new Date(r.nextReviewDate).toDateString() : null, saved: r.saved || false }))
      .sort((a, b) => a.s - b.s || a.e - b.e),
    hidden: a.kind === 'loaded' ? a.sentences.filter(s => s.hidden).map(s => s.index) : [],
    src: a.source || '',
    // starred·lastIndex(학습 편의 상태)는 dirty/Save 대상 아님 — toggleStarArticle/persistLastIndex가
    // index.json에 조용히 write.
    av: a.activeVariant ?? null,
  });
}

/** Convert StoreArticle → ArticleSummary for index.json */
function toIndexSummary(a: StoreArticle): ArticleSummary {
  return {
    id: a.id,
    title: a.title,
    reviewInterval: a.reviewInterval || 0,
    nextReviewDate: a.nextReviewDate ? a.nextReviewDate.toISOString() : null,
    sentenceCount: a.kind === 'loaded' ? a.sentences.length : a.sentenceCount,
    savedAsDeck: a.savedAsDeck,
    savedSentenceIndices: a.savedSentenceIndices,
    savedSentenceReview: a.savedSentenceReview,
    subDeckReviews: a.subDeckReviews,
    splitPoints: a.splitPoints,
    source: a.source,
    starred: a.starred,
    lastIndex: a.lastIndex,
    createdAt: a.createdAt.toISOString(),
    lastAccessed: a.lastAccessed.toISOString(),
  };
}

/** Get sentence count from StoreArticle regardless of kind */
function getSentenceCount(a: StoreArticle): number {
  return a.kind === 'loaded' ? a.sentences.length : a.sentenceCount;
}

/** Check if article matches its clean snapshot; if so, remove from dirty */
function checkCleanAndUpdateDirty(get: () => AppStore, set: (partial: Partial<AppStore>) => void, articleId: string) {
  const article = get().audioArticles.find(a => a.id === articleId);
  if (!article) return;
  const clean = get().cleanAudioSnapshots.get(articleId);
  const current = snapshotArticle(article);
  const shouldBeDirty = current !== clean;
  const isDirty = get().dirtyAudioIds.has(articleId);
  if (shouldBeDirty === isDirty) return;
  const dirty = new Set(get().dirtyAudioIds);
  if (shouldBeDirty) dirty.add(articleId);
  else dirty.delete(articleId);
  set({ dirtyAudioIds: dirty });
}

/** 나눈 덱의 복습 상태를 부모 영상에 옮긴다 — 부모가 저장 단위 */
function putSubDeckReview(get: () => AppStore, set: (partial: Partial<AppStore>) => void, deck: SubDeck) {
  const same = (r: { startIndex: number; endIndex: number }) => r.startIndex === deck.startIndex && r.endIndex === deck.endIndex;
  set({
    audioArticles: get().audioArticles.map(a => {
      if (a.id !== deck.parentId) return a;
      const reviews = a.subDeckReviews || [];
      const entry = {
        ...(reviews.find(same) || { startIndex: deck.startIndex, endIndex: deck.endIndex }),
        reviewInterval: deck.reviewInterval || 0,
        nextReviewDate: deck.nextReviewDate ? new Date(deck.nextReviewDate).toISOString() : null,
      };
      return { ...a, subDeckReviews: [...reviews.filter(r => !same(r)), entry] };
    }),
  });
}

/** Helper: get DriveService from current token, or null */
function getDriveService(token: string | null): GoogleDriveService | null {
  if (!token) return null;
  return new GoogleDriveService(token);
}

/** index.json 쓰기 직렬화 큐 — 모든 쓰기가 "전체 GET→전체 PUT"이라, 동시 진행되면
 *  나중에 착지한 PUT이 앞선 쓰기를 통째로 덮어씀 (star 토글 vs 학습이탈 lastIndex 등).
 *  이 탭 안의 index 쓰기는 전부 이 큐를 거쳐 한 번에 하나만 실행. */
let indexWriteQueue: Promise<unknown> = Promise.resolve();
function enqueueIndexWrite<T>(task: () => Promise<T>): Promise<T> {
  const p = indexWriteQueue.then(task, task);
  indexWriteQueue = p.catch(() => { /* 실패해도 큐는 계속 */ });
  return p;
}

/** index.json에서 한 아티클 summary만 surgical patch (조용히, dirty/Save 무관).
 *  persistLastIndex·star·완주 자동복습 공용 — 미저장 콘텐츠 편집은 유출하지 않음. */
async function patchIndexSummary(
  get: () => AppStore,
  articleId: string,
  patch: (s: ArticleSummary) => ArticleSummary,
): Promise<void> {
  const drive = getDriveService(get().accessToken);
  if (!drive) return;
  try {
    await enqueueIndexWrite(async () => {
      const summaries = await drive.loadIndex();
      if (!summaries) return;
      await drive.saveIndex(summaries.map(s => s.id === articleId ? patch(s) : s));
    });
  } catch (e) {
    console.warn('[silent-persist] index patch failed', e);
  }
}

let saveQueue: Promise<unknown> = Promise.resolve(); // 저장은 한 번에 하나씩 — 겹치면 옛 내용이 나중에 덮어쓸 수 있음
let scriptSyncQueue: Promise<unknown> = Promise.resolve(); // 대본 동기화는 한 번에 하나씩

export const useAppStore = create<AppStore>((set, get) => ({
  // Initial state
  articles: [],
  audioArticles: [],
  subDecks: [],
  playlists: [],
  playlistsDirty: false,
  pendingDeletePlaylistIds: new Set<string>(),
  dirtyAudioIds: new Set<string>(),
  pendingDeleteIds: new Set<string>(),
  saveFailed: false,
  cleanAudioIntervals: new Map<string, number>(),
  cleanSubDeckIntervals: new Map<string, number>(),
  cleanAudioSnapshots: new Map<string, string>(),
  isLoading: false,
  error: null,
  googleSheetsConfig: null,
  accessToken: null,
  isAuthenticated: false,
  needsReAuth: false,
  triggerLogin: null,

  // Basic actions
  setLoading: (loading: boolean) => set({ isLoading: loading }),
  setError: (error: string | null) => set({ error }),

  // 대본은 이 기기(IndexedDB)에 먼저 저장하고, 로그인돼 있으면 조용히 Drive와 병합한다.
  syncScripts: async () => {
    const drive = getDriveService(get().accessToken);
    if (!drive) return;
    const task = scriptSyncQueue.then(async () => {
      const before = { scripts: (await localDB.getArticles()).filter(isOwnScript), deleted: readDeleted() };
      const remote = await drive.loadScripts();
      // 받아 오는 사이 이 기기에서 바뀐 내용을 덮지 않도록 병합 직전에 다시 읽는다
      const local = { scripts: (await localDB.getArticles()).filter(isOwnScript), deleted: readDeleted() };
      if (!remote && before.scripts.length === 0 && local.scripts.length === 0) return;
      const merged = mergeScripts(local, remote);
      const keep = new Set(merged.scripts.map(a => a.id));
      const localTimes = new Map(local.scripts.map(a => [a.id, a.updatedAt || 0]));
      let changed = false;
      for (const a of merged.scripts) {
        if (localTimes.get(a.id) !== (a.updatedAt || 0)) { await localDB.putSyncedArticle(a); changed = true; }
      }
      for (const a of local.scripts) if (!keep.has(a.id)) { await localDB.deleteArticle(a.id); changed = true; }
      writeDeleted(merged.deleted);
      if (changed) set({ articles: await localDB.getArticles() });
      const plain = JSON.stringify(merged.scripts.map(a => [a.id, a.updatedAt]).sort()) + JSON.stringify(merged.deleted);
      const remotePlain = remote && JSON.stringify(remote.scripts.map(a => [a.id, a.updatedAt]).sort()) + JSON.stringify(remote.deleted);
      if (plain !== remotePlain) await drive.saveScripts(merged);
    });
    scriptSyncQueue = task.catch(() => {});
    try {
      await task;
    } catch (error) {
      if (error instanceof DriveAuthError) set({ needsReAuth: true });
      else console.warn('[scripts] sync failed — 이 기기에는 저장돼 있음', error);
    }
  },

  // Article actions (Text)
  loadArticles: async () => {
    try {
      set({ isLoading: true, error: null });
      const articles = await localDB.getArticles();
      set({ articles });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load articles';
      set({ error: errorMessage });
    } finally {
      set({ isLoading: false });
    }
  },

  fetchArticlesFromSheets: async () => {
    const config = get().googleSheetsConfig;
    const token = get().accessToken;

    if (!config) {
      set({ error: 'Google Sheets configuration not found' });
      return;
    }

    if (!token) {
      set({ error: 'Please sign in with Google first' });
      return;
    }

    try {
      set({ isLoading: true, error: null });
      const sheetsService = new GoogleSheetsService(token, config);
      const articles = await sheetsService.fetchArticles();

      // Save to IndexedDB
      for (const article of articles) {
        await localDB.saveArticle(article);
      }

      await get().loadArticles();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch articles from sheets';
      set({ error: errorMessage });
    } finally {
      set({ isLoading: false });
    }
  },

  deleteArticle: async (id: string) => {
    try {
      set({ isLoading: true, error: null });
      await localDB.deleteArticle(id);

      const currentArticles = get().articles;
      const updatedArticles = currentArticles.filter(a => a.id !== id);
      set({ articles: updatedArticles });
      if (isOwnScript({ id })) {
        writeDeleted({ ...readDeleted(), [id]: Date.now() });
        void get().syncScripts();
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to delete article';
      set({ error: errorMessage });
    } finally {
      set({ isLoading: false });
    }
  },

  updateLastAccessed: async (id: string) => {
    try {
      await localDB.updateLastAccessed(id);
      await get().loadArticles();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to update last accessed';
      set({ error: errorMessage });
    }
  },

  // ── Audio article actions (Drive SSOT) ─────────────────

  loadAudioArticles: async () => {
    const drive = getDriveService(get().accessToken);
    if (!drive) {
      // Don't clear existing articles — token may be temporarily unavailable
      return;
    }
    await get().saveDirtyArticles({ auto: true }); // 아직 안 올라간 편집을 옛 목록으로 덮지 않도록 먼저 저장
    void get().loadPlaylists(); // fire-and-forget — 실패해도 article 로딩과 무관
    try {
      console.log('[loadAudioArticles] START');
      // Try index-based loading first (1 file download vs N)
      const summaries = await drive.loadIndex();
      console.log('[loadAudioArticles] loadIndex result:', summaries ? `${summaries.length} summaries` : 'null');
      if (summaries && summaries.length > 0) {
        const existingArticles = get().audioArticles;
        const articles: StoreArticle[] = summaries.map((s: ArticleSummary): StoreArticle => {
          // Preserve FullArticle if already loaded in store
          const existing = existingArticles.find(a => a.id === s.id);
          if (existing && get().dirtyAudioIds.has(s.id)) return existing; // 저장 못 한 편집 보존
          if (existing && existing.kind === 'loaded') {
            // Update review fields from index (may be newer) but keep sentences
            return {
              ...existing,
              reviewInterval: s.reviewInterval || existing.reviewInterval,
              nextReviewDate: s.nextReviewDate ? new Date(s.nextReviewDate) : existing.nextReviewDate,
              savedAsDeck: s.savedAsDeck ?? existing.savedAsDeck,
              savedSentenceIndices: s.savedSentenceIndices ?? existing.savedSentenceIndices,
              savedSentenceReview: s.savedSentenceReview ?? existing.savedSentenceReview,
              subDeckReviews: s.subDeckReviews ?? existing.subDeckReviews,
              lastIndex: s.lastIndex ?? existing.lastIndex,
            };
          }
          // Create SummaryArticle — no sentences field
          const summary: SummaryArticle = {
            kind: 'summary',
            id: s.id,
            title: s.title,
            sentenceCount: s.sentenceCount,
            splitPoints: s.splitPoints,
            subDeckReviews: s.subDeckReviews,
            savedAsDeck: s.savedAsDeck,
            savedSentenceIndices: s.savedSentenceIndices,
            savedSentenceReview: s.savedSentenceReview,
            source: s.source,
            starred: s.starred,
            lastIndex: s.lastIndex,
            nextReviewDate: s.nextReviewDate ? new Date(s.nextReviewDate) : null,
            reviewInterval: s.reviewInterval || 0,
            createdAt: new Date(s.createdAt),
            lastAccessed: new Date(s.lastAccessed),
          };
          return summary;
        });
        articles.sort((a, b) => b.lastAccessed.getTime() - a.lastAccessed.getTime());
        // clean 스냅샷 시딩 — 없으면 checkClean이 undefined 비교로 '항상 dirty' 판정,
        // 토글 원복해도 SAVE가 안 꺼짐 (index = 저장된 상태 그 자체이므로 그대로 기준선)
        const cleanSnapshots = new Map<string, string>();
        const cleanIntervals = new Map<string, number>();
        articles.forEach(a => {
          const kept = get().dirtyAudioIds.has(a.id) ? get().cleanAudioSnapshots.get(a.id) : undefined;
          cleanSnapshots.set(a.id, kept ?? snapshotArticle(a));
          cleanIntervals.set(a.id, a.reviewInterval || 0);
        });
        set({ audioArticles: articles, cleanAudioSnapshots: cleanSnapshots, cleanAudioIntervals: cleanIntervals });
        // 재로드로 store가 원격 상태가 됐으니, 남아있던 dirty 중 실제로 차이 없는 것은 해제
        get().dirtyAudioIds.forEach(did => checkCleanAndUpdateDirty(get, set, did));
        return;
      }

      // Fallback: full scan + rebuild index (self-healing)
      console.log('[loadAudioArticles] falling back to rebuildIndex...');
      const rawArticles = await drive.rebuildIndex();
      console.log('[loadAudioArticles] rebuildIndex returned', rawArticles.length, 'articles');
      const cleanIntervals = new Map<string, number>();
      const cleanSnapshots = new Map<string, string>();
      // rebuildIndex returns full AudioArticle[] — convert to FullArticle[]
      const articles: StoreArticle[] = rawArticles.map((a): FullArticle => ({
        kind: 'loaded',
        id: a.id,
        title: a.title,
        sentences: a.sentences,
        audioBlob: a.audioBlob,
        audioUrl: a.audioUrl,
        splitPoints: a.splitPoints,
        subDeckReviews: a.subDeckReviews,
        savedAsDeck: a.savedAsDeck,
        savedSentenceIndices: a.savedSentenceIndices,
        savedSentenceReview: a.savedSentenceReview,
        source: a.source,
        exprs: a.exprs,
        starred: a.starred,
        lastIndex: a.lastIndex,
        nextReviewDate: a.nextReviewDate,
        reviewInterval: a.reviewInterval || 0,
        createdAt: a.createdAt,
        lastAccessed: a.lastAccessed,
      }));
      articles.forEach(a => {
        cleanIntervals.set(a.id, a.reviewInterval || 0);
        cleanSnapshots.set(a.id, snapshotArticle(a));
      });
      set({ audioArticles: articles, cleanAudioIntervals: cleanIntervals, cleanAudioSnapshots: cleanSnapshots });
    } catch (error) {
      if (error instanceof DriveAuthError) {
        set({ needsReAuth: true, error: '토큰 만료 — 재로그인 후 자동 저장됩니다' });
      } else {
        const errorMessage = error instanceof Error ? error.message : 'Failed to load audio articles';
        set({ error: errorMessage });
      }
    }
  },

  loadPlaylists: async () => {
    const drive = getDriveService(get().accessToken);
    if (!drive) return;
    try {
      const playlists = await drive.loadPlaylists();
      if (playlists && !get().playlistsDirty) set({ playlists });
    } catch { /* non-critical */ }
  },

  setPlaylists: (playlists: Playlist[]) => {
    // 다른 편집과 동일하게 lazy — Drive 반영은 Save 버튼(saveDirtyArticles)에서
    set({ playlists, playlistsDirty: true });
  },

  togglePlaylistDelete: (id: string) => {
    // deleteAudioArticle과 동일 패턴 — 재클릭 시 삭제 취소
    const pending = new Set(get().pendingDeletePlaylistIds);
    if (pending.has(id)) {
      pending.delete(id);
    } else {
      pending.add(id);
    }
    set({ pendingDeletePlaylistIds: pending });
  },

  toggleStarArticle: (id: string) => {
    const article = get().audioArticles.find(a => a.id === id);
    if (!article) return;
    const starred = !article.starred;
    set({ audioArticles: get().audioArticles.map(a => a.id === id ? { ...a, starred } as StoreArticle : a) });
    // 학습 편의 상태 — dirty/Save 안 거치고 즉시 index.json patch (Save 안 눌러도, 리로드해도 유지)
    void patchIndexSummary(get, id, s => ({ ...s, starred }));
  },

  // 플레이리스트 커서 — lastIndex(persistLastIndex)와 동일 규칙: dirty/Save 대상 아님.
  // 원격 기준 surgical patch → 미저장 로컬 플레이리스트 편집 유출 없음.
  setPlaylistCursor: async (plId: string, articleId: string) => {
    const local = get().playlists;
    if (local.find(p => p.id === plId)?.lastArticleId === articleId) return;
    if (local.length > 0) {
      set({ playlists: local.map(p => p.id === plId ? { ...p, lastArticleId: articleId } : p) });
    }
    const drive = getDriveService(get().accessToken);
    if (!drive) return;
    try {
      await enqueueIndexWrite(async () => {
        const remote = await drive.loadPlaylists();
        if (remote) await drive.savePlaylists(remote.map(p => p.id === plId ? { ...p, lastArticleId: articleId } : p));
      });
    } catch (e) {
      console.warn('[playlist] cursor persist failed', e);
    }
  },

  loadFullArticle: async (id: string) => {
    console.log('[loadFullArticle] START', id);
    // Skip if already loaded
    const existing = get().audioArticles.find(a => a.id === id);
    if (existing?.kind === 'loaded') {
      console.log('[loadFullArticle] already loaded, skip');
      return;
    }
    const drive = getDriveService(get().accessToken);
    if (!drive) { console.error('[loadFullArticle] no drive service'); throw new Error('Drive 인증 필요'); }
    try {
      const rawArticle = await drive.getArticle(id);
      console.log('[loadFullArticle] getArticle result:', rawArticle ? { id: rawArticle.id, sentencesLen: rawArticle.sentences.length } : 'NULL');
      if (!rawArticle) throw new Error(`Article ${id} not found on Drive`);
      // Merge summary-level fields (may have local changes) with full article data
      const prev = get().audioArticles.find(a => a.id === id);
      const loaded: FullArticle = {
        kind: 'loaded',
        id: rawArticle.id,
        title: rawArticle.title,
        sentences: rawArticle.sentences,
        variants: rawArticle.variants,
        activeVariant: rawArticle.activeVariant,
        splitPoints: rawArticle.splitPoints,
        subDeckReviews: rawArticle.subDeckReviews,
        savedAsDeck: prev?.savedAsDeck ?? rawArticle.savedAsDeck,
        savedSentenceIndices: prev?.savedSentenceIndices ?? rawArticle.savedSentenceIndices,
        savedSentenceReview: prev?.savedSentenceReview ?? rawArticle.savedSentenceReview,
        source: prev?.source ?? rawArticle.source,
        exprs: rawArticle.exprs,
        starred: prev?.starred ?? rawArticle.starred,
        lastIndex: prev?.lastIndex ?? rawArticle.lastIndex,
        nextReviewDate: prev?.nextReviewDate ?? rawArticle.nextReviewDate,
        reviewInterval: prev?.reviewInterval ?? rawArticle.reviewInterval ?? 0,
        createdAt: rawArticle.createdAt,
        lastAccessed: rawArticle.lastAccessed,
      };
      set({
        audioArticles: get().audioArticles.map(a => a.id === id ? loaded : a),
      });
      // Clean 기준선:
      //  - 진입 시점에 dirty 아님 → 현재 상태(loaded) 그대로가 "저장된 상태".
      //    (ri/sr 등은 silent patch로 index.json에 이미 영속 — {id}.json 원본으로 잡으면
      //     두 파일이 어긋난 아티클이 영구 dirty가 되어 SAVE가 안 꺼짐)
      //  - dirty(미저장 편집 보유) → Drive 원본({id}.json) 기준 — prev를 섞으면 checkClean이
      //    미저장 편집을 '이미 저장됨'으로 오판해 dirty를 지움 (편집 유실 경로)
      const wasDirty = get().dirtyAudioIds.has(id);
      const baseline: FullArticle = wasDirty
        ? {
            ...loaded,
            savedAsDeck: rawArticle.savedAsDeck,
            savedSentenceIndices: rawArticle.savedSentenceIndices,
            savedSentenceReview: rawArticle.savedSentenceReview,
            source: rawArticle.source,
            reviewInterval: rawArticle.reviewInterval ?? 0,
          }
        : loaded;
      const cleanSnapshots = new Map(get().cleanAudioSnapshots);
      const cleanIntervals = new Map(get().cleanAudioIntervals);
      cleanSnapshots.set(id, snapshotArticle(baseline));
      cleanIntervals.set(id, baseline.reviewInterval || 0);
      set({ cleanAudioSnapshots: cleanSnapshots, cleanAudioIntervals: cleanIntervals });
      checkCleanAndUpdateDirty(get, set, id); // dirty 정확성 동기화 (clean이면 no-op)
    } catch (error) {
      if (error instanceof DriveAuthError) {
        set({ needsReAuth: true, error: '토큰 만료 — 재로그인 후 자동 저장됩니다' });
      } else {
        const errorMessage = error instanceof Error ? error.message : 'Failed to load article';
        set({ error: errorMessage });
      }
    }
  },

  saveAudioArticle: async (article: AudioArticle) => {
    const drive = getDriveService(get().accessToken);
    if (!drive) {
      set({ error: 'Drive 인증 필요' });
      return;
    }
    try {
      // Save JSON metadata to Drive (AudioArticle persistence type)
      await drive.saveArticle(article);

      // Update index with new article (직렬화 큐 — quiet patch와의 last-writer-wins 방지)
      await enqueueIndexWrite(() => drive.updateIndex(article));

      // Upload MP3 to Drive (only if not already there) + cache locally
      if (article.audioBlob) {
        await drive.uploadMp3(article.id, article.audioBlob);
        await localDB.cacheMp3(article.id, article.audioBlob);
      }

      // Reload list from Drive
      await get().loadAudioArticles();
    } catch (error) {
      if (error instanceof DriveAuthError) {
        set({ needsReAuth: true, error: '토큰 만료 — 재로그인 후 자동 저장됩니다' });
      } else {
        const errorMessage = error instanceof Error ? error.message : 'Failed to save audio article';
        set({ error: errorMessage });
      }
    }
  },

  deleteAudioArticle: async (id: string) => {
    // Mark for deletion locally — actual Drive delete on "저장"
    const pending = new Set(get().pendingDeleteIds);
    if (pending.has(id)) {
      // Toggle: undo delete
      pending.delete(id);
    } else {
      pending.add(id);
    }
    set({ pendingDeleteIds: pending });
  },

  // SubDeck actions
  loadSubDecks: async () => {
    try {
      // Drive splitPoints = SSOT. Reconcile local SubDecks with Drive state.
      const audioArticles = get().audioArticles;
      for (const aa of audioArticles) {
        const existing = await localDB.getSubDecksByParent(aa.id);

        if (!aa.splitPoints?.length) {
          // No splitPoints in Drive → remove any stale local SubDecks
          for (const old of existing) {
            await localDB.deleteSubDeck(old.id);
          }
          continue;
        }

        // Build expected ranges from splitPoints
        const sorted = [...aa.splitPoints].sort((a, b) => a - b);
        const expectedRanges: { start: number; end: number }[] = [];
        let prev = 0;
        for (let i = 0; i <= sorted.length; i++) {
          const end = i < sorted.length ? sorted[i] + 1 : getSentenceCount(aa);
          expectedRanges.push({ start: prev, end });
          prev = end;
        }

        // Check if existing SubDecks match expected ranges
        const matches = existing.length === expectedRanges.length &&
          expectedRanges.every((r, i) => existing[i].startIndex === r.start && existing[i].endIndex === r.end);

        if (matches) continue; // Already in sync

        // Mismatch → rebuild. Restore review from Drive subDeckReviews first, then local fallback.
        const driveReviewMap = new Map(
          (aa.subDeckReviews || []).map(r => [`${r.startIndex}_${r.endIndex}`, r])
        );
        const localReviewMap = new Map(existing.map(d => [`${d.startIndex}_${d.endIndex}`, d]));
        for (const old of existing) {
          await localDB.deleteSubDeck(old.id);
        }

        for (let i = 0; i < expectedRanges.length; i++) {
          const r = expectedRanges[i];
          const driveReview = driveReviewMap.get(`${r.start}_${r.end}`);
          const localReview = localReviewMap.get(`${r.start}_${r.end}`);
          await localDB.saveSubDeck({
            id: `${aa.id}_${r.start}_${r.end}_${Date.now()}_${i}`,
            parentId: aa.id,
            title: `${aa.title} Part ${i + 1}`,
            startIndex: r.start,
            endIndex: r.end,
            nextReviewDate: driveReview?.nextReviewDate ? new Date(driveReview.nextReviewDate) : localReview?.nextReviewDate ?? null,
            reviewInterval: driveReview?.reviewInterval ?? localReview?.reviewInterval ?? 0,
            createdAt: localReview?.createdAt ?? new Date(),
            lastAccessed: driveReview?.lastAccessed ? new Date(driveReview.lastAccessed) : localReview?.lastAccessed ?? new Date(),
          });
        }
      }

      // Also clean up orphaned SubDecks (parent deleted from Drive)
      const allSubDecks = await localDB.getSubDecks();
      const audioIds = new Set(audioArticles.map(a => a.id));
      for (const sd of allSubDecks) {
        if (!audioIds.has(sd.parentId)) {
          await localDB.deleteSubDeck(sd.id);
        }
      }

      // 삭제된 영상이 플레이리스트에 남아있으면 로드 시 자동 정리 ("(삭제된 영상)" 표기 방지)
      const currentPlaylists = get().playlists;
      const cleanedPlaylists = currentPlaylists.map(p => ({
        ...p,
        articleIds: p.articleIds.filter(aid => audioIds.has(aid)),
        lastArticleId: p.lastArticleId && !audioIds.has(p.lastArticleId) ? undefined : p.lastArticleId,
      }));
      if (cleanedPlaylists.some((p, i) => p.articleIds.length !== currentPlaylists[i].articleIds.length)) {
        get().setPlaylists(cleanedPlaylists);
      }

      const subDecks = await localDB.getSubDecks();
      const cleanSdIntervals = new Map<string, number>();
      subDecks.forEach(sd => cleanSdIntervals.set(sd.id, sd.reviewInterval || 0));
      set({ subDecks, cleanSubDeckIntervals: cleanSdIntervals });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load sub-decks';
      set({ error: errorMessage });
    }
  },

  createSubDeck: async (parentId: string, title: string, startIndex: number, endIndex: number) => {
    try {
      const subDeck: SubDeck = {
        id: `${parentId}_${startIndex}_${endIndex}_${Date.now()}`,
        parentId,
        title,
        startIndex,
        endIndex,
        nextReviewDate: null,
        reviewInterval: 0,
        createdAt: new Date(),
        lastAccessed: new Date(),
      };
      await localDB.saveSubDeck(subDeck);
      await get().loadSubDecks();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to create sub-deck';
      set({ error: errorMessage });
    }
  },

  deleteSubDeck: async (id: string) => {
    try {
      await localDB.deleteSubDeck(id);
      const current = get().subDecks;
      set({ subDecks: current.filter(s => s.id !== id) });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to delete sub-deck';
      set({ error: errorMessage });
    }
  },

  // Save all dirty audio articles to Drive (user clicks "저장")
  // CQRS-lite: full article dirty → write {id}.json + index.json
  //            summary-only dirty → write index.json only
  patchArticleSummary: async (id: string, patch: Partial<ArticleSummary>) => {
    await patchIndexSummary(get, id, s => ({ ...s, ...patch }));
  },

  saveDirtyArticles: (opts = {}) => {
    const { auto = false, deleteIds } = opts;
    const run = async () => {
    const drive = getDriveService(get().accessToken);
    if (!drive) return;
    const dirtyIds = get().dirtyAudioIds;
    const pendingDeletes = deleteIds ? new Set(deleteIds) : auto ? new Set<string>() : get().pendingDeleteIds;
    const playlistsDirty = get().playlistsDirty;
    const pendingPlaylistDeletes = auto || deleteIds ? new Set<string>() : get().pendingDeletePlaylistIds;
    const written = new Map<string, StoreArticle>(); // 실제로 올린 상태 — 저장 중에 바뀐 편집을 '저장됨'으로 착각하지 않도록
    if (dirtyIds.size === 0 && pendingDeletes.size === 0 && !playlistsDirty && pendingPlaylistDeletes.size === 0) return;

    try {
      if (!auto) set({ isLoading: true });

      // 1. Process pending deletes
      for (const deleteId of Array.from(pendingDeletes)) {
        await drive.deleteArticle(deleteId);
        await localDB.removeCachedMp3(deleteId);
        await localDB.deleteSubDecksByParent(deleteId);
      }
      if (pendingDeletes.size > 0) {
        const remaining = get().audioArticles.filter(a => !pendingDeletes.has(a.id));
        // 삭제된 영상은 플레이리스트에서도 제거 — 안 하면 "(삭제된 영상)" 고아 항목만 남음
        const currentPlaylists = get().playlists;
        const cleanedPlaylists = currentPlaylists.map(p => ({
          ...p,
          articleIds: p.articleIds.filter(aid => !pendingDeletes.has(aid)),
          lastArticleId: p.lastArticleId && pendingDeletes.has(p.lastArticleId) ? undefined : p.lastArticleId,
        }));
        const playlistsChanged = cleanedPlaylists.some((p, i) => p.articleIds.length !== currentPlaylists[i].articleIds.length);
        set({
          audioArticles: remaining,
          pendingDeleteIds: new Set(Array.from(get().pendingDeleteIds).filter(x => !pendingDeletes.has(x))),
          dirtyAudioIds: new Set(Array.from(get().dirtyAudioIds).filter(x => !pendingDeletes.has(x))),
          playlists: cleanedPlaylists,
          playlistsDirty: get().playlistsDirty || playlistsChanged,
        });
        await get().loadSubDecks();
      }

      // 2. Save dirty articles — discriminated union eliminates need for sentences guard
      for (const articleId of Array.from(dirtyIds)) {
        if (pendingDeletes.has(articleId)) continue;
        const article = get().audioArticles.find(a => a.id === articleId);
        if (!article) continue;
        written.set(articleId, article);

        if (article.kind === 'loaded') {
          // FullArticle — write individual {id}.json to Drive
          // Collect SubDeck review state into article, preserving saved flags
          const subs = get().subDecks.filter(sd => sd.parentId === articleId);
          const existingReviews = article.subDeckReviews || [];
          const subDeckReviews = subs.map(sd => {
            const existing = existingReviews.find(r => r.startIndex === sd.startIndex && r.endIndex === sd.endIndex);
            return {
              startIndex: sd.startIndex,
              endIndex: sd.endIndex,
              nextReviewDate: sd.nextReviewDate ? new Date(sd.nextReviewDate).toISOString() : null,
              reviewInterval: sd.reviewInterval || 0,
              lastAccessed: sd.lastAccessed ? new Date(sd.lastAccessed).toISOString() : undefined,
              saved: existing?.saved || false,
            };
          });
          // FullArticle structurally satisfies AudioArticle — safe to pass directly
          await drive.saveArticle({ ...article, subDeckReviews } as AudioArticle);
        }
        // SummaryArticle dirty → index.json sync below handles it (no individual JSON write needed)
      }

      // 3. Merge into index.json — 원격 index 기준, dirty만 upsert + 삭제분 제거 (single write)
      // 전체 덮어쓰기 금지: stale 클라이언트의 Save가 다른 기기 업로드분을 index에서 지우는 사고 방지
      // (playlist만 dirty면 index 무변경 — 재기록 스킵) — 직렬화 큐 경유 (quiet patch와 race 방지)
      if (dirtyIds.size > 0 || pendingDeletes.size > 0) {
      await enqueueIndexWrite(async () => {
        const remoteIndex = await drive.loadIndex();
        let summaries: ArticleSummary[];
        if (remoteIndex) {
          const merged = new Map(
            remoteIndex.filter(s => !pendingDeletes.has(s.id)).map(s => [s.id, s] as const)
          );
          for (const articleId of Array.from(dirtyIds)) {
            if (pendingDeletes.has(articleId)) continue;
            const article = written.get(articleId);
            const live = get().audioArticles.find(a => a.id === articleId); // 위치·고정은 따로 저장되므로 최신값
            if (article) merged.set(articleId, { ...toIndexSummary(article), lastIndex: live?.lastIndex, starred: live?.starred });
          }
          summaries = Array.from(merged.values());
        } else {
          // index 자체가 없음(최초/재구축 직후) — 스토어 전체로 생성
          summaries = get().audioArticles.map(toIndexSummary);
        }
        await drive.saveIndex(summaries);
      });

      // 4. Update clean snapshots to current saved state
      const cleanIntervals = new Map(get().cleanAudioIntervals);
      const cleanSnapshots = new Map(get().cleanAudioSnapshots);
      written.forEach((article, articleId) => {
        cleanIntervals.set(articleId, article.reviewInterval || 0);
        cleanSnapshots.set(articleId, snapshotArticle(article));
      });
      set({ cleanAudioIntervals: cleanIntervals, cleanAudioSnapshots: cleanSnapshots });
      written.forEach((_, articleId) => checkCleanAndUpdateDirty(get, set, articleId));
      }

      // 5. Flush playlist edits (create/rename/reorder/delete/mode 전부 lazy 경유)
      if (get().playlistsDirty || pendingPlaylistDeletes.size > 0) {
        const before = get().playlists;
        const remaining = before.filter(p => !pendingPlaylistDeletes.has(p.id));
        await enqueueIndexWrite(() => drive.savePlaylists(remaining));
        const changedMeanwhile = get().playlists !== before;
        set({
          playlists: get().playlists.filter(p => !pendingPlaylistDeletes.has(p.id)),
          playlistsDirty: changedMeanwhile,
          pendingDeletePlaylistIds: new Set(Array.from(get().pendingDeletePlaylistIds).filter(x => !pendingPlaylistDeletes.has(x))),
        });
      }
      set({ saveFailed: false });
    } catch (error) {
      if (error instanceof DriveAuthError) {
        // Dirty IDs preserved — re-auth dialog will trigger retry
        set({ needsReAuth: true, saveFailed: true });
      } else {
        console.error('[save] failed', error);
        set({ saveFailed: true, error: '저장하지 못했습니다. 인터넷 연결을 확인한 뒤 ‘다시 저장’을 눌러 주세요.' });
      }
    } finally {
      if (!auto) set({ isLoading: false });
    }
    };
    const p = saveQueue.then(run, run);
    saveQueue = p.catch(() => { /* 다음 저장은 계속 */ });
    return p;
  },

  // Review actions — local state only, marks dirty (자동 저장이 Drive에 반영)
  markReviewDone: async (type: 'article' | 'audio' | 'subdeck' | 'saved-sentences', id: string) => {
    try {
      if (type === 'audio') {
        const article = get().audioArticles.find(a => a.id === id);
        if (!article) return;
        const interval = article.reviewInterval || 1;
        const next = new Date();
        next.setDate(next.getDate() + interval);
        const updated = { ...article, reviewInterval: interval, nextReviewDate: next, lastAccessed: new Date() };
        set({ audioArticles: get().audioArticles.map(a => a.id === id ? updated : a) });
        checkCleanAndUpdateDirty(get, set, id);
      } else if (type === 'article') {
        await localDB.markReviewDone('article', id);
        await get().loadArticles();
        void get().syncScripts();
        const article = await localDB.getArticleById(id);
        if (article?.sheetRow) {
          const token = get().accessToken;
          const config = get().googleSheetsConfig;
          if (token && config) {
            const sheetsService = new GoogleSheetsService(token, config);
            sheetsService.syncReviewFields(article).catch(() => {});
          }
        }
      } else if (type === 'saved-sentences') {
        const article = get().audioArticles.find(a => a.id === id);
        if (!article) return;
        const interval = article.savedSentenceReview?.reviewInterval || 1;
        const next = new Date();
        next.setDate(next.getDate() + interval);
        const updated = { ...article, savedSentenceReview: { reviewInterval: interval, nextReviewDate: next.toISOString() } };
        set({ audioArticles: get().audioArticles.map(a => a.id === id ? updated : a) });
        checkCleanAndUpdateDirty(get, set, id);
      } else {
        // SubDeck: local state + mark parent dirty
        const deck = get().subDecks.find(d => d.id === id);
        if (!deck) return;
        const interval = deck.reviewInterval || 1;
        const next = new Date();
        next.setDate(next.getDate() + interval);
        const updated = { ...deck, reviewInterval: interval, nextReviewDate: next, lastAccessed: new Date() };
        set({ subDecks: get().subDecks.map(d => d.id === id ? updated : d) });
        putSubDeckReview(get, set, updated);
        checkCleanAndUpdateDirty(get, set, deck.parentId);
        await localDB.markReviewDone('subdeck', id);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to mark review done';
      set({ error: errorMessage });
    }
  },

  // silent=true (완주 자동복습): dirty/Save 경유 없이 index.json에 복습 필드만 조용히 patch —
  // persistLastIndex와 동일 규칙. 수동 사이클(홈 chip)은 기존대로 dirty→Save.
  cycleReviewInterval: async (type: 'article' | 'audio' | 'subdeck' | 'saved-sentences', id: string, silent = false, to?: number) => {
    try {
      if (type === 'audio') {
        const article = get().audioArticles.find(a => a.id === id);
        if (!article) return;
        const wasClean = !get().dirtyAudioIds.has(id);
        const newInterval = to ?? localDB.cycleInterval(article.reviewInterval || 0);
        let nextReviewDate: Date | null = null;
        if (newInterval > 0) {
          nextReviewDate = new Date();
          nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);
        }
        const updated = { ...article, reviewInterval: newInterval, nextReviewDate, lastAccessed: new Date() };
        set({ audioArticles: get().audioArticles.map(a => a.id === id ? updated : a) });
        if (silent) {
          if (wasClean) {
            // interval 변경이 dirty로 잡히지 않도록 clean 기준선을 현재 상태로 이동
            const snaps = new Map(get().cleanAudioSnapshots);
            snaps.set(id, snapshotArticle(updated));
            set({ cleanAudioSnapshots: snaps });
          }
          await patchIndexSummary(get, id, s => ({
            ...s,
            reviewInterval: newInterval,
            nextReviewDate: nextReviewDate ? nextReviewDate.toISOString() : null,
          }));
        } else {
          checkCleanAndUpdateDirty(get, set, id);
        }
      } else if (type === 'article') {
        const record = await localDB.getArticleById(id);
        if (!record) return;
        const newInterval = to ?? localDB.cycleInterval(record.reviewInterval || 0);
        await localDB.setReviewInterval('article', id, newInterval);
        await get().loadArticles();
        void get().syncScripts();
        const article = await localDB.getArticleById(id);
        if (article?.sheetRow) {
          const token = get().accessToken;
          const config = get().googleSheetsConfig;
          if (token && config) {
            const sheetsService = new GoogleSheetsService(token, config);
            sheetsService.syncReviewFields(article).catch(() => {});
          }
        }
      } else if (type === 'saved-sentences') {
        const article = get().audioArticles.find(a => a.id === id);
        if (!article) return;
        const wasClean = !get().dirtyAudioIds.has(id);
        const currentInterval = article.savedSentenceReview?.reviewInterval || 0;
        const newInterval = to ?? localDB.cycleInterval(currentInterval);
        let nextReviewDate: string | null = null;
        if (newInterval > 0) {
          const d = new Date(); d.setDate(d.getDate() + newInterval);
          nextReviewDate = d.toISOString();
        }
        const updated = { ...article, savedSentenceReview: { reviewInterval: newInterval, nextReviewDate } };
        set({ audioArticles: get().audioArticles.map(a => a.id === id ? updated : a) });
        if (silent) {
          if (wasClean) {
            const snaps = new Map(get().cleanAudioSnapshots);
            snaps.set(id, snapshotArticle(updated));
            set({ cleanAudioSnapshots: snaps });
          }
          await patchIndexSummary(get, id, s => ({
            ...s,
            savedSentenceReview: { reviewInterval: newInterval, nextReviewDate },
          }));
        } else {
          checkCleanAndUpdateDirty(get, set, id);
        }
      } else {
        // SubDeck: local state + mark parent dirty only if changed from clean
        const deck = get().subDecks.find(d => d.id === id);
        if (!deck) return;
        const newInterval = to ?? localDB.cycleInterval(deck.reviewInterval || 0);
        let nextReviewDate: Date | null = null;
        if (newInterval > 0) {
          nextReviewDate = new Date();
          nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);
        }
        const updated = { ...deck, reviewInterval: newInterval, nextReviewDate };
        set({ subDecks: get().subDecks.map(d => d.id === id ? updated : d) });
        if (silent) {
          // 부모 article의 index summary에서 해당 subdeck 엔트리만 patch
          await patchIndexSummary(get, deck.parentId, s => ({
            ...s,
            subDeckReviews: (s.subDeckReviews || []).map(r =>
              r.startIndex === deck.startIndex && r.endIndex === deck.endIndex
                ? { ...r, reviewInterval: newInterval, nextReviewDate: nextReviewDate ? nextReviewDate.toISOString() : null }
                : r),
          }));
        } else {
          // SubDeck review is stored in parent article's subDeckReviews — update snapshot there
          putSubDeckReview(get, set, updated);
          checkCleanAndUpdateDirty(get, set, deck.parentId);
        }
        await localDB.setReviewInterval('subdeck', id, newInterval);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to cycle review interval';
      set({ error: errorMessage });
    }
  },

  updateSavedSentenceIndices: (articleId: string, indices: number[]) => {
    const article = get().audioArticles.find(a => a.id === articleId);
    if (!article) return;
    const updated = { ...article, savedSentenceIndices: indices };
    set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? updated : a) });
    checkCleanAndUpdateDirty(get, set, articleId);
  },

  updateArticleSource: (articleId: string, source: string) => {
    const article = get().audioArticles.find(a => a.id === articleId);
    if (!article) return;
    set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? { ...a, source: source || undefined } : a) });
    checkCleanAndUpdateDirty(get, set, articleId);
  },

  // resume 커서 로컬 반영 — Save 버튼/dirty와 무관(snapshot에서 li 제외). 저장 경로가 최신 커서를 쓰도록 동기 세팅.
  setResumeCursor: (articleId: string, index: number) => {
    const article = get().audioArticles.find(a => a.id === articleId);
    if (!article || article.lastIndex === index) return;
    set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? { ...a, lastIndex: index } : a) });
  },

  // 커서 자동저장(exit/백그라운드) — index.json에 이 아티클 lastIndex만 surgical write(조용히, 경고 없음).
  // Drive의 마지막 저장 index를 읽어 lastIndex만 patch → 미저장 콘텐츠 편집(hidden 등) 유출 없음.
  // ponytail: exit마다 index GET+PUT 1회. 위치 안 바뀌면 setResumeCursor early-return. 과하면 로컬 캐시 후 배치.
  persistLastIndex: async (articleId: string, index: number) => {
    get().setResumeCursor(articleId, index);
    await patchIndexSummary(get, articleId, s => ({ ...s, lastIndex: index }));
  },

  updateArticleSentences: (articleId: string, sentences: SentenceEntry[]) => {
    const article = get().audioArticles.find(a => a.id === articleId);
    if (!article) return;
    set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? { ...a, sentences } : a) });
    checkCleanAndUpdateDirty(get, set, articleId);
  },

  toggleSavedDeck: (articleId: string, subDeckId?: string) => {
    if (subDeckId) {
      // SubDeck
      const aa = get().audioArticles.find(a => a.id === articleId);
      if (!aa) return;
      const sd = get().subDecks.find(s => s.id === subDeckId);
      if (!sd) return;
      const key = `${sd.startIndex}_${sd.endIndex}`;
      const existing = (aa.subDeckReviews || []).find(r => `${r.startIndex}_${r.endIndex}` === key);
      let reviews;
      if (!existing) {
        reviews = [...(aa.subDeckReviews || []), { startIndex: sd.startIndex, endIndex: sd.endIndex, reviewInterval: 0, saved: true }];
      } else {
        reviews = (aa.subDeckReviews || []).map(r =>
          `${r.startIndex}_${r.endIndex}` === key ? { ...r, saved: !r.saved } : r
        );
      }
      const updated = { ...aa, subDeckReviews: reviews };
      set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? updated : a) });
      checkCleanAndUpdateDirty(get, set, articleId);
    } else {
      // AudioArticle
      const aa = get().audioArticles.find(a => a.id === articleId);
      if (!aa) return;
      const updated = { ...aa, savedAsDeck: !aa.savedAsDeck };
      set({ audioArticles: get().audioArticles.map(a => a.id === articleId ? updated : a) });
      checkCleanAndUpdateDirty(get, set, articleId);
    }
  },

  // Type-safe accessor: get FullArticle by id (returns undefined if not loaded)
  getFullArticle: (id: string) => {
    const a = get().audioArticles.find(a => a.id === id);
    return a?.kind === 'loaded' ? a : undefined;
  },

  // Diagnostic: find articles where Drive JSON has empty sentences but index says sentenceCount > 0
  diagnoseCorrupted: async () => {
    const drive = getDriveService(get().accessToken);
    if (!drive) { console.error('No Drive token'); return; }
    console.log('[diagnose] Scanning all Drive JSONs...');
    const corrupted = await drive.diagnoseCorrupted();
    if (corrupted.length === 0) {
      console.log('[diagnose] ✅ No corrupted articles found');
    } else {
      console.warn(`[diagnose] ❌ ${corrupted.length} corrupted articles:`);
      console.table(corrupted);
    }
  },

  // OAuth actions
  setAccessToken: (token: string | null, expiresIn?: number) => {
    if (token) {
      localDB.saveAccessToken(token, expiresIn);
      set({ accessToken: token, isAuthenticated: true, needsReAuth: false });
    } else {
      localDB.clearAccessToken();
      set({ accessToken: null, isAuthenticated: false });
    }
  },

  loadAccessToken: () => {
    const token = localDB.getAccessToken();
    if (token) {
      set({ accessToken: token, isAuthenticated: true });
    }
  },

  logout: () => {
    localDB.clearAccessToken();
    set({ accessToken: null, isAuthenticated: false, needsReAuth: false });
  },

  setNeedsReAuth: (needs: boolean) => set({ needsReAuth: needs }),

  setTriggerLogin: (fn: (() => void) | null) => set({ triggerLogin: fn }),

  retryAfterReAuth: async () => {
    // After successful re-auth, retry saving dirty articles
    const dirtyIds = get().dirtyAudioIds;
    if (dirtyIds.size > 0 || get().playlistsDirty) {
      console.log('[auth] retrying save for', dirtyIds.size, 'dirty articles after re-auth');
      await get().saveDirtyArticles();
    }
  },

  // Google Sheets config actions
  setGoogleSheetsConfig: (config: GoogleSheetsConfig) => {
    localDB.saveGoogleSheetsConfig(config);
    set({ googleSheetsConfig: config });
  },

  loadGoogleSheetsConfig: () => {
    const config = localDB.getGoogleSheetsConfig();
    set({ googleSheetsConfig: config });
  },

  clearGoogleSheetsConfig: () => {
    localDB.clearGoogleSheetsConfig();
    set({ googleSheetsConfig: null });
  },
}));

// Expose store to browser console for diagnostics
(window as any).__appStore = useAppStore;

// Learning state store for sentence learning screen
interface LearningStore extends LearningState {
  // Window size state
  windowSize: number | 'full'; // 누적 윈도우 크기 (숫자 또는 'full')

  // Actions
  setCurrentIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsCumulative: (cumulative: boolean) => void;
  setWindowSize: (size: number | 'full') => void;
  resetLearningState: () => void;

  // Navigation actions
  goToNextSentence: (maxIndex: number) => void;
  goToPreviousSentence: () => void;
}

export const useLearningStore = create<LearningStore>((set, get) => ({
  // Initial state — 모드/윈도우는 전역 저장된 마지막 사용값으로 시작 (기본: 단일 / 전체)
  currentIndex: 1,
  isPlaying: false,
  isCumulative: readUiPref('isCumulative', false),
  windowSize: readUiPref<number | 'full'>('windowSize', 'full'),

  // Actions — 모드/윈도우 setter는 전역 pref에 영속화.
  // 화면 로직상 강제 전환(특정 문장 점프 등)은 pref를 덮지 않도록 setState 직접 호출로 우회할 것.
  setCurrentIndex: (index: number) => set({ currentIndex: index }),
  setIsPlaying: (playing: boolean) => set({ isPlaying: playing }),
  setIsCumulative: (cumulative: boolean) => { writeUiPref('isCumulative', cumulative); set({ isCumulative: cumulative }); },
  setWindowSize: (size: number | 'full') => { writeUiPref('windowSize', size); set({ windowSize: size }); },

  resetLearningState: () => set({
    currentIndex: 1,
    isPlaying: false,
    isCumulative: readUiPref('isCumulative', false),
    windowSize: readUiPref<number | 'full'>('windowSize', 'full'),
  }),

  // Navigation actions
  goToNextSentence: (maxIndex: number) => {
    const currentIndex = get().currentIndex;
    if (currentIndex < maxIndex) {
      set({
        currentIndex: currentIndex + 1,
        isPlaying: false
      });
    }
  },

  goToPreviousSentence: () => {
    const currentIndex = get().currentIndex;
    if (currentIndex > 1) {
      set({
        currentIndex: currentIndex - 1,
        isPlaying: false
      });
    }
  },
}));

// ── 자동 저장 ── 편집이 멈추고 1초 뒤 Drive에 반영. 탭을 숨기거나 닫을 때는 바로 보낸다.
const hasUnsaved = () => {
  const s = useAppStore.getState();
  return !!s.accessToken && (s.dirtyAudioIds.size > 0 || s.playlistsDirty);
};
let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
const autosave = () => { clearTimeout(autosaveTimer); if (hasUnsaved()) void useAppStore.getState().saveDirtyArticles({ auto: true }); };
useAppStore.subscribe((s, prev) => {
  if (s.dirtyAudioIds === prev.dirtyAudioIds && s.audioArticles === prev.audioArticles && s.playlists === prev.playlists && s.accessToken === prev.accessToken) return;
  if (!hasUnsaved()) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(autosave, 1000);
});
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autosave(); });
  window.addEventListener('online', autosave);
  window.addEventListener('beforeunload', e => { if (hasUnsaved()) { autosave(); e.preventDefault(); e.returnValue = ''; } });
}
