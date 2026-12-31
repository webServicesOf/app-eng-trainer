import { createTheme } from '@mui/material/styles';

// 전역 디자인 토큰. 화면별 sx에는 레이아웃(flex/gap/grid)만 남기고 색·모양·크기는 여기서 정한다.
const theme = createTheme({
  palette: {
    primary: { main: '#2f5bd7', light: '#6f8fe8', dark: '#2143a5' },
    secondary: { main: '#5b4bb7' },
    success: { main: '#1f7a4d' },
    warning: { main: '#b45309', contrastText: '#ffffff' },
    error: { main: '#c62f2f' },
    text: { primary: '#1c2230', secondary: '#5a6274' },
    background: { default: '#f5f6fa', paper: '#ffffff' },
    divider: '#e2e5ee',
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: [
      'Pretendard', '-apple-system', 'BlinkMacSystemFont', '"Apple SD Gothic Neo"', '"Segoe UI"',
      '"Malgun Gothic"', '"Noto Sans KR"', 'Roboto', 'sans-serif',
    ].join(','),
    h4: { fontWeight: 700 },
    h5: { fontWeight: 700 },
    h6: { fontWeight: 700 },
    caption: { fontSize: '0.8125rem' },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { styleOverrides: { elevation2: { boxShadow: '0 1px 3px rgba(28,34,48,.10)' }, elevation3: { boxShadow: '0 1px 4px rgba(28,34,48,.12)' } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, fontSize: '0.95rem', minWidth: 72 } } },
    MuiTooltip: { defaultProps: { arrow: true, enterTouchDelay: 400 } },
  },
});

/** 글자 크기 — rem 기준이라 앱 전체가 함께 커진다 */
export const TEXT_SCALES = [{ value: 1, label: '보통' }, { value: 1.2, label: '크게' }, { value: 1.4, label: '아주 크게' }];
export const applyTextScale = (scale: number) => { document.documentElement.style.fontSize = `${scale * 100}%`; };

export default theme;
