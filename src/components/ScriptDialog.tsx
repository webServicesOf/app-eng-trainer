import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton,
  ToggleButtonGroup, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Article } from '../types';
import { countJoins, HyphenWord, mapSentences, mergeRows, parseScript, PreviewRow, rebaseRows, splitAtBreaks, splitRow, SplitMode, suggestTitle, swapWord, timeKey, toEditableText, toSentences, wordAs, WordForm } from '../utils/scriptParser';
import { localDB } from '../services/database';
import { newScriptId } from '../utils/scriptSync';
import { youtubeId, youtubeTitle } from '../utils/youtube';

const EXAMPLE = `I've been meaning to call you all week.
일주일 내내 전화하려고 했어.
Things have been a bit crazy at work.
회사가 좀 정신없었거든.
Do you want to grab lunch sometime this week?
이번 주에 점심 한번 할래?
I'm free on Thursday, if that works for you.
너만 괜찮으면 난 목요일에 시간 돼.`;

interface Props {
  open: boolean;
  article?: Article | null; // 있으면 수정
  initialSource?: string; // 영상 추가에서 넘어온 유튜브 주소
  onClose: () => void;
  onSaved: (article: Article, startNow: boolean, lostSaved: number) => void;
}

// 뒤로가기·새로고침으로 창이 닫혀도 쓰던 글을 잃지 않게 이 기기에 둔다
interface TimeChoice { pick: 'keep' | 'strip'; key: string } // key = 어느 글에서 고른 것인지
const defaultForm = (w: HyphenWord): WordForm => (w.kept ? 'hyphen' : 'solid');
/** 기본 모양 → 붙임·하이픈 중 나머지 → 띄어 쓰기 → 기본 모양 */
const nextForm = (w: HyphenWord, form: WordForm): WordForm => (form === 'apart' ? defaultForm(w) : form !== defaultForm(w) ? 'apart' : w.kept ? 'solid' : 'hyphen');
interface Draft { text: string; title: string; mode: SplitMode; source: string; rows?: PreviewRow[]; flips?: Record<string, WordForm>; times?: TimeChoice }
const draftKey = (a?: Article | null) => `scriptDraft:${a?.id || 'new'}`;
const readDraft = (a?: Article | null): Draft | null => { try { return JSON.parse(localStorage.getItem(draftKey(a)) || 'null'); } catch { return null; } };
/** 제목을 직접 정하지 않아 첫 문장에서 따온 경우 */
const isAutoTitle = (a: Article) => a.title.replace(/…$/, '') === suggestTitle(a.sentences) || (a.title.endsWith('…') && (a.sentences[0]?.text || '').startsWith(a.title.slice(0, -1)));

const ScriptDialog: React.FC<Props> = ({ open, article, initialSource, onClose, onSaved }) => {
  const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'));
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<SplitMode>('auto');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState('');
  const [edits, setEdits] = useState<Partial<Record<SplitMode, { base: PreviewRow[]; rows: PreviewRow[] }>>>({}); // 미리보기에서 직접 고친 결과 (나누는 기준마다 따로)
  const [flips, setFlips] = useState<Record<string, WordForm>>({}); // 줄 끝 하이픈에서 이은 낱말 중 모양을 바꾼 것
  const [timeChoice, setTimeChoice] = useState<TimeChoice | undefined>(); // 줄 앞의 시간을 넣을지 직접 고른 경우
  const [allWords, setAllWords] = useState(false); // 이은 낱말을 모두 펼쳐 보기
  const [onlyOff, setOnlyOff] = useState(false); // 뺀 줄만 모아 보기
  const listRef = useRef<HTMLUListElement>(null);
  const focusNext = useRef(''); // 단추가 사라지는 조작 뒤 초점을 둘 자리
  useEffect(() => {
    if (!focusNext.current) return;
    listRef.current?.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`)?.focus();
    focusNext.current = '';
  });
  const [selected, setSelected] = useState(-1);
  const [splitting, setSplitting] = useState(false);
  const [restoredAt, setRestoredAt] = useState<{ row: number; rows: PreviewRow[] } | null>(null); // 한글 줄을 해석으로 되살리기 전의 상태
  const [moving, setMoving] = useState(false); // 문장이 시작될 낱말을 앞 문장까지 펼쳐 고르는 중
  // 고른 문장은 그 아래 단추 줄까지 보이게 한다. 낱말을 고르는 중에는 초점을 둔 낱말이 기준이다
  useEffect(() => {
    if (selected >= 0 && !splitting && !moving) listRef.current?.querySelector('[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, splitting, moving, restoredAt]);
  const draftRows = useRef<PreviewRow[] | null>(null); // 되살릴 초안의 미리보기 편집
  const [restored, setRestored] = useState(false);
  const original = useMemo(() => (article ? toEditableText(article.sentences) : ''), [article]);
  const originalTitle = article && !isAutoTitle(article) ? article.title : '';
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const draft = readDraft(article);
    draftRows.current = draft?.rows || null;
    setRestored(!!draft);
    setText(draft?.text ?? original);
    setTitle(draft?.title ?? originalTitle);
    setMode(draft?.mode ?? (article ? 'line' : 'auto'));
    setSource(initialSource || draft?.source || article?.source || '');
    setEdits({});
    setFlips(draft?.flips || {});
    setTimeChoice(draft?.times);
    setAllWords(false);
    setSelected(-1);
    setOnlyOff(false);
    setError('');
    setSaving(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, article?.id, initialSource]);

  const times = timeChoice?.key === timeKey(text) ? timeChoice.pick : undefined;
  const parsed = useMemo(
    () => {
      const p = parseScript(text, mode, { times, editing: !!article && mode === 'line', speakers: article?.sentences.map(s => s.speaker || '').filter(Boolean) });
      const rows = p.hyphenated.reduce((rs, w) => (flips[w.hyphen] ? swapWord(rs, wordAs(w, defaultForm(w)), wordAs(w, flips[w.hyphen])) : rs), p.rows);
      return { ...p, rows };
    },
    [text, mode, article, flips, times],
  );
  // 본문을 건드리지 않았으면 다시 나누지 않는다 — 제목만 고쳤는데 문장 번호가 바뀌면 안 된다
  const untouched = !!article && text === original && mode === 'line';
  const base: PreviewRow[] = useMemo(() => {
    if (untouched) return article!.sentences.map(({ text: t, memo, speaker, breaks }) => ({ text: t, memo, speaker, breaks }));
    if (!article) return parsed.rows;
    // 저장한 대본도 원래 줄바꿈대로 나눌 수 있게, 낱말 수가 그대로인 문장은 줄바꿈 자리를 이어받는다
    const map = mapSentences(article.sentences.map(s => s.text), parsed.rows.map(r => r.text));
    const next = [...parsed.rows];
    article.sentences.forEach((s, i) => {
      const r = next[map[i]];
      if (r && !r.breaks && s.breaks && r.text.split(/\s+/).length === s.text.split(/\s+/).length) next[map[i]] = { ...r, breaks: s.breaks };
    });
    return next;
  }, [untouched, article, parsed]);
  // 글을 고치면 바뀐 줄만 새로 나누고, 손으로 고친 나머지는 그대로 둔다
  const kept = edits[mode];
  const { rows, lost } = useMemo(() => {
    if (!kept) return { rows: base, lost: 0 };
    return kept.base === base ? { rows: kept.rows, lost: 0 } : rebaseRows(kept.base, kept.rows, base);
  }, [kept, base]);
  const edited = rows !== base;
  useEffect(() => {
    if (!open || !text || !draftRows.current) return;
    const restoredRows = draftRows.current;
    setEdits(prev => ({ ...prev, [mode]: { base, rows: restoredRows } }));
    draftRows.current = null;
  }, [open, text, base, mode]);
  const sentences = useMemo(() => toSentences(rows), [rows]);
  const joins = countJoins(rows);
  const offCount = rows.filter(r => r.off).length;
  const setRows = (next: PreviewRow[]) => { setEdits(prev => ({ ...prev, [mode]: { base, rows: next } })); setSplitting(false); setMoving(false); setRestoredAt(null); };
  const formOf = (w: HyphenWord) => flips[w.hyphen] || defaultForm(w);
  const flipWord = (w: HyphenWord) => {
    const [from, to] = [wordAs(w, formOf(w)), wordAs(w, nextForm(w, formOf(w)))];
    // 손으로 나누고 합친 것도 그대로 이어지게 함께 바꾼다
    setEdits(prev => Object.fromEntries(Object.entries(prev).map(([k, e]) => [k, e && { base: swapWord(e.base, from, to), rows: swapWord(e.rows, from, to) }])));
    setFlips(prev => ({ ...prev, [w.hyphen]: nextForm(w, formOf(w)) }));
  };
  const previousOn = (i: number) => { let k = i - 1; while (k >= 0 && rows[k].off) k--; return k; };
  const toggleRow = (i: number) => {
    const next = rows.map((r, k) => (k === i ? { ...r, off: !r.off } : r));
    const k = previousOn(i);
    // 뺀 한글 줄을 되살리면 따로 말할 문장이 아니라 앞 영어 문장의 해석이 된다
    if (rows[i].off && k >= 0 && /[가-힣]/.test(rows[i].text) && !/[A-Za-z]{2,}/.test(rows[i].text)) {
      focusNext.current = `row-${k}`;
      setRows(mergeRows(next, k, i));
      setRestoredAt({ row: k, rows });
      setSelected(k);
    } else setRows(next);
  };
  const mergeRow = (i: number) => {
    const k = previousOn(i);
    if (k < 0) return;
    focusNext.current = `row-${k}`;
    setRows(mergeRows(rows, k, i));
    setSelected(k);
  };
  const splitAt = (i: number, word: number) => {
    const next = splitRow(rows, i, word);
    let at = i + 1;
    while (next[at]?.off) at++; // 두 조각 사이로 돌아온 뺀 줄은 건너뛴다
    focusNext.current = `row-${at}`;
    setRows(next);
    setSelected(at);
  };
  // 앞 문장과 합친 뒤 다시 나누는 일을 한 번에 한다. 말하는 사람이 다르면 옮기지 않는다
  const canMove = (i: number) => { const k = previousOn(i); return k >= 0 && rows[k].speaker === rows[i].speaker; };
  const moveStart = (i: number, word: number) => {
    const k = previousOn(i);
    const next = splitRow(mergeRows(rows, k, i), k, word);
    let at = k + 1;
    while (next[at]?.off) at++;
    focusNext.current = `row-${at}`;
    setRows(next);
    setSelected(at);
  };
  const splitLines = (i: number) => {
    focusNext.current = `row-${i}`;
    setRows(splitAtBreaks(rows, i));
    setSelected(i);
  };
  const onlyLink = /^\s*https?:\/\/\S+\s*$/.test(text);
  const ready = rows.length > 0 && !onlyLink; // 전부 뺐어도 미리보기는 남겨 되살릴 수 있게
  const canSave = ready && sentences.length > 0;
  const dirty = text !== original || title !== originalTitle || edited;

  // 유튜브 링크만 붙여넣으면 링크는 대본에 연결하고, 제목을 채우고, 스크립트를 기다린다
  useEffect(() => {
    if (open && onlyLink && youtubeId(text)) { setSource(text.trim()); setText(''); }
  }, [open, onlyLink, text]);
  useEffect(() => {
    if (!open || article || !youtubeId(source)) return;
    let cancelled = false;
    void youtubeTitle(source).then(t => { if (t && !cancelled) setTitle(prev => prev.trim() ? prev : t); });
    return () => { cancelled = true; };
  }, [open, article, source]);

  useEffect(() => { setSelected(-1); setSplitting(false); setMoving(false); setRestoredAt(null); setOnlyOff(false); }, [text, mode]);
  useEffect(() => { if (!offCount) setOnlyOff(false); }, [offCount]); // 뺀 줄이 없어지면 모아 보기도 끝낸다
  useEffect(() => {
    if (!open) return;
    if (text !== original || title !== originalTitle || edited) localStorage.setItem(draftKey(article), JSON.stringify({ text, title, mode, source, rows: edited ? rows : undefined, flips, times: timeChoice }));
  }, [open, text, title, mode, source, article, original, originalTitle, edited, rows, flips, timeChoice]);
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [open, dirty]);

  const close = () => {
    if (saving) return;
    if (dirty && !window.confirm('입력한 내용을 저장하지 않고 닫을까요?')) return;
    localStorage.removeItem(draftKey(article));
    onClose();
  };

  const loadFile = async (file?: File) => {
    if (!file) return;
    const content = await file.text();
    // eslint-disable-next-line no-control-regex
    if (/\u0000|\ufffd{2}/.test(content.slice(0, 4000))) { setError('글 파일이 아닙니다. txt, srt, vtt 파일을 골라 주세요.'); return; }
    setError('');
    setText(content);
    setEdits({});
    setFlips({});
    setTimeChoice(undefined);
    setMode('auto');
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
  };

  const save = async (startNow: boolean) => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const now = new Date();
      // 문장을 조금 고치거나 앞 줄을 지워도 저장·건너뛰기 표시와 학습 위치가 그 문장을 따라간다
      const latest = article ? (await localDB.getArticleById(article.id)) || article : null;
      const old = latest?.sentences || [];
      const map = mapSentences(old.map(s => s.text), sentences.map(s => s.text));
      const moved = (index: number) => (map[index - 1] ?? -1) + 1; // 0 = 사라짐
      const hidden = new Set(old.filter(s => s.hidden).map(s => moved(s.index)));
      const next = sentences.map(s => ({ ...s, hidden: hidden.has(s.index) || undefined }));
      const savedIndices = (latest?.savedIndices || []).map(moved).filter(Boolean);
      const lostSaved = (latest?.savedIndices || []).length - savedIndices.length;
      const last = latest?.lastIndex;
      const record: Article = {
        ...(latest || { id: newScriptId(), createdAt: now, nextReviewDate: null, reviewInterval: 0 }),
        title: title.trim() || suggestTitle(sentences),
        content: sentences.map(s => s.text).join(' '),
        sentences: next,
        savedIndices,
        lastIndex: last ? moved(last) || Math.min(last, next.length) : undefined,
        source: source || undefined,
        lastAccessed: now,
      };
      await localDB.saveArticle(record);
      localStorage.removeItem(draftKey(article));
      onSaved(record, startNow, lostSaved);
    } catch (e) {
      console.error('script save failed', e);
      setError('저장하지 못했습니다. 브라우저 저장 공간을 확인하고 다시 눌러 주세요.');
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="md" fullWidth fullScreen={fullScreen}>
      <DialogTitle>{article ? '대본 수정' : '대본 추가'}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {restored && dirty && (
          <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => { localStorage.removeItem(draftKey(article)); setText(original); setTitle(originalTitle); setMode(article ? 'line' : 'auto'); setSource(article?.source || ''); setEdits({}); setRestored(false); }}>버리기</Button>}>
            저장하지 않고 닫힌 글을 다시 불러왔습니다.
          </Alert>
        )}
        {source && (
          <Alert severity={ready ? 'success' : 'info'} action={<Button color="inherit" size="small" onClick={() => setSource('')}>링크 빼기</Button>}>
            {ready ? '유튜브 링크를 이 대본에 연결합니다.' : (
              <>
                링크를 받았습니다. 이제 영상의 글만 있으면 됩니다.<br />
                1. <a href={source} target="_blank" rel="noreferrer">유튜브에서 이 영상 열기</a><br />
                2. 영상 설명의 ‘더보기’ 아래에서 ‘스크립트 표시’를 누르기<br />
                3. 나온 글을 전부 복사해 아래에 붙여넣기 (시간 표시는 자동으로 지웁니다)
              </>
            )}
          </Alert>
        )}
        <TextField
          multiline
          minRows={ready ? 3 : fullScreen ? 6 : 7}
          maxRows={ready ? 5 : fullScreen ? 10 : 12}
          fullWidth
          autoFocus
          label="영어 대본"
          placeholder={'여기에 영어 글을 붙여넣으세요.\n유튜브 스크립트, 자막 파일, 해석이 섞인 글도 그대로 넣으면 됩니다.'}
          value={text}
          onChange={e => { setText(e.target.value); setError(''); }}
          onDrop={e => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); void loadFile(f); } }}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ mt: 1 }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: -1 }}>
          <Button size="small" onClick={() => fileRef.current?.click()}>파일 열기 (txt, srt, vtt)</Button>
          {!text && <Button size="small" onClick={() => { setText(EXAMPLE); setMode('auto'); }}>예시 넣어 보기</Button>}
          {text && <Button size="small" color="inherit" onClick={() => { setText(''); setTitle(''); setSource(''); setError(''); setEdits({}); }}>비우기</Button>}
          <input ref={fileRef} type="file" accept=".txt,.srt,.vtt,.md,text/plain" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </Box>

        {onlyLink && (
          <Alert severity="info">
            링크에서는 글을 가져올 수 없습니다. 그 페이지의 글을 복사해 붙여넣으세요.
          </Alert>
        )}
        {!onlyLink && text.trim() && !sentences.length && !edited && <Alert severity="warning">영어 문장을 찾지 못했습니다.</Alert>}
        {ready && !untouched && parsed.noPunctuation && (
          <Alert severity="info">마침표가 없는 글이라 말이 이어지는 자리에서 나눴습니다. ↵는 줄이 바뀌던 자리입니다. 어색하게 끊긴 곳은 아래에서 그 문장을 누르고 ‘시작 낱말 옮기기’를 고르면 고칠 수 있습니다. 나누거나 합칠 수도 있습니다.</Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}

        {ready && (
          <>
            <TextField
              label="제목 (비워 두면 첫 문장)"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder={suggestTitle(sentences)}
              size="small"
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                <Typography variant="subtitle2">
                  학습할 문장 {sentences.length}개
                  {!untouched && parsed.translations > 0 && ` · 해석 ${parsed.translations}개 연결`}
                  {!untouched && parsed.timestampsRemoved && ' · 시간 표시 제거'}
                  {!untouched && parsed.noiseRemoved && ' · 효과음 표시 제거'}
                </Typography>
                {!untouched && parsed.timed && <Button size="small" sx={{ mr: 'auto' }} onClick={() => setTimeChoice({ pick: parsed.timestampsRemoved ? 'keep' : 'strip', key: timeKey(text) })}>{parsed.timestampsRemoved ? '시간 넣기' : '줄 앞 시간 빼기'}</Button>}
                {offCount > 0 && <Button size="small" sx={{ mr: 'auto' }} aria-pressed={onlyOff} onClick={() => setOnlyOff(v => !v)}>{onlyOff ? '전체 보기' : `뺀 줄 ${offCount}개 보기`}</Button>}
                <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)} aria-label="문장 나누는 기준">
                  <ToggleButton value="auto">자동으로 나누기</ToggleButton>
                  <ToggleButton value="line">한 줄에 한 문장</ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>
                문장을 누르면 나누거나 합칠 수 있습니다.{offCount > 0 && ' 줄 그은 글은 연락처·서명·쪽 번호처럼 보여 학습에서 뺐습니다. 저장하기 전에 ‘넣기’로 되살릴 수 있습니다.'}
                {joins > 0 && !parsed.timestampsRemoved && ` ↵ ${joins}곳은 이어 붙인 줄바꿈입니다. 잘못 붙은 문장은 눌러서 ‘줄바꿈대로 나누기’${article ? '' : ', 가사나 목록이면 위의 ‘한 줄에 한 문장’'}.`}
                {joins > 0 && parsed.timestampsRemoved && !parsed.noPunctuation && ' ↵는 자막 줄이 바뀌던 자리입니다. ‘줄바꿈대로 나누기’를 고르면 그 자리에서 나뉩니다.'}
                {rows.some(r => r.dash && !r.off) && ' 줄 앞의 줄표(-)는 목록 기호로 보고 뺐습니다. 문장 속 줄표였다면 ‘앞 문장과 합치기’로 되살아납니다.'}
                {lost > 0 && ' 글을 바꾼 자리의 문장은 새로 나눴습니다.'}
              </Typography>
              {!untouched && !(onlyOff && offCount > 0) && parsed.hyphenated.length > 0 && (
                <Box role="group" aria-label="줄 끝에서 이은 낱말" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                  <Typography variant="caption" color="text.secondary">줄 끝에서 이은 낱말 (누르면 붙이기·하이픈·띄어 쓰기로 바뀝니다)</Typography>
                  {(allWords ? parsed.hyphenated : parsed.hyphenated.slice(0, 4)).map((w, k) => (
                    <Button key={w.hyphen} size="small" variant="outlined" color={formOf(w) === defaultForm(w) ? 'inherit' : 'primary'} autoFocus={allWords && k === 4} onClick={() => flipWord(w)} sx={{ textTransform: 'none', py: 0, minWidth: 0, minHeight: 32 }} aria-label={`${wordAs(w, formOf(w))}, 누르면 ${wordAs(w, nextForm(w, formOf(w)))}${formOf(w) === defaultForm(w) ? '' : ', 바꾼 낱말'}`}>
                      {wordAs(w, formOf(w))}{formOf(w) !== defaultForm(w) && ' (바꿈)'}
                    </Button>
                  ))}
                  {!allWords && parsed.hyphenated.length > 4 && <Button size="small" onClick={() => setAllWords(true)}>외 {parsed.hyphenated.length - 4}개 보기</Button>}
                </Box>
              )}
              <Box component="ul" ref={listRef} sx={{ m: 0, p: 1, listStyle: 'none', maxHeight: { xs: 280, sm: 'max(260px, 40dvh)' }, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
                {rows.map((r, i) => {
                  if (onlyOff && offCount > 0 && !r.off) return null;
                  const open = selected === i && !r.off;
                  const before = open && moving ? previousOn(i) : -1;
                  const joined = before >= 0 ? mergeRows(rows, before, i)[before].text.split(/\s+/) : [];
                  const startAt = joined.length - r.text.split(/\s+/).length;
                  const number = r.off ? '–' : rows.slice(0, i + 1).filter(x => !x.off).length;
                  return (
                    <Box component="li" key={i} data-selected={open || undefined} sx={{ borderRadius: 1, bgcolor: open ? 'action.selected' : undefined }}>
                      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ minWidth: 22, textAlign: 'right', pt: 0.75 }}>{number}</Typography>
                        {joined.length > 0 ? (
                          <Box sx={{ flex: 1, py: 0.5 }}>
                            <Typography variant="caption" sx={{ display: 'block', px: 0.5 }}>앞 문장과 이 문장입니다. 이 문장이 시작될 낱말을 누르세요</Typography>
                            {joined.map((w, k) => (
                              <ButtonBase key={k} disabled={k === 0 || k === startAt || /^[-–—]$/.test(w)} data-focus={k === (startAt > 1 ? startAt - 1 : startAt + 1) ? 'word' : undefined} onClick={() => moveStart(i, k)} aria-label={`${w}부터 새 문장`} sx={{ px: 0.5, py: 0.25, m: 0.25, borderRadius: 0.5, fontSize: '0.95rem', border: 1, borderColor: k ? 'primary.light' : 'transparent', ...(k === startAt ? { bgcolor: 'primary.main', color: 'primary.contrastText' } : {}) }}>{w}</ButtonBase>
                            ))}
                          </Box>
                        ) : open && splitting ? (
                          <Box sx={{ flex: 1, py: 0.5 }}>
                            <Typography variant="caption" sx={{ display: 'block', px: 0.5 }}>새 문장이 시작될 낱말을 누르세요</Typography>
                            {r.text.split(/\s+/).map((w, k) => (
                              <ButtonBase key={k} disabled={k === 0} data-focus={k === 1 ? 'word' : undefined} onClick={() => splitAt(i, k)} aria-label={`${w}부터 새 문장`} sx={{ px: 0.5, py: 0.25, m: 0.25, borderRadius: 0.5, fontSize: '0.95rem', border: 1, borderColor: k ? 'primary.light' : 'transparent' }}>{w}</ButtonBase>
                            ))}
                          </Box>
                        ) : (
                          <ButtonBase
                            disabled={r.off}
                            data-focus={`row-${i}`}
                            aria-expanded={r.off ? undefined : open}
                            onClick={() => { setSelected(open ? -1 : i); setSplitting(false); setMoving(false); }}
                            sx={{ flex: 1, minWidth: 0, display: 'block', textAlign: 'left', py: 0.5, borderRadius: 0.5 }}
                          >
                            {r.speaker && <Typography variant="caption" color="primary" component="span" sx={{ display: 'block', fontWeight: 700 }}>{r.speaker}</Typography>}
                            <Typography variant="body2" component="span" sx={{ display: 'block', ...(r.off ? { textDecoration: 'line-through', color: 'text.secondary' } : {}) }}>{r.breaks?.length && !r.off ? r.text.split(/\s+/).map((w, k) => <React.Fragment key={k}>{k > 0 && ' '}{r.breaks!.includes(k) && <Box component="span" aria-hidden sx={{ color: 'text.secondary', fontSize: '0.8em' }}>↵ </Box>}{w}</React.Fragment>) : r.text}</Typography>
                            {r.memo && <Typography variant="caption" color="text.secondary" component="span" sx={{ display: 'block' }}>{r.memo}</Typography>}
                          </ButtonBase>
                        )}
                        <Button size="small" color={r.off ? 'primary' : 'inherit'} sx={{ minWidth: 0, flexShrink: 0, color: r.off ? undefined : 'text.secondary' }} aria-label={r.off ? `${r.text} 넣기` : `${number}번 문장 빼기`} onClick={() => toggleRow(i)}>
                          {r.off ? '넣기' : '빼기'}
                        </Button>
                      </Box>
                      {open && (
                        <Box sx={{ pl: 4, pb: 0.5, display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
                          {splitting || moving ? (
                            <>
                              <Button size="small" color="inherit" onClick={() => { focusNext.current = `row-${i}`; setSplitting(false); setMoving(false); }}>그만두기</Button>
                            </>
                          ) : (
                            <>
                              {restoredAt?.row === i && <Button size="small" variant="contained" disableElevation onClick={() => { focusNext.current = `row-${i}`; setRows(restoredAt.rows); }}>해석 다시 빼기</Button>}
                              <Button size="small" variant="outlined" disabled={r.text.split(/\s+/).length < 2} onClick={() => { focusNext.current = 'word'; setSplitting(true); }}>나누기</Button>
                              {!!r.breaks?.length && <Button size="small" variant="outlined" onClick={() => splitLines(i)}>줄바꿈대로 나누기</Button>}
                              <Button size="small" variant="outlined" disabled={previousOn(i) < 0} onClick={() => mergeRow(i)}>앞 문장과 합치기</Button>
                              <Button size="small" variant="outlined" disabled={!canMove(i)} onClick={() => { focusNext.current = 'word'; setMoving(true); }}>시작 낱말 옮기기</Button>
                            </>
                          )}
                        </Box>
                      )}
                    </Box>
                  );
                })}
              </Box>
            </Box>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} color="inherit" disabled={saving}>취소</Button>
        <Button onClick={() => save(false)} disabled={!canSave || saving}>저장</Button>
        {!article && <Button onClick={() => save(true)} variant="contained" disabled={!canSave || saving}>저장하고 학습 시작</Button>}
      </DialogActions>
    </Dialog>
  );
};

export default ScriptDialog;
