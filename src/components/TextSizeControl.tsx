import React from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { applyTextScale, TEXT_SCALES } from '../theme';
import { usePersistedState } from '../utils/uiPrefs';

const TextSizeControl: React.FC = () => {
  const [scale, setScale] = usePersistedState<number>('textScale', 1);
  return (
    <Box sx={{ mb: 1.5 }}>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>글자 크기</Typography>
      <ToggleButtonGroup size="small" exclusive fullWidth value={scale} aria-label="글자 크기" onChange={(_, v) => { if (v) { setScale(v); applyTextScale(v); } }}>
        {TEXT_SCALES.map(t => <ToggleButton key={t.value} value={t.value}>{t.label}</ToggleButton>)}
      </ToggleButtonGroup>
    </Box>
  );
};

export default TextSizeControl;
