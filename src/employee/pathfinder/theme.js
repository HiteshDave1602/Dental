import { createTheme } from '@mui/material/styles';

// MUI theme for the ported pathfinder workflow. Scoped to the pathfinder
// subtree via a local ThemeProvider (see PathfinderWorkflow.jsx) so it does not
// interfere with the rest of the Tailwind-styled employee panel.
const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#072ac8',
      light: '#6ab0e3',
      dark: '#0a2472',
    },
    secondary: {
      main: '#ff4081',
      light: '#ff6e9f',
      dark: '#c60055',
    },
    success: {
      main: '#4caf50',
      light: '#81c784',
      dark: '#388e3c',
    },
    error: {
      main: '#f44336',
      light: '#e57373',
      dark: '#d32f2f',
    },
    warning: {
      main: '#ff9800',
      light: '#ffb74d',
      dark: '#f57c00',
    },
    background: {
      default: '#f6fbfe',
      paper: '#ffffff',
    },
    text: {
      primary: '#0a2472',
      secondary: 'rgba(18, 52, 77, 0.75)',
      disabled: 'rgba(18, 52, 77, 0.4)',
    },
    divider: '#c1e5ff',
    action: {
      active: 'rgba(10, 36, 114, 0.6)',
      hover: 'rgba(7, 42, 200, 0.06)',
      selected: 'rgba(7, 42, 200, 0.1)',
      disabled: 'rgba(18, 52, 77, 0.35)',
      disabledBackground: '#e3f1fb',
    },
  },
  typography: {
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif",
    h1: { fontWeight: 800, letterSpacing: '-0.5px' },
    h2: { fontWeight: 800, letterSpacing: '-0.5px' },
    h3: { fontWeight: 700, letterSpacing: '-0.5px' },
    h4: { fontWeight: 700 },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  shape: {
    borderRadius: 12,
  },
  // Soft brand-tinted shadows for the light surface.
  shadows: ['none', ...Array.from({ length: 24 }, (_, i) =>
    `0px ${2 * (i + 1)}px ${4 * (i + 1)}px rgba(7, 42, 200, ${Math.min(0.04 + i * 0.006, 0.18).toFixed(3)})`)],
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          padding: '10px 24px',
          fontSize: '0.95rem',
        },
        contained: {
          boxShadow: '0 4px 12px rgba(7, 42, 200, 0.25)',
          '&:hover': {
            boxShadow: '0 6px 16px rgba(7, 42, 200, 0.35)',
          },
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          border: '1px solid #c1e5ff',
          boxShadow: '0 8px 24px rgba(7, 42, 200, 0.06)',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 8, fontWeight: 600 },
      },
    },
    MuiCheckbox: {
      styleOverrides: {
        root: {
          '&.Mui-checked': { color: '#072ac8' },
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { borderRadius: 4, height: 8 },
      },
    },
  },
});

export default theme;
