/**
 * @file apps/frontend/vitest/App.test.tsx
 * @description Tests for Wake on LAN device cards and plugin API actions.
 * @author abcang
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPluginApiUrl } from '../src/api.ts';
import App from '../src/App.tsx';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockMatchMedia(matches: boolean): void {
  window.matchMedia = vi.fn().mockReturnValue({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

describe('App', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    mockMatchMedia(false);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('should build an Ingress plugin API URL', () => {
    window.history.replaceState({}, '', '/api/hassio_ingress/token/plugins/matterbridge-wol');
    expect(getPluginApiUrl('devices')).toBe('/api/hassio_ingress/token/plugins/matterbridge-wol/api/devices');
    window.history.replaceState({}, '', '/');
  });

  it('should render network device cards and state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          'wol-gaming-pc-aabbccddeeff': {
            name: 'Gaming PC',
            mac: 'aa:bb:cc:dd:ee:ff',
            host: '192.168.10.2',
            broadcastAddress: '192.168.10.255',
            onOff: false,
          },
        }),
      ),
    );

    await act(async () => root.render(<App />));

    expect(container.textContent).toContain('Gaming PC');
    expect(container.textContent).toContain('Off');
    expect(container.textContent).toContain('Broadcast: 192.168.10.255');
  });

  it('should show only the device selected by the query', async () => {
    window.history.replaceState({}, '', '/?device=wol-gaming-pc-aabbccddeeff');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          'wol-gaming-pc-aabbccddeeff': { name: 'Gaming PC', onOff: false },
          'wol-server-unknown': { name: 'Server', onOff: false },
        }),
      ),
    );

    await act(async () => root.render(<App />));
    window.history.replaceState({}, '', '/');

    expect(container.textContent).toContain('Gaming PC');
    expect(container.textContent).not.toContain('Server');
  });

  it('should disable Start while a wake operation is in progress', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          'wol-gaming-pc-aabbccddeeff': {
            name: 'Gaming PC',
            onOff: false,
            isWakeInProgress: true,
          },
        }),
      ),
    );

    await act(async () => root.render(<App />));

    const startButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Starting');
    expect(startButton).toBeDefined();
    expect(startButton?.disabled).toBe(true);
  });

  it('should call Start and Shutdown API actions and refresh state', async () => {
    let onOff = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.endsWith('/action') && options?.method === 'POST') {
          const bodyText = typeof options.body === 'string' ? options.body : '{}';
          const body: unknown = JSON.parse(bodyText);
          if (body && typeof body === 'object' && 'action' in body) onOff = body.action === 'on';
          return Promise.resolve(jsonResponse({ success: true }));
        }
        return Promise.resolve(jsonResponse({ 'wol-gaming-pc-aabbccddeeff': { name: 'Gaming PC', onOff } }));
      }),
    );

    await act(async () => root.render(<App />));
    const startButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Start');
    const shutdownButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Shutdown');

    await act(async () => startButton?.click());
    expect(container.textContent).toContain('On');
    await act(async () => shutdownButton?.click());
    expect(container.textContent).toContain('Off');
  });

  it('should show a clear error for HTML API responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));

    await act(async () => root.render(<App />));

    expect(container.textContent).toContain('API returned non-JSON content');
  });

  it('should show an action failure returned by the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.endsWith('/action') && options?.method === 'POST') {
          return jsonResponse({ success: false });
        }
        return jsonResponse({
          'wol-gaming-pc-aabbccddeeff': {
            name: 'Gaming PC',
            onOff: false,
            actionError: 'Host Windows did not start within 20 seconds',
          },
        });
      }),
    );

    await act(async () => root.render(<App />));
    const startButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Start');

    await act(async () => startButton?.click());

    expect(container.textContent).toContain('Start command failed');
    expect(container.textContent).toContain('Host Windows did not start within 20 seconds');
  });

  it('should show an HTTP error when an action request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/action')) return jsonResponse({}, 503);
        return jsonResponse({
          'wol-gaming-pc-aabbccddeeff': { name: 'Gaming PC', onOff: false },
        });
      }),
    );

    await act(async () => root.render(<App />));
    const shutdownButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Shutdown');

    await act(async () => shutdownButton?.click());

    expect(container.textContent).toContain('Cannot load the device states: Error: HTTP 503');
  });

  it('should show no devices when the API returns an empty object', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    await act(async () => root.render(<App />));

    expect(container.textContent).toContain('No devices selected');
  });

  it('should reject invalid device-state data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          'wol-gaming-pc-aabbccddeeff': { mac: 'aa:bb:cc:dd:ee:ff', onOff: false },
        }),
      ),
    );

    await act(async () => root.render(<App />));

    expect(container.textContent).toContain('API returned invalid device states');
  });
});
