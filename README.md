# Matterbridge Wake on LAN

Matterbridge Wake on LAN exposes configured PCs and servers as Matter on/off devices. Turning a device on sends a Wake on LAN magic packet. Turning it off runs an optional shutdown command.

This project respects and is inspired by [AlexGustafsson/homebridge-wol](https://github.com/AlexGustafsson/homebridge-wol), and adapts the Wake on LAN and network device control concept to Matterbridge.

## Requirements

- Matterbridge 3.11.7 or later
- Node.js 22.13, 24 or 26
- A network route from Matterbridge to the target PC
- A configured MAC address for Wake on LAN

For reliable Wake on LAN delivery, set `broadcastAddress` to the target PC's subnet broadcast address. For example, use `192.168.10.255` for a PC on `192.168.10.0/24`.

## Installation

Clone the repository, build the plugin, and register it with Matterbridge:

```shell
git clone https://github.com/abcang/matterbridge-wol.git
cd matterbridge-wol
npm install
npm run build
npm --prefix apps/frontend run build
npm run add
npm run enable
```

Restart Matterbridge after registration.

Open `http://<raspberry-pi-address>:8283` in a browser.

## Configuration

Open the Matterbridge web UI, enable `matterbridge-wol`, open the plugin settings, and add an entry under Network devices.

You can also edit `matterbridge-wol.config.json` and restart Matterbridge:

```json
{
  "name": "matterbridge-wol",
  "type": "DynamicPlatform",
  "devices": [
    {
      "name": "Gaming PC",
      "mac": "aa:bb:cc:dd:ee:ff",
      "broadcastAddress": "255.255.255.255",
      "host": "192.168.1.50",
      "pingInterval": 10,
      "pingTimeout": 1,
      "startGraceTime": 20,
      "shutdownGraceTime": 10,
      "shutdownCommand": "ssh pc-user@192.168.1.50 shutdown /s /t 0"
    }
  ]
}
```

## Device fields

- `name`: Required display name and stable device identifier source.
- `mac`: MAC address used for the Wake on LAN packet.
- `broadcastAddress`: Optional IPv4 broadcast address. Defaults to `255.255.255.255`.
- `host`: Hostname or IP address polled with the system `ping` command.
- `pingCommand`: Optional status command; exit code zero means online. Overrides `host`.
- `pingInterval`: Status polling interval in seconds. Defaults to 10. Grace checks for start and shutdown use a fixed one-second interval.
- `pingTimeout`: Ping or status command timeout in seconds.
- `startGraceTime`: Seconds to wait for the host to start responding after a wake request. Defaults to 20.
- `shutdownCommand`: Optional command run after an off command.
- `shutdownCommandTimeout`: Shutdown command timeout in seconds; zero disables the timeout.
- `shutdownGraceTime`: Seconds to wait for the host to stop responding after a shutdown command fails. Defaults to 10.

Keep SSH keys and credentials outside the plugin configuration. Magic packets and remote shutdown commands require appropriate network and host configuration.

## Usage

After pairing Matterbridge with a Matter controller, the device appears as an OnOff switch.

- On: sends the Wake on LAN magic packet and waits for `host` or `pingCommand` to become reachable for `startGraceTime` seconds.
- Off: runs `shutdownCommand` and waits for the host to stop responding for `shutdownGraceTime` seconds after the command fails.
- `pingInterval`: controls the normal status polling interval.

When no host or ping command is configured, status polling is disabled.

## Troubleshooting

- If Wake on LAN does not start the PC, verify the MAC address and set `broadcastAddress` to the PC subnet broadcast address.
- If a hostname is unreachable, use a fixed IP address for initial testing.
- If the host already stopped during or after the shutdown command, the command result is considered successful when it stops responding within `shutdownGraceTime`.

## Development

```shell
npm run build
npm --prefix apps/frontend run build
npm run typecheck
npm run test
npm run lint
```
