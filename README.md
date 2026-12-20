# Korsak Intercom — Linux Broadcast Intercom Engine

Korsak is a Linux broadcast intercom engine and control plane modeled after **Riedel Artist** and **Unity Intercom**. It features a **variable-level crosspoint matrix** (`-∞` to `+12 dB`), **dynamic channel addition/removal with zero audio dropout** (lock-free atomic RCU graph swaps), explicit separation of **Panel Ports** vs **4-Wire Audio Ports**, **AES67** flows with **both SAP (RFC 2974) and Ravenna (mDNS/DNS-SD + RTSP)** announcements, **Opus virtual panels** for PC/Mac/Linux/iOS/Android, low-cost hardware controller daemons, and a **System Capacity & Jitter Benchmark** tool.

---

## 1. Architecture Overview

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Core DSP Engine** (`korsak-engine`) | C++20, `PREEMPT_RT`, PipeWire/ALSA, `SCHED_FIFO` | Lock-free RCU variable-level crosspoint matrix (`48 kHz`, `48-sample / 1 ms` blocks) |
| **AES67 + Discovery** | RTP L24/48kHz, PTPv2 IEEE 1588, **SAP (RFC 2974)**, **Ravenna (Avahi mDNS/RTSP)** | Interoperates with Dante, Ravenna, Riedel Bolero, Q-SYS, Lawo, PipeWire, and GStreamer |
| **Virtual Panels Gateway** | WebRTC **Opus** (`16–64 kbps`, `20 ms`, in-band FEC) + WebSocket control | Reliable low-latency comms on PC, Mac, Linux, iOS, and Android without multicast |
| **Control Plane & UI** | Express + `ws` authoritative state server + React console | Live matrix editing, Level Mode, Reply-to-last-caller, 4-Wire manager, System Test |
| **Hardware Surfaces** | Stream Deck Studio 1U, SBC + Stream Deck MK.2/XL, Launchpad, X-Keys, ESP32-S3, RPi GPIO | Tactile control with local mic/speaker or class-compliant USB headset |

### Port Types: Panel Ports vs 4-Wire Ports vs Buses

- **Panel Port (`panel-port`)**: Has an associated control surface (Virtual Panel on PC/Mac/Linux/iOS/Android, Stream Deck Studio 1U, X-Keys, Launchpad, ESP32-S3, or RPi GPIO). Features talk/listen keys, **Level Mode**, and a **Reply** button tracking the last incoming caller.
- **4-Wire Port (`four-wire`)**: Audio-only bidirectional endpoint with **no control panel** (camera beltpacks, OB truck tie-lines, UHF radio gateways, telephone hybrids, program feeds `PGM-1`, and `IFB-1` earpieces). Add or remove them instantly in **Channels & 4-Wire → Quick Add 4-Wire Port**.
- **Routing Bus (`bus`)**: Internal DSP mixing nodes:
  - **Partyline / Conference (Many-to-Many)**: Automatic **N-1 mix-minus** so callers never hear their own echo.
  - **Group Page (Point-to-Many)**: One announcement crosspoint fanning out to multiple members.

---

## 2. Quick Start (Web Console & Signaling Server)

```bash
npm install
npm run dev
# Opens http://localhost:3000 with Express + WebSocket (/ws) + live Virtual Panel & System Test
```

To build for production:

```bash
npm run build
NODE_ENV=production node server.ts
```

---

## 3. Linux Core Engine Setup (Debian / Ubuntu Server)

### 3.1 Install dependencies

```bash
sudo apt update
sudo apt install -y build-essential cmake pkg-config git \
  libpipewire-0.3-dev libopus-dev avahi-daemon avahi-utils \
  linuxptp pipewire wireplumber python3-venv python3-pip
```

### 3.2 Recommended Real-Time Kernel & PTPv2 Clock Setup

For sub-millisecond AES67 reliability on dedicated hardware:

```bash
# Optional PREEMPT_RT kernel (Debian 12+)
sudo apt install -y linux-image-rt-amd64

# Allow the intercom user real-time thread priority and locked memory
sudo tee /etc/security/limits.d/99-korsak.conf <<'EOF'
@audio   -  rtprio     95
@audio   -  memlock    unlimited
intercom -  rtprio     95
intercom -  memlock    unlimited
EOF

# Sync Linux system clock to the studio PTPv2 Grandmaster (domain 0)
sudo ptp4l -i eth0 -m -s -S &   # use -H instead of -S if NIC supports hardware timestamping
sudo phc2sys -s eth0 -c CLOCK_REALTIME -O 0 -m &
```

### 3.3 Build `korsak-engine` (C++20)

Download the source files from **Hardware & Code → Korsak Linux Core Engine (C++20)** (or `/api/download/linux-engine/...`), then:

```bash
mkdir -p build && cd build
cmake -DCMAKE_BUILD_TYPE=Release ..
make -j$(nproc)
sudo chrt -f 90 ./korsak-engine
```

### 3.4 Install PipeWire AES67 Config

Copy `pipewire-aes67.conf` into `/etc/pipewire/pipewire.conf.d/10-korsak-aes67.conf` and restart PipeWire:

```bash
systemctl --user restart pipewire wireplumber
```

---

## 4. AES67 Flows: Both SAP & Ravenna Announcements

Every AES67 4-wire flow simultaneously supports two broadcast discovery standards:

### 4.1 SAP Announcements (RFC 2974)
- **Multicast**: `239.255.255.255:9875` (UDP, TTL 32)
- **Payload**: Uncompressed `application/sdp` describing `L24/48000`, `1 ms` ptime, and IEEE 1588-2008 PTPv2 reference clock.
- **Compatible Receivers**: Dante Controller (AES67 mode), Q-SYS, Biamp, PipeWire, VLC, GStreamer.
- **Inspect live**: `GET /api/sap/<channelId>` or `tcpdump -i eth0 -n udp port 9875 -X`.

### 4.2 Ravenna Announcements (mDNS / DNS-SD + RTSP)
- **Multicast**: `224.0.0.251:5353` via Avahi daemon
- **Service Type**: `_rtsp._tcp.local` with subtype `_ravenna_session._sub._rtsp._tcp.local`
- **RTSP URI**: `rtsp://<host-ip>:8080/by-name/<LABEL>`
- **Compatible Receivers**: Riedel Bolero / Artist, Lawo, Merging Technologies Horus/Hapi/Anubis.
- **Install Avahi service file on Linux**:
  ```bash
  curl http://<engine-ip>:3000/api/ravenna/avahi/cam1 -o /etc/avahi/services/korsak-cam1.service
  sudo systemctl reload avahi-daemon
  avahi-browse -rt _rtsp._tcp
  ```
- **Inspect directory JSON**: `GET /api/ravenna/sessions`.

### 4.3 Quick GStreamer Audio Monitor Test

```bash
gst-launch-1.0 udpsrc multicast-group=239.69.1.11 port=5004 \
  caps="application/x-rtp,media=audio,clock-rate=48000,encoding-name=L24,payload=97" \
  ! rtpL24depay ! audioconvert ! autoaudiosink sync=false
```

---

## 5. Virtual Panels (PC, Mac, Linux, iOS & Android)

Virtual panels use **Opus over WebRTC** (`16–64 kbps`, `20 ms`, in-band FEC) rather than AES67 multicast so they work seamlessly across Wi-Fi, VPNs, and cellular networks:

1. Open `https://<engine-ip>:3000` on any desktop or mobile browser (use HTTPS or `localhost` for microphone permission).
2. Switch to **Virtual Panel**.
3. Pick your **Panel Port** (`DIR`, `PROD`, `STAGE` — 4-Wire ports intentionally do not appear as station choices).
4. Choose **Desktop (PC/Mac/Linux)** or **Mobile (iOS/Android)** layout.
5. Click **Enable Mic / Headset** and select either your **built-in mic/speaker** or **USB headset**.
6. Use **Opus Bitrate** (`16 kbps` for cellular, `24 kbps` for Wi-Fi mobile, `32–64 kbps` for studio).
7. Press **Level Mode** to vary per-crosspoint gain directly on each key (`-∞` to `+12 dB`).
8. Press **Reply** to instantly talk back to the last person who called your channel.

*(Tip: Open a second browser tab pointing to another Panel Port to talk live with real Opus WebRTC audio.)*

---

## 6. Installing & Setting Up Hardware Control Surfaces

All controllers connect over WebSocket (`ws://<engine-ip>:3000/ws`) and pair with either a **local microphone + speaker** or a **class-compliant USB headset**.

### 6.1 Elgato Stream Deck Studio 1U (Rackmount) or SBC + Stream Deck MK.2 / XL
- **Hardware**: Stream Deck Studio 1U (PoE, 32 keys + 2 rotary encoders) OR Raspberry Pi 4/5 + Stream Deck MK.2/XL.
- **Setup**:
  ```bash
  sudo apt install -y libusb-1.0-0-dev libhidapi-libusb0 libportaudio2 python3-venv
  python3 -m venv /opt/korsak/.venv
  /opt/korsak/.venv/bin/pip install streamdeck websockets pillow sounddevice numpy
  # Copy korsak_streamdeck.py -> /opt/korsak/korsak_streamdeck.py
  # Configure KORSAK_WS_URL, KORSAK_CHANNEL_ID, KORSAK_AUDIO_IN/OUT in korsak-streamdeck.service
  sudo cp korsak-streamdeck.service /etc/systemd/system/
  sudo systemctl enable --now korsak-streamdeck
  ```
- **Udev rule** (non-root USB access on Linux):
  ```bash
  echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0fd9", MODE="0666"' | sudo tee /etc/udev/rules.d/99-streamdeck.rules
  sudo udevadm control --reload-rules && sudo udevadm trigger
  ```

### 6.2 Novation Launchpad Mini MK3 / Akai APC Mini (USB MIDI, ~$79–$109)
```bash
pip install mido python-rtmidi websockets
export KORSAK_WS_URL=ws://10.20.0.10:3000/ws
export KORSAK_CHANNEL_ID=prod
python3 korsak_launchpad.py
```
Top row = Talk keys (red = talk, green = listen, yellow = Level Mode). Side pads toggle Level Mode and Reply.

### 6.3 P.I. Engineering X-Keys XK-24 / XK-60 (USB HID, ~$149–$299)
```bash
pip install hidapi websockets
echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="05f3", MODE="0666"' | sudo tee /etc/udev/rules.d/99-xkeys.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
python3 korsak_xkeys.py
```
Dual Red/Blue LEDs show active talk vs assigned key; key 24 acts as the Reply pushbutton.

### 6.4 ESP32-S3 Custom Desktop / Beltpack ($22–$38 BOM)
- **Parts**: ESP32-S3 DevKitC (or PoE W5500 board), INMP441 I2S MEMS mic, MAX98357A I2S speaker amp (or TRRS headset jack), EC11 rotary encoder (Level Mode), 4–6 Cherry MX switches, 1 red Reply LED.
- **Flash**: Open `src/main.cpp` in PlatformIO, install `WebSockets` and `ArduinoJson`, set `WIFI_SSID`, `WIFI_PASS`, `KORSAK_HOST`, and `MY_CHANNEL`, then upload via USB-C.

### 6.5 Raspberry Pi Zero 2 W GPIO + Arcade Buttons ($38–$55)
```bash
pip install gpiozero websockets
# Wire illuminated momentary arcade buttons to GPIO 17, 27, 22, 23 (Talk), 24 (Reply), 25 (Reply LED)
# Plug in any class-compliant USB headset
python3 korsak_gpio.py
```

### 6.6 Bitfocus Companion / Generic REST & WebSocket Bridge ($0)
Use the included `companion-actions.json` with Companion's Generic HTTP/WebSocket module to bind Loupedeck, iPad Touch Portal, ATEM, vMix, or QLab cues directly to Korsak talks, crosspoint dB gains, and dynamic channel creation.

---

## 7. Running the System Capacity & Jitter Test

Use the benchmark tool to measure real host performance and calculate safe maximum channel counts (targeting a 60% single-core RT audio ceiling per `1000 µs` AES67 block):

1. **Inside the Web Console**: Open **System Test** and click **Run System Test** to execute a live Float32 `48 kHz / 48-sample` DSP benchmark on the host running Korsak.
2. **CLI Python Test** (zero dependencies on any target Linux box or Raspberry Pi):
   ```bash
   python3 korsak_bench.py --channels 64 --blocks 2000
   ```
3. **Native C++20 `PREEMPT_RT` Test** (most accurate measurement):
   ```bash
   g++ -O3 -std=c++20 -march=native korsak_bench.cpp -o korsak-bench -pthread
   sudo chrt -f 90 ./korsak-bench --channels 128 --blocks 5000
   ```

The benchmark reports `avg`, `p95`, `p99`, `max` block time, scheduling jitter, recommended AES67 `ptime` (`0.25 ms` vs `1.0 ms`), **Max 4-Wire AES67 Ports**, and **Max Opus Virtual Panels**.

---

## 8. HTTP & WebSocket API Reference

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/ws` | WebSocket | Live state sync, talk tally, Reply history, Level Mode, WebRTC Opus SDP/ICE relay |
| `/api/state` | GET | Full authoritative intercom state snapshot |
| `/api/sdp/:channelId` | GET | Download RFC 4566 AES67 `.sdp` file |
| `/api/sap/:channelId` | GET | Inspect RFC 2974 SAP multicast announcement packet |
| `/api/ravenna/sessions` | GET | Ravenna HTTP/RTSP session directory JSON |
| `/api/ravenna/avahi/:channelId` | GET | Download Avahi `.service` XML for mDNS/DNS-SD |
| `/api/nmos/config` | GET / PUT | Configure AMWA NMOS IS-04 registration/query server URLs, version, and node label |
| `/api/nmos/resources` | GET | Full NMOS IS-04 JSON bundle (Node, Device, Sources, Flows, Senders, Receivers) |
| `/api/nmos/register` | POST / DELETE | Register or deregister active senders and receivers with the NMOS registry |
| `/api/nmos/heartbeat` | POST | Send an IS-04 node health heartbeat to the configured registry |
| `/api/routing/flows` | GET | Scan and list SAP, Ravenna, and NMOS flows (plus imported external flows) |
| `/api/routing/manual-flow` | POST / DELETE | Import or remove an external flow by multicast IP or pasted SDP |
| `/api/routing/patch` | POST | Patch a discovered SAP, Ravenna, or NMOS flow into a channel input (builds IS-05 payload) |
| `/api/routing/unpatch` | POST | Clear a patched network input from a channel |
| `/api/benchmark` | POST | Run live DSP capacity & jitter test (`{ matrixSize, iterations }`) |
| `/api/codebases` | GET | Manifest of all downloadable engine & controller bundles |
| `/api/download/:bundleId/:filename` | GET | Download any source file directly |
| `/api/readme` | GET | Raw `README.md` documentation |
| `/api/manual` | GET | Raw `USER_MANUAL.md` operator user manual |
| `/api/panel-config/:panelId` | GET | Active layout & encoder config for a panel station |
| `/api/panel-config/:panelId/:profileId` | GET | Layout config for a specific hardware or virtual profile |
| `/api/engine/health` | GET | Live 1 Hz host CPU, 1 ms DSP block timing, overload log, and debug log |
| `/api/engine/debug` | PUT | Enable or disable verbose debug logging (auth-protected when enabled) |
| `/api/engine/logs/clear` | POST | Clear overload and/or debug logs (auth-protected when enabled) |
| `/api/engine/stress` | POST | Run a Float32 DSP burst to verify deadline monitoring and overload logging |
| `/api/general-settings` | GET / PUT | Read or update WebSocket/control ports, bind interface, UI theme, and restart confirmation |
| `/api/system/restart` | POST | Gracefully restart telemetry, reset volatile tallies, and reconnect panels (5 s cooldown) |
| `/api/security` | GET / PUT | Read or update panel authentication, encryption, and tunnel settings |
| `/api/users` | GET / POST | Manage salted `scrypt` hashed virtual panel accounts |
| `/api/auth/login` | POST | Verify username/password and issue an HMAC-SHA256 Bearer session token |
| `/api/invites` | GET / POST | Create or list expiring signed setup links + QR code PNG data URLs |
| `/api/auth/verify-invite` | POST | Validate an off-site QR/email invite token |

---

## 9. Off-Site Virtual Panels: Security, Encryption & Firewall Traversal

Open **Remote Access** to configure secure off-site virtual panels without painful router port forwarding:

1. **Username & Password Authentication**: Create operator accounts stored as salted `scrypt` hashes on the server (`POST /api/users`), then enable **Require Username & Password**.
2. **Encrypted External Traffic**:
   - Control plane & signaling use **TLS 1.3 / WSS (`wss://`)** via Caddy, Cloudflare Tunnel, or Tailscale.
   - Audio media uses **WebRTC DTLS-SRTP + Opus**, encrypted end-to-end across Wi-Fi and cellular networks.
   - Enable **Require Encrypted External Links** to block off-site sign-ins over plaintext HTTP.
3. **Firewall Traversal Options** (download turnkey configs under **Remote Access** or **Hardware & Code**):
   - **Cloudflare Tunnel (`cloudflared-config.yml`)**: Zero open inbound firewall ports; server dials out and gets automatic HTTPS/WSS.
   - **Tailscale Mesh VPN (`tailscale-setup.sh`)**: Zero public exposure; off-site phones/laptops join your encrypted private tailnet.
   - **Caddy + coturn TURN-over-TLS (`Caddyfile`, `turnserver.conf`)**: Automatic Let's Encrypt HTTPS plus TCP/TLS port 443 relay for strict firewalls blocking UDP.
4. **One-Click QR Code & Email Invites**:
   - Select the operator's **Panel Port**, expiry (`1h`, `24h`, `7d`), optional username hint, and email.
   - Send via **Save QR** (scannable on iOS/Android cameras), **Copy Link**, or **Send Email Invite** (`mailto:`).
   - Passwords are **never embedded** inside invite URLs, QR codes, or email drafts.

---

## 10. Panel Layout Configuration & Endpoint Detection

Open **Panel Config** to tailor key layouts and rotary encoders per physical or virtual hardware type:

- **Supported Profiles**: Virtual Desktop, Virtual Mobile, Stream Deck Studio 1U (16×2 + dual rotary encoders), Stream Deck MK.2 (5×3), Stream Deck XL (8×4), Novation Launchpad Mini MK3 (8×8 RGB + side rails), X-Keys XK-24 (4×6), ESP32-S3 Custom (3×2 + OLED + EC11), and Raspberry Pi GPIO (4×2 arcade buttons).
- **Endpoint Detection**: Korsak detects desktop vs. mobile clients via browser metadata and supports WebHID / WebMIDI detection for directly attached Stream Deck, Launchpad, and X-Keys controllers.
- **Per-Profile Storage**: Each station keeps independent key maps per profile, served to hardware bridges over `GET /api/panel-config/:panelId` and `GET /api/panel-config/:panelId/:profileId`.

---

## 11. Per-Source DSP, Echo Cancellation & Engine Health

### 11.1 Per-Source DSP Chain (**Source DSP**)
Every incoming channel has an independent DSP strip that starts **bypassed with flat EQ (0.0 dB)**:
- **HPF / LPF**: Selectable cutoff frequency and `12` / `24 dB/oct` slope.
- **4-Band Parametric EQ**: Low shelf, two peaking mids, and high shelf with live frequency response plot.
- **Compressor & Limiter**: Adjustable threshold, ratio, attack, release, makeup gain, and brickwall ceiling.
- **Optional Automatic Echo Cancellation (AEC)**: Selectable `64` / `128` / `256 ms` tail length, suppression depth, and optional reference source to prevent speaker-to-mic loop feedback.

Browser virtual panels apply HPF, LPF, EQ, compressor, limiter, and echo cancellation live to the local Web Audio microphone chain.

### 11.2 Real-Time Health, Overload Log & Debug Mode (**Engine Health**)
- **Host CPU & 1 ms DSP Block Meters**: Sampled at `1 Hz` using real OS CPU tick deltas and Float32 `48 kHz / 48-sample` block timings against the `1000 µs` AES67 deadline. Compact live bars stay visible in the left sidebar.
- **Processing Overload Log**: Records every block approaching warning (`>= 700 µs`) or exceeding deadline (`>= 1000 µs`). Click **Run DSP Stress Burst** to verify overload capture.
- **Optional Debug Logging**: Toggle verbose DSP and engine state events without adding overhead when turned off.

---

## 12. General Options (Ports, Themes & Engine Restart)

Open **General Options** to manage console preferences and standalone deployment settings:

- **WebSocket & Control Ports**: Configure HTTP/control port, WebSocket port, WebSocket endpoint path, bind interface, AES67 base RTP port, SAP port (`9875`), and Ravenna RTSP port (`8080`). All ports are validated strictly (`1024–65535`). Click **Download .env Config** to export `korsak-runtime.env` for standalone Linux installs.
  - *Note*: The hosted preview environment keeps port `3000` active so the web console remains reachable.
- **UI Themes**: Switch instantly between **Broadcast Slate**, **Obsidian Gallery**, **Studio Amber**, and **Daylight Control** (saved locally in the browser).
- **Graceful Engine Restart**: Resets volatile talk tallies, restarts the 1 Hz telemetry loop, and sends WebSocket close code `1012 Service Restart` so connected panels reconnect cleanly while keeping channels, crosspoints, DSP chains, and panel layouts intact. Optional confirmation prompt and a 5-second restart cooldown prevent accidental double-triggers.

---

## 13. Security Architecture & Input Hardening

Korsak Intercom includes layered protections verified across the server and UI:

- **Strict Input Validation & Allowlisting**: Channel updates use an explicit field allowlist with type, regex, multicast range, and finite numeric bounds clamping (no blind property merging). Channel IDs, profile IDs, panel key slots, and DSP ranges are validated on every WebSocket and HTTP request.
- **Bounded Collections & Rate Limits**: Maximum `128` channels, `64` keys per layout, `128 KB` WebSocket frame limit, `120 messages/sec` per WebSocket client, and `256 KB` Express JSON body cap.
- **Authentication Hardening**: Salted `scrypt` password hashing, timing-safe comparison, sliding-window login rate limiting (`10 attempts / 60 s`), bounded revoked-token cache, and auth guards on diagnostic, debug log, settings, and restart routes when panel login is enabled.
- **Safe Output & Download Headers**: Control-character stripping and XML/SDP escaping on generated AES67 `.sdp` files and Ravenna Avahi `.service` XML, sanitized `Content-Disposition` filenames, and baseline HTTP headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: microphone=(self)`).
- **Dependency Audit**: Verified zero known package vulnerabilities (`bun audit`).

For step-by-step operator instructions, see **`USER_MANUAL.md`** (also available in-app under **Docs & README → User Manual**).

---

## 14. C++20 Engine Build, `aes67-linux-daemon`, Ecasound & VM PTP Notes

### 14.1 Complete Buildable C++20 Engine (`linux-engine`)
The downloadable **Korsak Linux Core Engine (C++20)** bundle under **Hardware & Code** now includes **every** source file referenced by `CMakeLists.txt` (including `src/main.cpp`, `src/opus_bridge.hpp/.cpp`, `src/dsp_chain.hpp`, `src/aes67_daemon_client.hpp`, `daemon.conf`, `build.sh`, and `korsak-engine.service`) and builds cleanly with `g++ -std=c++20 -O2 -Wall -Wextra` (linking `libopus` automatically when `libopus-dev` is installed).

```bash
chmod +x build.sh && ./build.sh
KORSAK_HTTP_PORT=3001 AES67_DAEMON_HOST=127.0.0.1 AES67_DAEMON_PORT=8080 ./build/korsak-engine
```

### 14.2 Architecture Feasibility: `aes67-linux-daemon` vs. `ecasound`
- **`bondagit/aes67-linux-daemon` (Recommended for Network Audio)**: Exposes a live REST API (`GET /api/config`, `GET /api/streams`, `PUT/DELETE /api/source/{id}`, `PUT/DELETE /api/sink/{id}`), manages `MergingRavennaALSA.ko`, runs a built-in PTP slave, publishes both **SAP** and **Ravenna mDNS**, and handles up to **64×64** streams. Korsak's web console (**AES67, SAP & Ravenna → aes67-linux-daemon Flow Control Bridge**) pushes and deletes flows directly against it via `/api/aes67-daemon/*`.
- **`kaivehmanen/ecasound` (Limited for Dynamic Intercom)**: Over NetECI TCP, `ai-add`, `ai-remove`, `ao-add`, and `c-add` force stop/reconnect (dropping audio), and `cop-add` pauses briefly. Only `cop-set`, `copp-set`, `c-muting`, and `c-bypass` run glitch-free. Use the included `ecasound_matrix_template.ecs` only if you pre-allocate all chains upfront; for true zero-dropout dynamic add/remove, use the C++20 `korsak-engine` lock-free RCU matrix.

### 14.3 `MergingTechnologies/ravenna-alsa-lkm` Channel Limits, VM Passthrough & PTP
Download the **AES67 Daemon, Ecasound & VM PTP Kit** bundle under **Hardware & Code** for `setup-ravenna-lkm.sh`, `verify-vm-ptp.sh`, and `kvm-passthrough-notes.md`:
- Standalone public `ravenna-alsa-lkm` caps software I/O at **8 channels** without Merging hardware; `bondagit/aes67-linux-daemon`'s `3rdparty/ravenna-alsa-lkm` submodule operates up to **64 sources/sinks** over Netlink. Raise `net.ipv4.igmp_max_memberships` (e.g. `128`) and verify driver license terms before redistributing modified kernel modules.
- In a VM, **avoid `virtio-net`/`e1000`**. Pass a physical PTP-capable NIC through via **PCIe VFIO or SR-IOV**, pin audio vCPUs, keep `tic_frame_size_at_1fs: 48` (`1 ms`), and prevent guest clock daemons (`systemd-timesyncd` / `chrony`) from fighting the audio PTP clock.


