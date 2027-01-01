export type NetworkDeviceState = {
  name: string;
  mac?: string;
  host?: string;
  broadcastAddress?: string;
  actionError?: string;
  isWakeInProgress?: boolean;
  onOff?: boolean | null;
};

export type DeviceStates = Record<string, NetworkDeviceState>;

/**
 * Builds a plugin API URL from the plugin page location.
 *
 * @param {string} path - API path without a leading slash
 * @returns {string} Plugin API URL
 */
export function getPluginApiUrl(path: string): string {
  const pathname = window.location.pathname.endsWith('/') ? window.location.pathname : `${window.location.pathname}/`;
  return `${pathname}api/${path.replace(/^\/+/, '')}`;
}

/**
 * Reads and validates a JSON response.
 *
 * @param {Response} response Fetch response
 * @returns {Promise<unknown>} Parsed JSON value
 * @throws {Error} When the response is not JSON
 */
export async function readJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error(`API returned non-JSON content (${contentType || 'unknown type'})`);
  }
  return await response.json();
}

/**
 * Checks whether a value is a device-states object.
 *
 * @param {unknown} value Value to check
 * @returns {boolean} True when all entries have valid device-state shape
 */
export function isDeviceStates(value: unknown): value is DeviceStates {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value).every((state: unknown) => {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    const candidate: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(state)) candidate[key] = nestedValue;
    if (typeof candidate.name !== 'string') return false;
    if (candidate.mac !== undefined && typeof candidate.mac !== 'string') return false;
    if (candidate.host !== undefined && typeof candidate.host !== 'string') return false;
    if (candidate.broadcastAddress !== undefined && typeof candidate.broadcastAddress !== 'string') return false;
    if (candidate.actionError !== undefined && typeof candidate.actionError !== 'string') return false;
    if (candidate.isWakeInProgress !== undefined && typeof candidate.isWakeInProgress !== 'boolean') return false;
    if (candidate.onOff !== undefined && candidate.onOff !== null && typeof candidate.onOff !== 'boolean') return false;
    return true;
  });
}
