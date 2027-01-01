import Brightness4Icon from '@mui/icons-material/Brightness4';
import Brightness7Icon from '@mui/icons-material/Brightness7';
import BrightnessAutoIcon from '@mui/icons-material/BrightnessAuto';
import { Box, Button, Card, CardContent, Chip, Container, CssBaseline, IconButton, Tooltip, Typography } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { getPluginApiUrl, isDeviceStates, readJson, type DeviceStates, type NetworkDeviceState } from './api.ts';
import matterbridgeLogo from './assets/matterbridge.svg';
import { createAppTheme, DARK_QUERY, type ThemeMode, type ThemePreference } from './theme.ts';

const THEME_MODE_KEY = 'themeMode';

/**
 * Reads the saved theme preference from localStorage, defaulting to 'auto'.
 *
 * @returns {ThemePreference} The saved or default theme preference.
 */
function getStoredPreference(): ThemePreference {
  const stored = localStorage.getItem(THEME_MODE_KEY);
  return stored === 'auto' || stored === 'light' || stored === 'dark' ? stored : 'auto';
}

// The preference selected by each click on the theme button: auto, then light, then dark, then auto again
const NEXT_PREFERENCE: Record<ThemePreference, ThemePreference> = { auto: 'light', light: 'dark', dark: 'auto' };

/**
 * The common page header: plugin logo, title and the theme button (auto, light or dark).
 *
 * @param {object} props - The component props.
 * @param {ThemePreference} props.preference - The active theme preference, for the button icon and tooltip.
 * @param {() => void} props.onToggleTheme - Handler that selects the next theme preference.
 * @returns {JSX.Element} The rendered header.
 */
function Header({ preference, onToggleTheme }: { preference: ThemePreference; onToggleTheme: () => void }) {
  const icon = preference === 'auto' ? <BrightnessAutoIcon /> : preference === 'light' ? <Brightness7Icon /> : <Brightness4Icon />;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, py: 4 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <img src={matterbridgeLogo} alt="Matterbridge" width={64} height={64} />
        <Typography variant="h4" component="h1">
          Matterbridge Wake on LAN
        </Typography>
      </Box>
      <Tooltip title={`Theme: ${preference}. Switch to ${NEXT_PREFERENCE[preference]}`}>
        <IconButton onClick={onToggleTheme} color="inherit" aria-label={`theme ${preference}`}>
          {icon}
        </IconButton>
      </Tooltip>
    </Box>
  );
}

/**
 * A small card showing the state of a network device.
 *
 * @param {object} props - The component props.
 * @param {string} props.id - Stable Matter endpoint ID.
 * @param {NetworkDeviceState} props.device - Network device state.
 * @param {(action: 'on' | 'off') => Promise<void>} props.onAction - Executes a device action.
 * @param {boolean} props.isActionRunning - Whether an action is currently running.
 * @returns {JSX.Element} The rendered card.
 */
function NetworkDeviceCard({
  id,
  device,
  onAction,
  isActionRunning,
}: {
  id: string;
  device: NetworkDeviceState;
  onAction: (action: 'on' | 'off') => Promise<void>;
  isActionRunning: boolean;
}) {
  const onOff = device.onOff;
  return (
    <Card sx={{ minWidth: 240, flex: '1 1 240px' }} data-device-id={id}>
      <CardContent>
        <Typography variant="h6" component="h2" gutterBottom>
          {device.name}
        </Typography>
        <Chip label={onOff === true ? 'On' : onOff === false ? 'Off' : '—'} color={onOff === true ? 'success' : 'default'} />
        {device.mac && <Typography variant="body2">MAC: {device.mac}</Typography>}
        {device.host && <Typography variant="body2">Host: {device.host}</Typography>}
        {device.broadcastAddress && <Typography variant="body2">Broadcast: {device.broadcastAddress}</Typography>}
        {device.actionError && (
          <Typography variant="body2" color="error" sx={{ mt: 1 }}>
            {device.actionError}
          </Typography>
        )}
        <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
          <Button variant="contained" color="success" disabled={isActionRunning || device.isWakeInProgress} onClick={() => void onAction('on')}>
            {device.isWakeInProgress ? 'Starting' : 'Start'}
          </Button>
          <Button variant="outlined" color="error" disabled={isActionRunning} onClick={() => void onAction('off')}>
            Shutdown
          </Button>
        </Box>
      </CardContent>
    </Card>
  );
}

/**
 * Single-page app for the Matterbridge Wake on LAN frontend.
 *
 * @returns {JSX.Element} The rendered page.
 */
export default function App() {
  const [preference, setPreference] = useState<ThemePreference>(getStoredPreference);
  const [systemDark, setSystemDark] = useState<boolean>(() => window.matchMedia(DARK_QUERY).matches);
  // 'auto' follows the OS or browser color scheme, which is tracked below
  const mode: ThemeMode = preference === 'auto' ? (systemDark ? 'dark' : 'light') : preference;
  const theme = useMemo(() => createAppTheme(mode), [mode]);
  // The device configUrl (./plugins/<name>/?device=<id>) opens the frontend with only that device card.
  const deviceId = new URLSearchParams(window.location.search).get('device');
  const [devices, setDevices] = useState<DeviceStates | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadDevices = async () => {
      try {
        const response = await fetch(getPluginApiUrl('devices'), { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: unknown = await readJson(response);
        if (!isDeviceStates(data)) throw new Error('API returned invalid device states');
        setDevices(data);
      } catch (err: unknown) {
        setError(String(err));
      }
    };
    void loadDevices();
    const pollingTimer = window.setInterval(() => void loadDevices(), 3000);
    return () => {
      controller.abort();
      window.clearInterval(pollingTimer);
    };
  }, []);

  // Follow OS or browser color scheme changes (used only when the preference is 'auto')
  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const handleChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference((prev) => {
      const next = NEXT_PREFERENCE[prev];
      localStorage.setItem(THEME_MODE_KEY, next);
      return next;
    });
  }, []);

  const runDeviceAction = useCallback(async (id: string, action: 'on' | 'off') => {
    setRunningActionId(id);
    setError(null);
    try {
      const response = await fetch(getPluginApiUrl('action'), {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result: unknown = await readJson(response);
      if (!result || typeof result !== 'object' || Array.isArray(result) || !('success' in result) || typeof result.success !== 'boolean') {
        throw new Error('API returned invalid action result');
      }
      const statesResponse = await fetch(getPluginApiUrl('devices'), { headers: { Accept: 'application/json' } });
      if (!statesResponse.ok) throw new Error(`HTTP ${statesResponse.status}`);
      const states: unknown = await readJson(statesResponse);
      if (!isDeviceStates(states)) throw new Error('API returned invalid device states');
      setDevices(states);
      if (!result.success) throw new Error(`${action === 'on' ? 'Start' : 'Shutdown'} command failed`);
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setRunningActionId(null);
    }
  }, []);

  const visibleDevices = devices ? Object.entries(devices).filter(([id]) => !deviceId || id === deviceId) : [];

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Container maxWidth="lg" sx={{ pb: 4 }}>
        <Header preference={preference} onToggleTheme={toggleTheme} />
        {error && <Typography color="error">Cannot load the device states: {error}</Typography>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
          {visibleDevices.map(([id, device]) => (
            <NetworkDeviceCard
              key={id}
              id={id}
              device={device}
              isActionRunning={runningActionId === id}
              onAction={async (action) => {
                await runDeviceAction(id, action);
              }}
            />
          ))}
          {devices !== null && visibleDevices.length === 0 && <Typography>No devices selected</Typography>}
        </Box>
      </Container>
    </ThemeProvider>
  );
}
