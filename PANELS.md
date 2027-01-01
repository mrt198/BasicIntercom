# Korsak Intercom — Panel Types & Hardware Reference

This guide covers every supported Korsak control surface: Virtual Panels (Desktop & Mobile), Elgato Stream Deck on Raspberry Pi / NanoPi NEO2, Waveshare ESP32-P4-ETH PoE panels, USB MIDI/HID controllers, and SBC GPIO panels.

---

## 1. Panel Comparison Overview

| Panel Type | Profile ID | Keys / Controls | Audio I/O | Transport | Best For |
| --- | --- | --- | --- | --- | --- |
| **Virtual Desktop** | `virtual-desktop` | 4×3 OLED-style grid (multi-page) + Master Volume | Browser Mic / USB Headset / System Audio + `setSinkId` | WebRTC Opus (HTTPS `:3080`) | Directors, producers, PC/Mac/Linux desks |
| **Virtual Mobile** | `virtual-mobile` | 1×6 touch rows (multi-page) + fixed Level/Reply bar | Phone Mic / Bluetooth / Wired Headset | WebRTC Opus (HTTPS `:3080`) | Roaming crew on iOS & Android |
| **Stream Deck MK.2** | `streamdeck-mk2` | 5×3 RGB LCD keys (15 keys, multi-page) | SBC USB Headset / USB Audio / I2S | AES67 Unicast (opt. Multicast) | Compact hardware desk station |
| **Stream Deck XL** | `streamdeck-xl` | 8×4 RGB LCD keys (32 keys, multi-page) | SBC USB Headset / USB Audio / I2S | AES67 Unicast (opt. Multicast) | Gallery / TD / high-density stations |
| **Stream Deck Studio 1U** | `streamdeck-studio-1u` | 16×2 LCD keys + 2 rotary encoders (multi-page) | SBC USB Audio / I2S | AES67 Unicast (opt. Multicast) | 19" 1U broadcast rackmount panel |
| **Waveshare ESP32-P4-ETH** | `esp32-p4-poe` | 240×240 IPS + **4 configurable keys** + opt. **ADC pot** | **Built-in ES8311 mic/spk OR USB-C OTG headset** | AES67 Unicast/Multicast + HW AES-128-GCM | Low-cost PoE wall/desk panel |
| **Novation Launchpad / APC Mini** | `launchpad-mini` | 8×8 RGB pads | Host USB Headset / PipeWire | AES67 / Local | Budget high-count matrix controller |
| **X-Keys XK-24** | `xkeys-xk24` | 4×6 dual-LED tactile keys | Host USB Headset / PipeWire | AES67 / Local | Industrial/durable OB truck keypad |
| **ESP32-S3 Simple Panel** | `esp32-s3` | SSD1306 OLED + 6 keys + encoder | I2S mic & amp / codec | Wi-Fi/Eth Opus or AES67 | Portable Wi-Fi/BLE desk box |
| **RPi Zero 2 W GPIO** | `rpi-gpio` | 8 arcade buttons + LEDs | USB Headset / I2S HAT | AES67 Unicast (opt. Multicast) | Rugged stage manager / box panel |

---

## 2. Virtual Panels (Desktop & Mobile)

Virtual Panels run in any modern browser over the dedicated **HTTPS port (`3080`)** (`https://<server-ip>:3080` or `/?mode=panel`) so **Chrome and Edge on Windows** allow microphone and headset capture across the LAN without opening the admin console.

- **Audio Input & Output (PC / Mac / Linux)**:
  - **USB Headset / Mic**: Low-latency voice input with optional AEC and noise suppression.
  - **System Audio Input Device**: Select loopback sources such as PipeWire/PulseAudio `.monitor`, macOS BlackHole, or Windows Stereo Mix.
  - **OS System Audio Capture**: Uses `getDisplayMedia` audio sharing to inject application or program audio directly into the intercom.
  - **Independent Output (`setSinkId`)**: Send return audio to a dedicated headset or speaker separate from your OS default output.
- **Smart Controls & Feedback**:
  - **Incoming Caller Tally**: Green border and caller label illuminate whenever another station or bus talks to you.
  - **On-Key Meters & Trim**: Each channel key displays a live level bar flanked by **`−` / `+`** crosspoint trim buttons.
  - **Master Volume**: Header slider and assignable **Volume + / Volume −** keys adjust overall return volume.
  - **SIP Telephone Modal**: Press any **SIP Dial** key (or open the **SIP** tab) to dial a preset number or open an on-screen keypad.
  - **Permanent Speak / Listen Badges**: Shows `PERM TALK` and `PERM LISTEN` chips for always-on routes configured on the server.
- **Configurable Keyboard Shortcuts (`Keys Off` / `Keys On`)**:
  - Enable or disable per-panel shortcuts stored in your browser.
  - One-click **Numberpad** preset (`Numpad1–0`, `NumpadAdd`/`Subtract` volume, `NumpadEnter` Reply) or **First-Char** preset (maps channel/partyline initials with automatic fallback).
  - Click any binding to capture a custom key; duplicate bindings are rejected automatically.
- **Multi-Page Support**: When a panel has more than 1 page configured in **Panel Config**, compact **`PG 1` … `PG N`** tabs and **`PG -` / `PG +`** keys switch banks instantly.

![Virtual Panel with Keyboard Shortcuts and Crosspoint Trim](public/docs/images/virtual-panel.svg)

---

## 3. Elgato Stream Deck (MK.2, XL & Studio 1U on SBC)

Attach any Elgato Stream Deck to a **Raspberry Pi (2/3/4/5)** or **NanoPi NEO2** running `korsak-sbc-panel_1.2.4_all.deb` (compatible with both **Raspberry Pi OS** and **Armbian**).

### Hardware Auto-Detection
- By default, `korsak-streamdeck.service` sets `KORSAK_PANEL_PROFILE=auto`.
- On startup, `korsak_streamdeck.py` queries the attached USB HID device (`deck.deck_type()` / key count), automatically selects **`streamdeck-mk2`**, **`streamdeck-xl`**, or **`streamdeck-studio-1u`**, and reports it to the server via `peer:hello` (`detectedVia: "usb-hid"`) and mDNS TXT records.
- **Panel Config** automatically opens to the detected profile and seeds its default key layout — no manual profile override required.

### Visual Keys, Dialpad & Multi-Page
- **Full-Color LCD Keys**: Every key renders its configured/channel/action fill color with a crisp 4-sided border and live audio bar.
- **On-Deck SIP Keypad**: Pressing an unassigned **SIP Dial** key flips the Stream Deck into a full numeric telephone dialpad (`0–9`, `*`, `#`, `BKSP`, `CALL`/`HANGUP`, `HOLD`, `EXIT`).
- **Level Control**: **Level + / Level −** adjust the last selected key's crosspoint, or hold/enter **Level Mode** to adjust listen gain.
- **Master Volume**: **Volume + / Volume −** drive the SBC's ALSA hardware mixer (`amixer`) with software fallback.
- **Multi-Page Switching**: Assign **Page Prev (`PG -`)** and **Page Next (`PG +`)** keys to cycle across up to 8 pages configured in **Panel Config**.

### Audio & Transport
- **Unicast Default**: Both **TX** and **RX** audio default to **Unicast** UDP RTP so panels work reliably on unmanaged switches without IGMP flooding. Toggle either direction to **Multicast** in **Panel Config**.
- **Optional Audio Encryption**: Leave set to **None** for standard AES67/ST 2110-30 interoperability. On Pi 2 / NanoPi NEO2, **`chacha20-poly1305`** (or software **`aes-128-gcm`**) uses ~2–6% of one core at mono 48 kHz L24. Run `sudo korsak-sbc-setup-venv --with-crypto` to install `cryptography`.

### Quick SBC Install

```bash
sudo apt update
sudo apt install ./dist-packages/korsak-sbc-panel_1.2.4_all.deb
sudo korsak-sbc-setup-venv              # add --with-crypto only if using encryption
sudo nano /etc/systemd/system/korsak-streamdeck.service  # verify User= and audio device
sudo systemctl daemon-reload
sudo systemctl enable --now korsak-streamdeck
journalctl -u korsak-streamdeck -f
```

List detected ALSA/PortAudio devices before editing the service unit:

```bash
/opt/korsak/.venv/bin/python /opt/korsak/korsak_streamdeck.py --list-audio
```

---

## 4. Waveshare ESP32-P4-ETH PoE Panel (240×240 IPS + 4 Buttons)

A compact, single-cable IEEE 802.3af **PoE** hardware panel built around the **Waveshare ESP32-P4-ETH** (dual-core RISC-V 400 MHz, 32 MB PSRAM, hardware AES-128/256 DMA accelerator) and a **240×240 ST7789 IPS SPI display + 4 tactile button module**.

Download the complete ESP-IDF v5.4+ bundle from **Hardware & Code → Waveshare ESP32-P4-ETH PoE + 240×240 IPS Panel** (includes firmware `v1.2.1`, `BUILD_GUIDE_ESP32P4.md`, and the parametric OpenSCAD 3D-printable case `korsak_esp32p4_enclosure.scad`).

![3D-Printed Waveshare ESP32-P4-ETH PoE Enclosure Render](public/docs/images/esp32-p4-enclosure.jpg)

### 3D-Printed Enclosure Overview (`korsak_esp32p4_enclosure.scad`)
- **Dimensions**: `118 × 88 × 40 mm` rounded PLA/PETG shell with a matching `25°` desk tilt stand (`part="front"`, `"back"`, or `"stand"`).
- **Front Faceplate**: Recessed `240×240` ST7789 IPS window (left), centered MEMS mic pinhole above, 5-slot speaker grille below, `2×2` grid of 4 tactile push buttons (right), and optional `7.2 mm` potentiometer bushing in the upper-right corner.
- **Side / Bottom Ports**: Left-wall RJ45 PoE Ethernet cutout, dual bottom USB-C cutouts (debug/power + native OTG headset), and rear PoE ventilation slots.

### Key Hardware Options (Selectable in Panel Config)
- **Audio Mode**:
  - **Built-in Mic & Speaker (`internal-codec`)**: Uses the onboard ES8311 codec, MEMS mic (`MIC1`), and MX1.25 2-pin **8 Ω / 2 W** speaker header.
  - **USB Headset (`usb-headset`)**: Plugs into the native **USB 2.0 OTG** port (`GPIO24` D− / `GPIO25` D+). The LCD backlight is routed to **`GPIO33`** specifically so USB OTG stays conflict-free.
- **4 Freely Configurable Buttons (`GPIO26–29`)**: All four buttons map dynamically to your **Panel Config** layout (`esp32-p4-poe` 2×2 profile) — assign any channel, `Listen-Only`, `Default Talk`, `Default Listen`, `Reply`, `Volume ±`, `Page ±`, `All Mute`, or `SIP Dial`.
- **Optional Analog Volume Pot (`ADC1`)**: Wire a **10 kΩ linear taper potentiometer** between `3V3` and `GND` with the wiper on **`GPIO16` (`ADC1_CH0`)** (and an optional `0.1 µF` cap to `GND`). Spare non-conflicting ADC1 pins are **`GPIO16–19`** (`ADC1_CH0–CH3`). Toggle and pick the pin (`GPIO16–23`) directly inside **Panel Config**.
- **Encryption**: Hardware-accelerated **AES-128-GCM** runs at `< 5%` CPU load on mono 48 kHz L24 audio.
- **OTA Firmware Updates**: Build `firmware.bin`, upload it from **Panel Config → Panel Software & OTA Updates**, and push it to any connected ESP32-P4-ETH over HTTP with SHA-256 verification before flashing and rebooting.

### Wiring Summary

| Function | ESP32-P4-ETH Pin | Notes |
| --- | --- | --- |
| Display SPI (`SCL / MOSI / DC / RST`) | `GPIO20 / 21 / 22 / 23` | Power display from **3.3 V only** |
| Display Backlight (`BLK`) | `GPIO33` | Moved off `GPIO24` to keep USB OTG free |
| **Buttons 1–4** | `GPIO26 / 27 / 28 / 29` | Active-LOW to GND (`INPUT_PULLUP`), configurable in UI |
| **USB Headset** *(opt.)* | `GPIO24` (D−) / `GPIO25` (D+) | Native USB 2.0 OTG port (separate from debug USB-C) |
| **Volume Pot** *(opt.)* | `GPIO16` (`ADC1_CH0`) | 10 kΩ linear pot; spare ADC1: `GPIO17–19` |

*(Reserved board pins — do not reuse: Ethernet EMAC `31/51/52`, onboard ES8311 I2C `7/8` & I2S `9/10/11/12/13`, `PA_EN=53`.)*

---

## 5. Panel Config Layout, Key Types & Auto-Updates

Open **Panel Config** to assign stations, inspect software versions, and edit layouts:

![Panel Config with OTA Updates, Compact Key Panel, Available Buttons Palette and Permanent Routes](public/docs/images/panel-config.svg)

### Redesigned Workspace Order
1. **Top Bar — Endpoint Detection & Panel Software / OTA Updates**: Shows latest SBC script (`v1.2.1`) and ESP32-P4 firmware versions, connected panel versions/status badges, **Upload ESP32 `.bin`**, **Update All**, and per-panel **Update** buttons.
2. **Upper Row — Compact Key Panel (Left) + Available Buttons Palette (Right)**: Drag channels or control keys straight from the scrollable palette onto the grid, swap keys directly, or drag a slot back onto the palette to clear it.
3. **Directly Below — Key Slot / Encoder Inspector**: Configure action, talk mode, label, colour, SIP dial preset, or rotary encoder bindings for the selected key.
4. **Underneath — Permanent Speak & Permanent Listen**: Drop zones for always-talking and always-audible routes.
5. **Bottom — Hardware Bridge JSON**: Live preview and download of `/api/panel-config/:panelId/:profileId`.

### Available Key Actions

| Action | Label | Behaviour |
| --- | --- | --- |
| **Channel** | *(Channel name)* | Talk/listen crosspoint (`Momentary`, `Latch`, `Both`, or `Smart` mode) |
| **Listen-Only** | `LISTEN` | Opens/closes the **reverse incoming crosspoint** (`PROD → DIR` for a panel source, or `4W → panel` for a 4-wire) without opening talkback |
| **Default Talk** | `DEF TALK` | Starts latched **ON** when the panel loads (open talkback) |
| **Default Listen** | `DEF LSTN` | Starts actively **listening** (reverse crosspoint active) when the panel loads |
| **Reply** | `REPLY` | Talks back to the most recent incoming caller |
| **Level Mode / + / −** | `LVL` / `LVL+` / `LVL-` | Adjusts the selected key's crosspoint level |
| **Volume + / −** | `VOL+` / `VOL-` | Drives overall master volume (ALSA `amixer` on SBC, slider on Virtual Panel) |
| **SIP Dial** | `SIP DIAL` | Dials a preset number or opens the numeric keypad |
| **Page Prev / Next** | `PG -` / `PG +` | Cycles between configured panel pages (`1–8`) |
| **All Mute** | `MUTE` | Silences/mutes the panel |

### Multi-Page Configuration
- Every panel defaults to **1 page**. Use the **Pages** selector (`1–8`) in **Panel Config** to add banks, click **`Page 1` … `Page N`** to edit each bank independently, and place **`PG -` / `PG +`** keys on the grid to navigate from hardware or browser panels.

### Permanent Speak & Permanent Listen
- Directly beneath the Key Slot Inspector in **Panel Config**, drag any channel (or pick from the dropdown) into:
  - **Permanent Speak**: Always talking from this panel without holding or latching a key.
  - **Permanent Listen**: Always audible in this panel's headset or speaker.
- Both routes are enforced authoritatively by the server and shown as status chips on Virtual Panels.

### Panel Software & Firmware Auto-Updates (SBC & ESP32-P4)
- Every SBC (`korsak_streamdeck.py`) and ESP32-P4-ETH panel reports its `softwareVersion` during `peer:hello`.
- **SBC Self-Update (`v1.2.1`)**: Click **Update** (or **Update All** for all outdated panels). The panel downloads `/api/panel-updates/sbc/korsak_streamdeck.py`, verifies its **SHA-256** checksum and Python syntax (`py_compile`), saves a `.bak` backup, atomically replaces the script, and restarts automatically.
  - *Existing `v1.2.0` SBC panels*: Install the updated `korsak_streamdeck.py` once to enable in-UI self-updates for all future releases.
- **ESP32-P4 OTA (`v1.2.1`)**: Upload a compiled `firmware.bin` (1 KB–8 MB) with its version label in **Panel Config** (admin `systemOptions` permission), then click **Update** on the panel. The firmware verifies SHA-256 before flashing the OTA partition and rebooting.
- **Access & Integrity**: Triggering updates (`panelTypes`) and uploading binaries (`systemOptions`) require signed-in admin permissions; download URLs sanitize the request `Host` header.

---

## 6. SBC Board Quick Matrix & Debian Packages (`.deb`)

### Prebuilt SBC Panel Package (`v1.2.4` — `libopus0`)
- **`korsak-sbc-panel_1.2.4_all.deb`** — Architecture-independent package for **Raspberry Pi OS** (`armhf`/`arm64`) and **Armbian** (NanoPi NEO2 `arm64`/`armhf`). Declares **`libopus0 (>= 1.3)`** and installs:
  - `/opt/korsak/korsak_streamdeck.py` (`v1.2.4` with circular RX ring buffer, 512/1024 PortAudio fallback, flushed logging, self-update & reverse Listen support) and `korsak-sbc-setup-venv` helper (`--with-crypto` optional)
  - `/etc/systemd/system/korsak-streamdeck.service` (`KORSAK_PANEL_PROFILE=auto` by default)
  - `/etc/udev/rules.d/99-streamdeck.rules` for non-root USB HID access
  - RT/AES67 sysctl tuning (`igmp_max_memberships`, UDP buffers) and bundled docs/images under `/usr/local/share/korsak-sbc-panel/docs/`
- Fresh installs of `korsak-sbc-panel_1.2.4_all.deb` include one-click self-updating from **Panel Config** out of the box. Existing `v1.2.0+` installations can upgrade via `sudo apt install ./korsak-sbc-panel_1.2.4_all.deb` or pull `korsak_streamdeck.py` once from `/api/panel-updates/sbc/korsak_streamdeck.py`.

| Board | Recommended OS | Network & PTP | Safe AES67 Profile | Audio Notes |
| --- | --- | --- | --- | --- |
| **Raspberry Pi 2** | RPiOS Lite 32-bit (`armhf`, Bookworm) | 100 Mbps shared w/ USB 2.0; Software PTP (`-S`) | `1 ms`, 1 mono TX/RX | 3.5 mm jack has **no mic**; use USB headset or I2S HAT |
| **Raspberry Pi 3 / 3B+** | RPiOS Lite 64-bit (`arm64`, Bookworm) | Shared w/ USB 2.0; Software PTP (`-S`) | `1 ms`, 1–2 mono streams | Disable Wi-Fi (`dtoverlay=disable-wifi`) to reduce jitter |
| **Raspberry Pi 4B** | RPiOS Lite 64-bit (`arm64`, Bookworm) | Dedicated GbE; PTP (`-H` or `-S`) | `1 ms` or `0.25 ms` | 3.5 mm jack has **no mic**; use USB or I2S HAT |
| **Raspberry Pi 5** | RPiOS Lite 64-bit (`arm64`, 6.6+) | Dedicated RP1 GbE; **HW PTP (`-H`)** | `0.25 ms` or `1 ms` | **No 3.5 mm jack**; install `python3-lgpio` for GPIO; 5V/5A PSU |
| **NanoPi NEO2** | Armbian Bookworm (`arm64`, 6.x) + `zram` | Dedicated RGMII GbE; Software PTP (`-S`) | `1 ms`, 1 mono/stereo | **Mandatory heatsink**; onboard Mic + Line-Out via `overlays=analog-codec` |

*(For OS prerequisites, engine `.deb` packages, sysctl tuning, `ptp4l`, and troubleshooting steps, see **`USER_MANUAL.md`**.)*
