# Korsak Intercom

**Korsak** is a Linux broadcast intercom engine and web control plane modeled after **Riedel Artist** and **Unity Intercom**. It combines a lock-free **variable-level crosspoint matrix** (`-∞` to `+12 dB`) with **AES67** (Unicast default or Multicast), **SAP / Ravenna / AMWA NMOS**, **WebRTC Opus Virtual Panels** over HTTPS, **SIP telephony**, **Source DSP with Noise Gate**, and turnkey **Raspberry Pi / NanoPi / ESP32-P4** hardware panels.

---

## Key Features

- **Zero-Dropout Crosspoint Matrix** — Lock-free RCU routing (`48 kHz / 1 ms` blocks) across Panel Ports, 4-Wire Audio Ports, Partyline (N-1 mix-minus), Group Page, Program, and IFB buses.
- **Virtual Panels (PC, Mac, Linux, iOS, Android)** — Dedicated **HTTPS (`:3080`)** panel gateway with WebRTC Opus, system audio/loopback capture, selectable output (`setSinkId`), configurable **keyboard shortcuts** (Numberpad / First-Char presets), crosspoint `−/+` trim, Master Volume, and multi-page tabs.
- **Hardware & SBC Panels** — Auto-detected **Elgato Stream Deck** (MK.2, XL, Studio 1U), **Waveshare ESP32-P4-ETH PoE** (ES8311 or USB headset, 4 configurable buttons, optional ADC volume pot, 3D-printable case), Launchpad, X-Keys, ESP32-S3, and RPi GPIO. See **`PANELS.md`**.
- **Drag-and-Drop Panel Config** — Per-station profiles, **multi-page layouts** (default 1, up to 8), **Permanent Speak & Permanent Listen** drop zones, and **two-way mDNS/DNS-SD discovery**.
- **Source DSP & Noise Gate** — Per-source HPF/LPF, 4-band parametric EQ, Compressor, **Noise Gate** (Headset Mic & Loud Booth presets), Brickwall Limiter, and AEC.
- **Meterbridge & Admin Solo** — Calibrated `-60` to `0 dBFS` meters for all incoming/outgoing audio with input gain faders and **Admin-only Solo (PFL)**.
- **IFB & 4-Wire Output Routing** — 4-level priority interrupt ducking and per-port **4-Wire Listen Config** with TX/RX Unicast or Multicast selection.
- **SIP Telephone Bridge** — Integrated SIP trunk dialing, hold/mute/DTMF, call bridging onto any intercom channel, and on-panel numeric dialpad.
- **AES67, SAP, Ravenna & NMOS** — Native `L24/L16` 48 kHz RTP, **Unicast default** with optional Multicast, optional AEAD encryption (`aes-128-gcm` / `chacha20-poly1305`), SAP (RFC 2974), Ravenna mDNS/RTSP, NMOS IS-04/IS-05, and `aes67-linux-daemon` sync.
- **Access Control & LDAP** — Mandatory login, roles (`admin` / `config` / `user` / custom tick-box permissions), **LDAP/LDAPS** group mapping, and saved/blank `.json` configurations.

![Korsak Crosspoint Matrix](public/docs/images/crosspoint-matrix.svg)

---

## Documentation Map

| Document | Contents |
| --- | --- |
| **`README.md`** *(this page)* | Overview, key features, quick start, and `.deb` packages |
| **`PANELS.md`** | All panel types (Virtual Desktop/Mobile, Stream Deck auto-detect, **ESP32-P4-ETH** ES8311/USB headset + 4 buttons + ADC pot, Launchpad, X-Keys, GPIO), key types, multi-page, permanent speak/listen, SBC board matrix |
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

### Prebuilt Debian Packages (`v1.2.0` — Native `libopus0`)

All `.deb` packages declare **`libopus0 (>= 1.3)`** for Virtual Panels and include **`README.md`**, **`PANELS.md`**, **`USER_MANUAL.md`**, and documentation screenshots under `/usr/local/share/korsak*/docs/`.

| Package | Arch | Target OS / Boards |
| --- | --- | --- |
| `korsak-engine_1.2.0_amd64.deb` | `amd64` | Debian 12+ / Ubuntu 22.04+ servers & PCs |
| `korsak-engine_1.2.0_arm64.deb` | `arm64` | **RPiOS 64-bit** (Pi 3/4/5) & **Armbian `arm64`** (NanoPi NEO2) |
| `korsak-engine_1.2.0_armhf.deb` | `armhf` | **RPiOS 32-bit** (Pi 2/3) & **Armbian `armhf`** |
| `korsak-sbc-panel_1.2.0_all.deb` | `all` | **RPiOS & Armbian** SBCs (`korsak_streamdeck.py`, systemd, udev, RT/AES67 tuning) |

```bash
# Engine install:
sudo apt update && sudo apt install ./dist-packages/korsak-engine_1.2.0_arm64.deb  # or amd64 / armhf
sudo systemctl enable --now korsak-engine

# SBC Panel install (Pi / NanoPi NEO2):
sudo apt update && sudo apt install ./dist-packages/korsak-sbc-panel_1.2.0_all.deb
sudo korsak-sbc-setup-venv        # add --with-crypto only for AES-128-GCM / ChaCha20-Poly1305
sudo systemctl enable --now korsak-streamdeck
```

---

## Default Accounts & Ports

| Username | Password | Role |
| --- | --- | --- |
| `admin` | `admin` | Full access including Routing, Access Control/LDAP, Options, and **Meterbridge Solo** |
| `config` | `config` | Panel Types/Layouts, Source DSP, IFB, Channels & 4-Wire, Meterbridge Gain |
| `user` | `user` | Virtual Panel operation and Panel Layout editing only |

*All seeded accounts require changing their password on first login.*

- **Port `3000` (HTTP / `ws://`)**: Admin/Config Console, REST API, and hardware panel control WebSocket.
- **Port `3080` (HTTPS / `wss://`)**: Dedicated Virtual Panel-only gateway with auto-generated LAN TLS certificate (custom PEM import available in **General Options**).
- **Firewall**: Allow TCP `3000`, `3080`, `8080` (RTSP) and UDP `5004–5200` (AES67 RTP), `9875` (SAP), `5353` (mDNS), `319/320` (PTPv2).

---

## Screenshots

![Virtual Panel with Keyboard Shortcuts and Crosspoint Trim](public/docs/images/virtual-panel.svg)

![Panel Config with Layout Editor, Auto-Detection and SBC Audio](public/docs/images/panel-config.svg)

![Audio Meterbridge with Input Gain and Admin Solo](public/docs/images/meterbridge.svg)

![AES67, SAP, Ravenna and Network Routing](public/docs/images/aes67-routing.svg)

![SIP Telephone and Intercom Call Bridge](public/docs/images/sip-telephone.svg)

---

## Core API Endpoints

- **Control & State**: `/ws` (WebSocket), `GET /api/state`, `GET /api/readme`, `GET /api/manual`, `GET /api/panels-doc`
- **Auth & RBAC**: `/api/auth/*`, `/api/users/*`, `/api/ldap/*`, `/api/security`, `/api/invites`
- **Panels & Discovery**: `/api/panel-config/*`, `/api/panel-server/info`, `/api/panel-tls/*`, `/api/hardware/auto-configure`, `/api/mdns/*`
- **AES67 / AoIP**: `/api/sdp/*`, `/api/sap/*`, `/api/ravenna/*`, `/api/nmos/*`, `/api/routing/*`, `/api/aes67-daemon/*`
- **Operations & Downloads**: `/api/configs/*`, `/api/general-settings`, `/api/engine/*`, `/api/benchmark`, `/api/codebases`, `/api/deb/info`, `/api/download/deb/:filename`
