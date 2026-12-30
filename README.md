# Korsak Intercom — Linux Broadcast Intercom Engine

Korsak is a Linux broadcast intercom engine and control plane modeled after **Riedel Artist** and **Unity Intercom**. It features a **variable-level crosspoint matrix** (`-∞` to `+12 dB`), **dynamic channel addition/removal with zero audio dropout** (lock-free atomic RCU graph swaps), explicit separation of **Panel Ports** vs **4-Wire Audio Ports**, **AES67** flows with **SAP (RFC 2974)**, **Ravenna (mDNS/DNS-SD + RTSP)**, and **AMWA NMOS IS-04/IS-05**, **Opus WebRTC virtual panels** served over a dedicated **HTTPS port (`3080`)**, **SBC AES67 transceivers** with live audio device configuration, a calibrated **Meterbridge** with Admin **Solo (PFL)**, **Access Control & LDAP**, **Save/Load/Blank Configurations**, and a prebuilt **AMD64 Debian (`.deb`) package**.

---

## 1. Architecture Overview

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Core DSP Engine** (`korsak-engine`) | C++20, `PREEMPT_RT`, PipeWire/ALSA, `SCHED_FIFO` | Lock-free RCU variable-level crosspoint matrix (`48 kHz`, `48-sample / 1 ms` blocks) |
| **AES67 + Discovery** | RTP L24/L16 @ 48 kHz, PTPv2 IEEE 1588, **SAP**, **Ravenna**, **NMOS IS-04/05** | Interoperates with Dante, Ravenna, Riedel Bolero, Q-SYS, Lawo, PipeWire, and SBC panels |
| **Virtual Panels Gateway** | Dedicated **HTTPS (`3080`)** + WebRTC **Opus** (`16–64 kbps`, FEC) + WSS | Browser-safe mic/system audio on Windows Edge/Chrome, macOS, Linux, iOS, and Android |
| **Control Plane & UI** | Express + `ws` authoritative state server + React console (`3000`) | Matrix, Meterbridge, Source DSP, IFB ducking, Drag-and-Drop Panel Config, RBAC/LDAP |
| **Hardware & SBC Panels** | Stream Deck Studio 1U / MK.2 / XL, Launchpad, X-Keys, ESP32-S3, RPi GPIO | Tactile control with two-way mDNS discovery and AES67 TX/RX audio over LAN |

### Port Types: Panel Ports vs 4-Wire Ports vs Buses

- **Panel Port (`panel-port`)**: Has an associated control surface (Virtual Panel on PC/Mac/Linux/iOS/Android, Stream Deck Studio 1U, SBC + Stream Deck MK.2/XL, Launchpad, X-Keys, ESP32-S3, or RPi GPIO). Features talk/listen keys, incoming green caller tally, on-button level bar, **Smart** key behavior (single tap = Latch, double tap = Listen, hold > 1 s = Momentary), **Level Mode / Level + / Level -**, and a **Reply** button tracking the last incoming caller.
- **4-Wire Port (`four-wire`)**: Audio-only bidirectional endpoint with **no control panel** (camera beltpacks, OB truck tie-lines, UHF radio gateways, telephone hybrids, program feeds `PGM-1`, and `IFB-1` earpieces).
- **Routing Bus (`bus`)**: Internal DSP mixing nodes:
  - **Partyline / Conference (Many-to-Many)**: Automatic **N-1 mix-minus** so callers never hear their own echo.
  - **Group Page (Point-to-Many)**: One announcement crosspoint fanning out to multiple members.

---

## 2. Quick Start & Prebuilt Debian Package (AMD64)

### 2.1 Development / Node Server

```bash
npm install
npm run dev
# Main Admin/Config Console: http://localhost:3000
# Dedicated Virtual Panel HTTPS Port: https://localhost:3080 (auto-generated SAN cert)
```

Production build:

```bash
npm run build
NODE_ENV=production node server.ts
```

### 2.2 Prebuilt Debian Packages (Native `libopus` — AMD64, Raspberry Pi OS & Armbian)

All `1.2.0` `.deb` packages declare **`libopus0 (>= 1.3)`** for Virtual Panels, include the latest `README.md`, `USER_MANUAL.md`, and documentation screenshots under `/usr/local/share/korsak*/docs/`, and are built via `npm run build:deb` (downloadable from **Hardware & Code → Prebuilt Debian Packages** or `GET /api/deb/list` / `GET /api/download/deb/:filename`):

| Package | Architecture | Target OS & Boards | Codec / Contents |
| --- | --- | --- | --- |
| `korsak-engine_1.2.0_amd64.deb` | `amd64` | Debian 12+ / Ubuntu 22.04+ servers & PCs | C++20 engine linked with **native `libopus.so.0`** (`-DKORSAK_WITH_OPUS`), systemd unit, RT limits, AES67 sysctl, Avahi service, docs & screenshots |
| `korsak-engine_1.2.0_arm64.deb` | `arm64` | **RPiOS 64-bit** (Pi 3/4/5, Zero 2 W) & **Armbian `arm64`** (NanoPi NEO2) | C++20 engine linked with **native `libopus.so.0` (`arm64`)** + systemd, RT limits, AES67 sysctl, Avahi, docs & screenshots |
| `korsak-engine_1.2.0_armhf.deb` | `armhf` | **RPiOS 32-bit** (Pi 2/3) & **Armbian `armhf`** | C++20 engine linked with **native `libopus.so.0` (`armhf`)** + systemd, RT limits, AES67 sysctl, Avahi, docs & screenshots |
| `korsak-sbc-panel_1.2.0_all.deb` | `all` | **Both RPiOS & Armbian** (`armhf` & `arm64`) | `korsak_streamdeck.py`, `korsak-streamdeck.service`, USB HID udev rules, RT/AES67 tuning, `libopus0` dep, `korsak-sbc-setup-venv`, docs & screenshots |

```bash
# Engine install (automatically pulls libopus0 via apt):
sudo apt update
sudo apt install ./dist-packages/korsak-engine_1.2.0_arm64.deb   # or amd64 / armhf
sudo systemctl enable --now korsak-engine
curl http://127.0.0.1:3001/api/health

# SBC Panel install (Raspberry Pi / NanoPi NEO2 on RPiOS or Armbian):
sudo apt update
sudo apt install ./dist-packages/korsak-sbc-panel_1.2.0_all.deb
sudo korsak-sbc-setup-venv   # add --with-crypto only for AES-128-GCM / ChaCha20-Poly1305 encryption
sudo nano /etc/systemd/system/korsak-streamdeck.service
sudo systemctl enable --now korsak-streamdeck
```

![Korsak Crosspoint Matrix](public/docs/images/crosspoint-matrix.svg)


---

## 3. Authentication, Access Levels, LDAP & Dual-Port HTTPS

### 3.1 First-Login Credentials & Roles

Authentication is required on first access to both the main console (`:3000`) and the Virtual Panel port (`:3080`). Default seeded accounts force a password change on first login:

| Username | Default Password | Role | Access Scope |
| --- | --- | --- | --- |
| `admin` | `admin` | **Admin** | Full access: Routing, AES67, Configs, Access Control/LDAP, General Options, and **Meterbridge Solo** |
| `config` | `config` | **Config** | Panel Types & Layouts, Source DSP, IFB Config, Channels & 4-Wire, Meterbridge Gain (no Routing/Access/Options) |
| `user` | `user` | **User** | Virtual Panel operation and Panel Layout editing only |

In **Access Control**, admins can add custom users with granular **permission tick boxes** (`panelOperate`, `panelLayouts`, `panelTypes`, `dsp`, `ifb`, `channels`, `routing`, `aes67`, `configs`, `systemOptions`, `accessControl`) or configure an **LDAP / LDAPS** server (`ldaps://` or `ldap://` + StartTLS) and map LDAP users or `memberOf`/POSIX groups to roles and allowed panels.

### 3.2 Dedicated Virtual Panel HTTPS Port (`3080`) & Custom Certificates

Modern browsers (especially **Chrome and Edge on Windows**) disable `navigator.mediaDevices` (microphone/headset access) on non-localhost plain `http://` origins. Korsak therefore serves a stripped-down **panel-only** interface on a separate **HTTPS** port (`KORSAK_PANEL_PORT=3080` by default) where users only see Virtual Panel operation and cannot reach matrix/config endpoints.

- **Default Certificate**: On startup, `tlsStore` generates a 2048-bit self-signed TLS certificate containing SANs for `localhost`, `127.0.0.1`, hostname, and all active LAN IPv4 addresses (`tls-certs/default-panel.crt`).
- **Custom Certificate Import**: Open **General Options → Virtual Panel TLS Certificate** to download the default `.crt` (for client trust stores) or import your own PEM certificate, private key, and optional intermediate CA chain (`/api/panel-tls/import`), hot-reloading the HTTPS listener immediately.

---

## 4. SBC OS Setup & AES67 Requirements (Pi 2 / 3 / 4 / 5 & NanoPi NEO2)

Hardware panels running `korsak_streamdeck.py` (or `korsak_gpio.py` / `korsak_launchpad.py` / `korsak_xkeys.py`) now include a **full-duplex AES67 L24/L16 48 kHz RTP multicast transmitter and receiver** (`Aes67Transceiver`), mDNS discovery (`_korsak-ctrl._tcp.local` and `_korsak-panel._tcp.local`), and automatic server registration via `POST /api/hardware/auto-configure`. Audio devices (`USB Headset`, `I2S Mic & Amp`, `USB Audio Device`, `Internal Codec`, or `Custom ALSA`) can be selected live from **Panel Config**.

### 4.1 Common SBC OS Prerequisites (Debian 12 Bookworm / Armbian / Raspberry Pi OS)

Install the required audio, HID, mDNS, and PTP packages on every SBC before running the controller daemon:

```bash
sudo apt update
sudo apt install -y \
  python3-venv python3-pip python3-numpy \
  libportaudio2 portaudio19-dev alsa-utils \
  libusb-1.0-0-dev libhidapi-libusb0 \
  libopenjp2-7 libjpeg-dev zlib1g-dev \
  avahi-daemon avahi-utils linuxptp ethtool

# Create isolated Python environment for Stream Deck + AES67 transceiver
sudo mkdir -p /opt/korsak && sudo chown "$USER:$USER" /opt/korsak
python3 -m venv /opt/korsak/.venv
/opt/korsak/.venv/bin/pip install --upgrade pip
/opt/korsak/.venv/bin/pip install streamdeck websockets pillow sounddevice numpy zeroconf

# Non-root USB HID access (Elgato Stream Deck & P.I. Engineering X-Keys)
echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0fd9", MODE="0666"' | sudo tee /etc/udev/rules.d/99-streamdeck.rules
echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="05f3", MODE="0666"' | sudo tee /etc/udev/rules.d/99-xkeys.rules
sudo udevadm control --reload-rules && sudo udevadm trigger

# Add service user to hardware/audio groups
sudo usermod -aG audio,plugdev,dialout,gpio,i2c "$USER"
```

### 4.2 Kernel, Multicast, PTPv2 & Network Requirements for AES67 on SBCs

AES67 transmits continuous uncompressed UDP RTP packets every `1 ms` (48 samples) or `0.25 ms` (12 samples). Small SBCs require the following OS tuning:

1. **Wired Ethernet Mandatory for AES67**: Never send/receive AES67 multicast (`239.69.x.x:5004`) or PTPv2 over Wi-Fi; wireless DTIM intervals and half-duplex contention cause severe packet loss and clock drift. Disable Wi-Fi when dedicated to AES67 or use WebRTC Opus over Wi-Fi instead.
2. **Sysctl Multicast & Socket Buffers** (`/etc/sysctl.d/99-korsak-aes67.conf`):
   ```ini
   # Allow subscribing to many AES67 TX/RX flows + SAP (239.255.255.255) + mDNS (224.0.0.251)
   net.ipv4.igmp_max_memberships = 128
   net.core.rmem_max = 16777216
   net.core.wmem_max = 16777216
   net.core.rmem_default = 1048576
   net.ipv4.conf.all.rp_filter = 2
   net.ipv4.conf.default.rp_filter = 2
   # Optional if your broadcast switch uses IGMPv2 snooping + Querier:
   # net.ipv4.conf.eth0.force_igmp_version = 2
   ```
   Apply with `sudo sysctl --system`.
3. **Managed Switch IGMP Snooping**: Ensure your switch has an active **IGMP Querier** on the AoIP VLAN so multicast memberships (`239.69.x.x`, `239.255.255.255`, `224.0.0.251`) do not time out after 260 seconds, and enable DiffServ/QoS DSCP EF (`46`) / CS6 (`48`) prioritization for PTP + RTP if available.
4. **PTPv2 Clock Synchronization (`linuxptp`)**:
   Check NIC timestamping capabilities with `ethtool -T eth0`:
   - If `hardware-transmit` & `hardware-receive` + `PTP Hardware Clock` are listed (e.g., **Pi 5**, **Pi 4**, x86 Intel/Realtek NICs):
     ```bash
     sudo ptp4l -i eth0 -m -s -H &
     sudo phc2sys -s eth0 -c CLOCK_REALTIME -O 0 -m &
     ```
   - If only `software-transmit` / `software-receive` is supported (e.g., **Pi 2**, **Pi 3**, **NanoPi NEO2** mainline):
     ```bash
     sudo ptp4l -i eth0 -m -s -S &
     ```
   - Disable competing NTP slewing (`sudo systemctl disable --now systemd-timesyncd`) when `phc2sys` controls `CLOCK_REALTIME`.
5. **Real-Time Limits, CPU Governor & EEE**:
   - Create `/etc/security/limits.d/99-korsak-rt.conf`:
     ```ini
     @audio   -  rtprio   95
     @audio   -  memlock  unlimited
     intercom -  rtprio   95
     intercom -  memlock  unlimited
     ```
   - Set CPU governor to `performance` (prevents frequency scaling spikes during PortAudio/ALSA callbacks) and disable Energy Efficient Ethernet (`sudo ethtool --set-eee eth0 eee off || true`).
6. **Firewall Ports** (if `ufw` or `nftables` is active):
   - TCP: `3000` (Console/WS), `3080` (Virtual Panel HTTPS/WSS), `8080` (Ravenna RTSP)
   - UDP: `5004–5200` (AES67 RTP), `9875` (SAP), `5353` (mDNS/DNS-SD), `319` & `320` (PTPv2)

### 4.3 Board-by-Board Requirements: Raspberry Pi 2 / 3 / 4 / 5 & NanoPi NEO2

| Board | Recommended OS & Kernel | Network & PTP Capability | Max Safe AES67 Profile | Audio Hardware & Board-Specific Quirks |
| --- | --- | --- | --- | --- |
| **Raspberry Pi 2** (BCM2836/37, 1 GB) | Raspberry Pi OS Lite **32-bit** (`armhf`, Debian 12 Bookworm) | `smsc95xx` 100 Mbps **shared with USB 2.0 bus**; Software PTP (`ptp4l -S`) | `1 ms` (`48 samples`), 1 mono TX/RX pair (`L16` or `L24`) | **3.5mm jack is PWM output-only (no mic)** and noisy. Use a **USB Headset** or **I2S HAT**; avoid `0.125/0.25 ms` `ptime` due to USB-Ethernet IRQ contention; use a powered USB hub when attaching Stream Deck XL + USB audio. |
| **Raspberry Pi 3 / 3B+** (BCM2837, 1 GB) | Raspberry Pi OS Lite **64-bit** (`arm64`, Bookworm) + `zram` | `smsc95xx`/`lan78xx` **shared with USB 2.0** (3B+ ~300 Mbps); Software PTP (`ptp4l -S`) | `1 ms` (`48 samples`), 1–2 mono TX/RX streams | **3.5mm jack has no mic input.** Add `dtoverlay=disable-wifi` in `/boot/firmware/config.txt` to eliminate SDIO IRQ jitter. Run headless (no desktop/browser); ideal for `korsak_streamdeck.py` / `korsak_gpio.py` endpoint. |
| **Raspberry Pi 4B** (BCM2711, 2–8 GB) | Raspberry Pi OS Lite **64-bit** (`arm64`, Bookworm) | **Dedicated Gigabit Ethernet** (`bcmgenet`, independent of USB 3.0/2.0); PTPv2 (`-H` on 6.x or `-S`) | `1 ms` or `0.25 ms` (`L24/48kHz`), multiple TX/RX streams | **3.5mm jack is output-only (no mic).** Set `arm_boost=1` + heatsink. Easily runs Stream Deck Studio/XL + USB Audio Interface + AES67 TX/RX, or acts as a compact Korsak server (`NODE_ENV=production`) for small shows. |
| **Raspberry Pi 5** (BCM2712, 4–8 GB) | Raspberry Pi OS Lite **64-bit** (`arm64`, Bookworm `6.6+`) | **Dedicated RP1 PCIe GbE** (`macb`) with **full IEEE 1588 hardware PTP (`ptp4l -H`)** | `0.25 ms` or `1 ms` (`L24/48kHz`), full engine + panel | **No 3.5mm analog audio jack** (must use USB headset, USB interface, or I2S HAT). GPIO uses RP1 southbridge: install **`python3-lgpio`** for `gpiozero`. Default `16K` page-size kernel: if compiling `ravenna-alsa-lkm` kernel module, add `kernel=kernel8.img` (`4K` pages) to `/boot/firmware/config.txt`. Requires **5V/5A USB-C PD** (`usb_max_current_enable=1` for high-draw Stream Deck + USB DAC). |
| **NanoPi NEO2** (Allwinner H5, 512 MB / 1 GB) | **Armbian Debian 12 (`arm64`, mainline Linux 6.x)** + `armbian-zram-config` | **Dedicated RGMII Gigabit Ethernet** (`sun8i-emac` + RTL8211E, separate from USB); Software PTP (`ptp4l -S`) | `1 ms` (`48 samples`), 1 mono/stereo TX/RX endpoint | **512 MB RAM requires strictly headless operation** (endpoint only, not Node/Chromium). **Mandatory heatsink** + solid 5V/2A PSU (avoid voltage sag on Micro-USB when powering Stream Deck). **Includes real onboard analog codec (Mic + Line-Out on 12-pin header)**! Enable `overlays=analog-codec` (or `i2s0`) in `/boot/armbianEnv.txt`, select `internal-codec` in **Panel Config**, and unmute `Line Out` / `Mic1 Boost` in `alsamixer`. |

### 4.4 Enabling I2S / Internal Codec Audio in SBC Device Trees

- **Raspberry Pi OS (Bookworm)** — edit `/boot/firmware/config.txt` and reboot:
  ```ini
  dtparam=i2s=on
  # Example: MAX98357A I2S speaker amp + INMP441 I2S MEMS mic
  dtoverlay=max98357a
  dtoverlay=googlevoicehat-soundcard
  # Disable unused HDMI audio to keep ALSA card indexes predictable:
  dtoverlay=vc4-kms-v3d,noaudio
  ```
- **NanoPi NEO2 (Armbian)** — edit `/boot/armbianEnv.txt` and reboot:
  ```ini
  overlays=analog-codec
  # Or for NanoHat PCM5102A / external I2S codec:
  # overlays=i2s0
  ```
- Verify ALSA devices before starting Korsak:
  ```bash
  cat /proc/asound/cards
  arecord -l && aplay -l
  /opt/korsak/.venv/bin/python /opt/korsak/korsak_streamdeck.py --list-audio
  ```
- `korsak_streamdeck.py` reads `/proc/asound/cards` directly, so ALSA devices can be set using `plughw:CARD=<ID>,DEV=0` (e.g., `plughw:CARD=Seri,DEV=0`), bare card ID (`Seri`), or card number (`hw:2,0`). Set a unique `KORSAK_PANEL_ID` (defaults to `sbc-<hostname>`) when running multiple SBC panels.
- If `avahi-daemon` occupies UDP `5353`, the daemon automatically falls back to `avahi-browse -rpt _korsak-ctrl._tcp` and never silently connects to `127.0.0.1:3000`. If server auto-discovery still cannot cross subnets, set `KORSAK_WS_URL=ws://<server-ip>:3000/ws` and `KORSAK_HTTP_URL=http://<server-ip>:3000` in the systemd unit.
- Once connected, Korsak's **Panel Config → mDNS / DNS-SD Discovery** lets you assign the panel to any **Panel Port**, and **Panel Config → Hardware SBC Audio & AES67** receives `availableAudioDevices` automatically so you can switch presets (`USB Headset`, `I2S Mic & Amp`, `USB Audio Device`, `Internal Codec`, `Custom ALSA`), set input/output gains, and toggle **Auto-configure AES67 TX/RX with server**.
- The Korsak server includes a built-in **AES67 UDP Multicast Bridge** (`GET /api/aes67-bridge/status`) that listens to each SBC's AES67 TX stream for live **Meterbridge** levels and two-way browser playback, and transmits AES67 RTP multicast to each SBC's RX address when a Virtual Panel talks into an open crosspoint.

### 4.5 Installing & Running `korsak-streamdeck.service` (systemd Auto-Start)

1. Place `korsak_streamdeck.py` and `korsak-streamdeck.service` in `/opt/korsak/`:
   ```bash
   sudo cp /opt/korsak/korsak-streamdeck.service /etc/systemd/system/korsak-streamdeck.service
   ```
2. Edit the unit so `User=` matches your actual Pi login username (e.g., `pi` instead of `intercom` if `intercom` does not exist), and adjust audio/server variables if needed:
   ```bash
   sudo nano /etc/systemd/system/korsak-streamdeck.service
   ```
   Key fields:
   - `User=<your-username>` (must have permissions to `/opt/korsak` and belong to `audio,plugdev`)
   - `KORSAK_AUDIO_IN=plughw:CARD=Seri,DEV=0` and `KORSAK_AUDIO_OUT=plughw:CARD=Seri,DEV=0`
   - `KORSAK_PANEL_PROFILE=streamdeck-mk2` (or `streamdeck-xl`, `streamdeck-studio`)
   - Uncomment `KORSAK_WS_URL=ws://<server-ip>:3000/ws` and `KORSAK_HTTP_URL=http://<server-ip>:3000` only if mDNS cannot cross subnets (use **`ws://`**, not `wss://`, for port `3000`).
   - **No password is needed on the Pi** once you click **Assign** (or **Create Port**) for that panel in **Panel Config → mDNS / DNS-SD Discovery** — the server grants talk/listen-only access live. Optionally, set `KORSAK_USERNAME` and `KORSAK_PASSWORD` (auto-logs in over HTTPS port `3080` if required) or `KORSAK_TOKEN`.
3. Reload systemd, enable auto-start on boot, and start the service:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now korsak-streamdeck
   ```
4. Check status and follow live logs:
   ```bash
   sudo systemctl status korsak-streamdeck
   journalctl -u korsak-streamdeck -f
   ```
5. After replacing `korsak_streamdeck.py` with a newer download, restart the daemon:
   ```bash
   sudo systemctl restart korsak-streamdeck
   ```

---

## 5. Linux Core Engine Setup (`korsak-engine` C++20)

### 5.1 Manual Build Dependencies (Debian / Ubuntu)

```bash
sudo apt update
sudo apt install -y build-essential cmake pkg-config git \
  libpipewire-0.3-dev libopus-dev avahi-daemon avahi-utils \
  linuxptp pipewire wireplumber python3-venv python3-pip
```

### 5.2 Build & Run

Download the source files from **Hardware & Code → Korsak Linux Core Engine (C++20)** (or `/api/download/linux-engine/...`), then:

```bash
chmod +x build.sh && ./build.sh
sudo chrt -f 90 ./build/korsak-engine
```

### 5.3 Install PipeWire AES67 Config

Copy `pipewire-aes67.conf` into `/etc/pipewire/pipewire.conf.d/10-korsak-aes67.conf` and restart PipeWire:

```bash
systemctl --user restart pipewire wireplumber
```

---

## 6. AES67 Flows: SAP, Ravenna & AMWA NMOS

Every AES67 4-wire flow supports three broadcast discovery standards:

1. **SAP Announcements (RFC 2974)**: UDP multicast `239.255.255.255:9875`, SDP describing `L24/48000` (`1 ms` / `0.25 ms` / `0.125 ms`) and PTPv2 clock domain. Inspect via `GET /api/sap/:channelId` or `tcpdump -i eth0 -n udp port 9875 -X`.
2. **Ravenna (mDNS / DNS-SD + RTSP)**: `224.0.0.251:5353`, `_rtsp._tcp.local` (`_ravenna_session._sub._rtsp._tcp.local`), RTSP URI `rtsp://<host-ip>:8080/by-name/<LABEL>`. Download Avahi XML from `GET /api/ravenna/avahi/:channelId` or directory JSON from `GET /api/ravenna/sessions`.
3. **AMWA NMOS IS-04 / IS-05**: Configure Registration & Query URLs (`v1.3` / `v1.2`) under **AES67, SAP & Ravenna** and patch external senders to channel receivers in **Network Routing** (generates staged IS-05 payloads).

![AES67, SAP, Ravenna and Network Routing](public/docs/images/aes67-routing.svg)

Quick GStreamer audio monitor test:

```bash
gst-launch-1.0 udpsrc multicast-group=239.69.1.11 port=5004 \
  caps="application/x-rtp,media=audio,clock-rate=48000,encoding-name=L24,payload=97" \
  ! rtpL24depay ! audioconvert ! autoaudiosink sync=false
```

### `aes67-linux-daemon` vs `ecasound` & VM PTP Notes

- **`bondagit/aes67-linux-daemon` (Recommended)**: Live REST API (`PUT/DELETE /api/source/{id}`, `PUT/DELETE /api/sink/{id}`), manages `MergingRavennaALSA.ko`, built-in PTP slave, SAP + Ravenna mDNS, up to **64×64** streams. Integrated directly under **AES67, SAP & Ravenna → aes67-linux-daemon Flow Control Bridge**.
- **Standalone `MergingTechnologies/ravenna-alsa-lkm`**: Public standalone module caps software I/O at **8 channels**; `aes67-linux-daemon`'s `3rdparty/ravenna-alsa-lkm` submodule handles up to **64 sources/sinks**. Note that on **Raspberry Pi 5**, `ravenna-alsa-lkm` requires switching the kernel to 4K pages (`kernel=kernel8.img`).
- **`kaivehmanen/ecasound`**: Dynamic `ai-add`/`ai-remove` drops audio; only use pre-allocated chains (`ecasound_matrix_template.ecs`) or use C++20 `korsak-engine`.
- **Virtual Machines**: Avoid `virtio-net`/`e1000` for AES67; pass through a physical PTP-capable NIC via PCIe VFIO or SR-IOV, pin audio vCPUs, and disable conflicting guest NTP daemons.

---

## 7. Virtual Panels, System Audio & Meterbridge

### 7.1 Virtual Panels (PC, Mac, Linux, iOS & Android)

- **Dedicated HTTPS Port (`3080`)**: Served on `https://<server-ip>:3080` (or `/?mode=panel`) so end users only access panel operation and layout customization, while Windows Edge/Chrome grant `navigator.mediaDevices` cleanly.
- **Audio Input Modes (PC / Mac / Linux)**:
  - **USB Headset / Mic**: AEC/noise-suppression friendly voice input.
  - **System Audio Input Device**: Select OS loopback sources (PipeWire/PulseAudio `.monitor`, macOS BlackHole, Windows Stereo Mix).
  - **OS System Audio Capture**: Uses `getDisplayMedia` audio share to inject application/program audio straight into the intercom.
- **Selectable Audio Output (`setSinkId`)**: Route incoming intercom audio to a specific headset, monitor speaker, or USB DAC independently of OS default output.
- **Smart Button Timing, Tally & Level Bars**:
  - **Smart mode**: Single tap = **Latch** toggle; double tap = **Listen** toggle; hold `> 1.0 s` = **Momentary** talk (releases on lift).
  - **Incoming Caller Tally**: Green border + caller label illuminates whenever another station or bus talks to you.
  - **On-Button Level Bar**: Displays live crosspoint gain / activity right inside each key.
- **Configurable Keyboard Shortcuts (`Keys On` / `Keys Off`)**: Per-panel browser shortcuts with an enable/disable toggle, **Numberpad** preset (`Numpad1–0`, `NumpadAdd`/`Subtract` for volume, `NumpadEnter` Reply), **First-Char** preset (maps channel/partyline initials with automatic fallbacks), manual key capture, and strict duplicate rejection.

![Virtual Panel with Keyboard Shortcuts and Crosspoint Trim](public/docs/images/virtual-panel.svg)

### 7.2 Audio Meterbridge & Admin Solo

Open **Meterbridge** (`channels` permission required; **Solo** restricted strictly to `admin` role):

- **Incoming Audio to Engine**: Calibrated `-60` to `0 dBFS` 24-segment vertical meters with 1.8 s peak-hold for all Panel Ports, 4-Wire/AES67 inputs, and Program feeds (combining real browser Web Audio `AnalyserNode` RMS + live engine carrier telemetry).
- **Input Gain Balance & Admin Solo**: Directly below each incoming meter are a precision input gain fader (`-60` to `+12 dB`), `-1 dB` / `0 dB` / `+1 dB` trim buttons, **Mute**, and an **Admin-only `Solo`** button (PFL) that isolates that source into your headphones while muting all other sources so you can dial in clean level balance.
- **Outgoing Audio from Engine**: Live summed post-matrix output meters for Panel returns, 4-Wire TX ports, IFB sends (with `DIM` indicator during ducking), and Partyline/Group buses, plus output trim and mute.

![Audio Meterbridge with Input Gain and Admin Solo](public/docs/images/meterbridge.svg)

---

## 8. Drag-and-Drop Panel Config & mDNS Discovery

- **Drag-and-Drop Panel Config**: Open **Panel Config** to drag channels or function buttons (`Level Mode`, `Level +`, `Level -`, `Reply`, `Page Prev`, `Page Next`, `All Mute`) from the **Available Buttons** palette below the grid onto any key slot, drag existing slots to swap/move them, or drag a slot off the panel to clear it. Supports per-profile key layouts and rotary encoders across all 9 profiles.
- **Two-Way mDNS / DNS-SD Discovery & Port Assignment**:
  - Korsak Server advertises `_korsak-ctrl._tcp.local` (`ws`, `wsport`, `engineport`, `tls`) using the **Bind Address** from **General Options** (or the primary non-loopback LAN IPv4 interface) so hardware panels find the server with zero manual IP config.
  - Hardware panels advertise `_korsak-panel._tcp.local`; **Panel Config → mDNS / DNS-SD Discovery** lets you scan, pick any existing **Panel Port** from the dropdown and click **Assign** (live-reassigns the panel via WebSocket `panel:assign` and persists the assignment on the SBC), or click **Create Port** to add a new station.

![Panel Config with Stream Deck Layout and SBC Audio/AES67](public/docs/images/panel-config.svg)

---

## 9. Saved Configurations, System Test & Remote Access

- **Configurations**: Save named snapshots of channels, crosspoints, panel layouts, general/mDNS/NMOS settings, load snapshots live, export/import `.json` bundles, or start from a clean blank matrix.
- **System Capacity & Jitter Benchmark**: Run in-app under **System Test**, via `python3 korsak_bench.py --channels 64 --blocks 2000`, or native C++ `sudo chrt -f 90 ./korsak-bench --channels 128 --blocks 5000`.
- **Remote Access**: Generate expiring QR/email invite links without embedding passwords, and download turnkey configs for **Cloudflare Tunnel**, **Tailscale Mesh VPN**, or **Caddy + coturn TURN-over-TLS**.

---

## 10. HTTP & WebSocket API Reference

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/ws` | WebSocket | Authoritative state sync, talk tally, Reply history, Level Mode, WebRTC Opus signaling |
| `/api/state` | GET | Full intercom state snapshot |
| `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/auth/change-password` | POST / GET | Credential login, HMAC-SHA256 Bearer session lifecycle, forced first-login password update |
| `/api/users`, `/api/users/:userId` | GET / POST / PUT / DELETE | Local user accounts (`admin`/`config`/`user`/`custom`) and granular permission flags |
| `/api/ldap/config`, `/api/ldap/test`, `/api/ldap/mappings` | GET / PUT / POST / DELETE | LDAP/LDAPS directory configuration, connection test, and user/group role mappings |
| `/api/security`, `/api/invites`, `/api/auth/verify-invite` | GET / PUT / POST / DELETE | Auth & TLS enforcement settings and off-site QR/email invites |
| `/api/configs`, `/api/configs/save`, `/api/configs/load/:id`, `/api/configs/blank`, `/api/configs/import`, `/api/configs/export-current` | GET / POST / DELETE | Save, load, import, export, and blank-reset show configurations |
| `/api/general-settings`, `/api/system/restart` | GET / PUT / POST | Control/panel/WS/AES67 ports, UI theme, and graceful engine restart |
| `/api/panel-server/info`, `/api/panel-tls`, `/api/panel-tls/import`, `/api/panel-tls/download-cert`, `/api/panel-tls/revert-default`, `/api/panel-tls/regenerate-default` | GET / POST | Dedicated HTTPS virtual panel port status, default cert download, and custom PEM certificate import |
| `/api/panel-config/:panelId`, `/api/panel-config/:panelId/:profileId` | GET | Active key/encoder layout and hardware audio configuration for a panel |
| `/api/hardware/auto-configure` | POST | Auto-assign AES67 TX/RX multicast endpoints & register SBC audio device list |
| `/api/mdns/config`, `/api/mdns/scan`, `/api/mdns/announce-panel`, `/api/mdns/add-panel`, `/api/mdns/assign-panel`, `/api/mdns/avahi-server` | GET / PUT / POST | Two-way mDNS/DNS-SD discovery config, scan, panel registration, port assignment (`panel:assign`), and Avahi service XML |
| `/api/sdp/:channelId`, `/api/sdp/:channelId/tx`, `/api/sap/:channelId` | GET | RFC 4566 AES67 RX/TX `.sdp` files and RFC 2974 SAP packets |
| `/api/ravenna/sessions`, `/api/ravenna/avahi/:channelId` | GET | Ravenna session directory JSON and Avahi `.service` XML |
| `/api/nmos/config`, `/api/nmos/resources`, `/api/nmos/register`, `/api/nmos/heartbeat` | GET / PUT / POST / DELETE | AMWA NMOS IS-04 registration, heartbeat, and resource bundle |
| `/api/routing/flows`, `/api/routing/manual-flow`, `/api/routing/patch`, `/api/routing/unpatch` | GET / POST / DELETE | Scan SAP/Ravenna/NMOS flows, import custom SDP, and generate IS-05 receiver patches |
| `/api/aes67-daemon/config`, `/api/aes67-daemon/status`, `/api/aes67-daemon/source/:channelId`, `/api/aes67-daemon/sink/:channelId`, `/api/aes67-daemon/sync` | GET / PUT / POST / DELETE | Live control bridge to `bondagit/aes67-linux-daemon` |
| `/api/engine/health`, `/api/engine/debug`, `/api/engine/logs/clear`, `/api/engine/stress` | GET / PUT / POST | 1 Hz CPU & 1 ms DSP block telemetry, overload/debug logs, and DSP stress burst |
| `/api/benchmark` | POST | Live Float32 `48 kHz / 48-sample` capacity & jitter test |
| `/api/codebases`, `/api/download/:bundleId/:filename`, `/api/deb/info`, `/api/download/deb/:filename` | GET | Download engine/controller bundles and prebuilt AMD64 `.deb` package |
| `/api/readme`, `/api/manual` | GET | Raw `README.md` and `USER_MANUAL.md` documentation |

---

## 11. Unicast Default, Audio Encryption, SIP Telephone & ESP32-P4 PoE Panel

### 11.1 Unicast Default (with Optional Multicast)
Hardware panels (Raspberry Pi / SBC / Stream Deck / ESP32-P4) now default to **Unicast** UDP RTP for both **Send (TX)** and **Return (RX)** audio so they work out of the box on unmanaged switches without IGMP flooding. Toggle either direction to **Multicast** in **Panel Config → Hardware SBC Audio & AES67** (or per-port in **Channels & 4-Wire**).

### 11.2 Optional Audio Encryption Analysis (AES67 / ST 2110-30 & CPU Load)
- **Standards note:** Neither **AES67** nor **SMPTE ST 2110-30** encrypts media on the wire by default (both carry clear L16/L24 RTP). Broadcast facilities normally use **SRTP (RFC 3711)** + **AMWA BCP-003** for key management/control or isolated AoIP VLANs.
- **CPU headroom at mono 48 kHz L24 (`1.152 Mbps` / `144 KB/s` per direction):**
  - **ESP32-P4**: Dedicated **hardware AES-128/256 DMA accelerator** — `< 5%` CPU overhead with `aes-128-gcm`.
  - **Raspberry Pi 2 & NanoPi NEO2**: Easily run **`chacha20-poly1305`** or software **`aes-128-gcm`** at `~2–6%` of one core.
- **Korsak wire format:** Optional AEAD encryption (`none` default, `aes-128-gcm`, `chacha20-poly1305`) keeps the 12-byte RTP header as AAD, derives the key via `SHA-256(psk)`, uses a 12-byte nonce (`"KR" + rtp_header[2:12]`), and appends the 16-byte authentication tag. On SBCs using encrypted mode, install `pip install cryptography`. Keep encryption set to **`none`** for interoperability with third-party Dante/AES67 hardware.

### 11.3 SIP Telephone, Master Volume & New Key Types
- **SIP Telephone Page (`SIP` tab)**: Configure a SIP trunk/account, place/receive calls, hold/mute/DTMF, bridge calls onto any intercom channel or partyline, manage speed dials, and inspect call history.

![SIP Telephone and Intercom Call Bridge](public/docs/images/sip-telephone.svg)

- **New Key Types (Panel Config & Virtual/Stream Deck Panels)**:
  - `sip-dial`: Dials a preset number or opens a numeric **Telephone Keypad** (in-panel modal on Virtual Panel, full key-grid dialpad on Stream Deck).
  - `volume-up` / `volume-down`: Drives the overall **Master Volume** slider in Virtual Panels and **ALSA hardware mixer (`amixer`)** on Raspberry Pi / SBCs (software fallback if no mixer control exists).
  - `listen-only`: Mutes/unmutes incoming listen without talkback (ideal for 4-wires and partylines).
  - `default-talk` / `default-listen`: Starts latched ON (open talkback) or actively listening when the panel connects.
- **Virtual Panel `−` / `+` Crosspoint Trim**: Flanking buttons beside every channel meter allow direct one-click gain adjustment.
- **4-Wire Output Listen Configuration**: On output-capable `aes67` / `ifb` 4-wire ports in **Channels & 4-Wire**, expand **Listen Config** to select which incoming sources feed the output with per-source gain and TX/RX Unicast/Multicast toggles.
- **Stream Deck Key Colour Fix**: Fixed clipped rectangle borders (`w-1, h-1`) and switched idle keys to vivid tinted fills using configured/channel/action colors.

### 11.4 Waveshare ESP32-P4-ETH PoE Panel & 3D-Printable Case
Download the complete ESP-IDF v5.4+ bundle from **Hardware & Code → Waveshare ESP32-P4-ETH PoE + 240×240 IPS Panel** (`/api/download/esp32-p4-poe/...`):
- `CMakeLists.txt`, `main/CMakeLists.txt`, `sdkconfig.defaults`
- `main/korsak_esp32p4.c` (EMAC/IP101 PoE Ethernet, onboard ES8311 codec, AES67 unicast/multicast + HW AES-128-GCM, mDNS, WebSocket, ST7789 240×240 IPS color tally UI, 6 tactile buttons)
- `BUILD_GUIDE_ESP32P4.md` (BOM, wiring table, ESP-IDF build/flash steps, STL export commands)
- `korsak_esp32p4_enclosure.scad` (parametric OpenSCAD 3D-printable front shell, backplate with PoE vents, and desk tilt stand)

For step-by-step operator instructions, see **`USER_MANUAL.md`** (also available in-app under **Docs & README**).

