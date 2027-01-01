import { createTheme, type Theme } from '@mui/material/styles';

export type ThemeMode = 'light' | 'dark';

/** The saved preference: 'auto' follows the OS or browser color scheme. */
export type ThemePreference = 'auto' | ThemeMode;

/** The media query matching a dark OS or browser color scheme. */
export const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Creates the MUI theme for the Matterbridge Wake on LAN frontend.
 *
 * @param {ThemeMode} mode - The palette mode (`light` or `dark`).
 * @returns {Theme} The MUI theme for the given mode.
 */
export function createAppTheme(mode: ThemeMode): Theme {
  return createTheme({
    palette: {
      mode,
      primary: { main: '#1976d2' },
      background: mode === 'light' ? { default: '#eef2f7', paper: '#ffffff' } : { default: '#101827', paper: '#1a2433' },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          'html, body, #root': {
            minHeight: '100%',
            backgroundColor: mode === 'light' ? '#eef2f7' : '#101827',
          },
          'body': { margin: 0 },
        },
      },
    },
  });
}
