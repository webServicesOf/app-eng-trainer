import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Badge, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, LinearProgress, Snackbar, List, ListItem, ListItemText, MenuItem, Paper, Popover, Slider, Switch, TextField, Tooltip, Typography,
} from '@mui/material';
import { Bookmark, BookmarkBorder, Edit, Home, OpenInNew, Settings, Visibility, VisibilityOff } from '@mui/icons-material';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Article } from '../types';
import { useAppStore, useLearningStore } from '../stores/appStore';
import { itemPath, kindLabel, playItems, playlistNavOf } from '../utils/playlist';
import { localDB } from '../services/database';
import { speechService } from '../services/speechService';
import { usePersistedState } from '../utils/uiPrefs';
import HeaderButton from '../components/HeaderButton';
import TextSizeControl from '../components/TextSizeControl';
import PlayerBar from '../components/PlayerBar';
import ScriptDialog from '../components/ScriptDialog';
import ShortcutHelp from '../components/ShortcutHelp';

/** 대본 학습 화면 — 음성 파일 없이 글만으로 듣고 따라 말하기 */
const SentenceLearningScreen: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { currentIndex, isCumulative, windowSize, setCurrentIndex, setIsCumulative, setWindowSize, resetLearningState } = useLearningStore();

  const [article, setArticle] = useState<Article | null>(null);
  const [active, setActive] = useState<{ sentence: number; word: number } | null>(null); // sentence = 문장 번호
  const [isPlaying, setIsPlaying] = useState(false);
  const [rate, setRate] = usePersistedState<number>('playbackRate', 1.0); // 영상 학습과 같은 속도 사용
  const [voiceURI, setVoiceURI] = usePersistedState<string>('ttsVoice', '');
  const [isBlind, setIsBlind] = usePersistedState<boolean>('isBlindMode', false);
  const [showMemo, setShowMemo] = usePersistedState<boolean>('showMemo', true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [message, setMessage] = useState('');
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const activeRef = useRef<HTMLSpanElement | null>(null);
  const lastSentenceRef = useRef<HTMLDivElement | null>(null);
  const playAfterMove = useRef(false);
  const articleRef = useRef<Article | null>(null);
  articleRef.current = article;

  // 재생목록·저장 문장 묶음으로 들어온 경우
  const playlistId = searchParams.get('playlist');
  const sentencesParam = searchParams.get('sentences');
  const only = useMemo(() => {
    const list = (sentencesParam || '').split(',').map(Number).filter(Boolean);
    return list.length ? new Set(list) : null;
  }, [sentencesParam]);
  const storeArticles = useAppStore(s => s.articles);
  const audioArticles = useAppStore(s => s.audioArticles);
  const playlists = useAppStore(s => s.playlists);
  const setPlaylistCursor = useAppStore(s => s.setPlaylistCursor);
  const nav = useMemo(
    () => playlistNavOf(playlists.find(p => p.id === playlistId), playItems(audioArticles, storeArticles), id),
    [playlists, playlistId, audioArticles, storeArticles, id],
  );
  useEffect(() => { if (playlistId && id) void setPlaylistCursor(playlistId, id); }, [playlistId, id, setPlaylistCursor]);
  const location = useLocation();
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice || '');
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const loaded = !!article;
  useEffect(() => { if (loaded) titleRef.current?.focus({ preventScroll: true }); }, [loaded]); // 낭독기·키보드가 이 화면에서 시작하도록

  // 불러오기: 주소의 ?sentence 가 우선, 없으면 지난번 위치
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const found = await localDB.getArticleById(id);
      if (cancelled) return;
      if (!found) { navigate('/', { replace: true }); return; }
      if (!found.savedIndices) {
        const rows = await localDB.getSavedSentences();
        found.savedIndices = rows.filter(r => r.articleId === id).map(r => r.sentenceIndex);
      }
      const asked = parseInt(searchParams.get('sentence') || '', 10);
      const start = asked || (only ? Math.min(...Array.from(only)) : Number(sessionStorage.getItem(`pos:${id}`)) || found.lastIndex) || 1; // 새로고침 직전 위치 우선
      setCurrentIndex(start >= 1 && start <= found.sentences.length ? start : 1);
      if (asked) useLearningStore.setState({ isCumulative: false });
      if (searchParams.get('autoplay')) playAfterMove.current = true;
      if (!cancelled) setArticle(found);
    })().catch(e => { console.error('Failed to load article:', e); navigate('/', { replace: true }); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 문장을 옮길 때마다 이 기기에 위치를 남기고(새로고침 대비), 나가거나 탭을 숨길 때 다른 기기로도 보낸다
  const partial = !!only;
  const savePosition = useCallback(async (leaving = false) => {
    const a = articleRef.current;
    if (!a || partial) return;
    const at = useLearningStore.getState().currentIndex;
    const lastIndex = leaving && at >= a.sentences.length ? 1 : at; // 끝까지 보고 나갔으면 다음엔 처음부터
    await localDB.patchArticle(a.id, () => ({ lastIndex }));
  }, [partial]);
  useEffect(() => {
    if (!article) return;
    if (!partial) sessionStorage.setItem(`pos:${article.id}`, String(currentIndex));
    const t = setTimeout(() => void savePosition(), 400);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, article?.id, partial, savePosition]);
  useEffect(() => {
    const persist = async (leaving: boolean) => {
      await savePosition(leaving);
      await useAppStore.getState().loadArticles();
      void useAppStore.getState().syncScripts();
    };
    const onHide = () => { if (document.visibilityState === 'hidden') void persist(false); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      if (articleRef.current) sessionStorage.removeItem(`pos:${id}`); // 아직 불러오는 중이면 새로고침 전 위치를 지우지 않는다
      void persist(true); // 위치는 첫 await 전에 읽으므로 바로 초기화해도 된다
      resetLearningState(); // 저장이 끝난 뒤에 초기화하면 새로 연 화면의 위치를 1로 되돌린다
      speechService.stop();
    };
  }, [id, resetLearningState, savePosition]);

  // 학습 중 화면 꺼짐 방지
  useEffect(() => {
    let lock: any = null;
    const request = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* 미지원 */ } };
    void request();
    const onVisible = () => { if (document.visibilityState === 'visible') void request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { lock?.release(); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  useEffect(() => {
    const refresh = () => setVoices(speechService.getVoices());
    refresh();
    return speechService.onVoicesChanged(refresh);
  }, []);
  useEffect(() => { speechService.setRate(rate); }, [rate]);
  useEffect(() => { speechService.setVoice(voiceURI); }, [voiceURI]);

  const displayed = useMemo(() => {
    if (!article) return [];
    if (!isCumulative) return article.sentences.filter(s => s.index === currentIndex);
    const from = windowSize === 'full' ? 1 : Math.max(1, currentIndex - windowSize + 1);
    return article.sentences.filter(s => s.index >= from && s.index <= currentIndex && !s.hidden && (!only || only.has(s.index)));
  }, [article, isCumulative, currentIndex, windowSize, only]);

  const speak = useCallback((fromItem = 0, fromWord = 0) => {
    if (!displayed.length) return;
    setMessage('');
    setIsPlaying(true);
    speechService.speak({
      texts: displayed.map(s => s.text),
      fromItem,
      fromWord,
      onWord: (item, word) => setActive({ sentence: displayed[item].index, word }),
      onEnd: () => { setIsPlaying(false); setActive(null); },
      onError: setMessage,
    });
  }, [displayed]);

  const stop = useCallback(() => { speechService.stop(); setIsPlaying(false); }, []);

  const toggle = useCallback(() => {
    if (isPlaying) { stop(); return; } // active를 남겨 두고 다음 재생을 그 단어부터
    const item = active ? displayed.findIndex(s => s.index === active.sentence) : -1;
    if (item >= 0) speak(item, active!.word); else speak();
  }, [isPlaying, active, displayed, speak, stop]);

  const visible = useMemo(() => (article?.sentences || []).filter(s => (only ? only.has(s.index) : !s.hidden)).map(s => s.index), [article, only]);
  const prevIndex = [...visible].reverse().find(i => i < currentIndex);
  const nextIndex = visible.find(i => i > currentIndex);

  const goTo = useCallback((index: number | undefined, play = true) => {
    if (index == null) return;
    stop();
    setActive(null);
    playAfterMove.current = play;
    setCurrentIndex(index);
  }, [stop, setCurrentIndex]);

  useEffect(() => {
    if (!playAfterMove.current) return;
    playAfterMove.current = false;
    speak();
  }, [displayed, speak]);

  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [active]);
  useEffect(() => { lastSentenceRef.current?.scrollIntoView({ block: 'nearest' }); }, [currentIndex, isCumulative]);

  const toggleCumulative = useCallback(() => {
    stop();
    setActive(null);
    setIsCumulative(!isCumulative);
  }, [stop, setIsCumulative, isCumulative]);

  const update = useCallback(async (change: (a: Article) => Partial<Article>) => {
    if (!id) return;
    const next = await localDB.patchArticle(id, change);
    if (next) setArticle(next);
    await useAppStore.getState().loadArticles();
    void useAppStore.getState().syncScripts();
  }, [id]);

  const goPrev = useCallback(() => {
    if (prevIndex != null) goTo(prevIndex);
    else if (nav?.prev) navigate(itemPath(nav.prev, nav.playlist, true));
  }, [prevIndex, goTo, nav, navigate]);
  const goNext = useCallback(() => {
    if (nextIndex != null) goTo(nextIndex);
    else if (nav?.next) navigate(itemPath(nav.next, nav.playlist, true));
  }, [nextIndex, goTo, nav, navigate]);

  const isSaved = !!article?.savedIndices?.includes(currentIndex);
  const toggleSaved = useCallback(async () => {
    if (!article) return;
    const shown = article.savedIndices || [];
    const adding = !shown.includes(currentIndex);
    await update(a => {
      const list = a.savedIndices || shown;
      return { savedIndices: (adding ? Array.from(new Set([...list, currentIndex])) : list.filter(i => i !== currentIndex)).sort((x, y) => x - y) };
    });
    setNotice(adding ? '저장함에 담았습니다' : '저장함에서 뺐습니다');
  }, [article, currentIndex, update]);

  const setHidden = useCallback((index: number, hidden: boolean) => {
    void update(a => ({ sentences: a.sentences.map(s => s.index === index ? { ...s, hidden } : s) }));
  }, [update]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (editOpen || hiddenOpen || settingsAnchor || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const run = (fn: () => void) => { e.preventDefault(); fn(); };
      if (e.key === 'ArrowUp' || e.code === 'KeyR') run(() => speak());
      else if (e.key === 'ArrowDown') run(toggleCumulative);
      else if (e.key === 'ArrowLeft') run(goPrev);
      else if (e.key === 'ArrowRight') run(goNext);
      else if (e.code === 'Space') run(toggle);
      else if (e.code === 'KeyS') run(() => void toggleSaved());
      else if (e.code === 'KeyB') run(() => setIsBlind(b => !b));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editOpen, hiddenOpen, settingsAnchor, speak, toggleCumulative, goPrev, goNext, toggle, toggleSaved, setIsBlind]);

  if (!article) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100dvh' }}><CircularProgress /></Box>;
  }

  const total = article.sentences.length;
  const current = article.sentences[currentIndex - 1];
  const hiddenSentences = article.sentences.filter(s => s.hidden);
  const hasMemo = article.sentences.some(s => s.memo);

  return (
    <Box sx={{ height: '100dvh', bgcolor: 'background.default', display: 'flex', flexDirection: 'column', p: { xs: 1, sm: 2 }, gap: 1, overflow: 'hidden' }}>
      <Paper elevation={2} sx={{ p: 1, display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
        <Tooltip title="홈으로"><IconButton onClick={() => navigate('/')} aria-label="홈으로"><Home /></IconButton></Tooltip>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h1" noWrap tabIndex={-1} ref={titleRef} sx={{ outline: 'none', fontWeight: 700, fontSize: { xs: '0.95rem', sm: '1.1rem' } }}>{article.title}</Typography>
          <Typography variant="caption" color="text.secondary">{only ? `저장한 문장 ${Math.max(1, visible.indexOf(currentIndex) + 1)} / ${visible.length}` : `${currentIndex} / ${total} 문장`}{nav && ` · ${nav.name} ${nav.pos + 1}/${nav.total}`}</Typography>
        </Box>
        <HeaderButton label="가리기" hint={isBlind ? '글자 보이기' : '글자 가리고 듣기'} pressed={isBlind} onClick={() => setIsBlind(!isBlind)}>
          {isBlind ? <VisibilityOff /> : <Visibility />}
        </HeaderButton>
        <HeaderButton label="저장" hint={isSaved ? '저장한 문장에서 빼기' : '이 문장 저장'} pressed={isSaved} onClick={() => void toggleSaved()}>
          {isSaved ? <Bookmark /> : <BookmarkBorder />}
        </HeaderButton>
        <HeaderButton label="설정" hint="학습 설정" onClick={e => setSettingsAnchor(e.currentTarget)}><Settings /></HeaderButton>
      </Paper>

      <Box
        onClick={e => {
          const r = e.currentTarget.getBoundingClientRect();
          const want = Math.min(total, Math.max(1, Math.ceil(((e.clientX - r.left) / r.width) * total)));
          goTo(visible.find(i => i >= want) ?? visible[visible.length - 1], false);
        }}
        sx={{ cursor: 'pointer', py: 0.75, flexShrink: 0 }}
      >
        <LinearProgress variant="determinate" value={(currentIndex / total) * 100} aria-label="학습 진행" sx={{ height: 6, borderRadius: 3 }} />
      </Box>

      {message && <Alert severity="warning" onClose={() => setMessage('')} sx={{ flexShrink: 0 }}>{message}</Alert>}

      <Card elevation={3} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: { xs: 2, sm: 4 }, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ my: 'auto', width: '100%', maxWidth: 760, mx: 'auto' }}>
          {displayed.map((s, i) => {
            const isActive = active?.sentence === s.index;
            return (
              <Box key={s.index} ref={i === displayed.length - 1 ? lastSentenceRef : undefined} sx={{ mb: isCumulative ? 1.5 : 0 }}>
                {s.speaker && <Typography variant="caption" color="primary" sx={{ fontWeight: 700 }}>{s.speaker}</Typography>}
                <Typography component="p" lang="en" sx={{ fontSize: { xs: '1.3rem', sm: '1.6rem' }, lineHeight: 1.6 }}>
                  {s.text.split(/\s+/).filter(Boolean).map((w, wi) => {
                    const on = isActive && active!.word === wi;
                    return (
                      <React.Fragment key={wi}>
                        <Box
                          component="span"
                          ref={on ? activeRef : undefined}
                          onClick={() => speak(i, wi)}
                          sx={{
                            cursor: 'pointer', borderRadius: 0.5, transition: 'color .12s, background-color .12s',
                            color: on ? 'primary.dark' : isBlind ? 'transparent' : isPlaying ? '#6d7486' : 'text.primary',
                            bgcolor: on ? 'rgba(47,91,215,.14)' : 'transparent',
                            textShadow: isBlind && !on ? '0 0 9px rgba(28,34,48,.45)' : 'none',
                          }}
                        >
                          {w}
                        </Box>{' '}
                      </React.Fragment>
                    );
                  })}
                </Typography>
                {s.memo && showMemo && !isBlind && <Typography color="text.secondary" sx={{ mt: 0.25 }}>{s.memo}</Typography>}
              </Box>
            );
          })}
          {!displayed.length && <Typography color="text.secondary">표시할 문장이 없습니다.</Typography>}
          {current?.hidden && !isCumulative && <Typography variant="caption" color="text.secondary">건너뛰기로 표시한 문장입니다.</Typography>}
        </Box>
      </Card>

      <PlayerBar
        isPlaying={isPlaying}
        isCumulative={isCumulative}
        canPrev={prevIndex != null || !!nav?.prev}
        canNext={nextIndex != null || !!nav?.next}
        onPrev={goPrev}
        onNext={goNext}
        prevLabel={prevIndex == null && nav?.prev ? `이전 ${kindLabel(nav.prev)}` : undefined}
        nextLabel={nextIndex == null && nav?.next ? `다음 ${kindLabel(nav.next)}` : undefined}
        onToggle={toggle}
        onReplay={() => speak()}
        onToggleCumulative={toggleCumulative}
      />

      <Popover
        open={!!settingsAnchor}
        anchorEl={settingsAnchor}
        onClose={() => setSettingsAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Box sx={{ p: 2, width: 300 }}>
          <TextSizeControl />
          <Typography variant="subtitle2">읽는 속도 {rate.toFixed(1)}배</Typography>
          <Slider value={rate} onChange={(_, v) => setRate(v as number)} min={0.5} max={2} step={0.1} size="small" aria-label="읽는 속도" />
          {voices.length > 0 && !localStorage.getItem('google_cloud_tts_api_key') && (
            <TextField select fullWidth size="small" label="목소리" value={voices.some(v => v.voiceURI === voiceURI) ? voiceURI : voices[0].voiceURI} onChange={e => setVoiceURI(e.target.value)} sx={{ mt: 1 }}>
              {voices.map(v => <MenuItem key={v.voiceURI} value={v.voiceURI}>{v.name.replace(/\s*\(.*\)$/, '')} ({v.lang.replace('_', '-')})</MenuItem>)}
            </TextField>
          )}
          <TextField
            select fullWidth size="small" label="이어서 보기 범위" value={windowSize} sx={{ mt: 2 }}
            onChange={e => setWindowSize(e.target.value === 'full' ? 'full' : Number(e.target.value))}
          >
            <MenuItem value="full">처음부터 전부</MenuItem>
            {Array.from(new Set([2, 3, 5, 7, 10, ...(typeof windowSize === 'number' ? [windowSize] : [])])).sort((a, b) => a - b)
              .map(n => <MenuItem key={n} value={n}>최근 {n}문장</MenuItem>)}
          </TextField>
          {hasMemo && <FormControlLabel sx={{ mt: 1, display: 'flex' }} control={<Switch checked={showMemo} onChange={e => setShowMemo(e.target.checked)} />} label="해석 보기" />}
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', mt: 1 }}>
            {article.source && <Button startIcon={<OpenInNew />} href={article.source} target="_blank" rel="noreferrer">유튜브에서 열기</Button>}
            <Button startIcon={<Edit />} onClick={async () => { stop(); setSettingsAnchor(null); await savePosition(); setEditOpen(true); }}>대본 수정</Button>
            <Button startIcon={current?.hidden ? <Visibility /> : <VisibilityOff />} onClick={() => setHidden(currentIndex, !current?.hidden)}>
              {current?.hidden ? '이 문장 다시 학습하기' : '이 문장 건너뛰기'}
            </Button>
            {hiddenSentences.length > 0 && (
              <Button startIcon={<Badge badgeContent={hiddenSentences.length} color="primary"><VisibilityOff /></Badge>} onClick={() => { setSettingsAnchor(null); setHiddenOpen(true); }}>
                건너뛴 문장 보기
              </Button>
            )}
          </Box>
          <ShortcutHelp items={[['Space', '재생·일시정지'], ['← →', '이전·다음 문장'], ['↑ 또는 R', '처음부터'], ['↓', '한 문장씩·이어서 보기'], ['S', '문장 저장'], ['B', '글자 가리기']]} />
        </Box>
      </Popover>

      <Dialog open={hiddenOpen} onClose={() => setHiddenOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>건너뛴 문장</DialogTitle>
        <DialogContent dividers>
          <List dense>
            {hiddenSentences.map(s => (
              <ListItem key={s.index} secondaryAction={<Button size="small" onClick={() => setHidden(s.index, false)}>되돌리기</Button>} sx={{ pr: 12 }}>
                <ListItemText primary={`${s.index}. ${s.text}`} />
              </ListItem>
            ))}
            {!hiddenSentences.length && <Typography color="text.secondary">없습니다.</Typography>}
          </List>
        </DialogContent>
        <DialogActions><Button onClick={() => setHiddenOpen(false)}>닫기</Button></DialogActions>
      </Dialog>

      <Snackbar open={!!notice} autoHideDuration={notice.length > 20 ? 6000 : 3000} onClose={(_, r) => r !== 'clickaway' && setNotice('')} message={notice} sx={{ bottom: { xs: 104, sm: 104 }, pointerEvents: 'none' }} />

      <ScriptDialog
        open={editOpen}
        article={article}
        onClose={() => setEditOpen(false)}
        onSaved={(saved, _start, lost) => {
          setEditOpen(false);
          setArticle(saved);
          setCurrentIndex(Math.min(saved.lastIndex || currentIndex, saved.sentences.length));
          setNotice(lost ? `고쳤습니다. 저장한 문장 ${lost}개는 대본에서 사라져 저장함에서도 빠졌습니다.` : '고쳤습니다');
          void useAppStore.getState().loadArticles();
          void useAppStore.getState().syncScripts();
        }}
      />
    </Box>
  );
};

export default SentenceLearningScreen;
