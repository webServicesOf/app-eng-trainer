import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  InputAdornment,
  Alert,
  CircularProgress,
  IconButton,
  Chip,
  Tabs,
  Tab,
  MenuItem,
  FormControlLabel,
  Checkbox,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Divider,
  Menu,
  Snackbar,
  Tooltip,
} from '@mui/material';
import {
  Delete as DeleteIcon,
  Settings as SettingsIcon,
  Refresh as RefreshIcon,
  Logout as LogoutIcon,
  Edit as EditIcon,
  CheckBox,
  CheckBoxOutlineBlank,
  SelectAll,
  DeleteSweep,
  DoneAll as DoneAllIcon,
  Save as SaveIcon,
  Bookmark,
  BookmarkBorder,
  Link as LinkIcon,
  DriveFileRenameOutline as RenameIcon,
  Add as AddIcon,
  Close as CloseIcon,
  ArrowUpward,
  ArrowDownward,
  SortByAlpha,
  Star as StarIcon,
  StarBorder as StarBorderIcon,
  Search as SearchIcon,
  MoreVert as MoreIcon,
  AccountCircle as AccountIcon,
  Notes as NotesIcon,
  EventRepeat as IntervalIcon,
  Undo as UndoIcon,
  TableChart as SheetIcon,
} from '@mui/icons-material';
import { useAppStore } from '../stores/appStore';
import { Article, SavedSentence, AudioArticle, ExprTag, Playlist, SentenceEntry, TranscriptVariants, VariantKey } from '../types';
import { applyVariant } from '../utils/variants';
import { localDB } from '../services/database';
import { googleCloudTtsService } from '../services/googleCloudTtsService';
import { GoogleDriveService, DriveAuthError } from '../services/googleDriveService';
import { usePersistedState } from '../utils/uiPrefs';
import ScriptDialog from '../components/ScriptDialog';

// yt2mp3 폴더에서 감지한 변형 파일들
type VariantFiles = { vtt?: File; whisperx?: File; legacy?: File; meta?: File };

// 제목은 두 줄까지 보여 준다
const TWO_LINES = { fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' } as const;

export const HomeScreen: React.FC = () => {
  const navigate = useNavigate();
  const {
    articles,
    audioArticles,
    subDecks,
    isLoading,
    error,
    googleSheetsConfig,
    isAuthenticated,
    accessToken,
    loadArticles,
    loadAudioArticles,
    saveAudioArticle,
    deleteAudioArticle,
    deleteArticle,
    updateLastAccessed,
    setGoogleSheetsConfig,
    loadGoogleSheetsConfig,
    setLoading,
    setError,
    logout,
    markReviewDone,
    cycleReviewInterval,
    loadSubDecks,
    deleteSubDeck,
    dirtyAudioIds,
    pendingDeleteIds,
    saveDirtyArticles,
    updateSavedSentenceIndices,
    toggleSavedDeck,
    triggerLogin,
    playlists,
    setPlaylists,
    playlistsDirty,
    pendingDeletePlaylistIds,
    togglePlaylistDelete,
    toggleStarArticle,
    syncScripts,
  } = useAppStore();

  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [range, setRange] = useState('Sheet1!A:E');
  const [hasHeader, setHasHeader] = useState(true);
  const [managementMode, setManagementMode] = useState(false);
  const [selectedArticles, setSelectedArticles] = useState<Set<string>>(new Set());
  const [currentTab, setCurrentTab] = usePersistedState<number>('homeTab', 0); // 학습/편집 갔다 와도 탭 유지
  const [sortBy, setSortBy] = useState<'review' | 'name'>('review');
  const [savedSentences, setSavedSentences] = useState<SavedSentence[]>([]);
  // Derive saved deck IDs from Drive SSOT (audioArticles + subDeckReviews)
  const savedDeckIds = React.useMemo(() => {
    const ids = new Set<string>();
    audioArticles.forEach(aa => {
      if (aa.savedAsDeck) ids.add(aa.id);
      (aa.subDeckReviews || []).forEach(r => {
        if (r.saved) {
          const sd = subDecks.find(s => s.parentId === aa.id && s.startIndex === r.startIndex && s.endIndex === r.endIndex);
          if (sd) ids.add(sd.id);
        }
      });
    });
    return ids;
  }, [audioArticles, subDecks]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [pendingUnsaveSentences, setPendingUnsaveSentences] = useState<Set<string>>(new Set());
  const [savedManagementMode, setSavedManagementMode] = useState(false);
  const [selectedSentences, setSelectedSentences] = useState<Set<string>>(new Set());
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [lengthFilter, setLengthFilter] = useState<string>('all');
  const [fetchModeDialogOpen, setFetchModeDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [ttsApiKey, setTtsApiKey] = useState('');
  const [driveFolderName, setDriveFolderName] = useState('eng-trainer');
  const [sheetTabs, setSheetTabs] = useState<string[]>([]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploadMp3File, setUploadMp3File] = useState<File | null>(null);
  // variant files: sentences_VTT.json / sentences_whisperx.json (+ legacy sentences.json)
  const [uploadVariantFiles, setUploadVariantFiles] = useState<VariantFiles | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSource, setUploadSource] = useState('');
  // Batch upload state
  const [batchFolders, setBatchFolders] = useState<{ name: string; mp3: File; files: VariantFiles; skip: boolean }[]>([]);
  // mp3 백필: <video_id>.mp3 평면 폴더 → 제목 suffix(_<video_id>) 매칭 아티클의 Drive mp3 교체
  const [mp3Backfill, setMp3Backfill] = useState<{ vid: string; file: File }[]>([]);
  const [batchMode, setBatchMode] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState('');
  const [editSourceId, setEditSourceId] = useState<string | null>(null);
  const [editSourceValue, setEditSourceValue] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [addAnchorId, setAddAnchorId] = useState<string | null>(null); // shift-click 범위 추가 기준점
  const [plSearch, setPlSearch] = useState(''); // 추가 가능한 영상 제목 필터
  const [deleteAnchorId, setDeleteAnchorId] = useState<string | null>(null); // shift-click 범위 삭제 기준점 (오디오 탭)
  const plScrolledRef = useRef(false); // 다이얼로그 열릴 때 last video 중앙 스크롤 1회 가드
  useEffect(() => { setAddAnchorId(null); setPlSearch(''); plScrolledRef.current = false; }, [editingPlaylistId]);

  const [scriptDialog, setScriptDialog] = useState<{ article: Article | null } | null>(null); // article 없으면 새 대본
  const [rowMenu, setRowMenu] = useState<{ kind: 'audio' | 'article' | 'subdeck'; id: string; anchor: HTMLElement } | null>(null);
  const [accountAnchor, setAccountAnchor] = useState<HTMLElement | null>(null);
  const [notice, setNotice] = useState('');
  const [deletedScript, setDeletedScript] = useState<Article | null>(null); // 삭제 되돌리기용
  const closeRowMenu = () => setRowMenu(null);

  const [audioLoadedOnce, setAudioLoadedOnce] = useState(false); // 첫 목록 응답 전에는 '없음'이라고 말하지 않는다

  // login is now global — use triggerLogin from store
  const login = useCallback(() => {
    if (triggerLogin) triggerLogin();
  }, [triggerLogin]);

  useEffect(() => {
    loadGoogleSheetsConfig();
    loadArticles();
    // Audio articles loaded after token check below

    // Load saved settings
    const savedKey = localStorage.getItem('google_cloud_tts_api_key');
    if (savedKey) setTtsApiKey(savedKey);
    const savedFolder = localStorage.getItem('drive_folder_name');
    if (savedFolder) setDriveFolderName(savedFolder);
  }, [loadArticles, loadGoogleSheetsConfig]);

  // Load Drive-backed data + settings when authenticated
  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;
    const init = async () => {
      // Load settings from Drive
      try {
        const drive = new GoogleDriveService(accessToken);
        const settings = await drive.loadSettings();
        if (settings) {
          if (settings.spreadsheetId) {
            setSpreadsheetId(settings.spreadsheetId);
            setRange(settings.range || 'Sheet1!A:E');
            setHasHeader(settings.hasHeader !== undefined ? settings.hasHeader : true);
            setGoogleSheetsConfig({
              spreadsheetId: settings.spreadsheetId,
              range: settings.range || 'Sheet1!A:E',
              hasHeader: settings.hasHeader !== undefined ? settings.hasHeader : true,
            });
          }
          if (settings.driveFolderName) {
            setDriveFolderName(settings.driveFolderName);
            localStorage.setItem('drive_folder_name', settings.driveFolderName);
          }
        }
      } catch { /* ignore settings load failure */ }
      // Load audio articles + subdecks
      await loadAudioArticles();
      setAudioLoadedOnce(true);
      await loadSubDecks();
      await syncScripts();
    };
    init();
  }, [isAuthenticated, accessToken]); // eslint-disable-line react-hooks/exhaustive-deps


  useEffect(() => {
    if (currentTab === 2) {
      loadSavedSentences();
    }
  }, [currentTab]);

  const handleSaveAllSettings = async () => {
    // TTS API key (local only — sensitive)
    // 비우고 저장하면 기본 음성으로 돌아간다
    googleCloudTtsService.setApiKey(ttsApiKey.trim());
    if (!ttsApiKey.trim()) localStorage.removeItem('google_cloud_tts_api_key');
    // Drive folder name
    if (driveFolderName.trim()) {
      localStorage.setItem('drive_folder_name', driveFolderName);
    }
    // Sheets config
    if (spreadsheetId && range) {
      setGoogleSheetsConfig({ spreadsheetId, range, hasHeader });
    }
    // Sync non-sensitive settings to Drive
    if (accessToken) {
      const drive = new GoogleDriveService(accessToken);
      drive.saveSettings({
        spreadsheetId,
        range,
        hasHeader,
        driveFolderName: driveFolderName.trim() || 'eng-trainer',
      }).catch(() => {});
    }
    setSettingsDialogOpen(false);
  };

  const handleFetchSheetTabs = async () => {
    if (!spreadsheetId.trim() || !accessToken) return;
    try {
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!res.ok) throw new Error(`${res.status}`);
      const data = await res.json();
      const tabs = (data.sheets || []).map((s: any) => s.properties.title);
      setSheetTabs(tabs);
    } catch (e) {
      console.error('Failed to fetch sheet tabs:', e);
      setSheetTabs([]);
    }
  };

  const handleRenameAudioArticle = async (id: string, newTitle: string) => {
    if (!newTitle.trim()) return;
    const aa = audioArticles.find(a => a.id === id);
    if (!aa) return;
    const trimmed = newTitle.trim();
    if (aa.kind === 'loaded') {
      // FullArticle — safe to save full JSON
      await saveAudioArticle({ ...aa, title: trimmed, lastAccessed: new Date() } as AudioArticle);
    } else {
      // SummaryArticle — index-only update via Drive, never write empty sentences
      if (accessToken) {
        const drive = new GoogleDriveService(accessToken);
        const summaries = await drive.loadIndex();
        if (summaries) {
          const idx = summaries.findIndex(s => s.id === id);
          if (idx >= 0) {
            summaries[idx] = { ...summaries[idx], title: trimmed, lastAccessed: new Date().toISOString() };
            await drive.saveIndex(summaries);
          }
        }
      }
      await loadAudioArticles();
    }
    // Update SubDeck titles
    const subs = await localDB.getSubDecksByParent(id);
    for (const sd of subs) {
      const partMatch = sd.title.match(/Part \d+$/);
      const partSuffix = partMatch ? partMatch[0] : `${sd.startIndex}-${sd.endIndex}`;
      await localDB.saveSubDeck({ ...sd, title: `${trimmed} ${partSuffix}` });
    }
    await loadSubDecks();
    setEditingTitleId(null);
  };

  /** Parse a sentences_*.json file → normalized SentenceEntry[] (+ embedded source) */
  const parseSentencesFile = async (f: File): Promise<{ sentences: SentenceEntry[]; source?: string }> => {
    const parsed = JSON.parse(await f.text());
    // Support both array format and object format {source, sentences}
    const raw = Array.isArray(parsed) ? parsed : parsed.sentences;
    const source = Array.isArray(parsed) ? undefined : parsed.source;
    const sentences: SentenceEntry[] = raw.map((s: any, i: number) => ({
      index: s.index ?? i + 1,
      text: s.text,
      start: s.start ?? 0,
      end: s.end ?? 0,
      words: s.words,
      memo: s.memo,
    }));
    return { sentences, source };
  };

  /** meta.json → ExprTag[] (없거나 깨지면 undefined) */
  const parseMetaFile = async (f: File): Promise<ExprTag[] | undefined> => {
    try {
      const m = JSON.parse(await f.text());
      if (Array.isArray(m?.exprs)) {
        const valid = m.exprs.filter((x: any) => typeof x?.surface === 'string');
        if (valid.length > 0) return valid.map((x: any) => ({ surface: x.surface, tier: x.tier, sent_idx: x.sent_idx }));
      }
    } catch (e) {
      console.warn('meta.json parse failed:', e);
    }
    return undefined;
  };

  /** Upload a single article from mp3 + variant files (VTT/whisperX, or legacy single) + title */
  const uploadSingleArticle = async (mp3: File, files: VariantFiles, title: string, source?: string) => {
    let jsonSource: string | undefined;
    let sentences: SentenceEntry[] = [];
    let variants: TranscriptVariants | undefined;
    let activeVariant: VariantKey | undefined;

    if (files.vtt || files.whisperx) {
      // 각 variant = 자기 sentences만 담은 독립 번들 (split/subdeck/saved는 편집하며 생성됨)
      variants = {};
      if (files.vtt) { const r = await parseSentencesFile(files.vtt); variants.vtt = { sentences: r.sentences }; jsonSource = jsonSource ?? r.source; }
      if (files.whisperx) { const r = await parseSentencesFile(files.whisperx); variants.whisperx = { sentences: r.sentences }; jsonSource = jsonSource ?? r.source; }
      activeVariant = variants.vtt ? 'vtt' : 'whisperx'; // default active = VTT, else whisperX
    } else if (files.legacy) {
      const r = await parseSentencesFile(files.legacy);
      sentences = r.sentences; jsonSource = r.source; // old folder → single transcript, no variants
    } else {
      throw new Error('sentences 파일이 없습니다 (sentences_VTT.json / sentences_whisperx.json / sentences.json)');
    }

    // meta.json → 표현 태그 (없거나 깨져도 업로드는 진행)
    const exprs = files.meta ? await parseMetaFile(files.meta) : undefined;

    // placeholder(~4KB) mp3 업로드 차단 — Drive는 SSOT라 placeholder가 올라가면
    // 모든 클라이언트에서 무음 재생. yt2mp3 실파일(짧은 쇼츠도 64kbps에서 20KB↑) 확인.
    if (mp3.size <= 20_000) {
      throw new Error(`"${title}" mp3가 placeholder 크기(${mp3.size}B ≤ 20KB)입니다. yt2mp3 실파일인지 확인 후 다시 업로드하세요.`);
    }

    const audioBlob = new Blob([await mp3.arrayBuffer()], { type: 'audio/mpeg' });

    let audioArticle: AudioArticle = {
      id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      audioBlob,
      sentences,
      variants,
      activeVariant,
      source: source || jsonSource || undefined,
      exprs,
      nextReviewDate: null,
      reviewInterval: 0,
      createdAt: new Date(),
      lastAccessed: new Date(),
    };
    // variant 아티클: 활성 슬롯을 top-level 미러로 끌어올림 (sentences 등)
    if (variants && activeVariant) audioArticle = applyVariant(audioArticle, activeVariant);

    await saveAudioArticle(audioArticle);
  };

  /** 기존 아티클 태그만 갱신 (mp3/문장 재업로드 없이 {id}.json 패치) — 성공 시 true */
  const updateTagsFor = async (
    drive: GoogleDriveService,
    fileIds: Map<string, string>,
    articleId: string,
    metaFile: File,
  ): Promise<boolean> => {
    const exprs = await parseMetaFile(metaFile);
    if (!exprs) return false;
    const fileId = fileIds.get(`${articleId}.json`);
    if (!fileId) return false;
    await drive.patchArticleExprs(fileId, `${articleId}.json`, exprs);
    useAppStore.setState(state => ({
      audioArticles: state.audioArticles.map(a =>
        a.id === articleId && a.kind === 'loaded' ? { ...a, exprs } : a),
    }));
    return true;
  };

  const handleUploadAudioArticle = async () => {
    const hasJson = uploadVariantFiles && (uploadVariantFiles.vtt || uploadVariantFiles.whisperx || uploadVariantFiles.legacy);
    if (!uploadMp3File || !hasJson || !uploadTitle.trim()) {
      setNotice('제목, MP3, sentences 파일 모두 필요합니다. 로컬에서 yt2mp3 실행 후 업로드하세요.');
      return;
    }

    try {
      setLoading(true);

      // 배치와 동일한 중복 분기: 같은 제목 존재 → 재업로드 금지, meta.json 있으면 태그만 갱신
      const title = uploadTitle.trim();
      const existing = useAppStore.getState().audioArticles.find(a => a.title === title);
      if (existing) {
        if (uploadVariantFiles?.meta && accessToken) {
          const drive = new GoogleDriveService(accessToken);
          const fileIds = await drive.listDataFileIds();
          if (await updateTagsFor(drive, fileIds, existing.id, uploadVariantFiles.meta)) {
            setNotice(`"${title}" 이미 존재 — 태그만 갱신했습니다.`);
            setUploadMp3File(null);
            setUploadVariantFiles(null);
            setUploadTitle('');
            setUploadSource('');
            setUploadDialogOpen(false);
            return;
          }
        }
        setNotice(`"${title}" 이미 존재 — 스킵. 새로 올리려면 제목을 바꾸세요.`);
        return;
      }

      await uploadSingleArticle(uploadMp3File, uploadVariantFiles!, title, uploadSource.trim());

      setUploadMp3File(null);
      setUploadVariantFiles(null);
      setUploadTitle('');
      setUploadSource('');
      setUploadDialogOpen(false);
    } catch (error) {
      console.error('Upload failed:', error);
      setNotice('업로드 실패: ' + (error instanceof Error ? error.message : 'Unknown error'));
    } finally {
      setLoading(false);
    }
  };

  /** 아티클 → 유튜브 영상 ID 후보: 제목 suffix(_<id>) + source URL 둘 다 (옛 제목 형식 커버) */
  const extractVideoIds = (a: { title: string; source?: string }): string[] => {
    const ids = new Set<string>();
    const t = a.title.match(/_([A-Za-z0-9_-]{11})$/);
    if (t) ids.add(t[1]);
    const s = a.source?.match(/(?:youtu\.be\/|[?&]v=|embed\/|\/v\/)([A-Za-z0-9_-]{11})/);
    if (s) ids.add(s[1]);
    return Array.from(ids);
  };

  /** mp3 백필 실행 — placeholder(~4KB)만 in-place 교체, 실파일은 스킵 (재실행 안전) */
  const handleMp3Backfill = async () => {
    if (mp3Backfill.length === 0 || !accessToken) return;
    try {
      setLoading(true);
      const drive = new GoogleDriveService(accessToken);
      const fileMap = await drive.listDataFilesWithSize(); // data/ 목록 1회
      const byVid = new Map<string, string[]>();
      for (const a of useAppStore.getState().audioArticles) {
        for (const vid of extractVideoIds(a)) {
          byVid.set(vid, [...(byVid.get(vid) || []), a.id]);
        }
      }
      let replaced = 0; let skipped = 0; let unmatched = 0; let failed = 0;
      let firstError: string | null = null;
      let authAborted = false;
      outer:
      for (const { vid, file } of mp3Backfill) {
        const targets = byVid.get(vid);
        if (!targets) { unmatched++; continue; }
        for (const articleId of targets) {
          try {
            const freshToken = useAppStore.getState().accessToken;
            if (freshToken) drive.setToken(freshToken);
            const entry = fileMap.get(`${articleId}.mp3`);
            if (!entry) { unmatched++; continue; }
            if (entry.size > 20_000) { skipped++; continue; } // 이미 실파일 — placeholder(~4KB)만 교체
            setBatchProgress(`mp3 교체 ${replaced + 1}: ${vid}`);
            await drive.replaceFileContent(entry.id, file);
            await localDB.removeCachedMp3(articleId); // 로컬 placeholder 캐시 무효화 → 다음 재생 시 실파일
            replaced++;
          } catch (e) {
            console.error(`mp3 replace failed for ${vid} → ${articleId}:`, e);
            if (e instanceof DriveAuthError) {
              useAppStore.getState().setNeedsReAuth(true);
              authAborted = true;
              break outer; // 죽은 토큰으로 계속 두드리지 않음 — 재로그인 후 재실행하면 이어감
            }
            failed++;
            if (!firstError) firstError = e instanceof Error ? e.message : String(e);
          }
        }
      }
      setNotice(`mp3 교체 완료: ${replaced}개 교체${skipped ? `, ${skipped}개 스킵(이미 실파일)` : ''}${unmatched ? `, ${unmatched}개 미매칭` : ''}${failed ? `, ${failed}개 실패` : ''}${authAborted ? '\n토큰 만료 중단 — 재로그인 후 같은 폴더로 재실행하면 이어서 진행됩니다.' : ''}${firstError ? `\n첫 오류: ${firstError}` : ''}`);
      setMp3Backfill([]);
      setUploadDialogOpen(false);
    } catch (error) {
      setNotice('mp3 백필 실패: ' + (error instanceof Error ? error.message : 'Unknown error'));
    } finally {
      setLoading(false);
      setBatchProgress('');
    }
  };

  const handleBatchUpload = async () => {
    const toUpload = batchFolders.filter(f => !f.skip);
    // 이미 존재하는 아티클(스킵)이라도 meta.json 있으면 태그만 갱신 — mp3/문장 재업로드 없이 {id}.json 재기록
    const metaOnly = batchFolders.filter(f => f.skip && f.files.meta);
    if (toUpload.length === 0 && metaOnly.length === 0) return;

    try {
      setLoading(true);
      let uploaded = 0;
      let failed = 0;
      for (const folder of toUpload) {
        try {
          setBatchProgress(`${uploaded + 1}/${toUpload.length}: ${folder.name}`);
          await uploadSingleArticle(folder.mp3, folder.files, folder.name);
          uploaded++;
        } catch (e) {
          console.error(`Failed to upload ${folder.name}:`, e);
          failed++;
        }
      }

      let tagged = 0;
      let firstError: string | null = null;
      let authAborted = 0;
      if (metaOnly.length > 0 && accessToken) {
        const drive = new GoogleDriveService(accessToken);
        const byTitle = new Map(useAppStore.getState().audioArticles.map(a => [a.title, a.id]));
        const fileIds = await drive.listDataFileIds(); // data/ 목록 1회 — per-article 재목록 금지
        for (let i = 0; i < metaOnly.length; i++) {
          const folder = metaOnly[i];
          try {
            // silent refresh(GlobalAuthManager)가 갈아끼운 최신 토큰 반영 — 시작 시점 토큰 박제 금지
            const freshToken = useAppStore.getState().accessToken;
            if (freshToken) drive.setToken(freshToken);
            const articleId = byTitle.get(folder.name);
            if (!articleId) continue;
            setBatchProgress(`태그 갱신 ${tagged + 1}/${metaOnly.length}: ${folder.name}`);
            if (await updateTagsFor(drive, fileIds, articleId, folder.files.meta!)) tagged++;
          } catch (e) {
            console.error(`Failed to update tags for ${folder.name}:`, e);
            if (e instanceof DriveAuthError) {
              // 토큰 사망 — 남은 항목 전부 같은 이유로 실패하므로 즉시 중단
              authAborted = metaOnly.length - i;
              useAppStore.getState().setNeedsReAuth(true);
              break;
            }
            failed++;
            if (!firstError) firstError = e instanceof Error ? e.message : String(e);
          }
        }
      }

      const skipped = batchFolders.filter(f => f.skip).length - tagged;
      setNotice(`완료: ${uploaded}개 업로드${tagged ? `, ${tagged}개 태그 갱신` : ''}${skipped > 0 ? `, ${skipped}개 스킵 (이미 존재)` : ''}${failed ? `, ${failed}개 실패` : ''}${authAborted ? `\n토큰 만료로 ${authAborted}개 중단 — 재로그인 후 배치 재실행하면 이어서 갱신됩니다.` : ''}${firstError ? `\n첫 오류: ${firstError}` : ''}`);

      setBatchFolders([]);
      setBatchMode(false);
      setBatchProgress('');
      setUploadDialogOpen(false);
    } catch (error) {
      console.error('Batch upload failed:', error);
      setNotice('배치 업로드 실패: ' + (error instanceof Error ? error.message : 'Unknown error'));
    } finally {
      setLoading(false);
      setBatchProgress('');
    }
  };


  const handleDeleteAudioArticle = async (id: string, e?: React.MouseEvent) => {
    if (e?.shiftKey && deleteAnchorId) {
      // range는 화면에 보이는 정렬 순서 기준 — anchor가 pending 상태여도 유효
      const sortedIds = sortedAudioArticles.map(a => a.id);
      const i1 = sortedIds.indexOf(deleteAnchorId);
      const i2 = sortedIds.indexOf(id);
      if (i1 !== -1 && i2 !== -1) {
        // anchor(1번)는 첫 클릭 때 이미 토글됨 — range에 포함시켜 재토글하면 원상복구되므로 제외
        const range = sortedIds.slice(Math.min(i1, i2), Math.max(i1, i2) + 1)
          .filter(rid => !pendingDeleteIds.has(rid));
        for (const rid of range) await deleteAudioArticle(rid); // toggles pending delete
        setDeleteAnchorId(id);
        return;
      }
    }
    await deleteAudioArticle(id); // toggles pending delete
    setDeleteAnchorId(id);
  };

  const handleLearnAudioArticle = async (id: string) => {
    const aa = audioArticles.find(a => a.id === id);
    // Update lastAccessed — index-only for summary, full save for loaded
    if (aa) {
      if (aa.kind === 'loaded') {
        saveAudioArticle({ ...aa, lastAccessed: new Date() } as AudioArticle).catch(() => {});
      } else if (accessToken) {
        // SummaryArticle — update index.json only, never write empty sentences to Drive
        const drive = new GoogleDriveService(accessToken);
        const summaries = await drive.loadIndex();
        if (summaries) {
          const idx = summaries.findIndex(s => s.id === id);
          if (idx >= 0) {
            summaries[idx] = { ...summaries[idx], lastAccessed: new Date().toISOString() };
            drive.saveIndex(summaries).catch(() => {});
          }
        }
      }
    }
    navigate(`/learn-audio/${id}`);
  };

  const loadSavedSentences = async () => {
    try {
      setLoadingSaved(true);
      const saved = await localDB.getSavedSentences();
      setSavedSentences(saved);
    } catch (error) {
      console.error('Failed to load saved:', error);
    } finally {
      setLoadingSaved(false);
    }
  };

  useEffect(() => {
    if (googleSheetsConfig) {
      setSpreadsheetId(googleSheetsConfig.spreadsheetId);
      setRange(googleSheetsConfig.range);
      setHasHeader(googleSheetsConfig.hasHeader !== undefined ? googleSheetsConfig.hasHeader : true);
    }
  }, [googleSheetsConfig]);

  const handleToggleSaveDeck = (id: string, _title: string, _sentenceCount: number, parentId?: string) => {
    toggleSavedDeck(parentId || id, parentId ? id : undefined);
  };

  // Helper: check if an article is due for review
  const isDue = (nextReviewDate: Date | null | undefined): boolean => {
    if (!nextReviewDate) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const review = new Date(nextReviewDate);
    review.setHours(0, 0, 0, 0);
    return review <= today;
  };

  // Filter articles based on difficulty and length, sort due to top
  const filteredArticles = React.useMemo(() => {
    const filtered = articles.filter((article) => {
      const difficultyMatch = difficultyFilter === 'all' || article.difficulty === difficultyFilter;
      const lengthMatch = lengthFilter === 'all' || article.length === lengthFilter;
      return difficultyMatch && lengthMatch;
    });
    return filtered.sort((a, b) => {
      const aDue = isDue(a.nextReviewDate) ? 0 : 1;
      const bDue = isDue(b.nextReviewDate) ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      return new Date(b.lastAccessed).getTime() - new Date(a.lastAccessed).getTime();
    });
  }, [articles, difficultyFilter, lengthFilter]);

  // Get unique difficulty and length values
  const difficulties = React.useMemo(() => {
    const unique = new Set(articles.map(a => a.difficulty).filter(Boolean));
    return Array.from(unique).sort();
  }, [articles]);

  const lengths = React.useMemo(() => {
    const unique = new Set(articles.map(a => a.length).filter(Boolean));
    return Array.from(unique).sort();
  }, [articles]);

  // 오디오 탭 표시 순서 — shift-click 범위 삭제가 이 순서를 기준으로 계산됨
  const sortedAudioArticles = React.useMemo(() => [...audioArticles].sort((a, b) => {
    const starDiff = (b.starred ? 1 : 0) - (a.starred ? 1 : 0);
    if (starDiff !== 0) return starDiff;
    if (sortBy === 'name') return a.title.localeCompare(b.title);
    const aDue = isDue(a.nextReviewDate) ? 0 : 1;
    const bDue = isDue(b.nextReviewDate) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    const aDate = a.nextReviewDate ? new Date(a.nextReviewDate).getTime() : Infinity;
    const bDate = b.nextReviewDate ? new Date(b.nextReviewDate).getTime() : Infinity;
    return aDate - bDate;
  }), [audioArticles, sortBy]);

  const handleFetchArticles = async (mode: 'full-refresh' | 'upsert') => {
    if (!isAuthenticated) {
      login();
      return;
    }
    if (!googleSheetsConfig) {
      setSettingsDialogOpen(true);
      return;
    }

    if (mode === 'full-refresh') {
      // Full refresh: Delete existing articles with same sheetName, then fetch new
      await fetchArticlesFullRefresh();
    } else {
      // Upsert: Update existing, insert new
      await fetchArticlesUpsert();
    }
  };

  const fetchArticlesFullRefresh = async () => {
    const config = googleSheetsConfig;
    const token = accessToken;

    if (!config || !token) return;

    try {
      setLoading(true);
      setError(null);

      const sheetsService = new (await import('../services/googleSheetsService')).GoogleSheetsService(token, config);
      const newArticles = await sheetsService.fetchArticles();

      // Extract sheet name from range
      const sheetName = config.range.split('!')[0];

      // Delete all existing articles with the same sheetName
      const existingArticles = articles;
      for (const article of existingArticles) {
        if (article.sheetName === sheetName) {
          await localDB.deleteArticle(article.id);
        }
      }

      // Save new articles
      for (const article of newArticles) {
        await localDB.saveArticle(article);
      }

      await loadArticles();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch articles';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const fetchArticlesUpsert = async () => {
    const config = googleSheetsConfig;
    const token = accessToken;

    if (!config || !token) return;

    try {
      setLoading(true);
      setError(null);

      const sheetsService = new (await import('../services/googleSheetsService')).GoogleSheetsService(token, config);
      const newArticles = await sheetsService.fetchArticles();

      // Extract sheet name from range (e.g., "Sheet1!A:E" -> "Sheet1")
      const sheetName = config.range.split('!')[0];

      // Get existing articles
      const existingArticles = articles;

      // Create map of existing articles by sheetName+number
      const existingMap = new Map(
        existingArticles.map(a => [`${a.sheetName || ''}-${a.number || ''}`, a])
      );

      // Process new articles
      for (const newArticle of newArticles) {
        const key = `${sheetName}-${newArticle.number || ''}`;
        const existing = existingMap.get(key);

        if (existing) {
          // Update existing article
          const updatedArticle = {
            ...newArticle,
            id: existing.id, // Keep original ID
            createdAt: existing.createdAt, // Keep original creation date
            lastAccessed: existing.lastAccessed, // Keep last accessed
            nextReviewDate: existing.nextReviewDate, // Keep review state
            reviewInterval: existing.reviewInterval, // Keep review state
            sheetName, // Add sheet name
          };
          await localDB.saveArticle(updatedArticle);
        } else {
          // Insert new article
          const articleWithSheet = {
            ...newArticle,
            sheetName, // Add sheet name
          };
          await localDB.saveArticle(articleWithSheet);
        }
      }

      await loadArticles();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch articles';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenSettings = () => {
    setSettingsDialogOpen(true);
  };

  const handleLogout = () => {
    logout();
  };

  const handleDeleteArticle = async (id: string) => {
    const target = articles.find(a => a.id === id);
    await deleteArticle(id);
    if (target) setDeletedScript(target);
  };

  const handleRestoreArticle = async () => {
    if (!deletedScript) return;
    await localDB.saveArticle(deletedScript); // 새 수정 시각이 삭제 시각보다 늦어 동기화에서도 되살아남
    setDeletedScript(null);
    await loadArticles();
    void syncScripts();
  };

  const handleScriptSaved = async (article: Article, startNow: boolean) => {
    setScriptDialog(null);
    await loadArticles();
    void syncScripts();
    if (startNow) navigate(`/learn/${article.id}`);
    else setNotice(`‘${article.title}’ 저장했습니다.`);
  };

  const savedIndicesOf = (a: Article): number[] =>
    a.savedIndices ?? savedSentences.filter(r => r.articleId === a.id).map(r => r.sentenceIndex);
  const scriptsWithSaved = articles.filter(a => savedIndicesOf(a).length > 0);
  const handleUnsaveScriptSentence = async (a: Article, index: number) => {
    await localDB.saveArticle({ ...a, savedIndices: savedIndicesOf(a).filter(i => i !== index) });
    await loadArticles();
    void syncScripts();
  };

  /** 복습 날짜 문구 */
  const reviewText = (date: Date | null | undefined): string | undefined => {
    if (!date) return undefined;
    if (isDue(date)) return '오늘 복습';
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return `${Math.round((day(new Date(date)) - day(new Date())) / 864e5)}일 뒤 복습`;
  };
  const metaText = (count: number, date: Date | null | undefined) => [`${count}문장`, reviewText(date)].filter(Boolean).join(' · ');

  const handleLearnArticle = async (id: string) => {
    // Set initial review schedule on first learning
    const article = articles.find(a => a.id === id);
    if (article && !article.nextReviewDate && !article.reviewInterval) {
      await cycleReviewInterval('article', id);
    }
    await updateLastAccessed(id);
    navigate(`/learn/${id}`);
  };

  const toggleManagementMode = () => {
    setManagementMode(!managementMode);
    setSelectedArticles(new Set());
  };

  const toggleArticleSelection = (id: string) => {
    const newSelected = new Set(selectedArticles);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedArticles(newSelected);
  };

  const selectAllArticles = () => {
    if (selectedArticles.size === articles.length) {
      setSelectedArticles(new Set());
    } else {
      setSelectedArticles(new Set(articles.map(a => a.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedArticles.size === 0) return;
    if (window.confirm(`선택한 대본 ${selectedArticles.size}개를 삭제하시겠습니까?`)) {
      for (const id of Array.from(selectedArticles)) {
        await deleteArticle(id);
      }
      setSelectedArticles(new Set());
      setManagementMode(false);
    }
  };

  const handleToggleSavedSentence = (sentence: SavedSentence) => {
    setPendingUnsaveSentences(prev => {
      const next = new Set(prev);
      if (next.has(sentence.id)) next.delete(sentence.id);
      else next.add(sentence.id);
      return next;
    });
  };

  const applyPendingUnsaveSentences = async () => {
    if (pendingUnsaveSentences.size === 0) return;
    const toRemove = savedSentences.filter(s => pendingUnsaveSentences.has(s.id));
    const byArticle = new Map<string, number[]>();
    for (const s of toRemove) {
      if (!byArticle.has(s.articleId)) byArticle.set(s.articleId, []);
      byArticle.get(s.articleId)!.push(s.sentenceIndex);
    }
    for (const id of Array.from(pendingUnsaveSentences)) {
      await localDB.deleteSavedSentence(id);
    }
    for (const [articleId, removedIndices] of Array.from(byArticle.entries())) {
      const aa = audioArticles.find(a => a.id === articleId);
      if (aa) {
        const removeSet = new Set(removedIndices);
        const newIndices = (aa.savedSentenceIndices || []).filter(i => !removeSet.has(i));
        updateSavedSentenceIndices(articleId, newIndices);
      }
    }
    setPendingUnsaveSentences(new Set());
    await loadSavedSentences();
  };



  // ── Playlist handlers (Drive sys/playlists.json SSOT — setPlaylists가 저장까지) ──
  const playlistTitleOf = useCallback(
    (aid: string) => audioArticles.find(a => a.id === aid)?.title || '(삭제된 영상)',
    [audioArticles]
  );
  const playlistOrderedIds = useCallback((pl: Playlist) => {
    const existing = pl.articleIds.filter(aid => audioArticles.some(a => a.id === aid));
    return pl.sortMode === 'alpha'
      ? [...existing].sort((x, y) => playlistTitleOf(x).localeCompare(playlistTitleOf(y)))
      : existing;
  }, [audioArticles, playlistTitleOf]);

  const handleCreatePlaylist = () => {
    const name = window.prompt('재생목록 이름');
    if (!name?.trim()) return;
    const pl: Playlist = { id: `pl-${Date.now()}`, name: name.trim(), articleIds: [], sortMode: 'manual' };
    setPlaylists([...playlists, pl]);
    setEditingPlaylistId(pl.id);
  };

  const updatePlaylist = (plId: string, patch: Partial<Playlist>) => {
    setPlaylists(playlists.map(p => (p.id === plId ? { ...p, ...patch } : p)));
  };

  const handleDeletePlaylist = (plId: string) => {
    // audio 아티클과 동일 규칙 — pending 표시(흐림) 후 저장 버튼에서 실제 삭제, 재클릭 시 취소
    togglePlaylistDelete(plId);
  };

  const movePlaylistItem = (pl: Playlist, index: number, dir: -1 | 1) => {
    const ids = [...pl.articleIds];
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    updatePlaylist(pl.id, { articleIds: ids });
  };

  const handleTabChange = (_event: React.SyntheticEvent, newValue: number) => {
    setCurrentTab(newValue);
    setManagementMode(false);
    setSelectedArticles(new Set());
    setSavedManagementMode(false);
    setSelectedSentences(new Set());
  };

  const toggleSavedManagementMode = () => {
    setSavedManagementMode(!savedManagementMode);
    setSelectedSentences(new Set());
  };

  const toggleSentenceSelection = (id: string) => {
    const newSelected = new Set(selectedSentences);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedSentences(newSelected);
  };

  const selectAllSentences = () => {
    if (selectedSentences.size === savedSentences.length) {
      setSelectedSentences(new Set());
    } else {
      setSelectedSentences(new Set(savedSentences.map(s => s.id)));
    }
  };

  const handleBulkDeleteSentences = async () => {
    if (selectedSentences.size === 0) return;
    // SSOT 반영은 dirty→저장 버튼 경유 — 확인 다이얼로그 불필요
    {
      // Group selected sentences by articleId for Drive sync
      const toRemove = savedSentences.filter(s => selectedSentences.has(s.id));
      const byArticle = new Map<string, number[]>();
      for (const s of toRemove) {
        if (!byArticle.has(s.articleId)) byArticle.set(s.articleId, []);
        byArticle.get(s.articleId)!.push(s.sentenceIndex);
      }
      for (const id of Array.from(selectedSentences)) {
        await localDB.deleteSavedSentence(id);
      }
      // Update Drive SSOT per article
      for (const [articleId, removedIndices] of Array.from(byArticle.entries())) {
        const aa = audioArticles.find(a => a.id === articleId);
        if (aa) {
          const removeSet = new Set(removedIndices);
          const newIndices = (aa.savedSentenceIndices || []).filter(i => !removeSet.has(i));
          updateSavedSentenceIndices(articleId, newIndices);
        }
      }
      setSelectedSentences(new Set());
      setSavedManagementMode(false);
      await loadSavedSentences();
    }
  };

  const unsavedCount = dirtyAudioIds.size + pendingDeleteIds.size + pendingUnsaveSentences.size + pendingDeletePlaylistIds.size + (playlistsDirty ? 1 : 0);
  const menuAudio = rowMenu?.kind === 'audio' ? audioArticles.find(a => a.id === rowMenu.id) : undefined;
  const menuScript = rowMenu?.kind === 'article' ? articles.find(a => a.id === rowMenu.id) : undefined;
  const menuSubDeck = rowMenu?.kind === 'subdeck' ? subDecks.find(d => d.id === rowMenu.id) : undefined;
  const intervalText = (n: number | undefined) => (n ? `${n}일마다` : '없음');

  return (
    <Container maxWidth="md" sx={{ py: { xs: 1.5, sm: 3 }, px: { xs: 1.5, sm: 2 } }}>
      <Box sx={{ mb: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
        <Typography component="h1" noWrap sx={{ fontWeight: 700, fontSize: { xs: '1.15rem', sm: '1.5rem' } }}>
          Infinite Lang Trainer
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
          {unsavedCount > 0 && (
            <Button
              variant="contained"
              color="warning"
              startIcon={<SaveIcon />}
              onClick={async () => { await applyPendingUnsaveSentences(); await saveDirtyArticles(); }}
              disabled={isLoading}
            >
              변경 {unsavedCount}건 저장
            </Button>
          )}
          {!isAuthenticated && <Button variant="outlined" size="small" onClick={() => login()}>Google 로그인</Button>}
          <Tooltip title="계정·설정">
            <IconButton onClick={e => setAccountAnchor(e.currentTarget)} aria-label="계정·설정">
              {isAuthenticated ? <AccountIcon color="primary" /> : <SettingsIcon />}
            </IconButton>
          </Tooltip>
        </Box>
      </Box>
      <Menu open={!!accountAnchor} anchorEl={accountAnchor} onClose={() => setAccountAnchor(null)}>
        {isAuthenticated && (
          <MenuItem onClick={async () => { setAccountAnchor(null); await loadAudioArticles(); await loadSubDecks(); await syncScripts(); setNotice('최신 상태로 불러왔습니다.'); }}>
            <ListItemIcon><RefreshIcon fontSize="small" /></ListItemIcon>Google Drive에서 새로 불러오기
          </MenuItem>
        )}
        <MenuItem onClick={() => { setAccountAnchor(null); handleOpenSettings(); }}>
          <ListItemIcon><SettingsIcon fontSize="small" /></ListItemIcon>설정
        </MenuItem>
        {isAuthenticated && (
          <MenuItem onClick={() => { setAccountAnchor(null); handleLogout(); }}>
            <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>로그아웃
          </MenuItem>
        )}
      </Menu>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <Tabs value={currentTab} onChange={handleTabChange} sx={{ flex: 1 }}>
          <Tab label="영상" />
          <Tab label="대본" />
          <Tab label="저장함" />
        </Tabs>
        {(currentTab === 0 || currentTab === 1) && (
          <Button
            size="small"
            variant="outlined"
            onClick={() => setSortBy(prev => prev === 'review' ? 'name' : 'review')}
            sx={{ flexShrink: 0 }}
            aria-label={`정렬: ${sortBy === 'review' ? '복습순' : '이름순'}. 누르면 바뀝니다`}
          >
            {sortBy === 'review' ? '복습순' : '이름순'}
          </Button>
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      {currentTab === 1 && (
        <Box sx={{ display: 'flex', gap: 1, mb: 2, alignItems: 'center' }}>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setScriptDialog({ article: null })}>대본 추가</Button>
          <Box sx={{ flex: 1 }} />
          {articles.length > 0 && (
            <Button size="small" onClick={toggleManagementMode}>{managementMode ? '선택 끝내기' : '여러 개 선택'}</Button>
          )}
        </Box>
      )}
      {currentTab === 0 && isAuthenticated && audioArticles.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setUploadDialogOpen(true)}>영상 추가</Button>
        </Box>
      )}
      {currentTab === 2 && savedSentences.length > 0 && (
        <Box sx={{ mb: 1, textAlign: 'right' }}>
          <Button size="small" onClick={toggleSavedManagementMode}>{savedManagementMode ? '선택 끝내기' : '저장 문장 여러 개 선택'}</Button>
        </Box>
      )}

      {currentTab === 1 && (
        <>
          {/* Filters */}
          {(difficulties.length > 0 || lengths.length > 0) && (
            <Box sx={{ mb: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: { xs: 1, sm: 2 }, alignItems: 'stretch' }}>
              <TextField
                select
                label="난이도"
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                size="small"
                sx={{ minWidth: { xs: '100%', sm: 150 } }}
              >
                <MenuItem value="all">전체</MenuItem>
                {difficulties.map((diff) => (
                  <MenuItem key={diff} value={diff}>
                    {diff}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="길이"
                value={lengthFilter}
                onChange={(e) => setLengthFilter(e.target.value)}
                size="small"
                sx={{ minWidth: { xs: '100%', sm: 150 } }}
              >
                <MenuItem value="all">전체</MenuItem>
                {lengths.map((len) => (
                  <MenuItem key={len} value={len}>
                    {len}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
          )}

          {managementMode && filteredArticles.length > 0 && (
            <Box sx={{ mb: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1, alignItems: 'stretch' }}>
              <Button
                variant="outlined"
                startIcon={<SelectAll />}
                onClick={selectAllArticles}
                size="small"
                fullWidth={true}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                {selectedArticles.size === articles.length ? '전체 해제' : '전체 선택'}
              </Button>
              <Button
                variant="contained"
                color="error"
                startIcon={<DeleteSweep />}
                onClick={handleBulkDelete}
                disabled={selectedArticles.size === 0}
                size="small"
                fullWidth={true}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                선택 삭제 ({selectedArticles.size})
              </Button>
            </Box>
          )}
        </>
      )}

      {currentTab === 1 && (
        <>
          {isLoading && articles.length === 0 ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
              <CircularProgress />
            </Box>
          ) : articles.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 8 }}>
              <NotesIcon color="primary" sx={{ fontSize: 44 }} />
              <Typography variant="h6" gutterBottom>영어 글만 있으면 바로 연습할 수 있어요</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                붙여넣으면 문장으로 나눠 읽어 줍니다. 로그인도 음성 파일도 필요 없습니다.
              </Typography>
              <Button variant="contained" size="large" startIcon={<AddIcon />} onClick={() => setScriptDialog({ article: null })}>대본 붙여넣기</Button>
            </Box>
          ) : filteredArticles.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 8 }}>
              <Typography variant="h6" color="text.secondary" gutterBottom>
                조건에 맞는 대본이 없습니다
              </Typography>
            </Box>
          ) : (
            <List dense disablePadding>
              {[...filteredArticles].sort((a, b) => {
                if (sortBy === 'name') return a.title.localeCompare(b.title);
                const aDue = isDue(a.nextReviewDate) ? 0 : 1;
                const bDue = isDue(b.nextReviewDate) ? 0 : 1;
                if (aDue !== bDue) return aDue - bDue;
                const aDate = a.nextReviewDate ? new Date(a.nextReviewDate).getTime() : Infinity;
                const bDate = b.nextReviewDate ? new Date(b.nextReviewDate).getTime() : Infinity;
                return aDate - bDate;
              }).map((article) => (
                <ListItem
                  key={article.id}
                  disablePadding
                  sx={{
                    borderLeft: isDue(article.nextReviewDate) ? '3px solid' : '3px solid transparent',
                    borderColor: isDue(article.nextReviewDate) ? 'error.main' : 'transparent',
                    mb: 0.5,
                  }}
                >
                  {managementMode && (
                    <IconButton onClick={() => toggleArticleSelection(article.id)} aria-label={`${article.title} 선택`} aria-pressed={selectedArticles.has(article.id)}>
                      {selectedArticles.has(article.id) ? <CheckBox color="primary" /> : <CheckBoxOutlineBlank />}
                    </IconButton>
                  )}
                  <ListItemButton onClick={() => (managementMode ? toggleArticleSelection(article.id) : handleLearnArticle(article.id))} sx={{ py: 1, px: 1.5, minWidth: 0 }}>
                    <ListItemText
                      primary={article.title}
                      primaryTypographyProps={{ sx: TWO_LINES }}
                      secondary={metaText(article.sentences.length, article.nextReviewDate)}
                      secondaryTypographyProps={{ variant: 'caption', color: isDue(article.nextReviewDate) ? 'error' : 'text.secondary' }}
                    />
                  </ListItemButton>
                  {!managementMode && (
                    <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                      {isDue(article.nextReviewDate) && <Button size="small" color="success" startIcon={<DoneAllIcon />} onClick={() => markReviewDone('article', article.id)}>복습 완료</Button>}
                      <IconButton onClick={e => setRowMenu({ kind: 'article', id: article.id, anchor: e.currentTarget })} aria-label={`${article.title} 메뉴`}><MoreIcon /></IconButton>
                    </Box>
                  )}
                </ListItem>
              ))}
            </List>
          )}
        </>
      )}

      {currentTab === 0 && (
        <>
          {audioArticles.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 8 }}>
              {isLoading || (isAuthenticated && !audioLoadedOnce) ? (
                <><CircularProgress sx={{ mb: 2 }} /><Typography color="text.secondary">Google Drive에서 불러오는 중입니다</Typography></>
              ) : isAuthenticated ? (
                <>
                  <Typography variant="h6" gutterBottom>아직 영상이 없습니다</Typography>
                  <Typography color="text.secondary" sx={{ mb: 2 }}>학습용으로 변환한 영상 폴더를 추가하거나, 대본 탭에서 글만으로 시작하세요.</Typography>
                  <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setUploadDialogOpen(true)}>영상 추가</Button>
                    <Button variant="outlined" onClick={() => { setCurrentTab(1); setScriptDialog({ article: null }); }}>대본으로 시작</Button>
                  </Box>
                </>
              ) : (
                <>
                  <Typography variant="h5" gutterBottom>한 문장씩 듣고 따라 말하는 영어 연습</Typography>
                  <Typography color="text.secondary" sx={{ mb: 3 }}>영어 글을 붙여넣으면 바로 시작합니다. 로그인하지 않아도 됩니다.</Typography>
                  <Button variant="contained" size="large" startIcon={<NotesIcon />} onClick={() => { setCurrentTab(1); setScriptDialog({ article: null }); }}>영어 글로 시작하기</Button>
                  <Typography color="text.secondary" sx={{ mt: 4, mb: 1 }}>영상 학습이나 여러 기기에서 이어서 하려면 로그인하세요.</Typography>
                  <Button variant="outlined" onClick={() => login()}>Google 로그인</Button>
                </>
              )}
            </Box>
          ) : (
            <List dense disablePadding>
              {sortedAudioArticles.map((aa) => (
                <React.Fragment key={aa.id}>
                  <ListItem
                    disablePadding
                    sx={{
                      borderLeft: isDue(aa.nextReviewDate) && !pendingDeleteIds.has(aa.id) ? '3px solid' : '3px solid transparent',
                      borderColor: isDue(aa.nextReviewDate) && !pendingDeleteIds.has(aa.id) ? 'error.main' : 'transparent',
                      mb: 0.5,
                    }}
                  >
                    <ListItemButton onClick={() => handleLearnAudioArticle(aa.id)} disabled={pendingDeleteIds.has(aa.id)} sx={{ py: 1, px: 1.5, minWidth: 0 }}>
                      {editingTitleId === aa.id ? (
                        <TextField
                          fullWidth
                          size="small"
                          value={editingTitleValue}
                          onChange={(e) => setEditingTitleValue(e.target.value)}
                          onBlur={() => handleRenameAudioArticle(aa.id, editingTitleValue)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameAudioArticle(aa.id, editingTitleValue);
                            if (e.key === 'Escape') setEditingTitleId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          autoFocus
                        />
                      ) : (
                        <ListItemText
                          primary={<>{aa.starred && <StarIcon color="warning" titleAccess="맨 위 고정" sx={{ fontSize: 16, mr: 0.5, verticalAlign: '-2px' }} />}{aa.title}</>}
                          primaryTypographyProps={{ sx: TWO_LINES }}
                          secondary={pendingDeleteIds.has(aa.id) ? '삭제 예정 · 위의 저장 버튼을 누르면 지워집니다' : metaText(aa.kind === 'loaded' ? aa.sentences.length : aa.sentenceCount, aa.nextReviewDate)}
                          secondaryTypographyProps={{ variant: 'caption', color: isDue(aa.nextReviewDate) ? 'error' : 'text.secondary' }}
                        />
                      )}
                    </ListItemButton>
                    <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                      {pendingDeleteIds.has(aa.id) ? (
                        <Button size="small" startIcon={<UndoIcon />} onClick={e => handleDeleteAudioArticle(aa.id, e)}>삭제 취소</Button>
                      ) : (
                        <>
                          {isDue(aa.nextReviewDate) && <Button size="small" color="success" startIcon={<DoneAllIcon />} onClick={() => markReviewDone('audio', aa.id)}>복습 완료</Button>}
                          {/* 넓은 화면에서는 자주 쓰는 두 가지를 바로 노출 — Shift+클릭 범위 삭제 유지 */}
                          <Tooltip title={savedDeckIds.has(aa.id) ? '저장함에서 빼기' : '저장함에 담기'}>
                            <IconButton size="small" sx={{ display: { xs: 'none', md: 'inline-flex' } }} color={savedDeckIds.has(aa.id) ? 'primary' : 'default'} aria-label={savedDeckIds.has(aa.id) ? '저장함에서 빼기' : '저장함에 담기'} onClick={() => handleToggleSaveDeck(aa.id, aa.title, 0)}>
                              {savedDeckIds.has(aa.id) ? <Bookmark fontSize="small" /> : <BookmarkBorder fontSize="small" />}
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="삭제 (Shift+클릭: 범위 삭제)">
                            <IconButton size="small" sx={{ display: { xs: 'none', md: 'inline-flex' } }} aria-label="삭제" onClick={e => handleDeleteAudioArticle(aa.id, e)}><DeleteIcon fontSize="small" /></IconButton>
                          </Tooltip>
                          <IconButton onClick={e => setRowMenu({ kind: 'audio', id: aa.id, anchor: e.currentTarget })} aria-label={`${aa.title} 메뉴`}><MoreIcon /></IconButton>
                        </>
                      )}
                    </Box>
                  </ListItem>
                  {/* SubDecks */}
                  {subDecks.filter(sd => sd.parentId === aa.id).sort((a, b) => a.startIndex - b.startIndex).map(sd => (
                    <ListItem
                      key={sd.id}
                      disablePadding
                      sx={{
                        pl: 3,
                        borderLeft: isDue(sd.nextReviewDate) ? '2px solid' : '2px solid transparent',
                        borderColor: isDue(sd.nextReviewDate) ? 'error.main' : 'transparent',
                        mb: 0.25,
                      }}
                    >
                      <ListItemButton onClick={() => navigate(`/learn-audio/${aa.id}?start=${sd.startIndex}&end=${sd.endIndex}`)} sx={{ py: 0.3, px: 1 }}>
                        <ListItemText
                          primary={sd.title}
                          primaryTypographyProps={{ variant: 'body2' }}
                          secondary={[`${sd.startIndex + 1}–${sd.endIndex}번 문장`, reviewText(sd.nextReviewDate)].filter(Boolean).join(' · ')}
                          secondaryTypographyProps={{ variant: 'caption', color: isDue(sd.nextReviewDate) ? 'error' : 'text.secondary' }}
                        />
                      </ListItemButton>
                      <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                        {isDue(sd.nextReviewDate) && <Button size="small" color="success" startIcon={<DoneAllIcon />} onClick={() => markReviewDone('subdeck', sd.id)}>복습 완료</Button>}
                        <IconButton onClick={e => setRowMenu({ kind: 'subdeck', id: sd.id, anchor: e.currentTarget })} aria-label={`${sd.title} 메뉴`}><MoreIcon /></IconButton>
                      </Box>
                    </ListItem>
                  ))}
                </React.Fragment>
              ))}
            </List>
          )}
        </>
      )}

      {currentTab === 2 && (
        <>
          {savedManagementMode && savedSentences.length > 0 && (
            <Box sx={{ mb: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1, alignItems: 'stretch' }}>
              <Button
                variant="outlined"
                startIcon={<SelectAll />}
                onClick={selectAllSentences}
                size="small"
                fullWidth={true}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                {selectedSentences.size === savedSentences.length ? '전체 해제' : '전체 선택'}
              </Button>
              <Button
                variant="contained"
                color="error"
                startIcon={<DeleteSweep />}
                onClick={handleBulkDeleteSentences}
                disabled={selectedSentences.size === 0}
                size="small"
                fullWidth={true}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                선택 삭제 ({selectedSentences.size})
              </Button>
            </Box>
          )}

          {loadingSaved ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
              <CircularProgress />
            </Box>
          ) : (
            <>
              {/* Playlists — 여러 영상 순차 학습 */}
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  재생목록 {playlists.length}
                </Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={handleCreatePlaylist}>
                  새 재생목록
                </Button>
              </Box>
              {playlists.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                  여러 영상을 순서대로 이어서 학습하려면 재생목록을 만들어 보세요
                </Typography>
              ) : (
                <Box sx={{ mb: 3, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {playlists.map((pl) => {
                    const orderedIds = playlistOrderedIds(pl);
                    const isSavedMode = pl.mode === 'saved';
                    return (
                      <Card key={pl.id} variant="outlined" sx={{ opacity: pendingDeletePlaylistIds.has(pl.id) ? 0.4 : 1 }}>
                        <CardContent sx={{ py: 1, '&:last-child': { pb: 1 } }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Box sx={{ minWidth: 0 }}>
                              <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>{pl.name}</Typography>
                              <Typography variant="caption" color="text.secondary">
                                {orderedIds.length}영상 · {isSavedMode ? '저장 문장' : '전체'} · {pl.sortMode === 'alpha' ? '알파벳순' : '수동 순서'}
                              </Typography>
                            </Box>
                            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexShrink: 0 }}>
                              <Button
                                size="small"
                                color="primary"
                                onClick={() => setEditingPlaylistId(pl.id)}
                              >
                                학습
                              </Button>
                              <IconButton
                                size="small"
                                color={isSavedMode ? 'secondary' : 'default'}
                                onClick={() => updatePlaylist(pl.id, { mode: isSavedMode ? 'full' : 'saved' })}
                                title={isSavedMode ? '저장 문장 묶음 → 전체 영상 묶음으로 전환' : '전체 영상 묶음 → 저장 문장 묶음으로 전환'}
                              >
                                <Bookmark sx={{ fontSize: 16 }} />
                              </IconButton>
                              <IconButton
                                size="small"
                                color={pl.sortMode === 'alpha' ? 'info' : 'default'}
                                onClick={() => updatePlaylist(pl.id, { sortMode: pl.sortMode === 'alpha' ? 'manual' : 'alpha' })}
                                title={pl.sortMode === 'alpha' ? '수동 순서로 전환' : '알파벳순으로 전환'}
                              >
                                <SortByAlpha sx={{ fontSize: 16 }} />
                              </IconButton>
                              <IconButton size="small" color="error" onClick={() => handleDeletePlaylist(pl.id)} title="삭제">
                                <DeleteIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                            </Box>
                          </Box>
                        </CardContent>
                      </Card>
                    );
                  })}
                </Box>
              )}

              {/* Saved Decks — derived from Drive SSOT */}
              {(() => {
                const savedDeckItems: { id: string; title: string; sentenceCount: number; parentId?: string; reviewInterval: number; nextReviewDate: Date | null; reviewType: 'audio' | 'subdeck'; }[] = [];
                audioArticles.forEach(aa => {
                  if (aa.savedAsDeck) {
                    savedDeckItems.push({ id: aa.id, title: aa.title, sentenceCount: (aa.kind === 'loaded' ? aa.sentences.length : aa.sentenceCount), reviewInterval: aa.reviewInterval || 0, nextReviewDate: aa.nextReviewDate, reviewType: 'audio' });
                  }
                  (aa.subDeckReviews || []).forEach(r => {
                    if (!r.saved) return;
                    const sd = subDecks.find(s => s.parentId === aa.id && s.startIndex === r.startIndex && s.endIndex === r.endIndex);
                    if (sd) {
                      savedDeckItems.push({ id: sd.id, title: sd.title, sentenceCount: sd.endIndex - sd.startIndex, parentId: aa.id, reviewInterval: sd.reviewInterval || 0, nextReviewDate: sd.nextReviewDate, reviewType: 'subdeck' });
                    }
                  });
                });
                return (
                  <>
                    <Typography variant="subtitle1" sx={{ mb: 1, fontWeight: 600 }}>
                      저장한 영상 {savedDeckItems.length}
                    </Typography>
                    {savedDeckItems.length === 0 ? (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                        영상 메뉴에서 ‘저장함에 담기’를 누르면 여기에 모입니다
                      </Typography>
                    ) : (
                      <Box sx={{ mb: 3, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {savedDeckItems.map((deck) => {
                          const sd = deck.parentId ? subDecks.find(s => s.id === deck.id) : null;
                          const deckDue = isDue(deck.nextReviewDate);
                          return (
                            <Card key={deck.id} variant="outlined" sx={{
                              border: deckDue ? 2 : undefined,
                              borderColor: deckDue ? 'error.main' : undefined,
                            }}>
                              <CardContent sx={{ py: 1, '&:last-child': { pb: 1 } }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                  <Box>
                                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{deck.title}</Typography>
                                    <Typography variant="caption" color="text.secondary">
                                      {deck.sentenceCount}문장
                                      {deck.nextReviewDate && ` · 복습: ${new Date(deck.nextReviewDate).toLocaleDateString()}`}
                                    </Typography>
                                  </Box>
                                  <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                                    <Button size="small" color="primary" onClick={() => {
                                      if (sd) navigate(`/learn-audio/${deck.parentId}?start=${sd.startIndex}&end=${sd.endIndex}`);
                                      else navigate(`/learn-audio/${deck.id}`);
                                    }}>학습</Button>
                                    <Button size="small" variant="outlined" onClick={() => cycleReviewInterval(deck.reviewType, deck.id)}>
                                      복습 {intervalText(deck.reviewInterval)}
                                    </Button>
                                    <IconButton size="small" color="success" onClick={() => markReviewDone(deck.reviewType, deck.id)} title="복습 완료">
                                      <DoneAllIcon sx={{ fontSize: 14 }} />
                                    </IconButton>
                                    {deckDue && <Chip label="오늘 복습" size="small" color="error" variant="filled" />}
                                    <IconButton size="small" color="primary" onClick={() => handleToggleSaveDeck(deck.id, deck.title, deck.sentenceCount, deck.parentId)} title="저장 해제">
                                      <Bookmark sx={{ fontSize: 16 }} />
                                    </IconButton>
                                  </Box>
                                </Box>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </Box>
                    )}
                  </>
                );
              })()}

              {/* Saved Sentences — grouped by deck */}
              <Typography variant="subtitle1" sx={{ mb: 1, fontWeight: 600 }}>
                저장한 문장 {audioArticles.reduce((n, aa) => n + (aa.savedSentenceIndices?.length || 0), 0) + scriptsWithSaved.reduce((n, a) => n + savedIndicesOf(a).length, 0)}
              </Typography>
              {scriptsWithSaved.map(a => (
                <Card key={a.id} variant="outlined" sx={{ mb: 2 }}>
                  <CardContent sx={{ '&:last-child': { pb: 1 } }}>
                    <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{a.title}</Typography>
                    {savedIndicesOf(a).map(i => a.sentences[i - 1] && (
                      <Box key={i} sx={{ display: 'flex', alignItems: 'center', borderTop: 1, borderColor: 'divider' }}>
                        <ListItemButton onClick={() => navigate(`/learn/${a.id}?sentence=${i}`)} sx={{ px: 1 }}>
                          <ListItemText primary={a.sentences[i - 1].text} secondary={a.sentences[i - 1].memo} />
                        </ListItemButton>
                        <Tooltip title="저장한 문장에서 빼기">
                          <IconButton color="primary" aria-label="저장한 문장에서 빼기" onClick={() => handleUnsaveScriptSentence(a, i)}><Bookmark /></IconButton>
                        </Tooltip>
                      </Box>
                    ))}
                  </CardContent>
                </Card>
              ))}
              {audioArticles.reduce((n, aa) => n + (aa.savedSentenceIndices?.length || 0), 0) === 0 ? (scriptsWithSaved.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                  학습 화면에서 책갈피를 누르면 그 문장이 여기에 모입니다
                </Typography>
              )) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {(() => {
                    // Drive SSOT(savedSentenceIndices) 기준으로 덱 구성.
                    // Dexie 로컬 행은 문장 텍스트 표시용 — 스토어에 없는 아티클의 잔재 행은 렌더하지 않음.
                    const groups = audioArticles
                      .filter(aa => aa.savedSentenceIndices?.length)
                      .map(aa => ({
                        aa,
                        indices: aa.savedSentenceIndices!,
                        rows: savedSentences.filter(
                          s => s.articleId === aa.id && aa.savedSentenceIndices!.includes(s.sentenceIndex),
                        ),
                      }));
                    return groups.map(({ aa, indices, rows }) => {
                      const articleId = aa.id;
                      const title = aa.title;
                      const sentences = rows;
                      const sgReview = aa.savedSentenceReview;
                      const sgDue = sgReview?.nextReviewDate ? new Date(sgReview.nextReviewDate) <= new Date() : false;
                      const sentenceIndices = indices;
                      return (
                      <Card key={articleId} variant="outlined" sx={{
                        border: sgDue ? 2 : undefined,
                        borderColor: sgDue ? 'error.main' : undefined,
                      }}>
                        <CardContent sx={{ pb: 1 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, flexWrap: 'wrap', gap: 0.5 }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                              {title} ({sentenceIndices.length}문장)
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                              <Button
                                size="small"
                                color="primary"
                                onClick={() => navigate(`/learn-audio/${articleId}?sentences=${sentenceIndices.join(',')}`)}
                              >
                                학습
                              </Button>
                              <Button size="small" variant="outlined" onClick={() => cycleReviewInterval('saved-sentences', articleId)}>
                                복습 {intervalText(sgReview?.reviewInterval)}
                              </Button>
                              <IconButton size="small" color="success" onClick={() => markReviewDone('saved-sentences', articleId)} title="복습 완료">
                                <DoneAllIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                              {sgReview?.nextReviewDate && (
                                <Chip
                                  label={sgDue ? '복습 필요' : `${new Date(sgReview.nextReviewDate).toLocaleDateString()}`}
                                  size="small"
                                  color={sgDue ? 'error' : 'default'}
                                  variant={sgDue ? 'filled' : 'outlined'}
                                />
                              )}
                            </Box>
                          </Box>
                          {sentences
                            .sort((a, b) => a.sentenceIndex - b.sentenceIndex)
                            .map((sentence) => (
                            <Box
                              key={sentence.id}
                              sx={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: 1,
                                py: 0.5,
                                borderBottom: '1px solid',
                                borderColor: 'divider',
                                '&:last-child': { borderBottom: 0 },
                                opacity: pendingUnsaveSentences.has(sentence.id) ? 0.4 : (savedManagementMode && selectedSentences.has(sentence.id) ? 1 : undefined),
                                textDecoration: pendingUnsaveSentences.has(sentence.id) ? 'line-through' : undefined,
                                bgcolor: savedManagementMode && selectedSentences.has(sentence.id) ? 'action.selected' : undefined,
                              }}
                            >
                              {savedManagementMode && (
                                <IconButton size="small" onClick={() => toggleSentenceSelection(sentence.id)} sx={{ mt: -0.5 }}>
                                  {selectedSentences.has(sentence.id) ? <CheckBox color="primary" fontSize="small" /> : <CheckBoxOutlineBlank fontSize="small" />}
                                </IconButton>
                              )}
                              <Typography variant="caption" color="text.secondary" sx={{ minWidth: 24, mt: 0.3 }}>
                                {sentence.sentenceIndex}
                              </Typography>
                              <Typography variant="body2" sx={{ flex: 1 }}>
                                {sentence.text}
                              </Typography>
                              {!savedManagementMode && (
                                <IconButton
                                  size="small"
                                  color={pendingUnsaveSentences.has(sentence.id) ? 'default' : 'primary'}
                                  onClick={() => handleToggleSavedSentence(sentence)}
                                  title={pendingUnsaveSentences.has(sentence.id) ? '저장 해제 취소' : '저장 해제'}
                                >
                                  {pendingUnsaveSentences.has(sentence.id) ? <BookmarkBorder sx={{ fontSize: 16 }} /> : <Bookmark sx={{ fontSize: 16 }} />}
                                </IconButton>
                              )}
                            </Box>
                          ))}
                          {sentenceIndices.length > sentences.length && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pt: 0.5 }}>
                              외 {sentenceIndices.length - sentences.length}문장 — 텍스트는 학습 화면에서 표시
                            </Typography>
                          )}
                        </CardContent>
                      </Card>
                    );});
                  })()}
                </Box>
              )}
            </>
          )}
        </>
      )}

      <ScriptDialog
        open={!!scriptDialog}
        article={scriptDialog?.article}
        onClose={() => setScriptDialog(null)}
        onSaved={handleScriptSaved}
      />

      <Menu open={!!rowMenu && !!(menuAudio || menuScript || menuSubDeck)} anchorEl={rowMenu?.anchor} onClose={closeRowMenu}>
        {menuAudio && [
          <MenuItem key="deck" onClick={() => { handleToggleSaveDeck(menuAudio.id, menuAudio.title, 0); closeRowMenu(); }}>
            <ListItemIcon>{savedDeckIds.has(menuAudio.id) ? <Bookmark fontSize="small" /> : <BookmarkBorder fontSize="small" />}</ListItemIcon>
            {savedDeckIds.has(menuAudio.id) ? '저장함에서 빼기' : '저장함에 담기'}
          </MenuItem>,
          <MenuItem key="star" onClick={() => { toggleStarArticle(menuAudio.id); closeRowMenu(); }}>
            <ListItemIcon>{menuAudio.starred ? <StarIcon fontSize="small" /> : <StarBorderIcon fontSize="small" />}</ListItemIcon>
            {menuAudio.starred ? '맨 위 고정 풀기' : '맨 위에 고정'}
          </MenuItem>,
          <MenuItem key="interval" onClick={() => cycleReviewInterval('audio', menuAudio.id)}>
            <ListItemIcon><IntervalIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary={`복습 주기: ${intervalText(menuAudio.reviewInterval)}`} secondary="누를 때마다 바뀝니다" />
          </MenuItem>,
          <MenuItem key="done" onClick={() => { markReviewDone('audio', menuAudio.id); closeRowMenu(); }}>
            <ListItemIcon><DoneAllIcon fontSize="small" /></ListItemIcon>복습 완료
          </MenuItem>,
          <Divider key="d1" />,
          <MenuItem key="rename" onClick={() => { setEditingTitleId(menuAudio.id); setEditingTitleValue(menuAudio.title); closeRowMenu(); }}>
            <ListItemIcon><RenameIcon fontSize="small" /></ListItemIcon>제목 바꾸기
          </MenuItem>,
          <MenuItem key="edit" onClick={() => navigate(`/edit-timestamps/${menuAudio.id}`)}>
            <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>문장·시간 고치기
          </MenuItem>,
          <MenuItem key="source" onClick={() => { setEditSourceId(menuAudio.id); setEditSourceValue(menuAudio.source || ''); closeRowMenu(); }}>
            <ListItemIcon><LinkIcon fontSize="small" /></ListItemIcon>{menuAudio.source ? '유튜브 주소 바꾸기' : '유튜브 주소 넣기'}
          </MenuItem>,
          <Divider key="d2" />,
          <MenuItem key="delete" sx={{ color: 'error.main' }} onClick={() => { void handleDeleteAudioArticle(menuAudio.id); closeRowMenu(); }}>
            <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>삭제
          </MenuItem>,
        ]}
        {menuScript && [
          <MenuItem key="edit" onClick={() => { setScriptDialog({ article: menuScript }); closeRowMenu(); }}>
            <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>제목·내용 고치기
          </MenuItem>,
          <MenuItem key="interval" onClick={() => cycleReviewInterval('article', menuScript.id)}>
            <ListItemIcon><IntervalIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary={`복습 주기: ${intervalText(menuScript.reviewInterval)}`} secondary="누를 때마다 바뀝니다" />
          </MenuItem>,
          <MenuItem key="done" onClick={() => { markReviewDone('article', menuScript.id); closeRowMenu(); }}>
            <ListItemIcon><DoneAllIcon fontSize="small" /></ListItemIcon>복습 완료
          </MenuItem>,
          <Divider key="d" />,
          <MenuItem key="delete" sx={{ color: 'error.main' }} onClick={() => { void handleDeleteArticle(menuScript.id); closeRowMenu(); }}>
            <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>삭제
          </MenuItem>,
        ]}
        {menuSubDeck && [
          <MenuItem key="deck" onClick={() => { handleToggleSaveDeck(menuSubDeck.id, menuSubDeck.title, 0, menuSubDeck.parentId); closeRowMenu(); }}>
            <ListItemIcon>{savedDeckIds.has(menuSubDeck.id) ? <Bookmark fontSize="small" /> : <BookmarkBorder fontSize="small" />}</ListItemIcon>
            {savedDeckIds.has(menuSubDeck.id) ? '저장함에서 빼기' : '저장함에 담기'}
          </MenuItem>,
          <MenuItem key="interval" onClick={() => cycleReviewInterval('subdeck', menuSubDeck.id)}>
            <ListItemIcon><IntervalIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary={`복습 주기: ${intervalText(menuSubDeck.reviewInterval)}`} secondary="누를 때마다 바뀝니다" />
          </MenuItem>,
          <MenuItem key="done" onClick={() => { markReviewDone('subdeck', menuSubDeck.id); closeRowMenu(); }}>
            <ListItemIcon><DoneAllIcon fontSize="small" /></ListItemIcon>복습 완료
          </MenuItem>,
          <MenuItem key="delete" sx={{ color: 'error.main' }} onClick={() => { void deleteSubDeck(menuSubDeck.id); closeRowMenu(); }}>
            <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>삭제
          </MenuItem>,
        ]}
      </Menu>

      <Snackbar open={!!notice} autoHideDuration={6000} onClose={(_, r) => r !== 'clickaway' && setNotice('')} message={<span style={{ whiteSpace: 'pre-line' }}>{notice}</span>} />
      <Snackbar
        open={!!deletedScript}
        autoHideDuration={7000}
        onClose={(_, r) => r !== 'clickaway' && setDeletedScript(null)}
        message={`‘${deletedScript?.title}’ 삭제했습니다`}
        action={<Button color="inherit" size="small" onClick={() => void handleRestoreArticle()}>되돌리기</Button>}
      />

      {/* Fetch Mode Selection Dialog */}
      <Dialog
        open={fetchModeDialogOpen}
        onClose={() => setFetchModeDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Google Sheets에서 가져오기</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 2 }}>
            <Button
              variant="outlined"
              onClick={() => {
                setFetchModeDialogOpen(false);
                handleFetchArticles('full-refresh');
              }}
              fullWidth
            >
              <Box sx={{ textAlign: 'left', width: '100%' }}>
                <Typography variant="subtitle1">모두 새로 받기</Typography>
                <Typography variant="body2" color="text.secondary">
                  같은 시트에서 가져온 대본을 지우고 다시 받습니다. 복습 기록도 지워집니다.
                </Typography>
              </Box>
            </Button>
            <Button
              variant="outlined"
              onClick={() => {
                setFetchModeDialogOpen(false);
                handleFetchArticles('upsert');
              }}
              fullWidth
            >
              <Box sx={{ textAlign: 'left', width: '100%' }}>
                <Typography variant="subtitle1">바뀐 것만 반영 (권장)</Typography>
                <Typography variant="body2" color="text.secondary">
                  번호가 같은 대본은 내용만 고치고, 없는 대본은 추가합니다. 복습 기록은 유지됩니다.
                </Typography>
              </Box>
            </Button>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFetchModeDialogOpen(false)}>취소</Button>
        </DialogActions>
      </Dialog>

      {/* (TTS dialog removed — merged into unified settings) */}

      {/* Audio Upload 다이얼로그 */}
      <Dialog
        open={uploadDialogOpen}
        onClose={() => { if (!isLoading) { setUploadDialogOpen(false); setBatchMode(false); setBatchFolders([]); setMp3Backfill([]); setBatchProgress(''); } }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>영상 추가</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2, mt: 1 }}>
            음성(mp3)과 문장 시간 정보(json)가 함께 들어 있는 폴더를 고르세요. 여러 영상 폴더가 든 상위 폴더도 됩니다.
          </Typography>
          <Alert severity="info" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => { setUploadDialogOpen(false); setCurrentTab(1); setScriptDialog({ article: null }); }}>대본으로 추가</Button>}>
            폴더가 없고 글이나 유튜브 스크립트만 있다면 대본으로 추가하세요.
          </Alert>
          <Box sx={{ mt: 1 }}>
            <Button
              variant="outlined"
              component="label"
              fullWidth
              sx={{ mb: 1, justifyContent: 'flex-start' }}
            >
              {mp3Backfill.length > 0
                ? `🎵 mp3 백필: ${mp3Backfill.length}개 파일`
                : batchMode
                ? `📁 ${batchFolders.length}개 폴더 감지`
                : uploadMp3File && uploadVariantFiles
                  ? `📁 ${uploadMp3File.name} + ${[uploadVariantFiles.vtt && 'VTT', uploadVariantFiles.whisperx && 'whisperX', uploadVariantFiles.legacy && 'json'].filter(Boolean).join('/')}`
                  : uploadMp3File
                    ? `MP3: ${uploadMp3File.name} (JSON 없음)`
                    : '폴더 고르기'}
              <input
                type="file"
                hidden
                {...{ webkitdirectory: '', directory: '' } as any}
                onChange={(e) => {
                  const files = e.target.files;
                  if (!files || files.length === 0) return;

                  // mp3 백필 폴더 감지: <video_id>.mp3 평면 파일 (yt-dlp 다운로드 산출물).
                  // 덱 폴더의 <id>_full.mp3와는 이름 패턴이 달라 충돌 없음.
                  const idMp3s: { vid: string; file: File }[] = [];
                  for (let i = 0; i < files.length; i++) {
                    const m = files[i].name.match(/^([A-Za-z0-9_-]{11})\.mp3$/);
                    // 20KB 초과 = 실오디오 (짧은 쇼츠는 64kbps에서 100KB 미만이 정상, placeholder는 ~4KB)
                    if (m && files[i].size > 20_000) idMp3s.push({ vid: m[1], file: files[i] });
                  }

                  // Group files by subfolder
                  const groups: Record<string, { mp3?: File; files: VariantFiles }> = {};
                  for (let i = 0; i < files.length; i++) {
                    const f = files[i];
                    const parts = ((f as any).webkitRelativePath || f.name).split('/');
                    // depth 1: "folder/file" → single, depth 2+: "parent/sub/file" → batch
                    const key = parts.length >= 3 ? parts[1] : parts[0];
                    if (!groups[key]) groups[key] = { files: {} };
                    if (f.name.endsWith('.mp3')) groups[key].mp3 = f;
                    else if (f.name === 'sentences_VTT.json') groups[key].files.vtt = f;
                    else if (f.name === 'sentences_whisperx.json') groups[key].files.whisperx = f;
                    else if (f.name === 'sentences.json') groups[key].files.legacy = f; // 구 폴더 호환
                    else if (f.name === 'meta.json') groups[key].files.meta = f; // 표현 태그 (exprs)
                  }

                  // Filter valid folders (mp3 + at least one sentences file)
                  const validFolders = Object.entries(groups)
                    .filter(([, g]) => g.mp3 && (g.files.vtt || g.files.whisperx || g.files.legacy))
                    .map(([name, g]) => ({ name, mp3: g.mp3!, files: g.files, skip: false }));

                  if (validFolders.length === 0 && idMp3s.length > 0) {
                    // mp3 백필 모드
                    setMp3Backfill(idMp3s);
                    setBatchMode(false);
                    setBatchFolders([]);
                    setUploadMp3File(null);
                    setUploadVariantFiles(null);
                    setUploadTitle('');
                    return;
                  }

                  if (validFolders.length === 0) {
                    setNotice('이 폴더에는 음성(mp3)과 문장 시간 정보(sentences_VTT.json 등)가 함께 들어 있지 않습니다.');
                    return;
                  }
                  setMp3Backfill([]);

                  if (validFolders.length === 1) {
                    // Single folder mode
                    setBatchMode(false);
                    setBatchFolders([]);
                    setUploadMp3File(validFolders[0].mp3);
                    setUploadVariantFiles(validFolders[0].files);
                    setUploadTitle(validFolders[0].name);
                  } else {
                    // Batch mode: mark existing titles as skip
                    const existingTitles = new Set(audioArticles.map(a => a.title));
                    const marked = validFolders.map(f => ({
                      ...f,
                      skip: existingTitles.has(f.name),
                    }));
                    setBatchMode(true);
                    setBatchFolders(marked);
                    setUploadMp3File(null);
                    setUploadVariantFiles(null);
                    setUploadTitle('');
                  }
                }}
              />
            </Button>
          </Box>

          {mp3Backfill.length > 0 ? (
            /* mp3 백필 모드: placeholder 교체 요약 */
            <Box sx={{ mt: 1 }}>
              {batchProgress && (
                <Typography variant="body2" color="primary" sx={{ mb: 1 }}>
                  {batchProgress}
                </Typography>
              )}
              <Typography variant="body2">
                {(() => {
                  const vids = new Set(audioArticles.flatMap(a => extractVideoIds(a)));
                  const matched = mp3Backfill.filter(b => vids.has(b.vid)).length;
                  return `${mp3Backfill.length}개 mp3 중 ${matched}개가 아티클과 매칭됨 (미매칭은 미업로드 덱 몫 — 자동 스킵). placeholder만 교체하고 실파일은 스킵합니다 (재실행 안전).`;
                })()}
              </Typography>
            </Box>
          ) : batchMode ? (
            /* Batch mode: folder list with skip indicators */
            <Box sx={{ mt: 1 }}>
              {batchProgress && (
                <Typography variant="body2" color="primary" sx={{ mb: 1 }}>
                  {batchProgress}
                </Typography>
              )}
              <List dense sx={{ maxHeight: 300, overflow: 'auto' }}>
                {batchFolders.map((f, i) => (
                  <ListItem key={i} disablePadding>
                    <ListItemButton
                      onClick={() => {
                        setBatchFolders(prev => prev.map((ff, j) =>
                          j === i ? { ...ff, skip: !ff.skip } : ff
                        ));
                      }}
                      sx={{ opacity: f.skip ? 0.4 : 1 }}
                    >
                      <ListItemText
                        primary={f.name}
                        secondary={f.skip ? '스킵 (이미 존재)' : `${f.mp3.name} + sentences.json`}
                      />
                      {f.skip && <Chip label="스킵" size="small" color="default" />}
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
              <Typography variant="caption" color="text.secondary">
                {batchFolders.filter(f => !f.skip).length}개 업로드 예정,{' '}
                {batchFolders.filter(f => f.skip).length}개 스킵 (클릭으로 토글)
              </Typography>
            </Box>
          ) : (
            /* Single mode: title + source fields */
            <>
              <TextField
                fullWidth
                label="제목"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                margin="normal"
                placeholder="예: Statistical Rethinking Lecture B01"
                autoFocus
              />
              <TextField
                fullWidth
                label="유튜브 주소 (선택)"
                value={uploadSource}
                onChange={(e) => setUploadSource(e.target.value)}
                margin="normal"
                placeholder="예: https://youtube.com/watch?v=..."
              />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setUploadDialogOpen(false); setBatchMode(false); setBatchFolders([]); setMp3Backfill([]); setBatchProgress(''); }} disabled={isLoading}>취소</Button>
          {mp3Backfill.length > 0 ? (
            <Button onClick={handleMp3Backfill} variant="contained" disabled={isLoading}>
              {isLoading ? batchProgress || '교체 중...' : `mp3 교체 실행`}
            </Button>
          ) : batchMode ? (
            <Button
              onClick={handleBatchUpload}
              variant="contained"
              disabled={(batchFolders.filter(f => !f.skip).length === 0 && batchFolders.filter(f => f.skip && f.files.meta).length === 0) || isLoading}
            >
              {isLoading
                ? batchProgress || '업로드 중...'
                : `${batchFolders.filter(f => !f.skip).length}개 업로드${batchFolders.filter(f => f.skip && f.files.meta).length > 0 ? ` + ${batchFolders.filter(f => f.skip && f.files.meta).length}개 태그 갱신` : ''}`}
            </Button>
          ) : (
            <Button
              onClick={handleUploadAudioArticle}
              variant="contained"
              disabled={!uploadMp3File || !uploadVariantFiles || !uploadTitle.trim() || isLoading}
            >
              업로드
            </Button>
          )}
        </DialogActions>
      </Dialog>


      {/* 통합 설정 다이얼로그 */}
      <Dialog
        open={settingsDialogOpen}
        onClose={() => setSettingsDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>설정</DialogTitle>
        <DialogContent>
          {/* Google Cloud TTS */}
          <Typography variant="subtitle2" sx={{ mt: 1 }}>대본 읽는 음성</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>기본 음성은 설정 없이 쓸 수 있습니다. 목소리와 속도는 대본 학습 화면에서 바꿉니다.</Typography>
          <TextField
            fullWidth
            label="Google Cloud 음성 API 키 (선택)"
            type="password"
            value={ttsApiKey}
            onChange={(e) => setTtsApiKey(e.target.value)}
            placeholder="Google Cloud API 키"
            size="small"
            helperText="더 자연스러운 음성을 원할 때만 넣으세요. 이 기기에만 저장됩니다."
          />

          {/* Google Drive Sync */}
          <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>Google Drive 동기화</Typography>
          <TextField
            fullWidth
            label="Drive 폴더명"
            value={driveFolderName}
            onChange={(e) => setDriveFolderName(e.target.value)}
            size="small"
            helperText="내 Drive에 생성될 동기화 폴더"
          />
          <Button
            variant="outlined"
            size="small"
            color="warning"
            sx={{ mt: 1 }}
            onClick={async () => {
              const n = await localDB.clearMp3Cache();
              setNotice(`오디오 캐시 ${n}개 비웠습니다. 다음 재생 시 Drive에서 실파일을 다시 받습니다.`);
            }}
          >
            오디오 캐시 비우기
          </Button>
          <Typography variant="caption" display="block" sx={{ color: 'text.secondary', mt: 0.5 }}>
            Drive mp3를 교체했는데 옛 오디오(placeholder)가 계속 재생될 때 사용. 학습 데이터는 안 지워짐.
          </Typography>

          {/* Google Sheets */}
          <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>Google Sheets에서 대본 가져오기 (선택)</Typography>
          <Button variant="outlined" size="small" startIcon={<SheetIcon />} disabled={!googleSheetsConfig} onClick={() => { setSettingsDialogOpen(false); setCurrentTab(1); setFetchModeDialogOpen(true); }}>저장된 시트에서 가져오기</Button>
          <TextField
            fullWidth
            label="스프레드시트 ID"
            value={spreadsheetId}
            onChange={(e) => setSpreadsheetId(e.target.value)}
            margin="dense"
            helperText="스프레드시트 URL에서 /d/ 뒤의 ID"
            placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
            size="small"
          />
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', mt: 1 }}>
            <TextField
              fullWidth
              label="범위"
              value={range}
              onChange={(e) => setRange(e.target.value)}
              placeholder="Sheet1!A:E"
              helperText="탭 선택 후 자동 입력되거나 직접 입력"
              size="small"
              select={sheetTabs.length > 0}
            >
              {sheetTabs.map((tab) => (
                <MenuItem key={tab} value={`${tab}!A:E`} onClick={() => setRange(`${tab}!A:E`)}>
                  {tab}
                </MenuItem>
              ))}
            </TextField>
            <Button
              variant="outlined"
              size="small"
              onClick={handleFetchSheetTabs}
              disabled={!spreadsheetId.trim() || !accessToken}
              sx={{ mt: 0.5, whiteSpace: 'nowrap' }}
            >
              탭 불러오기
            </Button>
          </Box>
          <FormControlLabel
            control={
              <Checkbox
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
              />
            }
            label="첫 번째 행이 헤더입니다"
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsDialogOpen(false)}>취소</Button>
          <Button onClick={handleSaveAllSettings} variant="contained">
            저장
          </Button>
        </DialogActions>
      </Dialog>

      {/* Source URL Edit Dialog */}
      <Dialog open={!!editSourceId} onClose={() => setEditSourceId(null)} maxWidth="sm" fullWidth>
        <DialogTitle>출처 URL 편집</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="출처 URL"
            value={editSourceValue}
            onChange={(e) => setEditSourceValue(e.target.value)}
            margin="normal"
            placeholder="https://youtube.com/watch?v=..."
            autoFocus
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditSourceId(null)}>취소</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (editSourceId) {
                useAppStore.getState().updateArticleSource(editSourceId, editSourceValue.trim());
              }
              setEditSourceId(null);
            }}
          >
            저장
          </Button>
        </DialogActions>
      </Dialog>

      {/* Playlist Edit Dialog */}
      {(() => {
        const editingPl = playlists.find(p => p.id === editingPlaylistId) || null;
        const plSearchQ = plSearch.trim().toLowerCase();
        const candidates = editingPl
          ? [...audioArticles]
              .sort((a, b) => a.title.localeCompare(b.title))
              .filter(a => !editingPl.articleIds.includes(a.id))
              .filter(a => !plSearchQ || a.title.toLowerCase().includes(plSearchQ))
          : [];
        const handleAddClick = (e: React.MouseEvent, aid: string) => {
          if (!editingPl) return;
          if (e.shiftKey && addAnchorId) {
            // 범위 기준 = 현재 검색 필터가 적용된 정렬 목록 — 필터에 안 보이는 항목은 포함 안 함.
            // anchor는 방금 추가돼 candidates(미포함만)에선 빠지므로, 필터만 적용한 base로 계산.
            const rangeBase = [...audioArticles]
              .sort((a, b) => a.title.localeCompare(b.title))
              .filter(a => !plSearchQ || a.title.toLowerCase().includes(plSearchQ))
              .map(a => a.id);
            const i1 = rangeBase.indexOf(addAnchorId);
            const i2 = rangeBase.indexOf(aid);
            if (i1 !== -1 && i2 !== -1) {
              const range = rangeBase
                .slice(Math.min(i1, i2), Math.max(i1, i2) + 1)
                .filter(x => !editingPl.articleIds.includes(x));
              updatePlaylist(editingPl.id, { articleIds: [...editingPl.articleIds, ...range] });
              setAddAnchorId(null);
              return;
            }
          }
          updatePlaylist(editingPl.id, { articleIds: [...editingPl.articleIds, aid] });
          setAddAnchorId(aid);
        };
        return (
          <Dialog open={!!editingPl} onClose={() => setEditingPlaylistId(null)} maxWidth="sm" fullWidth>
            {editingPl && (
              <>
                <DialogTitle sx={{ pb: 1 }}>{editingPl.name} — 학습 / 편집</DialogTitle>
                <DialogContent dividers>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                    포함된 영상 ({editingPl.articleIds.length})
                    <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                      클릭 = 학습 시작
                    </Typography>
                    {editingPl.sortMode === 'alpha' && ' · 알파벳순 정렬 중 (순서 변경은 수동 모드에서)'}
                  </Typography>
                  {editingPl.articleIds.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">아래 목록에서 영상을 추가하세요</Typography>
                  ) : (
                    <List dense disablePadding sx={{ maxHeight: 320, overflowY: 'auto' }}>
                      {(editingPl.sortMode === 'alpha' ? playlistOrderedIds(editingPl) : editingPl.articleIds).map((aid, i, arr) => (
                        <ListItem
                          key={aid}
                          disablePadding
                          sx={{ py: 0.25 }}
                          ref={(el: HTMLLIElement | null) => {
                            // last video를 다이얼로그 열릴 때 1회 중앙 스크롤
                            if (el && aid === editingPl.lastArticleId && !plScrolledRef.current) {
                              plScrolledRef.current = true;
                              el.scrollIntoView({ block: 'center' });
                            }
                          }}
                        >
                          <ListItemButton
                            sx={{ py: 0.25, minWidth: 0 }}
                            selected={aid === editingPl.lastArticleId}
                            onClick={() => {
                              // saved 모드: 저장 문장 덱으로 진입 (플레이리스트 체인과 동일 규칙)
                              const a = audioArticles.find(x => x.id === aid);
                              const savedParam = editingPl.mode === 'saved' && a?.savedSentenceIndices?.length
                                ? `&sentences=${a.savedSentenceIndices.join(',')}`
                                : '';
                              navigate(`/learn-audio/${aid}?playlist=${editingPl.id}${savedParam}`);
                            }}
                          >
                            <ListItemText
                              primary={`${i + 1}. ${playlistTitleOf(aid)}${aid === editingPl.lastArticleId ? ' ·▶ 최근' : ''}`}
                              primaryTypographyProps={{ variant: 'body2', noWrap: true }}
                            />
                          </ListItemButton>
                          <Box sx={{ display: 'flex', flexShrink: 0 }}>
                            {editingPl.sortMode === 'manual' && (
                              <>
                                <IconButton size="small" disabled={i === 0} onClick={() => movePlaylistItem(editingPl, i, -1)}>
                                  <ArrowUpward sx={{ fontSize: 14 }} />
                                </IconButton>
                                <IconButton size="small" disabled={i === arr.length - 1} onClick={() => movePlaylistItem(editingPl, i, 1)}>
                                  <ArrowDownward sx={{ fontSize: 14 }} />
                                </IconButton>
                              </>
                            )}
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => updatePlaylist(editingPl.id, { articleIds: editingPl.articleIds.filter(x => x !== aid) })}
                              title="재생목록에서 빼기"
                            >
                              <CloseIcon sx={{ fontSize: 14 }} />
                            </IconButton>
                          </Box>
                        </ListItem>
                      ))}
                    </List>
                  )}

                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 2, mb: 0.5 }}>
                    <Typography variant="subtitle2">
                      추가 가능한 영상 ({candidates.length})
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        클릭 후 Shift+클릭 = 범위 추가
                      </Typography>
                    </Typography>
                    <Button
                      size="small"
                      disabled={candidates.length === 0}
                      onClick={() => updatePlaylist(editingPl.id, { articleIds: [...editingPl.articleIds, ...candidates.map(c => c.id)] })}
                    >
                      전체 추가
                    </Button>
                  </Box>
                  <TextField
                    fullWidth
                    size="small"
                    autoComplete="off"
                    placeholder="제목으로 검색…"
                    value={plSearch}
                    onChange={(e) => setPlSearch(e.target.value)}
                    onKeyDown={(e) => {
                      // Enter: 결과가 1개면 바로 추가하고 검색어 비움 (연속 추가)
                      if (e.key === 'Enter' && candidates.length === 1) {
                        updatePlaylist(editingPl.id, { articleIds: [...editingPl.articleIds, candidates[0].id] });
                        setAddAnchorId(null);
                        setPlSearch('');
                      }
                    }}
                    sx={{ mb: 1 }}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">
                          <SearchIcon sx={{ fontSize: 18 }} />
                        </InputAdornment>
                      ),
                      endAdornment: plSearch ? (
                        <InputAdornment position="end">
                          <IconButton size="small" onClick={() => setPlSearch('')} edge="end" title="지우기">
                            <CloseIcon sx={{ fontSize: 16 }} />
                          </IconButton>
                        </InputAdornment>
                      ) : null,
                    }}
                  />
                  <List dense disablePadding sx={{ maxHeight: 300, overflowY: 'auto', userSelect: 'none' }}>
                    {plSearch && candidates.length === 0 && (
                      <Typography variant="body2" color="text.secondary" sx={{ py: 1, px: 1 }}>
                        "{plSearch}" 검색 결과 없음
                      </Typography>
                    )}
                    {candidates.map(a => (
                      <ListItem key={a.id} disablePadding>
                        <ListItemButton
                          sx={{ py: 0.25 }}
                          selected={addAnchorId === a.id}
                          onClick={(e) => handleAddClick(e, a.id)}
                        >
                          <AddIcon sx={{ fontSize: 16, mr: 1, flexShrink: 0 }} />
                          <ListItemText primary={a.title} primaryTypographyProps={{ variant: 'body2', noWrap: true }} />
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                </DialogContent>
                <DialogActions>
                  <Button onClick={() => setEditingPlaylistId(null)}>닫기</Button>
                </DialogActions>
              </>
            )}
          </Dialog>
        );
      })()}

    </Container>
  );
};

export default HomeScreen;
