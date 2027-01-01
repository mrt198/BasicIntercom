# Korsak Intercom

**Korsak** is a Linux broadcast intercom engine and web control plane modeled after **Riedel Artist** and **Unity Intercom**. It combines a lock-free **variable-level crosspoint matrix** (`-∞` to `+12 dB`) with **AES67** (Unicast default or Multicast), **SAP / Ravenna / AMWA NMOS**, **WebRTC Opus Virtual Panels** over HTTPS, **SIP telephony**, **Source DSP with Noise Gate**, and turnkey **Raspberry Pi / NanoPi / ESP32-P4** hardware panels.

---

## Key Features

- **Zero-Dropout Crosspoint Matrix** — Lock-free RCU routing (`48 kHz / 1 ms` blocks) across Panel Ports, 4-Wire Audio Ports, Partyline (N-1 mix-minus), Group Page, Program, and IFB buses, with paced 48 kHz **WebRTC → AES67** mixing and reverse **Listen** crosspoints.
- **Virtual Panels (PC, Mac, Linux, iOS, Android)** — Dedicated **HTTPS (`:3080`)** panel gateway with WebRTC Opus, system audio/loopback capture, selectable output (`setSinkId`), configurable **keyboard shortcuts** (Numberpad / First-Char presets), crosspoint `−/+` trim, Master Volume, and multi-page tabs.
- **Hardware & SBC Panels** — Auto-detected **Elgato Stream Deck** (MK.2, XL, Studio 1U), **Waveshare ESP32-P4-ETH PoE** (ES8311 or USB headset, 4 configurable buttons, optional ADC volume pot, 3D-printed case render), Launchpad, X-Keys, ESP32-S3, and RPi GPIO. See **`PANELS.md`**.
- **Redesigned Panel Config & Auto-Updates** — Top **OTA / Self-Update** bar (`v1.2.1` SBC script & ESP32-P4 `.bin` upload with SHA-256 verification), compact key panel beside the **Available Buttons** palette, **Key Slot Inspector** below, and **Permanent Speak & Listen** drop zones underneath.
- **Source DSP & Noise Gate** — Per-source HPF/LPF, 4-band parametric EQ, Compressor, **Noise Gate** (Headset Mic & Loud Booth presets), Brickwall Limiter, and AEC.
- **Meterbridge & Admin Solo** — Calibrated `-60` to `0 dBFS` meters for all incoming/outgoing audio with input gain faders and **Admin-only Solo (PFL)**.
- **IFB & 4-Wire Output Routing** — 4-level priority interrupt ducking and per-port **4-Wire Listen Config** with TX/RX Unicast or Multicast selection.
- **SIP Telephone Bridge** — Integrated SIP trunk dialing, hold/mute/DTMF, call bridging onto any intercom channel, and on-panel numeric dialpad.
- **AES67, SAP, Ravenna & NMOS** — Native `L24/L16` 48 kHz RTP, **Unicast default** with optional Multicast, optional AEAD encryption (`aes-128-gcm` / `chacha20-poly1305`), SAP (RFC 2974), Ravenna mDNS/RTSP, NMOS IS-04/IS-05, and `aes67-linux-daemon` sync.
- **Access Control, Persistence & LDAP** — Mandatory login, roles (`admin` / `config` / `user` / custom tick-box permissions), **LDAP/LDAPS** group mapping, persisted salted password hashes (`data/auth-store.json`), and saved/blank `.json` configurations.

![Korsak Crosspoint Matrix](public/docs/images/crosspoint-matrix.svg)

---

## Documentation Map

| Document | Contents |
| --- | --- |
| **`README.md`** *(this page)* | Overview, key features, quick start, and `.deb` packages |
| **`PANELS.md`** | All panel types (Virtual Desktop/Mobile, Stream Deck auto-detect, **ESP32-P4-ETH** ES8311/USB headset + 4 buttons + ADC pot, Launchpad, X-Keys, GPIO), key types, multi-page, permanent speak/listen, SBC board matrix |
| **`REMOTE_ACCESS.md`** | Step-by-step off-site setup with **Cloudflare Tunnel**, **Tailscale VPN**, **Caddy HTTPS + coturn TURN-TLS**, **WireGuard**, QR/email invites, and troubleshooting |
| **`USER_MANUAL.md`** | Step-by-step operator guide, Source DSP & Noise Gate, Meterbridge, IFB, AES67/SAP/Ravenna, RBAC/LDAP, SBC OS tuning, and troubleshooting |

---

## Quick Start

### Run from Source

```bash
npm install
npm run dev
# Admin/Config Console:          http://localhost:3000
# Virtual Panel HTTPS Gateway:   https://localhost:3080
```

Production build:

```bash
npm run build
NODE_ENV=production node server.ts
```

### Prebuilt Debian Packages (`v1.2.4` — Full System & SBC Panels)

`korsak-intercom` replaces the standalone `korsak-engine` package with a complete turnkey install (production Web UI, Node.js control & HTTPS Virtual Panel server on `:3000/:3080`, native `libopus0` C++20 engine, systemd services, Avahi mDNS, RT/AES67 tuning, and all docs including **`REMOTE_ACCESS.md`** under `/usr/local/share/korsak/docs/`).

| Package | Arch | Target OS / Contents |
| --- | --- | --- |
| `korsak-intercom_1.2.4_amd64.deb` | `amd64` | Full System (Web UI + Server + C++20 Engine + OS Tuning) for Debian 12+ / Ubuntu 22.04+ |
| `korsak-intercom_1.2.4_arm64.deb` | `arm64` | Full System (Web UI + Server + C++20 Engine + OS Tuning) for **RPiOS 64-bit** & **Armbian `arm64`** |
| `korsak-intercom_1.2.4_armhf.deb` | `armhf` | Full System (Web UI + Server + C++20 Engine + OS Tuning) for **RPiOS 32-bit** & **Armbian `armhf`** |
| `korsak-sbc-panel_1.2.4_all.deb` | `all` | **RPiOS & Armbian** SBC panel (`korsak_streamdeck.py v1.2.4`, systemd, udev, RT/AES67 tuning) |

```bash
# Full System install (UI + Control Server + C++20 Engine + OS config):
sudo apt update && sudo apt install ./dist-packages/korsak-intercom_1.2.4_amd64.deb  # or arm64 / armhf
sudo systemctl enable --now korsak-engine korsak-intercom

# SBC Panel install (Pi / NanoPi NEO2):
sudo apt update && sudo apt install ./dist-packages/korsak-sbc-panel_1.2.4_all.deb
sudo korsak-sbc-setup-venv        # add --with-crypto only for AES-128-GCM / ChaCha20-Poly1305
sudo systemctl enable --now korsak-streamdeck
```

*Panel Auto-Updates (`v1.2.4`): Once running `v1.2.1+`, SBC and ESP32-P4 panels report their version and update directly from **Panel Config** with SHA-256 verification. Existing `v1.2.0` SBC panels can pull `http://<server-ip>:3000/api/panel-updates/sbc/korsak_streamdeck.py` once to enable in-UI updates.*

---

## Default Accounts & Ports

| Username | Password | Role |
| --- | --- | --- |
| `admin` | `admin` | Full access including Routing, Access Control/LDAP, Options, and **Meterbridge Solo** |
| `config` | `config` | Panel Types/Layouts, Source DSP, IFB, Channels & 4-Wire, Meterbridge Gain |
| `user` | `user` | Virtual Panel operation and Panel Layout editing only |

*All seeded accounts require changing their password on first login; updated passwords are stored as salted `scrypt` hashes in `data/auth-store.json` and retained across restarts.*

- **Port `3000` (HTTP / `ws://`)**: Admin/Config Console, REST API, and hardware panel control WebSocket.
- **Port `3080` (HTTPS / `wss://`)**: Dedicated Virtual Panel-only gateway with auto-generated LAN TLS certificate (custom PEM import available in **General Options**).
- **Firewall**: Allow TCP `3000`, `3080`, `8080` (RTSP) and UDP `5004–5200` (AES67 RTP), `9875` (SAP), `5353` (mDNS), `319/320` (PTPv2).

---

## Screenshots & Renders

![Virtual Panel with Keyboard Shortcuts and Crosspoint Trim](public/docs/images/virtual-panel.svg)

![Panel Config with OTA Updates, Compact Key Panel, Available Buttons Palette and Permanent Routes](public/docs/images/panel-config.svg)

![3D-Printed Waveshare ESP32-P4-ETH PoE Enclosure Render](public/docs/images/esp32-p4-enclosure.jpg)

![Audio Meterbridge with Input Gain and Admin Solo](public/docs/images/meterbridge.svg)

![AES67, SAP, Ravenna and Network Routing](public/docs/images/aes67-routing.svg)

![SIP Telephone and Intercom Call Bridge](public/docs/images/sip-telephone.svg)

---

## Core API Endpoints

- **Control & State**: `/ws` (WebSocket), `GET /api/state`, `GET /api/readme`, `GET /api/manual`, `GET /api/panels-doc`
- **Auth & RBAC**: `/api/auth/*`, `/api/users/*`, `/api/ldap/*`, `/api/security`, `/api/invites`
- **Panels & Updates**: `/api/panel-config/*`, `/api/panel-updates/manifest`, `/api/panel-updates/sbc/korsak_streamdeck.py`, `/api/panel-updates/esp32-p4/*`, `/api/panels/:peerId/update`, `/api/panels/update-all`, `/api/panel-server/info`, `/api/panel-tls/*`, `/api/hardware/auto-configure`, `/api/mdns/*`
- **AES67 / AoIP**: `/api/sdp/*`, `/api/sap/*`, `/api/ravenna/*`, `/api/nmos/*`, `/api/routing/*`, `/api/aes67-daemon/*`
- **Operations & Downloads**: `/api/configs/*`, `/api/general-settings`, `/api/engine/*`, `/api/benchmark`, `/api/codebases`, `/api/deb/info`, `/api/download/deb/:filename`
