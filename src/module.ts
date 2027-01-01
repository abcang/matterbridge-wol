/**
 * @file src/module.ts
 * @description This file contains the Matterbridge Wake on LAN plugin.
 * @author abcang
 * @created 2025-06-15
 * @version 1.0.0
 * @license Apache-2.0
 *
 * Copyright 2025, 2026, 2027 abcang.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { exec, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { platform } from 'node:process';

import { type BasePlatformConfig, MatterbridgeDynamicPlatform, MatterbridgeEndpoint, onOffPlugInUnit, type PlatformMatterbridge } from 'matterbridge';
import type { AnsiLogger, LogLevel } from 'matterbridge/logger';
import { OnOff } from 'matterbridge/matter/clusters';

export type NetworkDeviceConfig = {
  name: string;
  mac?: string;
  host?: string;
  broadcastAddress?: string;
  pingCommand?: string;
  pingInterval?: number;
  pingTimeout?: number;
  startGraceTime?: number;
  shutdownCommand?: string;
  shutdownCommandTimeout?: number;
  shutdownGraceTime?: number;
};

export type TemplatePlatformConfig = BasePlatformConfig & {
  devices: NetworkDeviceConfig[];
  whiteList: string[];
  blackList: string[];
};

export type WolPlatformConfig = TemplatePlatformConfig;

const GRACE_CHECK_INTERVAL_MILLISECONDS = 1000;
const DEFAULT_START_GRACE_TIME_SECONDS = 20;
const DEFAULT_SHUTDOWN_GRACE_TIME_SECONDS = 10;

/**
 * Normalizes a grace-time option in seconds
 *
 * @param {number | undefined} value Configured grace time
 * @param {number} defaultValue Default grace time
 * @returns {number} Non-negative grace time
 */
function normalizeGraceTime(value: number | undefined, defaultValue: number): number {
  return Number.isFinite(value) ? Math.max(value ?? 0, 0) : defaultValue;
}

/**
 * Normalizes and validates a MAC address
 *
 * @param {string} mac MAC address in colon, dash or plain hexadecimal format
 * @returns {string | undefined} Twelve hexadecimal characters, or undefined when invalid
 */
export function normalizeMacAddress(mac: string): string | undefined {
  const normalized = mac.replaceAll(/[:-]/g, '').trim();
  return /^[0-9a-fA-F]{12}$/.test(normalized) ? normalized.toLowerCase() : undefined;
}

/**
 * Sends a Wake on LAN magic packet
 *
 * Edge cases:
 *  - Invalid MAC addresses are rejected
 *  - UDP socket errors are rejected
 *
 * @param {string} mac MAC address for the target computer
 * @param {string} broadcastAddress IPv4 broadcast address
 * @returns {Promise<void>} Resolves after the packet has been sent
 * @throws {Error} When the MAC address or UDP send operation fails
 */
export async function sendWakeOnLan(mac: string, broadcastAddress = '255.255.255.255'): Promise<void> {
  const normalizedMac = normalizeMacAddress(mac);
  if (!normalizedMac) throw new Error(`Invalid MAC address: ${mac}`);

  const macBytes = Buffer.from(normalizedMac, 'hex');
  const packet = Buffer.alloc(102);
  packet.fill(0xff, 0, 6);
  for (let offset = 6; offset < packet.length; offset += macBytes.length) macBytes.copy(packet, offset);

  await new Promise<void>((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', reject);
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 9, broadcastAddress, (error) => {
        socket.close();
        if (error) reject(error);
        else resolve();
      });
    });
  });
}

/**
 * Runs a command and returns whether it exits successfully
 *
 * @param {string} command Shell command to execute
 * @param {number} timeoutSeconds Command timeout in seconds, zero disables it
 * @returns {Promise<boolean>} True for exit code zero
 */
export async function runCommand(command: string, timeoutSeconds = 0): Promise<boolean> {
  const result = await runCommandDetailed(command, timeoutSeconds);
  return result.succeeded;
}

export type RunCommandResult = {
  succeeded: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: string;
};

/**
 * Runs a command and returns detailed process output
 *
 * Edge cases:
 *  - A timeout is reported as a process error
 *  - stdout and stderr are trimmed and returned as text
 *
 * @param {string} command Shell command to execute
 * @param {number} timeoutSeconds Command timeout in seconds, zero disables it
 * @returns {Promise<RunCommandResult>} Process exit status and captured output
 */
export async function runCommandDetailed(command: string, timeoutSeconds = 0): Promise<RunCommandResult> {
  const timeout = timeoutSeconds > 0 ? timeoutSeconds * 1000 : 0;
  return await new Promise<RunCommandResult>((resolve) => {
    exec(command, timeout > 0 ? { timeout, encoding: 'utf8' } : { encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({
        succeeded: error === null,
        exitCode: error ? (error.code && typeof error.code === 'number' ? error.code : null) : 0,
        signal: error && 'signal' in error ? (error.signal ?? null) : null,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        error: error?.message,
      });
    });
  });
}

/**
 * Pings a host once using the platform ping command
 *
 * @param {string} host Hostname or IPv4 address
 * @param {number} timeoutSeconds Ping timeout in seconds
 * @returns {Promise<boolean>} True when the host responds
 */
export async function pingHost(host: string, timeoutSeconds = 1): Promise<boolean> {
  const args = platform === 'win32' ? ['-n', '1', '-w', String(Math.max(timeoutSeconds, 1) * 1000), host] : ['-c', '1', '-W', String(Math.max(timeoutSeconds, 1)), host];
  return await new Promise<boolean>((resolve) => {
    const process = spawn('ping', args);
    process.once('error', () => resolve(false));
    process.once('close', (code) => resolve(code === 0));
  });
}

/**
 * Creates the Wake on LAN dynamic platform
 *
 * @param {PlatformMatterbridge} matterbridge - An instance of MatterBridge.
 * @param {AnsiLogger} log - An instance of AnsiLogger used for Matterbridge logs.
 * @param {WolPlatformConfig} config - The platform configuration.
 * @returns {WolPlatform} - The Wake on LAN dynamic platform.
 */
export default function initializePlugin(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: TemplatePlatformConfig): WolPlatform {
  return new WolPlatform(matterbridge, log, config);
}

export class WolPlatform extends MatterbridgeDynamicPlatform {
  private pollingTimer?: NodeJS.Timeout;
  private readonly wolConfig: WolPlatformConfig;
  private readonly isWakeInProgress = new Set<string>();
  private readonly actionErrors = new Map<string, string>();

  constructor(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: TemplatePlatformConfig) {
    // Always call super(matterbridge, log, config)
    super(matterbridge, log, config);
    this.wolConfig = config;

    // Verify that Matterbridge is the correct version
    if (typeof this.verifyMatterbridgeVersion !== 'function' || !this.verifyMatterbridgeVersion('3.11.7')) {
      throw new Error(
        `This plugin requires Matterbridge version >= "3.11.7". Please update Matterbridge from ${this.matterbridge.matterbridgeVersion} to the latest version in the frontend.`,
      );
    }

    this.log.info(`Initializing platform ${this.config.name}...`);

    // You can initialize your platform here, like setting up initial state or loading configurations.

    this.log.info(`Platform ${this.config.name} initialized successfully`);
  }

  override async onStart(reason?: string): Promise<void> {
    this.log.info(`Starting platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);

    // Wait for the platform to fully load the select if you use them.
    await this.ready;

    // Clean the selectDevice and selectEntity maps, if you want to reset the select. This is useful when you have an API that sends all the devices and you want to rediscover all of them.
    await this.clearSelect();

    // Implements your own logic there
    await this.discoverDevices();

    this.log.info(`Platform ${this.config.name} started successfully`);
  }

  override async onConfigure(): Promise<void> {
    await super.onConfigure();
    this.log.info(`Configuring platform ${this.config.name}...`);
    for (const device of this.getDevices()) {
      this.log.info(`Configuring device ${device.deviceName} with id ${device.originalId}`);
    }
    this.log.info(`Platform ${this.config.name} configured successfully`);
  }

  /**
   * Handles plugin frontend requests
   *
   * @param {string} method HTTP method
   * @param {string} [path] API path after api/
   * @param {Record<string, unknown>} [_query] Parsed query parameters
   * @param {unknown} [body] Parsed JSON request body
   * @returns {Promise<unknown>} Device states, command result, or the base implementation result
   */
  override async onFetch(method: string, path?: string, _query?: Record<string, unknown>, body?: unknown): Promise<unknown> {
    if (method === 'GET' && path === 'devices') {
      const states: Record<string, unknown> = {};
      for (const deviceConfig of this.wolConfig.devices ?? []) {
        const id = this.getDeviceId(deviceConfig);
        states[id] = this.getDeviceState(deviceConfig);
      }
      return states;
    }
    if (method === 'POST' && path === 'action') {
      const requestBody: Record<string, unknown> = {};
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        for (const [key, value] of Object.entries(body)) requestBody[key] = value;
      }
      const id = typeof requestBody.id === 'string' ? requestBody.id : undefined;
      const action = requestBody.action === 'on' || requestBody.action === 'off' ? requestBody.action : undefined;
      if (id && action) {
        const deviceConfig = (this.wolConfig.devices ?? []).find((candidate) => this.getDeviceId(candidate) === id);
        if (!deviceConfig) return undefined;
        const succeeded = action === 'on' ? await this.wakeDevice(deviceConfig) : await this.shutdownDevice(deviceConfig);
        if (!succeeded) return { success: false, id, action };
        const endpoint = this.getDeviceById(id);
        if (endpoint) await endpoint.setAttribute(OnOff, 'onOff', action === 'on', this.log);
        return { success: true, id, action };
      }
    }
    return super.onFetch(method, path);
  }

  // oxlint-disable-next-line typescript/require-await
  override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
    this.log.info(`onChangeLoggerLevel called with: ${logLevel}`);
    // Change here the logger level of the api you use or of your devices
  }

  override async onShutdown(reason?: string): Promise<void> {
    await super.onShutdown(reason);
    this.log.info(`Shutting down platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);
    if (this.pollingTimer) clearInterval(this.pollingTimer);
    if (this.wolConfig.unregisterOnShutdown) await this.unregisterAllDevices();
    this.log.info(`Platform ${this.config.name} shut down successfully`);
  }

  private async discoverDevices(): Promise<void> {
    this.log.info('Discovering devices...');
    for (const [index, deviceConfig] of (this.wolConfig.devices ?? []).entries()) {
      if (!deviceConfig.name?.trim()) {
        this.log.warn(`Skipping network device at index ${index}: name is required`);
        continue;
      }
      const id = this.getDeviceId(deviceConfig);
      const serial = `WOL-${normalizeMacAddress(deviceConfig.mac ?? '') ?? index.toString().padStart(4, '0')}`;
      const endpoint = new MatterbridgeEndpoint(onOffPlugInUnit, { id })
        .createDefaultBridgedDeviceBasicInformationClusterServer(
          deviceConfig.name,
          serial,
          this.matterbridge.aggregatorVendorId,
          'Matterbridge',
          'Matterbridge Wake on LAN',
          10000,
          '1.0.0',
        )
        .createDefaultPowerSourceWiredClusterServer()
        .addRequiredClusters()
        .subscribeCommand(OnOff, 'on', () => {
          void this.wakeDevice(deviceConfig);
        })
        .subscribeCommand(OnOff, 'off', () => {
          void this.shutdownDevice(deviceConfig);
        });

      endpoint.configUrl = `./plugins/${this.name}/?device=${encodeURIComponent(id)}`;
      this.setSelectDevice(serial, deviceConfig.name, endpoint.configUrl);
      if (this.validateDevice([deviceConfig.name, serial])) await this.registerDevice(endpoint);
    }

    await this.pollDevices();
    const intervals = (this.wolConfig.devices ?? [])
      .map((deviceConfig) => deviceConfig.pingInterval)
      .filter((interval): interval is number => Number.isFinite(interval) && (interval ?? 0) > 0);
    const intervalSeconds = intervals.length > 0 ? Math.min(...intervals) : 30;
    this.pollingTimer = setInterval(() => void this.pollDevices(), intervalSeconds * 1000);
    this.log.info(`Devices registered successfully; polling every ${intervalSeconds} seconds`);
  }

  private getDeviceId(deviceConfig: NetworkDeviceConfig): string {
    const base = deviceConfig.name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/(^-|-$)/g, '');
    return `wol-${base || 'network-device'}-${normalizeMacAddress(deviceConfig.mac ?? '') ?? 'unknown'}`;
  }

  /**
   * Builds the frontend state for a network device
   *
   * @param {NetworkDeviceConfig} deviceConfig Network device configuration
   * @returns {Record<string, unknown>} Frontend device state
   */
  private getDeviceState(deviceConfig: NetworkDeviceConfig): Record<string, unknown> {
    const id = this.getDeviceId(deviceConfig);
    const endpoint = this.getDeviceById(id);
    return {
      name: deviceConfig.name,
      mac: deviceConfig.mac,
      host: deviceConfig.host,
      broadcastAddress: deviceConfig.broadcastAddress ?? '255.255.255.255',
      onOff: endpoint?.getAttribute(OnOff, 'onOff'),
      isWakeInProgress: this.isWakeInProgress.has(id),
      actionError: this.actionErrors.get(id),
    };
  }

  /**
   * Sends the configured start request for a network device
   *
   * @param {NetworkDeviceConfig} deviceConfig Network device configuration
   * @returns {Promise<boolean>} True when at least one configured start action succeeds
   */
  private async wakeDevice(deviceConfig: NetworkDeviceConfig): Promise<boolean> {
    const id = this.getDeviceId(deviceConfig);
    if (this.isWakeInProgress.has(id)) {
      this.log.warn(`Wake request already in progress for ${deviceConfig.name}`);
      return true;
    }
    this.isWakeInProgress.add(id);
    try {
      const broadcastAddress = deviceConfig.broadcastAddress ?? '255.255.255.255';
      let succeeded = false;
      if (deviceConfig.mac) {
        try {
          this.log.info(
            `Sending Wake on LAN packet to ${deviceConfig.name}: mac=${deviceConfig.mac}, host=${deviceConfig.host ?? 'not configured'}, broadcast=${broadcastAddress}`,
          );
          await sendWakeOnLan(deviceConfig.mac, broadcastAddress);
          this.log.info(`Sent Wake on LAN packet to ${deviceConfig.name}`);
          this.actionErrors.delete(id);
          succeeded = true;
        } catch (error) {
          const message = `Wake on LAN failed for ${deviceConfig.name}: ${error instanceof Error ? error.message : String(error)} (mac=${deviceConfig.mac}, broadcast=${broadcastAddress})`;
          this.actionErrors.set(id, message);
          this.log.error(message);
        }
      }
      if (succeeded && (deviceConfig.host || deviceConfig.pingCommand)) {
        const graceTimeSeconds = normalizeGraceTime(deviceConfig.startGraceTime, DEFAULT_START_GRACE_TIME_SECONDS);
        const didStart = await this.waitForHostStatus(deviceConfig, true, Math.max(Math.ceil(graceTimeSeconds), 1), GRACE_CHECK_INTERVAL_MILLISECONDS);
        if (!didStart) {
          const message = `Host ${deviceConfig.name} did not start within ${graceTimeSeconds} seconds`;
          this.actionErrors.set(id, message);
          this.log.error(message);
          return false;
        }
      }
      if (succeeded) this.actionErrors.delete(id);
      return succeeded;
    } finally {
      this.isWakeInProgress.delete(id);
    }
  }

  /**
   * Executes the configured shutdown request for a network device
   *
   * @param {NetworkDeviceConfig} deviceConfig Network device configuration
   * @returns {Promise<boolean>} True when the shutdown command exits successfully
   */
  private async shutdownDevice(deviceConfig: NetworkDeviceConfig): Promise<boolean> {
    const id = this.getDeviceId(deviceConfig);
    if (!deviceConfig.shutdownCommand) {
      const message = `No shutdown command configured for ${deviceConfig.name}`;
      this.actionErrors.set(id, message);
      this.log.warn(message);
      return false;
    }
    const result = await runCommandDetailed(deviceConfig.shutdownCommand, deviceConfig.shutdownCommandTimeout);
    if (!result.succeeded && (deviceConfig.host || deviceConfig.pingCommand)) {
      const graceTimeSeconds = normalizeGraceTime(deviceConfig.shutdownGraceTime, DEFAULT_SHUTDOWN_GRACE_TIME_SECONDS);
      const attempts = Math.max(Math.ceil(graceTimeSeconds), 1);
      const didReachOffline = await this.waitForHostStatus(deviceConfig, false, attempts, GRACE_CHECK_INTERVAL_MILLISECONDS);
      if (didReachOffline) {
        this.log.info(`Shutdown command for ${deviceConfig.name} failed to exit cleanly, but the host stopped responding and was treated as shutdown succeeded`);
        this.actionErrors.delete(id);
        return true;
      }
    }
    if (result.succeeded) {
      this.log.info(`Shutdown command for ${deviceConfig.name} succeeded`);
      this.actionErrors.delete(id);
    } else {
      const details = [result.error, result.stderr].filter((value): value is string => Boolean(value)).join(': ');
      const message =
        `Shutdown command failed for ${deviceConfig.name}` +
        ` (exitCode=${result.exitCode ?? 'unknown'}, signal=${result.signal ?? 'none'})` +
        (details ? `: ${details}` : '') +
        (result.stdout ? `, stdout=${JSON.stringify(result.stdout)}` : '');
      this.actionErrors.set(id, message);
      this.log.error(message);
    }
    return result.succeeded;
  }

  /**
   * Waits for a network host to reach an expected online status
   *
   * Edge cases:
   *  - Missing host and ping command return the current endpoint state
   *  - Timeout and ping failures are treated as offline
   *
   * @param {NetworkDeviceConfig} deviceConfig Network device configuration
   * @param {boolean} expectedIsOnline Expected ping status
   * @param {number} attempts Maximum ping attempts
   * @param {number} intervalMilliseconds Delay between ping attempts
   * @returns {Promise<boolean>} True when the host remains at or reaches the expected status
   */
  private async waitForHostStatus(deviceConfig: NetworkDeviceConfig, expectedIsOnline: boolean, attempts: number, intervalMilliseconds: number): Promise<boolean> {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const isOnline = await this.checkHostOnline(deviceConfig);
      if (isOnline === expectedIsOnline) return true;
      if (attempt + 1 < attempts) await new Promise<void>((resolve) => setTimeout(resolve, intervalMilliseconds));
    }
    return false;
  }

  /**
   * Checks whether a network host is reachable
   *
   * @param {NetworkDeviceConfig} deviceConfig Network device configuration
   * @returns {Promise<boolean | undefined>} True or false when configured, otherwise undefined
   */
  private async checkHostOnline(deviceConfig: NetworkDeviceConfig): Promise<boolean | undefined> {
    if (deviceConfig.pingCommand) return await runCommand(deviceConfig.pingCommand, deviceConfig.pingTimeout);
    if (deviceConfig.host) return await pingHost(deviceConfig.host, deviceConfig.pingTimeout);
    return undefined;
  }

  private async pollDevices(): Promise<void> {
    for (const deviceConfig of this.wolConfig.devices ?? []) {
      const isOnline = await this.checkHostOnline(deviceConfig);
      if (isOnline === undefined) continue;
      const endpoint = this.getDeviceById(this.getDeviceId(deviceConfig));
      if (endpoint) {
        const currentIsOnline = endpoint.getAttribute(OnOff, 'onOff');
        if (currentIsOnline !== isOnline) await endpoint.setAttribute(OnOff, 'onOff', isOnline, this.log);
      }
    }
  }
}
