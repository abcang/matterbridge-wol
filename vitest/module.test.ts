/**
 * @file vitest/module.test.ts
 * @description This file contains the tests for the Wake on LAN plugin.
 * @author abcang
 */

import type { PlatformMatterbridge } from 'matterbridge';
import { LogLevel } from 'matterbridge/logger';
import { OnOff } from 'matterbridge/matter/clusters';
import {
  addMatterbridge,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  getMatterbridge,
  log,
  loggerLogSpy,
  setDebug,
  setupTest,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';

import initializePlugin, {
  normalizeMacAddress,
  pingHost,
  runCommand,
  runCommandDetailed,
  sendWakeOnLan,
  WolPlatform,
  type WolPlatformConfig,
} from '../src/module.js';

vi.mock('node:child_process', () => ({
  exec: vi.fn((command: string, optionsOrCallback: unknown, maybeCallback?: unknown) => {
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (typeof callback !== 'function') return;

    const succeeded = !command.includes('process.exit(7)') && !command.includes('shutdown failed');
    queueMicrotask(() =>
      callback(
        succeeded ? null : { code: 7, message: 'Command failed', signal: null },
        succeeded ? 'shutdown succeeded' : '',
        succeeded ? '' : 'shutdown failed',
      ),
    );
  }),
  spawn: vi.fn(() => {
    type MockChild = {
      once: (event: string, listener: (value?: number | Error) => void) => MockChild;
    };
    const child: MockChild = {
      once: (event: string, listener: (value?: number | Error) => void): MockChild => {
        if (event === 'close') queueMicrotask(() => listener(1));
        return child;
      },
    };
    return child;
  }),
}));

vi.mock('node:dgram', () => ({
  createSocket: vi.fn(() => {
    type MockSocket = {
      once: (event: string, listener: (error?: Error) => void) => MockSocket;
      bind: (callback: () => void) => MockSocket;
      setBroadcast: (enabled: boolean) => MockSocket;
      send: (packet: Buffer, port: number, address: string, callback: (error?: Error | null) => void) => MockSocket;
      close: () => MockSocket;
    };
    const socket: MockSocket = {
      once: (_event: string, _listener: (error?: Error) => void): MockSocket => socket,
      bind: (callback: () => void): MockSocket => {
        queueMicrotask(callback);
        return socket;
      },
      setBroadcast: (_enabled: boolean): MockSocket => socket,
      send: (_packet: Buffer, _port: number, _address: string, callback: (error?: Error | null) => void): MockSocket => {
        queueMicrotask(() => callback(null));
        return socket;
      },
      close: (): MockSocket => socket,
    };
    return socket;
  }),
}));

const NAME = 'WolPlugin';
const MATTER_PORT = 6001;

const mockConfig: WolPlatformConfig = {
  name: 'matterbridge-wol',
  type: 'DynamicPlatform',
  version: '1.0.0',
  devices: [
    {
      name: 'Gaming PC',
      mac: 'AA:BB:CC:DD:EE:FF',
      broadcastAddress: '255.255.255.255',
      pingInterval: 10,
      pingTimeout: 1,
      startGraceTime: 0,
      shutdownCommand: 'echo shutdown',
    },
  ],
  whiteList: [],
  blackList: [],
  debug: false,
  unregisterOnShutdown: false,
};

await setupTest(NAME, false);

describe('Matterbridge Wake on LAN plugin', () => {
  let instance: WolPlatform;
  let matterbridge: PlatformMatterbridge;

  beforeAll(async () => {
    await createTestEnvironment();
    await createServerNode(MATTER_PORT);
    matterbridge = getMatterbridge('bridge');
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    await flushServerNode();
    await destroyTestEnvironment();
    vi.restoreAllMocks();
  });

  it('should normalize valid MAC addresses', () => {
    expect(normalizeMacAddress('AA:BB:CC:DD:EE:FF')).toBe('aabbccddeeff');
    expect(normalizeMacAddress('AA-BB-CC-DD-EE-FF')).toBe('aabbccddeeff');
  });

  it('should reject invalid MAC addresses', () => {
    expect(normalizeMacAddress('not-a-mac')).toBeUndefined();
  });

  it('should reject Wake on LAN with an invalid MAC address', async () => {
    await expect(sendWakeOnLan('not-a-mac')).rejects.toThrow('Invalid MAC address');
  });

  it('should run commands successfully and return their exit result', async () => {
    await expect(runCommand('node -e "process.exit(0)"')).resolves.toBe(true);
    await expect(runCommand('node -e "process.exit(7)"')).resolves.toBe(false);
  });

  it('should report an unreachable host from ping', async () => {
    await expect(pingHost('192.0.2.1', 0)).resolves.toBe(false);
  });

  it('should capture command output and errors', async () => {
    const result = await runCommandDetailed('node -e "process.stderr.write(\'shutdown failed\'); process.exit(7)"');
    expect(result.succeeded).toBe(false);
    expect(result.exitCode).toBe(7);
    expect(result.stderr).toBe('shutdown failed');
  });

  it('should throw an error if Matterbridge is not supported', () => {
    expect(() => new WolPlatform({ ...matterbridge, matterbridgeVersion: '3.0.0' }, log, mockConfig)).toThrow('This plugin requires Matterbridge version >= "3.11.7"');
  });

  it('should create an instance', () => {
    instance = initializePlugin(matterbridge, log, mockConfig);
    expect(instance).toBeInstanceOf(WolPlatform);
    addMatterbridge(instance);
  });

  it('should discover the configured network device', async () => {
    await instance.onStart('Vitest');
    expect(instance.getDevices()).toHaveLength(1);
    expect(instance.getDeviceById('wol-gaming-pc-aabbccddeeff')).toBeDefined();
  });

  it('should execute on and off commands', async () => {
    const device = instance.getDeviceById('wol-gaming-pc-aabbccddeeff');
    expect(device).toBeDefined();
    if (!device) return;
    await device.invokeBehaviorCommand(OnOff, 'on');
    await device.invokeBehaviorCommand(OnOff, 'off');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Gaming PC'));
  });

  it('should return device states from the frontend API', async () => {
    await expect(instance.onFetch('GET', 'devices')).resolves.toHaveProperty('wol-gaming-pc-aabbccddeeff.name', 'Gaming PC');
  });

  it('should execute device actions from the frontend API', async () => {
    await expect(
      instance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'on',
      }),
    ).resolves.toEqual({
      success: true,
      id: 'wol-gaming-pc-aabbccddeeff',
      action: 'on',
    });
    await expect(
      instance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'off',
      }),
    ).resolves.toEqual({
      success: true,
      id: 'wol-gaming-pc-aabbccddeeff',
      action: 'off',
    });
  });

  it('should reject invalid action bodies and unknown devices', async () => {
    await expect(instance.onFetch('POST', 'action', undefined, {})).resolves.toBeUndefined();
    await expect(
      instance.onFetch('POST', 'action', undefined, {
        id: 'wol-unknown',
        action: 'on',
      }),
    ).resolves.toBeUndefined();
  });

  it('should reject unsupported action values', async () => {
    await expect(
      instance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'toggle',
      }),
    ).resolves.toBeUndefined();
  });

  it('should return a failure when the host does not start within the grace time', async () => {
    const graceInstance = initializePlugin(matterbridge, log, {
      ...mockConfig,
      devices: [
        {
          ...mockConfig.devices[0],
          host: '192.0.2.1',
          startGraceTime: 1,
        },
      ],
    });
    await graceInstance.onStart('Vitest');

    await expect(
      graceInstance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'on',
      }),
    ).resolves.toEqual({
      success: false,
      id: 'wol-gaming-pc-aabbccddeeff',
      action: 'on',
    });

    await graceInstance.onShutdown('Vitest');
  });

  it('should reject shutdown when no shutdown command is configured', async () => {
    const noShutdownInstance = initializePlugin(matterbridge, log, {
      ...mockConfig,
      devices: [
        {
          ...mockConfig.devices[0],
          shutdownCommand: undefined,
        },
      ],
    });
    await noShutdownInstance.onStart('Vitest');

    await expect(
      noShutdownInstance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'off',
      }),
    ).resolves.toEqual({
      success: false,
      id: 'wol-gaming-pc-aabbccddeeff',
      action: 'off',
    });

    await noShutdownInstance.onShutdown('Vitest');
  });

  it('should treat a failed shutdown as success when the host is offline', async () => {
    const failingShutdownInstance = initializePlugin(matterbridge, log, {
      ...mockConfig,
      devices: [
        {
          ...mockConfig.devices[0],
          host: '192.0.2.1',
          shutdownCommand: 'node -e "process.exit(7)"',
          shutdownGraceTime: 1,
        },
      ],
    });
    await failingShutdownInstance.onStart('Vitest');

    await expect(
      failingShutdownInstance.onFetch('POST', 'action', undefined, {
        id: 'wol-gaming-pc-aabbccddeeff',
        action: 'off',
      }),
    ).resolves.toEqual({
      success: true,
      id: 'wol-gaming-pc-aabbccddeeff',
      action: 'off',
    });

    await failingShutdownInstance.onShutdown('Vitest');
  });

  it('should shutdown', async () => {
    await instance.onShutdown('Vitest');
    expect(instance.getDevices()).toHaveLength(0);
  });
});
