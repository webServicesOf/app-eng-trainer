import React from 'react';
import { Box, Typography } from '@mui/material';

/** 키보드가 있는 기기에서만 보이는 단축키 안내 */
const ShortcutHelp: React.FC<{ items: [string, string][] }> = ({ items }) => (
  <Box sx={{ display: 'none', '@media (hover: hover) and (pointer: fine)': { display: 'block' }, mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
    <Typography variant="subtitle2" sx={{ mb: 0.5 }}>키보드</Typography>
    <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.25 }}>
      {items.map(([k, v]) => (
        <React.Fragment key={k}>
          <Typography variant="caption" sx={{ fontWeight: 700 }}>{k}</Typography>
          <Typography variant="caption" color="text.secondary">{v}</Typography>
        </React.Fragment>
      ))}
    </Box>
  </Box>
);

export default ShortcutHelp;
