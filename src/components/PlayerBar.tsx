import React from 'react';
import { Box, ButtonBase, Paper, Typography } from '@mui/material';
import { Pause, PlayArrow, Replay, SkipNext, SkipPrevious, ViewHeadline, ShortText } from '@mui/icons-material';

interface Props {
  isPlaying: boolean;
  isCumulative: boolean;
  canPrev: boolean;
  canNext: boolean;
  prevLabel?: string;
  nextLabel?: string;
  onPrev: () => void;
  onToggle: () => void;
  onNext: () => void;
  onReplay: () => void;
  onToggleCumulative: () => void;
}

const Item: React.FC<{ label: string; onClick: () => void; disabled?: boolean; shortcut: string; pressed?: boolean; children: React.ReactNode }> = (
  { label, onClick, disabled, shortcut, pressed, children },
) => (
  <ButtonBase
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    aria-pressed={pressed}
    aria-keyshortcuts={shortcut}
    sx={{
      flex: 1, maxWidth: 104, minHeight: 56, borderRadius: 1, flexDirection: 'column', gap: 0.25,
      color: pressed ? 'primary.main' : 'text.primary',
      '&:hover': { bgcolor: 'action.hover' }, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
      '&.Mui-disabled': { opacity: 0.35 },
    }}
  >
    {children}
    <Typography component="span" sx={{ fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.2 }}>{label}</Typography>
  </ButtonBase>
);

/** 영상·대본 학습 화면 공용 재생 조작 */
const PlayerBar: React.FC<Props> = p => (
  <Paper elevation={3} sx={{ flexShrink: 0, px: 1, py: 0.75, pb: 'max(6px, env(safe-area-inset-bottom))' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: { xs: 0, sm: 1 } }}>
      <Item
        label={p.isCumulative ? '이어서 보기' : '한 문장씩'}
        shortcut="ArrowDown"
        pressed={p.isCumulative}
        onClick={p.onToggleCumulative}
      >
        {p.isCumulative ? <ViewHeadline /> : <ShortText />}
      </Item>
      <Item label={p.prevLabel || '이전'} shortcut="ArrowLeft" onClick={p.onPrev} disabled={!p.canPrev}><SkipPrevious /></Item>
      <ButtonBase
        onClick={p.onToggle}
        aria-label={p.isPlaying ? '일시정지' : '재생'}
        aria-keyshortcuts="Space"
        sx={{
          width: 60, height: 60, borderRadius: '50%', bgcolor: 'primary.main', color: 'common.white', mx: 1, flexShrink: 0,
          '&:hover': { bgcolor: 'primary.dark' }, '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.light' },
        }}
      >
        {p.isPlaying ? <Pause fontSize="large" /> : <PlayArrow fontSize="large" />}
      </ButtonBase>
      <Item label={p.nextLabel || '다음'} shortcut="ArrowRight" onClick={p.onNext} disabled={!p.canNext}><SkipNext /></Item>
      <Item label="처음부터" shortcut="ArrowUp" onClick={p.onReplay}><Replay /></Item>
    </Box>
  </Paper>
);

export default PlayerBar;
