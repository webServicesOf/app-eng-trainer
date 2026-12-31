import React from 'react';
import { ButtonBase, Tooltip, Typography } from '@mui/material';

interface Props { label: string; hint: string; onClick: (e: React.MouseEvent<HTMLElement>) => void; pressed?: boolean; children: React.ReactNode }

/** 아이콘 아래에 이름이 보이는 학습 화면 상단 버튼 */
const HeaderButton: React.FC<Props> = ({ label, hint, onClick, pressed, children }) => (
  <Tooltip title={hint}>
    <ButtonBase
      onClick={onClick}
      aria-label={hint}
      aria-pressed={pressed}
      sx={{
        flexDirection: 'column', minWidth: 44, minHeight: 44, px: 0.5, borderRadius: 1, flexShrink: 0,
        color: pressed ? 'primary.main' : 'text.secondary', '&:hover': { bgcolor: 'action.hover' },
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
      }}
    >
      {children}
      <Typography component="span" sx={{ fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.2 }}>{label}</Typography>
    </ButtonBase>
  </Tooltip>
);

export default HeaderButton;
