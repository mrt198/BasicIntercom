# Korsak Intercom — Operator & Commissioning Manual

Welcome to **Korsak Intercom**. This manual covers day-to-day console operation, panel commissioning, audio level balancing, role permissions, Source DSP (including the Noise Gate), SBC OS setup, and troubleshooting. For detailed hardware specs, wiring tables, and key types for every supported control surface, see **`PANELS.md`**.

---

## Table of Contents

1. [First Sign-In, Access Levels & Panel-Only Port](#1-first-sign-in-access-levels--panel-only-port)
2. [Crosspoint Matrix & Level Mode](#2-crosspoint-matrix--level-mode)
3. [Virtual Panel, Shortcuts, Multi-Page & System Audio](#3-virtual-panel-shortcuts-multi-page--system-audio)
4. [Panel Config: Auto-Detect, OTA Updates, Layout & Permanent Routes](#4-panel-config-auto-detect-ota-updates-layout--permanent-routes)
5. [Audio Meterbridge & Admin Solo Balancing](#5-audio-meterbridge--admin-solo-balancing)
6. [Source DSP, Noise Gate & AEC](#6-source-dsp-noise-gate--aec)
7. [Channels, 4-Wire Listen Config & mDNS Discovery](#7-channels-4-wire-listen-config--mdns-discovery)
8. [IFB Configuration & 4-Level Priority Ducking](#8-ifb-configuration--4-level-priority-ducking)
9. [SIP Telephone & Intercom Call Bridge](#9-sip-telephone--intercom-call-bridge)
10. [AES67, Unicast/Multicast, Encryption & Network Routing](#10-aes67-unicastmulticast-encryption--network-routing)
11. [Saved Configurations & Blank Start](#11-saved-configurations--blank-start)
12. [Access Control, Permission Tick Boxes & LDAP](#12-access-control-permission-tick-boxes--ldap)
13. [Engine Health, Remote Access & System Test](#13-engine-health-remote-access--system-test)
14. [General Options (Ports, HTTPS Certificates & Themes)](#14-general-options-ports-https-certificates--themes)
15. [Debian Packages (.deb), SBC OS Prerequisites & Troubleshooting](#15-debian-packages-deb-sbc-os-prerequisites--troubleshooting)

---

## 1. First Sign-In, Access Levels & Panel-Only Port

- **Mandatory Login & Password Persistence**: Default seeded credentials (`admin` / `admin`, `config` / `config`, `user` / `user`) force a password change on first login. Updated passwords, security settings, and LDAP mappings are persisted across restarts in `data/auth-store.json` (mode `0600`) using salted `scrypt` password hashes only (never plaintext passwords or LDAP bind passwords).
- **Role Scope**:
  - **Admin (`admin`)**: Full access across routing, channels, DSP, IFB, Meterbridge (including **Solo**), Access Control/LDAP, Configurations, OTA updates, and General Options.
  - **Config (`config`)**: Manages Panel Types & Layouts, Source DSP, IFB Config, Channels & 4-Wire, and Meterbridge gain trims.
  - **User (`user`)**: Virtual Panel operation and Panel Layout editing only.
- **Dedicated Virtual Panel HTTPS Port (`3080`)**: End-user panels run on `https://<server-ip>:3080` (or `/?mode=panel`) so **Chrome and Edge on Windows** allow microphone capture across the LAN.

---

## 2. Crosspoint Matrix & Level Mode

The **Crosspoint Matrix** displays every **Source (rows)** routed to every **Destination (columns)**.

- **Open or Adjust a Route**: Click a cell to toggle mute or adjust crosspoint gain (`-60 dB` off to `+12 dB`).
- **Level Mode**: Adjust crosspoint gains directly with sliders.
- **Active Talks & IFB Dim**: Open talk paths highlight in red; routes currently ducked by an IFB priority talker show their attenuation badge.

![Crosspoint Matrix Console](public/docs/images/crosspoint-matrix.svg)

---

## 3. Virtual Panel, Shortcuts, Multi-Page & System Audio

1. **Select Station & Profile**: Choose your assigned **Panel Port** and switch between **Desktop** and **Mobile** layouts.
2. **Audio Input & Output**: Select **USB Headset / Mic**, **System Audio Input Device** (PipeWire `.monitor`, BlackHole, Stereo Mix), **OS System Audio Capture** (`getDisplayMedia`), and an independent output device (`setSinkId`).
3. **Talk Modes & Reverse Listen**: **Momentary**, **Latch**, **Both**, **Smart** (single tap = Latch, double tap = Listen, hold `> 1 s` = Momentary), **Listen-Only**, **Default Talk** (starts latched ON), and **Default Listen** (starts listening on load). Enabling **Listen** on a panel source opens the opposite-direction crosspoint (`PROD → DIR`); on a 4-wire port it listens to the incoming audio source (`4W → panel`).
4. **WebRTC → AES67 & Partyline/Group Audio**: Browser talk audio is captured at native **48 kHz mono** (soft-limited) and mixed server-side into a paced **1 ms AES67 ring buffer** so WebRTC panels talk cleanly to AES67 hardware panels, Partylines, and Groups with low distortion.
5. **Gain & Master Volume**: Each key includes **`−` / `+`** trim buttons beside its level bar. Use the header **Master Volume** slider or assign **Volume + / Volume −** keys.
6. **Multi-Page & Permanent Badges**: When a panel has multiple pages, **`PG 1` … `PG N`** tabs and **`PG -` / `PG +`** keys switch pages. Always-on routes display **`PERM TALK`** / **`PERM LISTEN`** chips.
7. **Configurable Keyboard Shortcuts (`Keys Off` / `Keys On`)**: Enable or disable shortcuts, apply the **Numberpad** or **First-Char** preset, or click any row to capture a custom key (duplicates are rejected automatically).

![Virtual Panel with Keyboard Shortcuts and Trim Controls](public/docs/images/virtual-panel.svg)

---

## 4. Panel Config: Auto-Detect, OTA Updates, Layout & Permanent Routes

Open **Panel Config** to customize layouts across every supported panel profile (see **`PANELS.md`** for hardware specs, wiring, and 3D case details).

- **Redesigned Workspace Layout**:
  1. **Panel Software & OTA Updates** (top bar inside Endpoint Detection): Shows latest SBC (`v1.2.1`) and ESP32-P4 firmware versions, connected panel versions/status badges, **Upload ESP32 `.bin`**, **Update All**, and per-panel **Update** buttons.
  2. **Compact Key Panel (left) + Available Buttons Palette (right)**: Drag channels or control keys (**Level Mode**, **Level ±**, **Volume ±**, **Reply**, **SIP Dial**, **Page ±**, **All Mute**) from the scrollable palette onto any slot, drag slots to swap, or drop a slot back onto the palette to clear it.
  3. **Key Slot / Encoder Inspector** (directly below the panel & palette): Edit action, mode, label, colour, SIP number, or rotary encoders.
  4. **Permanent Speak & Permanent Listen Drop Zones** (directly below the inspector): Drop any channel (or pick from the dropdown) for always-talking or always-audible routes enforced live by the server.
- **Hardware Auto-Detection**: Connected Stream Deck panels running `korsak_streamdeck.py` (`KORSAK_PANEL_PROFILE=auto`) automatically identify their model (`MK.2`, `XL`, `Studio 1U`) and open **Panel Config** directly to the matching profile.
- **Page Count & Page Selector**: Choose how many pages the panel uses (**Pages** dropdown, default **1**, up to **8**) and click **`Page 1` … `Page N`** to edit each bank independently.
- **Hardware Audio & ESP32-P4 Options**: Select audio preset (**USB Headset**, **I2S Mic & Amp**, **USB Audio Device**, **Internal Codec**, or **Custom ALSA**), set TX/RX Unicast or Multicast, and configure optional encryption. For **ESP32-P4-ETH**, toggle between **Built-in Mic & Spk (ES8311)** and **USB Headset (OTG)**, freely configure all **4 buttons**, enable/assign the optional **ADC Volume Pot (`GPIO16–23`)**, and view/enlarge the **3D-printed enclosure render**.
- **Auto-Update Workflow (SHA-256 Verified)**: SBC panels download `korsak_streamdeck.py` (`v1.2.1`), verify SHA-256 and Python syntax (`py_compile`), save a `.bak` backup, and restart automatically. ESP32-P4 panels download the uploaded `firmware.bin` (1 KB–8 MB), verify SHA-256, flash the OTA partition, and reboot. Both trigger routes (`panelTypes`) and upload (`systemOptions`) require admin sign-in.

![Panel Config with OTA Updates, Compact Key Panel, Available Buttons Palette and Permanent Routes](public/docs/images/panel-config.svg)

---

## 5. Audio Meterbridge & Admin Solo Balancing

Open **Meterbridge** to inspect all audio entering and leaving the engine:

- **Incoming Audio**: 24-segment `-60` to `0 dBFS` meters with 1.8 s peak-hold, **In Gain slider** (`-60` to `+12 dB`), `-1 / 0 / +1 dB` trim buttons, **Mute**, and **Admin-only `Solo`** (PFL) to isolate any source in your headphones while balancing levels.
- **Outgoing Audio**: Live post-matrix meters for Panel returns, 4-Wire TX sends, IFB outputs (showing `DIM` during ducking), and Partyline/Group buses.

![Audio Meterbridge with Input Gain Balance and Admin Solo](public/docs/images/meterbridge.svg)

---

## 6. Source DSP, Noise Gate & AEC

Open **Source DSP** to shape incoming audio per channel (all stages start bypassed and EQ flat at `0.0 dB`):

- **HPF / LPF**: `12` or `24 dB/oct` slope filters.
- **4-Band Parametric EQ**: Live response curve with frequency, gain, and Q controls.
- **Noise Gate**: Suppresses mic bleed and room noise between speech bursts.
  - Controls: **Threshold** (`-72` to `-6 dB`), **Range** (`-60` to `0 dB` attenuation depth), **Attack** (`0.5–50 ms`), **Hold** (`10–500 ms`), and **Release** (`20–1000 ms`).
  - Quick Presets: **Headset Mic** (gentle close-mic gating) and **Loud Booth** (tighter threshold and deeper reduction for noisy control rooms/OB trucks).
- **Compressor**: Threshold, ratio, attack, release, and makeup gain.
- **Brickwall Limiter**: Output ceiling protection and release.
- **Automatic Echo Cancellation (AEC)**: Selectable `64 / 128 / 256 ms` tail and suppression depth.

---

## 7. Channels, 4-Wire Listen Config & mDNS Discovery

- **Channels & 4-Wire**: Add or remove Panel Ports, 4-Wire Ports, Partylines, Groups, and IFBs with zero audio dropout.
- **4-Wire Output Listen Config**: Expand **Listen Config** on output-capable `aes67` or `ifb` ports to choose which sources feed that output, adjust per-source gains, and toggle TX/RX Unicast vs Multicast.
- **mDNS / DNS-SD Assignment**: Server advertises `_korsak-ctrl._tcp.local`; hardware panels advertise `_korsak-panel._tcp.local`. In **Panel Config → mDNS / DNS-SD Discovery**, pick a **Panel Port** and click **Assign** (no password or reboot needed on the SBC).

---

## 8. IFB Configuration & 4-Level Priority Ducking

Open **IFB Config** to assign a default feed (program, 4-wire, group, or partyline) to an IFB output, set ducking depth (e.g., `-18 dB`), and define 4-level priority interrupt rules (`1` Highest to `4` Lowest, `0` = No Duck).

---

## 9. SIP Telephone & Intercom Call Bridge

Open the **SIP** tab to configure a SIP trunk/account, place or answer calls, hold/mute/send DTMF, manage speed dials, and bridge live calls onto any intercom channel or partyline. Place a **SIP Dial** key on any panel to dial a preset number or open an on-panel numeric keypad (modal on Virtual Panel, full key grid on Stream Deck).

![SIP Telephone Console and Call Bridge](public/docs/images/sip-telephone.svg)

---

## 10. AES67, Unicast/Multicast, Encryption & Network Routing

- **Unicast Default**: Hardware panels default to **Unicast** UDP RTP for both Send (TX) and Return (RX) audio so they run cleanly on unmanaged switches. Switch either direction to **Multicast** in **Panel Config** or **Channels & 4-Wire**.
- **Optional Audio Encryption**: Leave set to **None** for standard AES67/ST 2110-30 interoperability. Select **AES-128-GCM** (hardware-accelerated on ESP32-P4) or **ChaCha20-Poly1305** (lightweight on Pi 2 / NanoPi NEO2) with a shared PSK for Korsak-to-Korsak links.
- **Discovery Standards**: Supports **SAP (RFC 2974)**, **Ravenna (mDNS/RTSP)**, **AMWA NMOS IS-04/IS-05**, and live **`bondagit/aes67-linux-daemon`** sync.
- **Network Routing**: Scan flows, import external `.sdp` manifests, and patch senders to channel receivers.

![AES67, SAP, Ravenna and Network Routing](public/docs/images/aes67-routing.svg)

---

## 11. Saved Configurations & Blank Start

Open **Configurations** to save named snapshots of channels, crosspoints, panel layouts (including pages and permanent speak/listen routes), DSP (including Noise Gate), and network settings, load snapshots live, export/import `.json` backups, or click **New Blank Configuration**.

---

## 12. Access Control, Permission Tick Boxes & LDAP

Open **Access Control** (Admin only) to manage local accounts with granular permission tick boxes, restrict users to specific Panel Ports, or connect an **LDAP / LDAPS** directory and map users/groups to Korsak roles. All local user accounts, salted password hashes, security flags, and LDAP role mappings are persisted automatically in `data/auth-store.json` (`0600`) across server restarts.

---

## 13. Engine Health, Remote Access & System Test

- **Engine Health**: Monitor `1 Hz` CPU usage, `1000 µs` DSP block timing, overload events, and optional debug logging.
- **Remote Access**: Generate expiring QR code and email invites (no embedded passwords) and download configs for Cloudflare Tunnel, Tailscale, or Caddy + coturn. For complete setup walkthroughs and config examples, see **`REMOTE_ACCESS.md`**.
- **System Test**: Run live Float32 DSP capacity and jitter benchmarks.

---

## 14. General Options (Ports, HTTPS Certificates & Themes)

- Configure Control HTTP port (`3000`), Virtual Panel HTTPS port (`3080`), WebSocket path, bind address, AES67 base port, SAP port (`9875`), and Ravenna RTSP port (`8080`).
- Download the default `.crt` or import a custom PEM certificate, private key, and CA chain for warning-free HTTPS panels.
- Switch between Broadcast Slate, Obsidian Gallery, Studio Amber, and Daylight Control themes, or restart the engine gracefully.

---

## 15. Debian Packages (`.deb`), SBC OS Prerequisites & Troubleshooting

### Prebuilt Debian Packages (`v1.2.4` — Full System & SBC Panels)

All `.deb` files under `dist-packages/` declare **`libopus0 (>= 1.3)`** for Virtual Panels and bundle `README.md`, `PANELS.md`, `REMOTE_ACCESS.md`, `USER_MANUAL.md`, and documentation artwork under `/usr/local/share/korsak*/docs/`:

| Package | Arch | Target OS / Contents |
| --- | --- | --- |
| `korsak-intercom_1.2.4_amd64.deb` | `amd64` | Full system (Web UI + Node Server + C++20 Engine + systemd + RT/AES67 tuning) for Debian 12+ / Ubuntu 22.04+ |
| `korsak-intercom_1.2.4_arm64.deb` | `arm64` | Full system (Web UI + Node Server + C++20 Engine + systemd + RT/AES67 tuning) for **RPiOS 64-bit** & **Armbian `arm64`** |
| `korsak-intercom_1.2.4_armhf.deb` | `armhf` | Full system (Web UI + Node Server + C++20 Engine + systemd + RT/AES67 tuning) for **RPiOS 32-bit** & **Armbian `armhf`** |
| `korsak-sbc-panel_1.2.4_all.deb` | `all` | **RPiOS & Armbian** SBC panel (`korsak_streamdeck.py v1.2.4`, `korsak-sbc-setup-venv`, udev rules, RT/AES67 sysctl, systemd unit) |

### Full System & Common SBC Setup (Debian / Ubuntu / Raspberry Pi OS / Armbian)

```bash
# Install Full Korsak System (replaces legacy korsak-engine automatically):
sudo apt update
sudo apt install ./dist-packages/korsak-intercom_1.2.4_amd64.deb   # or arm64 / armhf
sudo systemctl enable --now korsak-engine korsak-intercom

# Install SBC Panel package (includes libopus0, udev rules, RT/AES67 sysctl & systemd unit):
sudo apt update
sudo apt install ./dist-packages/korsak-sbc-panel_1.2.4_all.deb
sudo korsak-sbc-setup-venv        # add --with-crypto only if using encryption
sudo nano /etc/systemd/system/korsak-streamdeck.service
sudo systemctl daemon-reload
sudo systemctl enable --now korsak-streamdeck
```

*Tip: Existing `v1.2.0` SBC panels can pull the `v1.2.4` script once from `http://<server-ip>:3000/api/panel-updates/sbc/korsak_streamdeck.py` to enable one-click self-updates from **Panel Config** going forward.*

- **Wired Ethernet Mandatory for AES67**: Avoid Wi-Fi for uncompressed RTP/PTP. Set CPU governor to `performance` and disable Energy Efficient Ethernet (`ethtool --set-eee eth0 eee off`).
- **PTPv2**: Use `ptp4l -i eth0 -m -s -H` + `phc2sys` on hardware-PTP NICs (Pi 4/5) or `ptp4l -i eth0 -m -s -S` on software-PTP SBCs (Pi 2/3, NanoPi NEO2).
- **Audio Device Trees**:
  - **Raspberry Pi OS (`/boot/firmware/config.txt`)**: Add `dtparam=i2s=on` and your I2S HAT overlay (3.5 mm jack has no mic input; Pi 5 has no jack).
  - **NanoPi NEO2 (`/boot/armbianEnv.txt`)**: Add `overlays=analog-codec` for the onboard Mic + Line-Out and select `internal-codec` in **Panel Config**.

### Troubleshooting Table

| Symptom | What to Check |
| --- | --- |
| **Windows Chrome/Edge: "Media Devices API not available"** | Open the HTTPS Virtual Panel port (`https://<server-ip>:3080`) or trust the certificate from **General Options**. |
| **Solo button disabled on Meterbridge** | Solo requires the **`admin`** role. |
| **SBC AES67 packets stutter or drop** | Use wired Ethernet, set `ptime` to `1 ms` (Pi 2/3/NanoPi), enable `performance` governor, and ensure `net.ipv4.igmp_max_memberships=128`. |
| **Listen key stays silent on panel or 4-wire** | Update SBC script / ESP32 firmware to **`v1.2.1`** so Listen sets `active: true` on the reverse crosspoint (`PROD → DIR` / `4W → panel`). |
| **SBC panel doesn't show an Update button** | Existing `v1.2.0` scripts do not report `softwareVersion`; download `v1.2.1` once from `/api/panel-updates/sbc/korsak_streamdeck.py` and restart the service. |
| **ESP32-P4 OTA update button says no bin uploaded** | Upload the compiled `firmware.bin` (1 KB–8 MB) inside **Panel Config → Panel Software & OTA Updates** first. |
| **No mic audio on Pi 2/3/4/5 analog jack** | Pi 2/3/4 jacks are output-only and Pi 5 has none — select **USB Headset**, **USB Audio Device**, or **I2S Mic & Amp**. |
| **No audio on NanoPi NEO2 onboard codec** | Enable `overlays=analog-codec` in `/boot/armbianEnv.txt`, reboot, select **`internal-codec`**, and unmute in `alsamixer`. |
| **Pi 5 GPIO panel fails to start** | Install `sudo apt install -y python3-lgpio`. |
| **SBC logs `Connect call failed ('127.0.0.1', 3000)`** | Set **General Options → Bind Address** to the server's LAN IP, or set `KORSAK_WS_URL=ws://<server-ip>:3000/ws` on the SBC. |
| **SBC logs `[SSL: WRONG_VERSION_NUMBER]`** | Control port `3000` uses plain **`ws://`**, not `wss://` (only port `3080` uses HTTPS/WSS). |
| **SBC logs `Sign in required.` or `not authorized yet`** | In **Panel Config → mDNS Discovery**, pick a **Panel Port** and click **Assign** (no password required on the SBC). |
| **Stream Deck wrong layout detected** | Keep `KORSAK_PANEL_PROFILE=auto` in `korsak-streamdeck.service` and restart; verify USB HID permissions (`/etc/udev/rules.d/99-streamdeck.rules`). |
| **ESP32-P4 USB headset not detected** | Ensure `PIN_LCD_BLK` is on `GPIO33` (not `GPIO24`), plug the headset into the native USB-C OTG port (`GPIO24/25`), and select **USB Headset (OTG)** in **Panel Config**. |
| **Noise Gate cuts off quiet speech** | Lower **Threshold** (e.g., `-48 dB`), reduce **Range** (e.g., `-24 dB`), or lengthen **Hold** / **Release**. |
