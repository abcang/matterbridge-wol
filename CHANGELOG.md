# Changelog

All notable changes to Matterbridge Wake on LAN are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2027-01-01

### Added

- [wol]: Expose configured network devices as Matter OnOff endpoints.
- [wol]: Send Wake on LAN magic packets when a device starts.
- [wol]: Run optional shutdown commands when a device stops.
- [wol]: Poll host or ping command status and update the Matter OnOff attribute.
- [wol]: Add configurable shutdown and start grace periods.
- [wol]: Add detailed shutdown command errors to Matterbridge logs.
- [frontend]: Add a Wake on LAN device card frontend with Start and Shutdown actions.
