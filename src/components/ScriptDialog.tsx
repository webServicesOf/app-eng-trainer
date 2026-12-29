import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton,
  ToggleButtonGroup, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Article } from '../types';
import { parseScript, SplitMode, suggestTitle, toEditableText } from '../utils/scriptParser';
import { localDB } from '../services/database';
import { newScriptId } from '../utils/scriptSync';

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
  onClose: () => void;
  onSaved: (article: Article, startNow: boolean) => void;
}

const ScriptDialog: React.FC<Props> = ({ open, article, onClose, onSaved }) => {
  const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'));
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<SplitMode>('auto');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setText(article ? toEditableText(article.sentences) : '');
    setTitle(article?.title || '');
    setMode(article ? 'line' : 'auto');
    setError('');
    setSaving(false);
  }, [open, article]);

  const parsed = useMemo(() => parseScript(text, mode), [text, mode]);
  const { sentences } = parsed;
  const onlyLink = /^\s*https?:\/\/\S+\s*$/.test(text);
  const ready = sentences.length > 0 && !onlyLink;
  const dirty = article ? text !== toEditableText(article.sentences) || title !== article.title : !!text.trim();

  const close = () => {
    if (saving) return;
    if (dirty && !window.confirm('입력한 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  const loadFile = async (file?: File) => {
    if (!file) return;
    setText(await file.text());
    setMode('auto');
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
  };

  const save = async (startNow: boolean) => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const now = new Date();
      // 수정해도 문장이 그대로면 숨김·저장 표시를 유지한다
      const oldByText = new Map((article?.sentences || []).map(s => [s.text, s]));
      const next = sentences.map(s => ({ ...s, hidden: oldByText.get(s.text)?.hidden }));
      const savedTexts = new Set((article?.savedIndices || []).map(i => article!.sentences[i - 1]?.text));
      const record: Article = {
        ...(article || { id: newScriptId(), createdAt: now, nextReviewDate: null, reviewInterval: 0 }),
        title: title.trim() || suggestTitle(sentences),
        content: sentences.map(s => s.text).join(' '),
        sentences: next,
        savedIndices: next.filter(s => savedTexts.has(s.text)).map(s => s.index),
        lastIndex: article?.lastIndex ? Math.min(article.lastIndex, next.length) : undefined,
        lastAccessed: now,
      };
      await localDB.saveArticle(record);
      onSaved(record, startNow);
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
        <TextField
          multiline
          minRows={fullScreen ? 6 : 7}
          maxRows={fullScreen ? 10 : 12}
          fullWidth
          autoFocus
          label="영어 대본"
          placeholder={'여기에 영어 글을 붙여넣으세요.\n유튜브 스크립트, 자막 파일, 해석이 섞인 글도 그대로 넣으면 됩니다.'}
          value={text}
          onChange={e => setText(e.target.value)}
          onDrop={e => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); void loadFile(f); } }}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ mt: 1 }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: -1 }}>
          <Button size="small" onClick={() => fileRef.current?.click()}>파일 열기 (txt, srt, vtt)</Button>
          {!text && <Button size="small" onClick={() => { setText(EXAMPLE); setMode('auto'); }}>예시 넣어 보기</Button>}
          {text && <Button size="small" color="inherit" onClick={() => setText('')}>비우기</Button>}
          <input ref={fileRef} type="file" accept=".txt,.srt,.vtt,.md,text/plain" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </Box>

        {onlyLink && (
          <Alert severity="info">
            링크에서는 글을 가져올 수 없습니다. 유튜브라면 영상 설명 아래 ‘스크립트 표시’를 눌러 나온 글을 복사해 붙여넣으세요. 시간 표시는 자동으로 지웁니다.
          </Alert>
        )}
        {!onlyLink && text.trim() && !sentences.length && <Alert severity="warning">영어 문장을 찾지 못했습니다.</Alert>}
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
                  {parsed.translations > 0 && ` · 해석 ${parsed.translations}개 연결`}
                  {parsed.timestampsRemoved && ' · 시간 표시 제거'}
                </Typography>
                <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)} aria-label="문장 나누는 기준">
                  <ToggleButton value="auto">자동으로 나누기</ToggleButton>
                  <ToggleButton value="line">한 줄에 한 문장</ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Box component="ol" sx={{ m: 0, pl: 4, maxHeight: 220, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, py: 1, pr: 1 }}>
                {sentences.map(s => (
                  <Box component="li" key={s.index} sx={{ mb: 0.75, '&::marker': { color: 'text.secondary', fontSize: '0.8rem' } }}>
                    <Typography variant="body2">{s.speaker && <b>{s.speaker}: </b>}{s.text}</Typography>
                    {s.memo && <Typography variant="caption" color="text.secondary">{s.memo}</Typography>}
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
