# Korsak Intercom — Operator & Commissioning Manual

Welcome to **Korsak Intercom**. This manual covers day-to-day console operation, panel commissioning, audio level balancing, role permissions, SBC audio/AES67 setup, and troubleshooting.

---

## Table of Contents

1. [First Sign-In, Access Levels & Panel-Only Port](#1-first-sign-in-access-levels--panel-only-port)
2. [Crosspoint Matrix & Level Mode](#2-crosspoint-matrix--level-mode)
3. [Virtual Panel, Smart Keys & System Audio](#3-virtual-panel-smart-keys--system-audio)
4. [Drag-and-Drop Panel Configuration & SBC Audio / AES67](#4-drag-and-drop-panel-configuration--sbc-audio--aes67)
5. [Audio Meterbridge & Admin Solo Balancing](#5-audio-meterbridge--admin-solo-balancing)
6. [Source DSP & Automatic Echo Cancellation](#6-source-dsp--automatic-echo-cancellation)
7. [Channels, 4-Wire Ports & mDNS Discovery](#7-channels-4-wire-ports--mdns-discovery)
8. [IFB Configuration & 4-Level Priority Ducking](#8-ifb-configuration--4-level-priority-ducking)
9. [AES67, SAP, Ravenna & Network Routing](#9-aes67-sap-ravenna--network-routing)
10. [Saved Configurations & Blank Start](#10-saved-configurations--blank-start)
11. [Access Control, Permission Tick Boxes & LDAP](#11-access-control-permission-tick-boxes--ldap)
12. [Engine Health, Remote Access & System Test](#12-engine-health-remote-access--system-test)
13. [General Options (Ports, HTTPS Certificates & Themes)](#13-general-options-ports-https-certificates--themes)
14. [SBC Commissioning (Pi 2/3/4/5 & NanoPi NEO2) & Troubleshooting](#14-sbc-commissioning-pi-2345--nanopi-neo2--troubleshooting)

---

## 1. First Sign-In, Access Levels & Panel-Only Port

- **Mandatory Login**: On first access, every operator signs in with a username and password. Default seeded credentials (`admin` / `admin`, `config` / `config`, `user` / `user`) require choosing a new password on first login.
- **Role Scope**:
  - **Admin (`admin`)**: Full access across routing, channels, DSP, IFB, Meterbridge (including **Solo** auditioning), Access Control/LDAP, Configurations, and General Options.
  - **Config (`config`)**: Can manage Panel Types & Layouts, Source DSP, IFB Config, Channels & 4-Wire, and Meterbridge gain trims, without access to Crosspoint Routing, Access Control, or System Options.
  - **User (`user`)**: Accesses Virtual Panel operation and Panel Layout customization only.
- **Dedicated Virtual Panel HTTPS Port (`3080`)**: End-user panels run on `https://<server-ip>:3080` (or `/?mode=panel`) separated from the configuration UI. Serving Virtual Panels over **HTTPS** ensures **Windows Chrome and Edge** allow `navigator.mediaDevices` microphone/headset capture across the LAN.

---

## 2. Crosspoint Matrix & Level Mode

The **Crosspoint Matrix** displays every **Source (rows)** routed to every **Destination (columns)**.

- **Open or Adjust a Route**: Click a cell to toggle its mute state or adjust crosspoint gain (`-60 dB` off to `+12 dB`). Active crosspoint talk paths route live WebRTC Opus audio only when unmuted and open in the matrix.
- **Level Mode**: Switch to **Level Mode** to adjust crosspoint gains directly with sliders.
- **Active Talks & IFB Dim**: Open talk paths highlight in red; routes currently ducked by an IFB priority talker show their attenuation badge.

---

## 3. Virtual Panel, Smart Keys & System Audio

Use **Virtual Panel** from any PC, Mac, Linux, iOS, or Android browser over HTTPS.

1. **Select Station & Profile**: Pick your assigned **Panel Port** (e.g., `DIR`, `PROD`, `STAGE`) and switch between **Desktop** and **Mobile** layouts.
2. **Choose PC / Mac / Linux Audio Input & Output**:
   - **USB Headset / Mic**: Low-latency mono voice capture with optional AEC/noise suppression.
   - **System Audio Input Device**: Capture any OS loopback source (PipeWire/PulseAudio Monitor, BlackHole, Windows Stereo Mix).
   - **OS System Audio Capture**: Share system or application audio directly via browser screen/audio capture (`getDisplayMedia`).
   - **Output Device (`setSinkId`)**: Send intercom return audio to a dedicated headset or speaker independently of the OS default output.
3. **Talk Key Modes**:
   - **Momentary**: Hold to talk; release to close.
   - **Latch**: Tap once to stay talking; tap again to close.
   - **Both**: Short tap latches; press-and-hold acts as momentary.
   - **Smart**: Single tap toggles **Latch**; quick double tap toggles **Listen**; hold **> 1 second** acts as **Momentary** talk (closes on release).
   - **Listen-Only**: Mutes/unmutes incoming listen without opening talk.
4. **Incoming Tally & On-Button Meter**: Keys illuminate with an **emerald incoming tally** showing who is currently talking to you, plus a live level bar inside the button when layout space permits.
5. **Reply & Level Mode**: Press **Reply** to answer the last station that called you. Toggle **Level Mode** (or press **Level + / Level -**) to trim individual key levels directly from the panel.

---

## 4. Drag-and-Drop Panel Configuration & SBC Audio / AES67

Open **Panel Config** to build layouts per station and hardware profile (Stream Deck Studio 1U, MK.2, XL, Launchpad Mini MK3, X-Keys XK-24, ESP32-S3, RPi GPIO, Virtual Desktop/Mobile):

- **Drag-and-Drop Palette**: Below the key grid, drag any available **Channel** button or function button (**Level Mode**, **Level +**, **Level -**, **Reply**, **Page Prev**, **Page Next**, **All Mute**) directly onto any key slot.
- **Move, Swap & Clear**: Drag placed buttons between slots on the panel to rearrange/swap them, or drag a button outside the panel grid to clear that slot.
- **SBC & Stream Deck Hardware Audio & AES67 Config**: When configuring a hardware panel station, select the SBC's audio interface preset directly from the web UI (**USB Headset**, **I2S Mic & Amplifier**, **USB Audio Device**, **Internal Codec**, or **Custom ALSA**), enter or pick detected ALSA/PortAudio devices, adjust input/output gains, and configure **AES67 TX/RX multicast addresses, ports, and `ptime`** with automatic server synchronization (`/api/hardware/auto-configure`).

---

## 5. Audio Meterbridge & Admin Solo Balancing

Open **Meterbridge** to inspect all audio entering and leaving the intercom engine at a glance:

- **Incoming Audio to Engine**: Calibrated 24-segment `-60` to `0 dBFS` meters with 1.8 s peak-hold for all Panel Ports, 4-Wire/AES67 inputs, and Program feeds (combining real-time Web Audio `AnalyserNode` voice levels and live engine signal carriers).
- **Balancing Levels Below Incoming Sources**: Directly beneath each incoming meter are:
  - **In Gain slider** (`-60` to `+12 dB`) + `-1 dB` / `0 dB` / `+1 dB` trim buttons for fast level balancing.
  - **Mute** button (`M`) to silence the source entering the matrix.
  - **Solo button (`admin` role only)**: Clicking **Solo** isolates that incoming source into your browser output while muting all other sources so the administrator can listen clearly while setting input gain levels. Click **Clear Solo** (or switch Solo to another channel) when finished.
- **Outgoing Audio from Engine**: Shows the live summed post-matrix signal reaching every Panel return, 4-Wire/AES67 TX send, IFB output (showing `DIM` during ducking), and Partyline/Group bus, along with output trim and mute controls.

---

## 6. Source DSP & Automatic Echo Cancellation

Open **Source DSP** to shape incoming audio per channel (all stages start bypassed and flat `0.0 dB` EQ):

- **HPF / LPF** (`12` or `24 dB/oct`), **4-Band Parametric EQ** with live response curve, **Compressor**, **Brickwall Limiter**, and **Automatic Echo Cancellation (AEC)** (`64`/`128`/`256 ms` tail).

---

## 7. Channels, 4-Wire Ports & mDNS Discovery

Open **Channels & 4-Wire** to add or remove Panel Ports, 4-Wire Ports, Partylines, Groups, and IFBs with zero audio dropout.

- **mDNS / DNS-SD Discovery & Assigning a Port**: Korsak server advertises `_korsak-ctrl._tcp.local` on your configured **Bind Address** (from **General Options**) or primary LAN IP, while hardware panels advertise `_korsak-panel._tcp.local`. In **Panel Config → mDNS / DNS-SD Discovery**, select the desired **Panel Port** in the dropdown next to any discovered panel and click **Assign** to bind it immediately (no reboot needed; the SBC saves its assigned port in `/opt/korsak/assigned_panel.json`), or click **Create Port** to add a new station.

---

## 8. IFB Configuration & 4-Level Priority Ducking

Open **IFB Config** to pair a default feed (program, 4-wire, group, or partyline) with an IFB output, set ducking depth (e.g., `-18 dB`), and assign 4-level priority interrupt rules (`1` Highest to `4` Lowest, `0` = No Duck).

---

## 9. AES67, SAP, Ravenna & Network Routing

- **AES67, SAP & Ravenna**: Configure multicast IP/port, `0.125 / 0.25 / 1 ms` `ptime`, PTPv2 domain, SAP (RFC 2974), Ravenna mDNS/RTSP, AMWA NMOS IS-04 registration, and `bondagit/aes67-linux-daemon` live flow sync.
- **Network Routing**: Scan SAP, Ravenna, and NMOS flows, import external `.sdp` manifests, and patch external network senders onto channel receivers (producing staged IS-05 payloads).

---

## 10. Saved Configurations & Blank Start

Open **Configurations** to save the current matrix, channels, panel layouts, and network settings as a named snapshot, load saved configurations live, export/import `.json` backups, or click **New Blank Configuration** to clear down to a clean starting canvas.

---

## 11. Access Control, Permission Tick Boxes & LDAP

Open **Access Control** (Admin only):

- **Local Users & Custom Permissions**: Create or edit operator accounts and check/uncheck individual permissions (`Operate Virtual Panel`, `Panel Layouts`, `Panel Types`, `Source DSP`, `IFB Config`, `Channels & 4-Wire`, `Routing & Crosspoints`, `AES67`, `Configurations`, `General Options`, `Access Control`). Restrict users to specific allowed Panel Ports as needed.
- **LDAP / LDAPS Directory Integration**: Configure LDAP server URL, Bind DN, search filters, Test Connection, and map LDAP users or groups directly to Korsak roles and permission sets.

---

## 12. Engine Health, Remote Access & System Test

- **Engine Health**: Monitor `1 Hz` CPU usage, `1000 µs` DSP block timing, overload events, and optional debug logging.
- **Remote Access**: Generate expiring QR code & email invites (without embedding passwords) and download turnkey configs for Cloudflare Tunnel, Tailscale, or Caddy + coturn TURN-over-TLS.
- **System Test**: Run live Float32 DSP capacity & jitter benchmarks before deploying on a server or SBC.

---

## 13. General Options (Ports, HTTPS Certificates & Themes)

- **Ports & `.env` Export**: Configure Control HTTP port (`3000`), dedicated Virtual Panel HTTPS port (`3080`), WebSocket path, bind interface, AES67 base port, SAP port (`9875`), and Ravenna RTSP port (`8080`).
- **Virtual Panel TLS Certificate**: Download the auto-generated LAN certificate (`.crt`) or import your organization's custom PEM certificate, private key, and CA chain for warning-free HTTPS panels across Windows, macOS, iOS, and Android.
- **Themes & Restart**: Switch between Broadcast Slate, Obsidian Gallery, Studio Amber, and Daylight Control, or trigger a graceful engine restart.

---

## 14. SBC Commissioning (Pi 2/3/4/5 & NanoPi NEO2) & Troubleshooting

### Quick SBC Commissioning Checklist

- **Raspberry Pi 2 / 3 / 3B+**: Use wired Ethernet + `1 ms` AES67 `ptime` (Ethernet shares the USB 2.0 bus), software PTP (`ptp4l -S`), USB headset or I2S HAT (3.5mm jack has no mic input), and disable onboard Wi-Fi (`dtoverlay=disable-wifi`) for low jitter.
- **Raspberry Pi 4B**: Supports wired GbE independent of USB 3.0, `1 ms` or `0.25 ms` `ptime`, `arm_boost=1`, and USB headset/interface or I2S HAT (3.5mm jack has no mic).
- **Raspberry Pi 5**: Supports full hardware PTPv2 (`ptp4l -H`), **has no 3.5mm analog jack** (use USB or I2S HAT), requires **`python3-lgpio`** for GPIO buttons, needs **5V/5A USB-C PD**, and if building `ravenna-alsa-lkm` kernel modules requires `kernel=kernel8.img` (`4K` pages) in `/boot/firmware/config.txt`.
- **NanoPi NEO2 (Allwinner H5)**: Run **Armbian Bookworm `arm64` (kernel 6.x)** strictly headless with `zram` (512 MB RAM) and a **mandatory heatsink** + solid 5V/2A+ supply. Supports **dedicated RGMII Gigabit Ethernet** (`1 ms` `ptime`, `ptp4l -S`) and an **onboard analog Mic + Line-Out codec** enabled via `overlays=analog-codec` in `/boot/armbianEnv.txt` (`internal-codec` preset in Panel Config).

### Troubleshooting Table

| Symptom | What to Check |
| --- | --- |
| **Windows Chrome/Edge: "Media Devices API not available"** | Open the dedicated **HTTPS** Virtual Panel port (`https://<server-ip>:3080`) instead of plain `http://`, or install the server certificate from **General Options**. |
| **Solo button disabled on Meterbridge** | Solo auditioning is restricted to the **`admin`** role. Verify you are signed in as an Admin user. |
| **SBC AES67 TX/RX packets stutter or drop** | Switch off Wi-Fi to wired Ethernet, lock `ptime` to `1 ms` (especially Pi 2/3/NanoPi), set CPU governor to `performance`, disable EEE, and raise `net.ipv4.igmp_max_memberships=128`. |
| **No mic audio on Pi 2/3/4/5 analog jack** | Raspberry Pi 2/3/4 have output-only 3.5mm jacks and Pi 5 has none. Select **USB Headset**, **USB Audio Device**, or **I2S Mic & Amp** in **Panel Config**. |
| **No audio on NanoPi NEO2 onboard codec** | Add `overlays=analog-codec` to `/boot/armbianEnv.txt`, reboot, select **`internal-codec`** in **Panel Config**, and unmute `Line Out` / `Mic1 Boost` in `alsamixer`. |
| **Pi 5 GPIO panel fails to start** | Install `sudo apt install -y python3-lgpio` so `gpiozero` talks to the RP1 GPIO controller. |
| **SBC logs `Connect call failed ('127.0.0.1', 3000)`** | Re-download the latest `korsak_streamdeck.py` (adds `avahi-browse` fallback and filters loopback addresses), verify **General Options → Bind Address** is set to the server's LAN IP (not `127.0.0.1`), or set `KORSAK_WS_URL=ws://<server-ip>:3000/ws` and `KORSAK_HTTP_URL=http://<server-ip>:3000` on the SBC. |
| **SBC logs `[SSL: WRONG_VERSION_NUMBER]`** | Control port `3000` uses plain **`ws://`**, not `wss://` (only the browser Virtual Panel port `3080` uses HTTPS/WSS). Update to the latest server + `korsak_streamdeck.py`, which now advertises `tls=0` for port `3000` and auto-falls back from `wss://` to `ws://`. |
| **Stream Deck MK.2 only shows the Elgato logo** | The keys remain at the default logo until `korsak_streamdeck.py` connects to the WebSocket. Update to the latest script (now draws `INIT`/`DISCOVER`/`CONNECT` status tiles immediately) and check `journalctl -u korsak-streamdeck -f`. |
| **SBC logs `Sign in required.` or `not authorized yet`** | **No password is required on the Pi** once authorized: in the web console open **Panel Config → mDNS / DNS-SD Discovery**, pick the target **Panel Port**, and click **Assign** (grants talk/listen-only access immediately). Alternatively, set `KORSAK_USERNAME` and `KORSAK_PASSWORD` (or `KORSAK_TOKEN`) in `/etc/systemd/system/korsak-streamdeck.service`. |
| **How do I install `korsak-streamdeck.service`?** | Run `sudo cp /opt/korsak/korsak-streamdeck.service /etc/systemd/system/`, edit `User=` to match your Pi username (e.g., `pi`), then run `sudo systemctl daemon-reload && sudo systemctl enable --now korsak-streamdeck`. Follow logs with `journalctl -u korsak-streamdeck -f` and run `sudo systemctl restart korsak-streamdeck` after updating the script. |
| **Multiple SBC panels all appear as Director (`dir`)** | Set a unique `KORSAK_PANEL_ID` per SBC (defaults to `sbc-<hostname>`), then use **Panel Config → mDNS / DNS-SD Discovery** to pick each panel's target **Panel Port** and click **Assign**. |
| **USB headset (e.g., card 2 / `Seri`) has no audio or Meterbridge is flat** | Re-download the latest `korsak_streamdeck.py` (fixes ALSA `/proc/asound/cards` parsing and sends live `audio:level` telemetry to the Meterbridge). Confirm via `--list-audio`, make sure a crosspoint route is open and unmuted between the Virtual Panel (mic active) and the Pi 2 port, and check `GET /api/aes67-bridge/status` on the server. |
| **Two-way WebRTC audio silent on one side** | Confirm the station's microphone toggle is active, check crosspoint cell unmuted/open in **Crosspoint Matrix**, and confirm `inputGainDb` / `outputGainDb` on **Meterbridge**. |
