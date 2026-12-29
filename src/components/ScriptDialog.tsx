import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton,
  ToggleButtonGroup, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Article } from '../types';
import { mapSentences, parseScript, SplitMode, suggestTitle, toEditableText } from '../utils/scriptParser';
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
interface Draft { text: string; title: string; mode: SplitMode; source: string }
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
  const [removed, setRemoved] = useState<Set<number>>(new Set()); // 미리보기에서 뺀 문장
  const [restored, setRestored] = useState(false);
  const original = useMemo(() => (article ? toEditableText(article.sentences) : ''), [article]);
  const originalTitle = article && !isAutoTitle(article) ? article.title : '';
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const draft = readDraft(article);
    setRestored(!!draft);
    setText(draft?.text ?? original);
    setTitle(draft?.title ?? originalTitle);
    setMode(draft?.mode ?? (article ? 'line' : 'auto'));
    setSource(initialSource || draft?.source || article?.source || '');
    setRemoved(new Set());
    setError('');
    setSaving(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, article?.id, initialSource]);

  const parsed = useMemo(() => parseScript(text, mode), [text, mode]);
  // 본문을 건드리지 않았으면 다시 나누지 않는다 — 제목만 고쳤는데 문장 번호가 바뀌면 안 된다
  const untouched = !!article && text === original && mode === 'line';
  const preview = untouched ? article!.sentences : parsed.sentences;
  const sentences = useMemo(
    () => (removed.size ? preview.filter(s => !removed.has(s.index)).map((s, i) => ({ ...s, index: i + 1 })) : preview),
    [preview, removed],
  );
  const onlyLink = /^\s*https?:\/\/\S+\s*$/.test(text);
  const ready = sentences.length > 0 && !onlyLink;
  const dirty = text !== original || title !== originalTitle || removed.size > 0;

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

  useEffect(() => { setRemoved(new Set()); }, [text, mode]);
  useEffect(() => {
    if (!open) return;
    if (text !== original || title !== originalTitle) localStorage.setItem(draftKey(article), JSON.stringify({ text, title, mode, source }));
  }, [open, text, title, mode, source, article, original, originalTitle]);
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
    setMode('auto');
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
  };

  const save = async (startNow: boolean) => {
    if (!ready || saving) return;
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
          <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => { localStorage.removeItem(draftKey(article)); setText(original); setTitle(originalTitle); setMode(article ? 'line' : 'auto'); setSource(article?.source || ''); setRestored(false); }}>버리기</Button>}>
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
          {text && <Button size="small" color="inherit" onClick={() => { setText(''); setTitle(''); setSource(''); setError(''); }}>비우기</Button>}
          <input ref={fileRef} type="file" accept=".txt,.srt,.vtt,.md,text/plain" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </Box>

        {onlyLink && (
          <Alert severity="info">
            링크에서는 글을 가져올 수 없습니다. 그 페이지의 글을 복사해 붙여넣으세요.
          </Alert>
        )}
        {!onlyLink && text.trim() && !sentences.length && <Alert severity="warning">영어 문장을 찾지 못했습니다.</Alert>}
        {ready && !untouched && parsed.noPunctuation && (
          <Alert severity="info">마침표가 없는 글이라 말이 이어지는 자리에서 나눴습니다. 원하는 자리에서 줄을 바꾸고 ‘한 줄에 한 문장’을 누르면 그대로 나뉩니다.</Alert>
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
                </Typography>
                <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)} aria-label="문장 나누는 기준">
                  <ToggleButton value="auto">자동으로 나누기</ToggleButton>
                  <ToggleButton value="line">한 줄에 한 문장</ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Box component="ol" sx={{ m: 0, pl: 4, maxHeight: { xs: 260, sm: 'max(200px, 34dvh)' }, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, py: 1, pr: 1 }}>
                {preview.map(s => (
                  <Box component="li" key={s.index} sx={{ mb: 0.75, position: 'relative', pr: 7, '&::marker': { color: 'text.secondary', fontSize: '0.8rem' } }}>
                    <Typography variant="body2" sx={removed.has(s.index) ? { textDecoration: 'line-through', color: 'text.secondary' } : undefined}>{s.speaker && <b>{s.speaker}: </b>}{s.text}</Typography>
                    {s.memo && <Typography variant="caption" color="text.secondary">{s.memo}</Typography>}
                    <Button
                      size="small"
                      color="inherit"
                      sx={{ position: 'absolute', right: 0, top: -4, minWidth: 0, color: 'text.secondary' }}
                      aria-label={`${s.index}번 문장 ${removed.has(s.index) ? '다시 넣기' : '빼기'}`}
                      onClick={() => setRemoved(prev => { const n = new Set(prev); if (!n.delete(s.index)) n.add(s.index); return n; })}
                    >
                      {removed.has(s.index) ? '넣기' : '빼기'}
                    </Button>
                  </Box>
                ))}
              </Box>
            </Box>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} color="inherit" disabled={saving}>취소</Button>
        <Button onClick={() => save(false)} disabled={!ready || saving}>저장</Button>
        {!article && <Button onClick={() => save(true)} variant="contained" disabled={!ready || saving}>저장하고 학습 시작</Button>}
      </DialogActions>
    </Dialog>
  );
};

export default ScriptDialog;
