# Korsak Intercom — Operator User Manual

Welcome to **Korsak Intercom**. This manual explains how to operate every screen of the live broadcast intercom console, from daily talk/listen workflows and IFB ducking to DSP tuning, remote panel setup, and maintenance.

---

## Table of Contents

1. [Getting Started & Navigation](#1-getting-started--navigation)
2. [Crosspoint Matrix & Level Mode](#2-crosspoint-matrix--level-mode)
3. [Virtual Panel & Reply Button](#3-virtual-panel--reply-button)
4. [Panel Configuration (Hardware & Virtual)](#4-panel-configuration-hardware--virtual)
5. [Channels, Partyline, Groups & 4-Wire Ports](#5-channels-partyline-groups--4-wire-ports)
6. [IFB Configuration & 4-Level Priority Ducking](#6-ifb-configuration--4-level-priority-ducking)
7. [Source DSP & Automatic Echo Cancellation](#7-source-dsp--automatic-echo-cancellation)
8. [Engine Health, Overload Log & Debug Logging](#8-engine-health-overload-log--debug-logging)
9. [AES67, SAP & Ravenna Streams](#9-aes67-sap--ravenna-streams)
10. [Remote Access, Passwords & QR / Email Invites](#10-remote-access-passwords--qr--email-invites)
11. [Hardware Controllers & Codebases](#11-hardware-controllers--codebases)
12. [System Capacity Test](#12-system-capacity-test)
13. [General Options (Ports, Themes & Restart)](#13-general-options-ports-themes--restart)
14. [Quick Troubleshooting](#14-quick-troubleshooting)

---

## 1. Getting Started & Navigation

- The **left sidebar** gives one-click access to every console tool. At the bottom, you can monitor live **Matrix Sync**, **Graph Revision**, **Sample Clock (48 kHz)**, **Connected Panels**, and compact **Host CPU** / **1 ms Block** meters. Click the CPU/block meter at any time to jump straight to **Engine Health**.
- The **top bar** shows your current location and a persistent **Add Channel** button so you can add stations, 4-wire ports, partylines, groups, or IFBs live without dropping audio.
- On smaller screens, tap the menu icon in the top-left corner to open or close the navigation drawer.

---

## 2. Crosspoint Matrix & Level Mode

The **Crosspoint Matrix** displays every **Source (rows)** routed to every **Destination (columns)**.

- **Open or adjust a route**: Click any intersection cell to toggle its mute state or adjust its gain in dB (`-60 dB` off to `+12 dB`).
- **Level Mode**: Switch to **Level Mode** when you want to trim individual crosspoint levels smoothly with sliders instead of toggling talk/mute.
- **Active Talks**: Live talk paths highlight in red so you can spot open mics immediately.
- **Dim / Duck indicator**: When an IFB priority talker interrupts a program or lower-priority feed, the dimmed route clearly shows its attenuated status.
- **Top Metrics**: Watch **Active Channels**, **Open Crosspoints**, **Active Talks**, and **Audio Dropout Samples** (always `0` during live channel adds/removes thanks to lock-free matrix swapping).

---

## 3. Virtual Panel & Reply Button

Use **Virtual Panel** from any PC, Mac, Linux, iOS, or Android browser to join the intercom using WebRTC Opus audio.

1. **Choose your station**: Select your assigned **Panel Port** (for example, `DIR`, `PROD`, or `SM`) at the top of the panel.
2. **Enable microphone & audio**: Toggle the microphone button to start live browser audio, and adjust your **Opus bitrate** if working on a constrained mobile or remote network.
3. **Talk & Listen keys**:
   - **Momentary**: Hold to talk; release to close.
   - **Latch**: Tap once to stay talking; tap again to close.
   - **Both**: Short tap latches; press-and-hold acts as momentary.
   - **Listen-Only**: Monitor a feed without opening a talk path.
4. **Level Mode**: Toggle **Level Mode** on the panel to adjust incoming/outgoing crosspoint levels directly on your keys or rotary encoders.
5. **Reply Button**: Press **Reply** to talk back immediately to the last person (or partyline/group talker) who called your station.
6. **Customize Keys**: Click **Configure Layout** to jump straight to **Panel Config** for the current station.

---

## 4. Panel Configuration (Hardware & Virtual)

Open **Panel Config** to customize physical and virtual button layouts.

1. **Select a Station** (e.g., Director, Producer) and a **Hardware / Virtual Profile**:
   - Virtual Desktop / Virtual Mobile
   - Stream Deck Studio 1U (16×2 keys + 2 rotary encoders)
   - Stream Deck MK.2 (5×3) / Stream Deck XL (8×4)
   - Novation Launchpad Mini MK3 (8×8 RGB + side rails)
   - X-Keys XK-24 (4×6)
   - ESP32-S3 Custom Desktop / Beltpack (3×2 + OLED + EC11)
   - Raspberry Pi Zero 2 W GPIO (4×2 arcade buttons)
2. **Auto-Detect Endpoint**: Use the detect action to inspect your browser platform or attached WebHID/WebMIDI hardware and jump to the matching profile.
3. **Edit Slots**: Click any key slot on the physical preview grid to assign a target channel, action (`channel`, `level-mode`, `reply`, `page-next`, `page-prev`, `all-mute`, or `empty`), key mode, custom label, or color.
4. **Rotary Encoders**: On profiles with physical encoders (such as Stream Deck Studio 1U or ESP32-S3), assign each dial to level trim, master volume, or page cycling.
5. **Reset**: Restore any profile back to factory defaults with one click without affecting other profiles on the same station.

---

## 5. Channels, Partyline, Groups & 4-Wire Ports

Open **Channels & 4-Wire** to add, inspect, or remove ports without interrupting live audio.

Korsak separates ports into three clear classes:

- **Panel Ports**: Operator stations with a virtual or hardware control panel (talk/listen keys, Reply, Level Mode).
- **4-Wire Ports**: Audio-only endpoints with no control panel (camera CCUs, RF base stations, studio speakers, telephone hybrids, program feeds, or external AES67 devices).
- **Internal Buses**:
  - **Partyline (Many-to-Many)**: Everyone in the bus can hear and talk to everyone else.
  - **Group (Point-to-Many)**: One talker calls all members simultaneously.
  - **IFB (Interruptible Foldback)**: Program/default feed interrupted by priority talkers.

To add a 4-wire or panel quickly, use the quick-add controls on the **Channels & 4-Wire** page or click **Add Channel** in the top bar.

---

## 6. IFB Configuration & 4-Level Priority Ducking

Open **IFB Config** for a focused view of every talent/interruptible foldback channel.

1. **Pick or create an IFB channel**: Select an existing IFB output or turn/create a channel for talent foldback.
2. **Choose the Default Audio Feed**: Pick what the listener hears when nobody is interrupting — this can be a **program port**, **4-wire port**, **group bus**, or **partyline bus**.
3. **Set Ducking Depth**: Choose how far the default feed dips (for example, `-18 dB`) when interrupted.
4. **Assign Source Priority Levels (0–4)**:
   - **0 — No Duck (Default)**: Source does not duck the IFB feed unless explicitly assigned.
   - **1 — Priority 1 (Highest)**: Interrupts and ducks sources at levels 2, 3, and 4 (e.g., Director).
   - **2 — Priority 2**: Ducks levels 3 and 4 (e.g., Producer).
   - **3 — Priority 3**: Ducks level 4 (e.g., Floor Manager).
   - **4 — Priority 4 (Lowest)**: Ducks only the default program feed.
5. **Test Live**: Use the talk toggle controls right on the page to verify ducking behavior immediately.

---

## 7. Source DSP & Automatic Echo Cancellation

Open **Source DSP** to shape incoming audio on any channel. Every channel starts **clean, bypassed, and flat (`0.0 dB` EQ)** so audio is untouched until you enable a stage.

1. Select a **Source Channel**.
2. Enable only the stages you need:
   - **HPF (High-Pass Filter)**: Cut desk rumble, HVAC hum, and plosives (`20–400 Hz`, `12` or `24 dB/oct`).
   - **LPF (Low-Pass Filter)**: Tame high-frequency hiss or RF noise (`2–20 kHz`, `12` or `24 dB/oct`).
   - **4-Band Parametric EQ**: Low shelf, Low-Mid, High-Mid, and High shelf with a live SVG frequency response curve.
   - **Compressor**: Smooth loud shouts and quiet whispers (threshold, ratio, attack, release, makeup gain).
   - **Limiter**: Catch sudden peaks with a brickwall ceiling (`-12` to `0 dB`).
   - **Automatic Echo Cancellation (AEC)**: Enable when using an open speaker + microphone to avoid loop feedback. Choose tail length (`64`, `128`, or `256 ms`), suppression depth, and an optional reference channel.
3. **Reset to Flat**: Click **Reset DSP** to bypass all stages and return EQ bands to `0.0 dB`.

*Tip*: Active DSP stages apply live to browser microphone audio inside the **Virtual Panel**.

---

## 8. Engine Health, Overload Log & Debug Logging

Open **Engine Health** to make sure your machine is keeping up with real-time audio deadlines.

- **Host CPU Meter**: Real OS CPU usage updated every second.
- **Audio Block Deadline Meter**: Shows average and peak DSP processing time against the `1000 µs` (1 ms) block budget at 48 kHz:
  - **Green (`< 700 µs`)**: On time with safe headroom.
  - **Amber (`700–999 µs`)**: Warning — approaching deadline.
  - **Red (`>= 1000 µs`)**: Overload — block exceeded real-time budget.
- **History Chart**: Tracks recent CPU, block time, and spike excursions.
- **Processing Overload Log**: Keeps a timestamped record of every warning or overload event. Click **Run DSP Stress Burst** to test overload alerting safely.
- **Debug Logging (Optional)**: Toggle **Debug Logging** on when diagnosing routing, DSP, or hardware bridge events. Leave it off during normal broadcasts to keep logs quiet.

---

## 9. AES67, SAP, Ravenna, NMOS & Network Audio Routing

Open **AES67, SAP & Ravenna** to connect Korsak to third-party AoIP consoles, Dante/AES67 interfaces, and stageboxes:

- Every AES67 channel supports **SAP (RFC 2974)**, **Ravenna (mDNS/DNS-SD + HTTP/RTSP)**, and **AMWA NMOS IS-04** announcements with per-flow toggles.
- Configure your **NMOS Registration Server** URL (and optional Query API URL), API version (`v1.3` or `v1.2`), node label, and click **Register Flows & Receivers** to publish Node, Device, Sources, Flows, Senders, and Receivers. Use **Heartbeat** and **Deregister** as needed, or inspect/download the **NMOS IS-04** JSON bundle directly.
- Download **`.sdp` files** or **Avahi `.service` XML** files for manual Linux or third-party receiver import.

Open **Network Routing** to patch incoming audio streams to any channel input:

1. Click **Scan Flows** to list all discovered **SAP**, **Ravenna**, and **NMOS** flows (plus live senders from your configured NMOS Query server, when reachable).
2. Filter by protocol (**All**, **SAP**, **Ravenna**, **NMOS**) or search by name/multicast address.
3. Click **Import Flow / SDP** to add external streams manually by multicast IP/port or pasted SDP text.
4. Select a flow on the left and click **Patch Input** next to any channel receiver on the right. Korsak records the patch and displays the exact **AMWA IS-05** staged connection JSON below. Click **Unpatch** to clear an input.

---

## 10. Remote Access, Passwords & QR / Email Invites

Open **Remote Access** to bring off-site crew members onto the intercom securely.

1. **Create User Accounts**: Add a username, strong password (`8+` characters), display name, role (`operator` or `admin`), and allowed panel stations. Passwords are stored as salted `scrypt` hashes and never returned in API responses.
2. **Require Authentication & Encryption**:
   - Turn on **Require Username & Password** before allowing external crew access.
   - Turn on **Require Encrypted External Links** to block plaintext HTTP sign-ins outside localhost.
3. **Choose a Firewall Traversal Mode**:
   - **Cloudflare Tunnel**: Zero open inbound router ports; automatic HTTPS/WSS.
   - **Tailscale Mesh VPN**: Private encrypted overlay network with no public endpoint.
   - **Direct TLS + coturn TURN**: Automatic Let's Encrypt HTTPS plus TCP/TLS port 443 fallback for locked-down venues.
4. **Invite Off-Site Users**:
   - Select their station, link expiry (`1h`, `24h`, or `7d`), optional username hint, and email.
   - Share via **QR Code** (scan on iOS/Android), **Copy Link**, or **Send Email Invite**. Plaintext passwords are never embedded inside links or QR codes.

---

## 11. Hardware Controllers & Codebases

Open **Hardware & Code** to inspect and download ready-to-run bridge scripts for low-cost hardware panels:

- Stream Deck Studio 1U / MK.2 / XL (`korsak_streamdeck.py`)
- Novation Launchpad Mini MK3 (`korsak_launchpad.py`)
- X-Keys XK-24 / XK-60 (`korsak_xkeys.py`)
- ESP32-S3 Custom Desktop / Beltpack (`src/main.cpp`)
- Raspberry Pi Zero 2 W GPIO + Arcade Buttons (`korsak_gpio.py`)
- Bitfocus Companion integration (`companion-actions.json`)

See **`README.md`** for exact Linux package, udev, and `systemd` installation commands.

---

## 12. System Capacity Test

Open **System Test** before deploying on a new Linux box or Raspberry Pi.

- Choose your matrix size and iteration count, then click **Run System Test**.
- Korsak runs a real Float32 `48 kHz / 48-sample` DSP loop on the host CPU and reports `avg`, `p95`, `p99`, `max` block time, scheduling jitter, recommended `ptime`, **Max 4-Wire AES67 Ports**, and **Max Opus Virtual Panels** using a conservative 60% single-core ceiling.

---

## 13. General Options (Ports, Themes & Restart)

Open **General Options** to manage system-wide preferences:

- **WebSocket & Control Ports**: View and configure the HTTP/control port, WebSocket port, WebSocket endpoint path, bind interface, AES67 base RTP port, SAP port (`9875`), and Ravenna RTSP port (`8080`). Click **Save Port Settings** to validate and store, or **Download .env Config** to export `korsak-runtime.env` for standalone Linux deployments. *(The hosted preview always keeps port `3000` active.)*
- **User Interface Themes**: Switch live between:
  - **Broadcast Slate** (default dark slate)
  - **Obsidian Gallery** (ultra-dark matte black)
  - **Studio Amber** (warm tungsten charcoal)
  - **Daylight Control** (bright high-contrast light mode)
- **Restart Intercom Engine**: Resets volatile talk tallies, restarts the telemetry loop, and cleanly asks connected panels to reconnect while preserving all channels, crosspoints, DSP chains, and panel layouts. Keep **Require confirmation before restarting** enabled during live shows.
- **Active Security Safeguards**: Summarizes the live input validation, WebSocket rate/size limits, auth protection, and safe output escaping active on the server.

---

## 14. Quick Troubleshooting

| Symptom | What to Check |
| --- | --- |
| **No microphone audio on Virtual Panel** | Confirm browser mic permission is allowed, mic toggle is active, and you are on `https://` or `localhost`. |
| **Feedback loop / echo on open speaker** | Enable **AEC** for that station in **Source DSP**, or switch to a closed-back USB headset. |
| **IFB does not duck when someone talks** | Open **IFB Config**, confirm the talker's priority is `1–4` (not `0 — No Duck`), and verify the default feed is assigned. |
| **External panel cannot sign in** | Check **Remote Access**: ensure **Require Encrypted External Links** matches your `https://` tunnel URL and the user account has the right station access. |
| **Audio spikes / red 1 ms block meter** | Open **Engine Health**, check **Processing Overload Log**, disable unused AEC/DSP stages, or run **System Test** to verify host headroom. |
| **Panels stuck after network hiccup** | Open **General Options** and click **Restart Intercom Engine** to cleanly reset talk tallies and reconnect clients. |
| **Hardware controller not detected** | Verify the USB cable and Linux `udev` rules from **README.md**, or pick the profile manually in **Panel Config**. |
