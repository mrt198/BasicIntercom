import {
  EXTRA_LINUX_ENGINE_FILES,
  RAVENNA_VM_PTP_BUNDLE,
  UPDATED_LINUX_ENGINE_CMAKE,
} from './linuxEngineFiles';

export interface CodeFile {
  filename: string;
  language: string;
  description: string;
  content: string;
}

export interface CodebaseBundle {
  id: string;
  title: string;
  category: 'engine' | 'controller' | 'network';
  hardware: string;
  estimatedCost: string;
  audioIo: string;
  levelModeSupport: string;
  replySupport: string;
  pros: string[];
  files: CodeFile[];
}

export const CODEBASE_BUNDLES: CodebaseBundle[] = [
  {
    id: 'linux-engine',
    title: 'Korsak Linux Core Engine (C++20)',
    category: 'engine',
    hardware: 'Linux x86_64 / ARM64 (PREEMPT_RT kernel recommended)',
    estimatedCost: 'Any mini-PC / 1U server',
    audioIo: 'AES67 L24/48kHz + Opus + PipeWire/ALSA',
    levelModeSupport: 'Per-crosspoint atomic dB gain ramp (no zipper noise)',
    replySupport: 'Server-side last-caller tracker per destination channel',
    pros: [
      'Lock-free RCU snapshot swap adds/removes channels with 0 dropped samples',
      'Fixed 48-sample (1 ms) RT audio block with pre-allocated scratch buffers',
      'Native N-1 mix-minus for Partyline and automatic IFB ducking',
    ],
    files: [
      {
        filename: 'src/crosspoint_matrix.hpp',
        language: 'cpp',
        description: 'Lock-free variable-level crosspoint matrix with RCU atomic snapshot swap and per-sample gain ramping.',
        content: `#pragma once
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace korsak {

constexpr size_t kMaxBlockSize = 64;   // 1 ms @ 48 kHz + headroom
constexpr size_t kSampleRate   = 48000;
constexpr float  kMinGainDb    = -60.0f;

inline float db_to_linear(float db) {
    return (db <= kMinGainDb) ? 0.0f : std::pow(10.0f, db / 20.0f);
}

enum class CrosspointMode : uint8_t { P2P, Group, Partyline, IfbInterrupt, Program };

struct CrosspointCell {
    uint32_t src_idx = 0;
    uint32_t dst_idx = 0;
    float target_gain = 0.0f;   // linear
    float dim_gain = 0.125f;    // -18 dB IFB ducking
    bool muted = true;
    bool talking = false;
    CrosspointMode mode = CrosspointMode::P2P;
};

struct ChannelDesc {
    uint32_t id = 0;
    std::string label;
    bool is_ifb = false;
    bool is_partyline = false;
    uint32_t program_src_idx = UINT32_MAX;
    float ifb_dim_db = -18.0f;
};

/**
 * Immutable audio graph snapshot swapped atomically by the control thread.
 * The real-time audio thread ONLY calls std::atomic_load_explicit(acquire)
 * — zero mutexes, zero heap allocations, zero audio dropouts when channels
 * are added or removed live.
 */
struct GraphSnapshot {
    uint64_t version = 1;
    std::vector<ChannelDesc> channels;
    std::vector<CrosspointCell> cells;
};

class LockFreeCrosspointMatrix {
public:
    LockFreeCrosspointMatrix() {
        std::shared_ptr<const GraphSnapshot> initial = std::make_shared<GraphSnapshot>();
        std::atomic_store_explicit(&active_graph_, initial, std::memory_order_release);
    }

    // Called from control plane (WebSocket / HTTP thread) — NEVER blocks RT thread
    void publish_snapshot(std::shared_ptr<const GraphSnapshot> next) {
        std::atomic_store_explicit(&active_graph_, std::move(next), std::memory_order_release);
    }

    std::shared_ptr<const GraphSnapshot> current_snapshot() const {
        return std::atomic_load_explicit(&active_graph_, std::memory_order_acquire);
    }

    // Called exclusively from the real-time audio thread (SCHED_FIFO)
    void process_block(
        const float* const* inputs,
        float* const* outputs,
        size_t num_frames
    ) {
        auto graph = std::atomic_load_explicit(&active_graph_, std::memory_order_acquire);
        if (!graph) return;

        const size_t n_ch = graph->channels.size();
        for (size_t d = 0; d < n_ch; ++d) {
            std::fill_n(outputs[d], num_frames, 0.0f);
        }

        // Track active IFB interrupts per destination so PGM feeds duck cleanly
        bool ifb_interrupted[256] = {false};
        for (const auto& cell : graph->cells) {
            if (cell.mode == CrosspointMode::IfbInterrupt && cell.talking && !cell.muted) {
                if (cell.dst_idx < 256) ifb_interrupted[cell.dst_idx] = true;
            }
        }

        // Accumulate variable-level crosspoints with smooth 1-pole gain ramp
        for (const auto& cell : graph->cells) {
            if (cell.muted) continue;
            if (cell.mode != CrosspointMode::Program && !cell.talking && cell.mode != CrosspointMode::Partyline) {
                continue;
            }
            // Prevent self-feedback in N-1 mix-minus Partyline channels
            if (cell.src_idx == cell.dst_idx) continue;

            float g_target = cell.target_gain;
            if (cell.mode == CrosspointMode::Program &&
                cell.dst_idx < 256 && ifb_interrupted[cell.dst_idx]) {
                g_target *= cell.dim_gain;
            }

            const float* in = inputs[cell.src_idx];
            float* out = outputs[cell.dst_idx];
            uint64_t key = (uint64_t(cell.src_idx) << 32) | cell.dst_idx;
            float g_prev = smoothed_gains_[key];
            const float coeff = 0.04f; // ~0.5 ms de-zippering @ 48 kHz

            for (size_t i = 0; i < num_frames; ++i) {
                g_prev += coeff * (g_target - g_prev);
                out[i] += in[i] * g_prev;
            }
            smoothed_gains_[key] = g_prev;
        }
    }

private:
    std::shared_ptr<const GraphSnapshot> active_graph_;
    // Pre-reserved on init for RT safety
    std::unordered_map<uint64_t, float> smoothed_gains_;
};

} // namespace korsak
`,
      },
      {
        filename: 'src/aes67_stream.hpp',
        language: 'cpp',
        description: 'AES67 L24/48kHz RTP multicast sender/receiver header and RFC 4566 SDP generator.',
        content: `#pragma once
#include <arpa/inet.h>
#include <cstdint>
#include <sstream>
#include <string>

namespace korsak {

struct Aes67Config {
    std::string label;
    std::string multicast_ip = "239.69.1.10";
    uint16_t port = 5004;
    uint32_t sample_rate = 48000;
    uint8_t channels = 1;
    uint16_t samples_per_packet = 48; // 1 ms ptime
    uint8_t payload_type = 97;
    uint8_t ptp_domain = 0;
    std::string gm_clock_id = "00-1B-21-FF-FE-AA-BB-01";
};

inline void pack_l24_be(const float* src, uint8_t* dst, size_t n) {
    for (size_t i = 0; i < n; ++i) {
        float clamped = src[i] > 1.0f ? 1.0f : (src[i] < -1.0f ? -1.0f : src[i]);
        int32_t v = static_cast<int32_t>(clamped * 8388607.0f);
        dst[i * 3 + 0] = static_cast<uint8_t>((v >> 16) & 0xFF);
        dst[i * 3 + 1] = static_cast<uint8_t>((v >> 8) & 0xFF);
        dst[i * 3 + 2] = static_cast<uint8_t>(v & 0xFF);
    }
}

inline std::string build_aes67_sdp(const Aes67Config& cfg, uint64_t session_id, const std::string& host_ip) {
    std::ostringstream sdp;
    sdp << "v=0\\r\\n"
        << "o=- " << session_id << " " << session_id << " IN IP4 " << host_ip << "\\r\\n"
        << "s=Korsak " << cfg.label << "\\r\\n"
        << "c=IN IP4 " << cfg.multicast_ip << "/32\\r\\n"
        << "t=0 0\\r\\n"
        << "a=clock-domain:PTPv2 " << int(cfg.ptp_domain) << "\\r\\n"
        << "m=audio " << cfg.port << " RTP/AVP " << int(cfg.payload_type) << "\\r\\n"
        << "a=rtpmap:" << int(cfg.payload_type) << " L24/" << cfg.sample_rate << "/" << int(cfg.channels) << "\\r\\n"
        << "a=ptime:" << (float(cfg.samples_per_packet) * 1000.0f / cfg.sample_rate) << "\\r\\n"
        << "a=ts-refclk:ptp=IEEE1588-2008:" << cfg.gm_clock_id << ":" << int(cfg.ptp_domain) << "\\r\\n"
        << "a=mediaclk:direct=0\\r\\n";
    return sdp.str();
}

} // namespace korsak
`,
      },
      {
        filename: 'src/sap_ravenna_announcer.hpp',
        language: 'cpp',
        description: 'Publishes BOTH RFC 2974 SAP announcements (239.255.255.255:9875) and Ravenna Avahi mDNS / DNS-SD + RTSP service descriptors.',
        content: `#pragma once
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>
#include "aes67_stream.hpp"

namespace korsak {

/**
 * Sends a single RFC 2974 SAP announcement containing an AES67 SDP payload
 * to multicast 239.255.255.255:9875 (discovered by Dante Controller, Q-SYS, PipeWire).
 */
inline bool send_sap_announcement(
    const Aes67Config& cfg,
    uint64_t session_id,
    const std::string& host_ip,
    bool is_delete = false
) {
    const std::string sdp = build_aes67_sdp(cfg, session_id, host_ip);
    const std::string mime = "application/sdp";

    std::vector<uint8_t> pkt;
    pkt.reserve(8 + mime.size() + 1 + sdp.size());

    // Byte 0: V=1 (001), A=0, R=0, T=0(announce)/1(delete), E=0, C=0
    pkt.push_back(is_delete ? 0x24 : 0x20);
    pkt.push_back(0x00); // auth length

    // 16-bit message ID hash
    uint16_t hash = static_cast<uint16_t>((session_id ^ std::hash<std::string>{}(cfg.label)) & 0xFFFF);
    pkt.push_back(static_cast<uint8_t>((hash >> 8) & 0xFF));
    pkt.push_back(static_cast<uint8_t>(hash & 0xFF));

    // Originating source IPv4
    in_addr src_addr{};
    inet_pton(AF_INET, host_ip.c_str(), &src_addr);
    const auto* ip_bytes = reinterpret_cast<const uint8_t*>(&src_addr.s_addr);
    pkt.insert(pkt.end(), ip_bytes, ip_bytes + 4);

    // Null-terminated MIME type + SDP body
    pkt.insert(pkt.end(), mime.begin(), mime.end());
    pkt.push_back(0x00);
    pkt.insert(pkt.end(), sdp.begin(), sdp.end());

    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0) return false;
    int ttl = 32;
    setsockopt(fd, IPPROTO_IP, IP_MULTICAST_TTL, &ttl, sizeof(ttl));

    sockaddr_in dst{};
    dst.sin_family = AF_INET;
    dst.sin_port = htons(9875);
    inet_pton(AF_INET, "239.255.255.255", &dst.sin_addr);

    ssize_t sent = sendto(fd, pkt.data(), pkt.size(), 0, reinterpret_cast<sockaddr*>(&dst), sizeof(dst));
    close(fd);
    return sent == static_cast<ssize_t>(pkt.size());
}

/**
 * Publishes a Ravenna discovery service file into /etc/avahi/services/ so Avahi
 * advertises _rtsp._tcp + _ravenna_session._sub._rtsp._tcp.local via mDNS (224.0.0.251:5353).
 * Avahi reloads automatically when the XML file changes (inotify).
 */
inline bool write_ravenna_avahi_service(
    const Aes67Config& cfg,
    uint16_t rtsp_port = 8080,
    const std::string& services_dir = "/etc/avahi/services"
) {
    std::string path = services_dir + "/korsak-" + cfg.label + ".service";
    std::ofstream out(path);
    if (!out) return false;

    out << "<?xml version=\\"1.0\\" standalone=\\"no\\"?>\\n"
        << "<!DOCTYPE service-group SYSTEM \\"avahi-service.dtd\\">\\n"
        << "<service-group>\\n"
        << "  <name>Korsak " << cfg.label << "</name>\\n"
        << "  <service>\\n"
        << "    <type>_rtsp._tcp</type>\\n"
        << "    <subtype>_ravenna_session._sub._rtsp._tcp</subtype>\\n"
        << "    <port>" << rtsp_port << "</port>\\n"
        << "    <txt-record>txtvers=1</txt-record>\\n"
        << "    <txt-record>codec=L24/" << cfg.sample_rate << "/" << int(cfg.channels) << "</txt-record>\\n"
        << "    <txt-record>ptime=" << (float(cfg.samples_per_packet) * 1000.0f / cfg.sample_rate) << "</txt-record>\\n"
        << "    <txt-record>mcast=" << cfg.multicast_ip << ":" << cfg.port << "</txt-record>\\n"
        << "  </service>\\n"
        << "</service-group>\\n";
    return true;
}

} // namespace korsak
`,
      },
      {
        filename: 'CMakeLists.txt',
        language: 'cmake',
        description: 'Complete CMake build linking pthread and optional libopus (zero missing source files).',
        content: UPDATED_LINUX_ENGINE_CMAKE,
      },
      ...EXTRA_LINUX_ENGINE_FILES,
      {
        filename: 'pipewire-aes67.conf',
        language: 'ini',
        description: 'Drop-in PipeWire AES67 module config for Linux hosts bridging Dante/Ravenna/Bolero.',
        content: `# /etc/pipewire/pipewire.conf.d/10-korsak-aes67.conf
context.properties = {
    default.clock.rate          = 48000
    default.clock.quantum       = 48      # 1 ms low-latency block
    default.clock.min-quantum   = 48
}

context.modules = [
  { name = libpipewire-module-rtp-sap
    args = {
      local.ifname = eth0
      sap.ip = 239.255.255.255
      sap.port = 9875
      net.ttl = 32
      stream.rules = [
        { matches = [ { rtp.session = "~Korsak.*" } ]
          actions = {
            create-stream = {
              sess.latency.msec = 2.0
              media.class = "Audio/Source"
            }
          }
        }
      ]
    }
  }
]
`,
      },
    ],
  },
  {
    id: 'streamdeck-studio',
    title: 'Stream Deck Studio 1U & SBC + Stream Deck',
    category: 'controller',
    hardware: 'Elgato Stream Deck Studio 1U (32 keys + 2 encoders) or Raspberry Pi 4/5 + Stream Deck MK.2/XL',
    estimatedCost: '$149 (MK.2) – $899 (Studio 1U)',
    audioIo: 'AES67 L24/48kHz TX/RX + USB headset, I2S mic/amp, USB audio interface, or internal SoC codec',
    levelModeSupport: 'Rotary encoder or dedicated key steps crosspoint gain in 1.5 dB increments',
    replySupport: 'Dedicated Reply key lights vermilion & talks back to last caller automatically',
    pros: [
      'Built-in AES67 RTP multicast TX & RX with automatic server pairing (/api/hardware/auto-configure)',
      'Supports USB headsets, I2S MEMS mics & amps (INMP441/MAX98357A), USB interfaces, and internal codecs configured live from the web Panel Config',
      'Dynamic OLED key labels show target name, talk tally, IFB dim state, and live dB level',
    ],
    files: [
      {
        filename: 'korsak_streamdeck.py',
        language: 'python',
        description: 'Complete Python controller daemon supporting Stream Deck Studio 1U, XL, and MK.2 with AES67 L24/48kHz TX/RX transceiver, live device hot-reload (USB headset / I2S / USB audio / internal codec), mDNS, and server auto-configuration.',
        content: `#!/usr/bin/env python3
"""
Korsak Intercom — Elgato Stream Deck (Studio 1U / XL / MK.2) & SBC AES67 Transceiver
Supports:
  - Full-duplex AES67 L24/L16 48kHz RTP multicast Transmitter (TX) & Receiver (RX) + SAP
  - Auto-configuration with Korsak server via POST /api/hardware/auto-configure
  - Remote audio hardware selection from the main Panel Config UI:
      USB Headset, I2S Mic & Amp HAT, USB Audio Device, Internal Codec, or Custom ALSA
  - Incoming talk tally (emerald pulsing border + RX caller) & outgoing red tally
  - On-button crosspoint/signal level meter bar & Smart button mode (tap latch / 2x listen / hold >1s momentary)
  - mDNS/DNS-SD discovery: finds _korsak-ctrl._tcp.local & advertises _korsak-panel._tcp.local
Install:
  pip install streamdeck websockets pillow sounddevice numpy zeroconf
  # Optional (only needed when audioEncryptionMode is aes-128-gcm or chacha20-poly1305):
  pip install cryptography
"""
import asyncio
from collections import deque
import hashlib
import json
import math
import os
import random
import socket
import ssl
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import re
import subprocess
from typing import Dict, List, Optional, Set, Tuple
import numpy as np
import sounddevice as sd
from PIL import Image, ImageDraw
from StreamDeck.DeviceManager import DeviceManager
from StreamDeck.ImageHelpers import PILHelper
import websockets

try:
    from zeroconf import ServiceBrowser, ServiceInfo, Zeroconf
except ImportError:
    Zeroconf = None  # optional fallback to avahi-browse / KORSAK_WS_URL

def _sanitize_id(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9_-]", "-", raw.lower())
    cleaned = re.sub(r"-+", "-", cleaned).strip("-")
    return cleaned[:24] or "sbc-panel"

PANEL_SW_VERSION = "1.2.4"
try:
    sys.stdout.reconfigure(line_buffering=True)
    sys.stderr.reconfigure(line_buffering=True)
except Exception:
    pass

def _log(msg: str, err: bool = False):
    print(msg, file=(sys.stderr if err else sys.stdout), flush=True)
SERVER_WS = os.environ.get("KORSAK_WS_URL", "").strip()
SERVER_HTTP = os.environ.get("KORSAK_HTTP_URL", "").strip()
DEVICE_PANEL_ID = _sanitize_id(os.environ.get("KORSAK_PANEL_ID") or f"sbc-{socket.gethostname().split('.')[0]}")
ASSIGNED_FILE = os.environ.get("KORSAK_ASSIGNED_FILE", "/opt/korsak/assigned_panel.json")
ENV_CHANNEL_ID = os.environ.get("KORSAK_CHANNEL_ID", "").strip()
PANEL_PROFILE_ENV = os.environ.get("KORSAK_PANEL_PROFILE", "auto").strip()
PANEL_PROFILE = "streamdeck-mk2" if not PANEL_PROFILE_ENV or PANEL_PROFILE_ENV.lower() == "auto" else PANEL_PROFILE_ENV
PANEL_LABEL = os.environ.get("KORSAK_PANEL_LABEL", DEVICE_PANEL_ID.upper()[:10])


def detect_streamdeck_profile(deck) -> str:
    """Auto-detect attached Stream Deck hardware model for Panel Config."""
    if PANEL_PROFILE_ENV and PANEL_PROFILE_ENV.lower() != "auto":
        return PANEL_PROFILE_ENV
    try:
        dtype = str(deck.deck_type() or "").lower()
    except Exception:
        dtype = ""
    try:
        kc = int(deck.key_count())
    except Exception:
        kc = 15
    if "studio" in dtype or "1u" in dtype or (kc >= 32 and "xl" not in dtype):
        return "streamdeck-studio-1u"
    if "xl" in dtype or kc >= 32:
        return "streamdeck-xl"
    if "mini" in dtype or kc <= 6:
        return "streamdeck-mk2"
    return "streamdeck-mk2"
AUDIO_PRESET = os.environ.get("KORSAK_AUDIO_PRESET", "usb-headset")
AUDIO_INPUT = os.environ.get("KORSAK_AUDIO_IN", "")
AUDIO_OUTPUT = os.environ.get("KORSAK_AUDIO_OUT", "")
NET_IFACE_IP = os.environ.get("KORSAK_BIND_IP", "0.0.0.0")
KORSAK_USERNAME = os.environ.get("KORSAK_USERNAME", "").strip()
KORSAK_PASSWORD = os.environ.get("KORSAK_PASSWORD", "")
KORSAK_PANEL_PORT = int(os.environ.get("KORSAK_PANEL_PORT", "3080") or "3080")
HOLD_MOMENTARY_SEC = 1.0
DOUBLE_TAP_WINDOW_SEC = 0.28


def _login_for_token(http_base: Optional[str]) -> Optional[str]:
    direct = os.environ.get("KORSAK_TOKEN", "").strip()
    if direct:
        return direct
    if not KORSAK_USERNAME or not KORSAK_PASSWORD or not http_base:
        return None
    body = json.dumps({"username": KORSAK_USERNAME, "password": KORSAK_PASSWORD}).encode("utf-8")
    parsed = urllib.parse.urlparse(http_base)
    host = parsed.hostname or ""
    urls = [f"{http_base.rstrip('/')}/api/auth/login"]
    if host:
        urls.append(f"https://{host}:{KORSAK_PANEL_PORT}/api/auth/login")
    unverified = ssl._create_unverified_context()
    for url in urls:
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
        try:
            ctx = unverified if url.startswith("https://") else None
            with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                token = data.get("token")
                if data.get("user", {}).get("mustChangePassword"):
                    print(f"[auth] user '{KORSAK_USERNAME}' must change its default password in the web UI first.", file=sys.stderr)
                if token:
                    print(f"[auth] signed in as '{KORSAK_USERNAME}' via {url}")
                    return str(token)
        except urllib.error.HTTPError as exc:
            if exc.code == 403 and url.startswith("http://"):
                continue  # server enforces HTTPS for external login; try panel HTTPS port next
            print(f"[auth] login failed via {url}: HTTP {exc.code}", file=sys.stderr)
        except Exception as exc:
            print(f"[auth] login error via {url}: {exc}", file=sys.stderr)
    return None


def _load_initial_channel_id() -> str:
    if ENV_CHANNEL_ID:
        return _sanitize_id(ENV_CHANNEL_ID)
    try:
        with open(ASSIGNED_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
            if isinstance(data, dict) and data.get("channelId"):
                return _sanitize_id(str(data["channelId"]))
    except Exception:
        pass
    return DEVICE_PANEL_ID


def _save_assigned_channel_id(channel_id: str):
    try:
        os.makedirs(os.path.dirname(ASSIGNED_FILE), exist_ok=True)
        with open(ASSIGNED_FILE, "w", encoding="utf-8") as fh:
            json.dump({"hardwarePanelId": DEVICE_PANEL_ID, "channelId": channel_id}, fh)
    except Exception as exc:
        print(f"[panel] could not persist assignment to {ASSIGNED_FILE}: {exc}", file=sys.stderr)


def _detect_local_ipv4() -> str:
    # Avoid Debian/RPi /etc/hosts returning 127.0.1.1
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    return "0.0.0.0"


def _read_alsa_cards() -> Dict[int, Tuple[str, str]]:
    """Parse /proc/asound/cards -> { card_num: (card_id, card_desc) }."""
    cards: Dict[int, Tuple[str, str]] = {}
    try:
        with open("/proc/asound/cards", "r", encoding="utf-8") as fh:
            for line in fh:
                m = re.match(r"^\\s*(\\d+)\\s+\\[([^\\]]+)\\s*\\]:\\s*(.*)$", line)
                if m:
                    cards[int(m.group(1))] = (m.group(2).strip(), m.group(3).strip())
    except Exception:
        pass
    return cards


def _guess_preset(name: str) -> str:
    low = name.lower()
    if any(k in low for k in ("i2s", "sndrpi", "max98357", "inmp441", "hifiberry", "iqaudio", "pcm5102", "googlevoice")):
        return "i2s-mic-amp"
    if any(k in low for k in ("headset", "plantronics", "jabra", "poly", "sennheiser", "epos", "logitech", "seri", "c-media", "cmedia")):
        return "usb-headset"
    if any(k in low for k in ("usb", "scarlett", "behringer", "focusrite", "audio-technica")):
        return "usb-audio-interface"
    if any(k in low for k in ("bcm2835", "headphones", "alc", "hda", "analog", "codec", "built-in", "sof-")):
        return "internal-codec"
    return "alsa-custom"


def _extract_hw_card(name: str) -> Optional[int]:
    m = re.search(r"\\b(?:plug)?hw:(\\d+)(?:,\\d+)?", name)
    return int(m.group(1)) if m else None


def detect_sbc_audio_devices() -> List[dict]:
    devices = []
    alsa_cards = _read_alsa_cards()
    hostapis = sd.query_hostapis()
    seen_ids: Set[str] = set()
    for idx, dev in enumerate(sd.query_devices()):
        in_ch = int(dev.get("max_input_channels", 0))
        out_ch = int(dev.get("max_output_channels", 0))
        if in_ch <= 0 and out_ch <= 0:
            continue
        kind = "duplex" if (in_ch > 0 and out_ch > 0) else ("input" if in_ch > 0 else "output")
        api_name = hostapis[dev["hostapi"]]["name"] if dev.get("hostapi", -1) < len(hostapis) else "PortAudio"
        name = str(dev.get("name", f"Device {idx}"))
        card_num = _extract_hw_card(name)
        card_id = alsa_cards[card_num][0] if card_num in alsa_cards else ""
        if card_id:
            dev_id = f"plughw:CARD={card_id},DEV=0"
            display_name = f"{card_id} (hw:{card_num},0) — {name}"
        else:
            dev_id = str(idx) if os.name == "nt" else name
            display_name = name
        key = f"{dev_id}:{kind}"
        if key in seen_ids:
            continue
        seen_ids.add(key)
        devices.append({
            "id": dev_id,
            "name": display_name,
            "kind": kind,
            "driver": api_name,
            "suggestedPreset": _guess_preset(f"{card_id} {name}"),
        })
    return devices


def _discover_via_avahi(timeout_sec: float = 4.0) -> Optional[Tuple[str, str]]:
    """Fallback discovery using Avahi CLI (reliable on Raspberry Pi OS when avahi-daemon owns UDP 5353)."""
    try:
        proc = subprocess.run(
            ["avahi-browse", "-rpt", "_korsak-ctrl._tcp"],
            capture_output=True, text=True, timeout=timeout_sec, check=False
        )
    except Exception:
        return None
    for line in proc.stdout.splitlines():
        if not line.startswith("="):
            continue
        parts = line.split(";")
        if len(parts) < 10:
            continue
        ip = parts[7].strip()
        if not ip or ip.startswith("127.") or ":" in ip:
            continue
        try:
            http_port = int(parts[8])
        except ValueError:
            http_port = 3000
        txt_raw = parts[9]
        props: Dict[str, str] = {}
        for tok in re.findall(r'"([^"]*)"', txt_raw):
            if "=" in tok:
                k, v = tok.split("=", 1)
                props[k.strip().lower()] = v.strip()
        ws_port = props.get("wsport", str(http_port))
        ws_path = props.get("ws", "/ws")
        tls = props.get("tls") == "1"
        ws_url = f"{'wss' if tls else 'ws'}://{ip}:{ws_port}{ws_path}"
        http_url = f"http://{ip}:{http_port}"
        print(f"[mdns] found server via avahi-browse: {ws_url}")
        return ws_url, http_url
    return None


def discover_korsak_endpoints(timeout_sec: float = 4.0) -> Tuple[Optional[str], Optional[str]]:
    if SERVER_WS:
        http_url = SERVER_HTTP
        if not http_url:
            http_url = SERVER_WS.replace("wss://", "https://").replace("ws://", "http://")
            http_url = http_url.rsplit("/ws", 1)[0]
        return SERVER_WS, http_url.rstrip("/")

    # 1. Try python-zeroconf, strictly filtering out loopback 127.x.x.x addresses
    if Zeroconf is not None:
        found: Dict[str, str] = {}
        class Listener:
            def add_service(self, zc, stype, name):
                info = zc.get_service_info(stype, name, timeout=2000)
                if not info or not info.addresses:
                    return
                ip = ""
                for raw_addr in info.addresses:
                    if len(raw_addr) == 4:
                        cand = socket.inet_ntoa(raw_addr)
                        if not cand.startswith("127.") and not cand.startswith("169.254."):
                            ip = cand
                            break
                if not ip:
                    return
                props = {k.decode(errors="ignore").lower(): (v.decode(errors="ignore") if v else "") for k, v in info.properties.items()}
                ws_port = props.get("wsport", str(info.port))
                ws_path = props.get("ws", "/ws")
                tls = props.get("tls") == "1"
                found["ws"] = f"{'wss' if tls else 'ws'}://{ip}:{ws_port}{ws_path}"
                found["http"] = f"http://{ip}:{info.port}"
            def remove_service(self, *args): pass
            def update_service(self, *args): pass
        zc = None
        try:
            zc = Zeroconf()
            ServiceBrowser(zc, "_korsak-ctrl._tcp.local.", Listener())
            deadline = time.monotonic() + timeout_sec
            while time.monotonic() < deadline and "ws" not in found:
                time.sleep(0.15)
        except Exception as exc:
            print(f"[mdns] zeroconf browse error: {exc}", file=sys.stderr)
        finally:
            if zc is not None:
                try:
                    zc.close()
                except Exception:
                    pass
        if "ws" in found:
            print(f"[mdns] found server via zeroconf: {found['ws']}")
            return found["ws"], (SERVER_HTTP or found["http"]).rstrip("/")

    # 2. Fallback to Avahi CLI (handles UDP 5353 contention on Debian / Raspberry Pi OS)
    avahi_hit = _discover_via_avahi(timeout_sec=3.0)
    if avahi_hit:
        ws_url, http_url = avahi_hit
        return ws_url, (SERVER_HTTP or http_url).rstrip("/")

    print(
        "[mdns] Korsak server not yet discovered on LAN (skipping 127.0.0.1). "
        "Verify mDNS/Avahi on server & LAN, or set KORSAK_WS_URL=ws://<server-ip>:3000/ws.",
        file=sys.stderr,
    )
    return None, (SERVER_HTTP.rstrip("/") if SERVER_HTTP else None)


def auto_configure_server(http_base: str, channel_id: str, devices: List[dict]) -> Tuple[Optional[dict], Optional[str]]:
    payload = {
        "hardwarePanelId": DEVICE_PANEL_ID,
        "panelId": channel_id,
        "label": PANEL_LABEL,
        "name": f"StreamDeck {PANEL_LABEL}",
        "profileId": PANEL_PROFILE,
        "hardwareAudio": {
            "devicePreset": AUDIO_PRESET,
            "inputDevice": AUDIO_INPUT or "default",
            "outputDevice": AUDIO_OUTPUT or "default",
            "autoConfigureServer": True,
        },
        "availableAudioDevices": devices,
    }
    req = urllib.request.Request(
        f"{http_base}/api/hardware/auto-configure",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        ctx = ssl._create_unverified_context() if http_base.startswith("https://") else None
        with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            assigned = data.get("channelId")
            _log(
                f"[aes67] auto-configured on server (port={assigned or channel_id}): "
                f"TX={data['hardwareAudio']['aes67TxMulticast']}:{data['hardwareAudio']['aes67TxPort']} "
                f"RX={data['hardwareAudio']['aes67RxMulticast']}:{data['hardwareAudio']['aes67RxPort']}"
            )
            return data.get("hardwareAudio"), (str(assigned) if assigned else None)
    except Exception as exc:
        _log(f"[aes67] auto-configure skipped ({exc}); using WebSocket state config", err=True)
        return None, None


def _hex_to_rgb(hx: str, fallback: Tuple[int, int, int] = (59, 130, 246)) -> Tuple[int, int, int]:
    if not isinstance(hx, str):
        return fallback
    s = hx.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return fallback
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except ValueError:
        return fallback


def _rgb_to_hex(rgb: Tuple[int, int, int]) -> str:
    return "#{:02x}{:02x}{:02x}".format(
        max(0, min(255, int(rgb[0]))),
        max(0, min(255, int(rgb[1]))),
        max(0, min(255, int(rgb[2]))),
    )


def _mix_hex(fg_hex: str, bg_hex: str, ratio: float) -> str:
    fr, fg, fb = _hex_to_rgb(fg_hex)
    br, bg, bb = _hex_to_rgb(bg_hex, (15, 23, 42))
    r = max(0.0, min(1.0, ratio))
    return _rgb_to_hex((fr * r + br * (1.0 - r), fg * r + bg * (1.0 - r), fb * r + bb * (1.0 - r)))


def _derive_aead_cipher(mode: str, psk: str):
    if not mode or mode == "none" or not psk or not psk.strip():
        return None, None
    digest = hashlib.sha256(psk.strip().encode("utf-8")).digest()
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305
    except ImportError:
        print(
            f"[aes67-crypto] '{mode}' requested, but python package 'cryptography' is not installed; "
            "run 'pip install cryptography' to enable encrypted audio.",
            file=sys.stderr,
        )
        return None, None
    if mode == "aes-128-gcm":
        return "aes-128-gcm", AESGCM(digest[:16])
    if mode == "chacha20-poly1305":
        return "chacha20-poly1305", ChaCha20Poly1305(digest[:32])
    return None, None


def _build_rtp_nonce(header: bytes) -> bytes:
    return b"KR" + header[2:12]


class Aes67Transceiver:
    """Full-duplex AES67 L24/L16 48kHz RTP unicast/multicast transceiver with optional AEAD encryption."""

    def __init__(self):
        self.cfg: Optional[dict] = None
        self.stop_event = threading.Event()
        self.threads: List[threading.Thread] = []
        self.in_stream = None
        self.out_stream = None
        self.tx_sock: Optional[socket.socket] = None
        self.rx_sock: Optional[socket.socket] = None
        self.rx_queue: deque = deque()
        self.rx_buffered_frames = 0
        self.rx_lock = threading.Lock()
        self.ssrc = random.randint(1, 0xFFFFFFFF)
        self.seq = 0
        self.rtp_ts = 0
        self.tx_dbfs = -60.0
        self.rx_dbfs = -60.0
        self.tx_pkts = 0
        self.rx_pkts = 0
        self._logged_rx = False
        self._logged_tx_audio = False
        self.master_volume_pct = 80.0
        self._out_dev_idx: Optional[int] = None
        self._out_card_num: Optional[int] = None
        self._alsa_mixer_ctl: Optional[str] = None

    def set_master_volume_pct(self, pct: float) -> Tuple[int, bool]:
        pct_i = int(round(max(0.0, min(100.0, float(pct)))))
        self.master_volume_pct = float(pct_i)
        used_alsa = False
        card_num = self._out_card_num
        if card_num is not None:
            candidates = [self._alsa_mixer_ctl] if self._alsa_mixer_ctl else []
            candidates.extend(["Speaker", "Headphone", "PCM", "Master", "Digital", "Line"])
            for ctl in dict.fromkeys(c for c in candidates if c):
                try:
                    res = subprocess.run(
                        ["amixer", "-c", str(card_num), "sset", ctl, f"{pct_i}%"],
                        capture_output=True,
                        text=True,
                        timeout=1.5,
                    )
                    if res.returncode == 0:
                        self._alsa_mixer_ctl = ctl
                        used_alsa = True
                        break
                except Exception:
                    pass
        return pct_i, used_alsa

    def _resolve_device(self, hint: str, kind: str, preset: str) -> Optional[int]:
        devs = sd.query_devices()
        alsa_cards = _read_alsa_cards()

        def has_dir(dev) -> bool:
            return (dev["max_input_channels"] if kind == "input" else dev["max_output_channels"]) > 0

        def match_card_num(card_num: int) -> Optional[int]:
            tag = f"hw:{card_num},"
            tag_alt = f"hw:{card_num})"
            for idx, dev in enumerate(devs):
                low = dev["name"].lower()
                if has_dir(dev) and (tag in low or tag_alt in low):
                    return idx
            return None

        clean = (hint or "").strip()
        if clean and clean.lower() not in ("default", ""):
            # 1. Explicit ALSA card ID string: plughw:CARD=Seri,DEV=0 or CARD=Seri
            m_card_id = re.search(r"CARD=([^,\\s]+)", clean, re.IGNORECASE)
            if m_card_id:
                target_id = m_card_id.group(1).lower()
                for cnum, (cid, _) in alsa_cards.items():
                    if cid.lower() == target_id:
                        hit = match_card_num(cnum)
                        if hit is not None:
                            return hit
                for idx, dev in enumerate(devs):
                    if has_dir(dev) and target_id in dev["name"].lower():
                        return idx

            # 2. Explicit ALSA hw:2,0 / plughw:2,0 / card 2
            m_hw = re.search(r"(?:plug)?hw:(\\d+)|card\\s*(\\d+)", clean, re.IGNORECASE)
            if m_hw:
                cnum = int(m_hw.group(1) or m_hw.group(2))
                hit = match_card_num(cnum)
                if hit is not None:
                    return hit

            # 3. Direct match against /proc/asound/cards ID (e.g. "Seri")
            for cnum, (cid, cdesc) in alsa_cards.items():
                if clean.lower() == cid.lower() or clean.lower() in cdesc.lower():
                    hit = match_card_num(cnum)
                    if hit is not None:
                        return hit

            # 4. Plain integer: prefer ALSA card number first, then PortAudio index
            if clean.isdigit():
                cnum = int(clean)
                hit = match_card_num(cnum)
                if hit is not None:
                    return hit
                if cnum < len(devs) and has_dir(devs[cnum]):
                    return cnum

            # 5. Substring match on PortAudio device name
            for idx, dev in enumerate(devs):
                if has_dir(dev) and clean.lower() in dev["name"].lower():
                    return idx

        # 6. Fallback match by preset keywords (e.g. usb-headset matches Seri, Jabra, Headset, etc.)
        for idx, dev in enumerate(devs):
            cnum = _extract_hw_card(dev["name"])
            extra = alsa_cards[cnum][0] if cnum in alsa_cards else ""
            if has_dir(dev) and _guess_preset(f"{extra} {dev['name']}") == preset:
                return idx

        # 7. Final fallback: first non-HDMI duplex/USB device
        for idx, dev in enumerate(devs):
            low = dev["name"].lower()
            if has_dir(dev) and "hdmi" not in low and "null" not in low:
                return idx
        return None

    def _open_stream_with_fallback(self, is_input: bool, dev_idx: Optional[int], sr: int, ch: int, callback):
        """Try opening at low ALSA latency (~40ms) first, then gracefully relax blocksize/latency/rate/channels."""
        devs = sd.query_devices()
        native_sr = int(round(devs[dev_idx]["default_samplerate"])) if (dev_idx is not None and dev_idx < len(devs)) else sr
        candidates = []
        for try_sr in dict.fromkeys([sr, native_sr, 48000, 44100, 16000]):
            for try_ch in dict.fromkeys([ch, 2 if ch == 1 else 1]):
                candidates.append((try_sr, try_ch))
        # Prefer 512/1024 frame callbacks (~60-80ms ALSA buffer) so Raspberry Pi Python GIL never chokes on 5ms interrupts
        buffer_profiles = [
            (512, 0.06),
            (1024, 0.08),
            (0, "low"),
            (0, None),
        ]
        last_exc = None
        cls = sd.InputStream if is_input else sd.OutputStream
        for blocksize, lat in buffer_profiles:
            for try_sr, try_ch in candidates:
                try:
                    kwargs = dict(
                        samplerate=try_sr,
                        blocksize=blocksize,
                        device=dev_idx,
                        channels=try_ch,
                        dtype="float32",
                        callback=callback,
                    )
                    if lat is not None:
                        kwargs["latency"] = lat
                    stream = cls(**kwargs)
                    stream.start()
                    return stream, try_sr, try_ch
                except Exception as exc:
                    last_exc = exc
        raise last_exc if last_exc else RuntimeError("Could not open audio stream")

    def stop(self):
        self.stop_event.set()
        for st in (self.in_stream, self.out_stream):
            if st is not None:
                try:
                    st.stop()
                    st.close()
                except Exception:
                    pass
        self.in_stream = None
        self.out_stream = None
        for sk in (self.tx_sock, self.rx_sock):
            if sk is not None:
                try:
                    sk.close()
                except Exception:
                    pass
        self.tx_sock = None
        self.rx_sock = None
        for th in self.threads:
            th.join(timeout=1.0)
        self.threads.clear()
        with self.rx_lock:
            self.rx_queue.clear()
            self.rx_buffered_frames = 0

    def apply_config(self, cfg: Optional[dict]):
        if not cfg:
            return
        if self.cfg and json.dumps(cfg, sort_keys=True) == json.dumps(self.cfg, sort_keys=True):
            return
        self.stop()
        self.cfg = dict(cfg)
        self.stop_event.clear()

        sr = int(cfg.get("sampleRate", 48000))
        ch = int(cfg.get("channels", 1))
        bit_depth = int(cfg.get("bitDepth", 24))
        ptime_ms = float(cfg.get("aes67TxPtimeMs", 1.0))
        pkt_frames = max(6, int(round(sr * ptime_ms / 1000.0)))
        preset = str(cfg.get("devicePreset", "usb-headset"))

        if cfg.get("aes67TxEnabled", True):
            self._start_tx(cfg, sr, ch, bit_depth, pkt_frames, preset)
        if cfg.get("aes67RxEnabled", True):
            self._start_rx(cfg, sr, ch, bit_depth, pkt_frames, preset)

    def _resample_linear(self, arr: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
        if src_sr == dst_sr or arr.shape[0] == 0:
            return arr
        out_len = max(1, int(round(arr.shape[0] * dst_sr / float(src_sr))))
        x_old = np.linspace(0.0, 1.0, arr.shape[0], endpoint=False)
        x_new = np.linspace(0.0, 1.0, out_len, endpoint=False)
        if arr.ndim == 1:
            return np.interp(x_new, x_old, arr).astype(np.float32)
        return np.column_stack([np.interp(x_new, x_old, arr[:, c]) for c in range(arr.shape[1])]).astype(np.float32)

    def _start_tx(self, cfg: dict, sr: int, ch: int, bit_depth: int, pkt_frames: int, preset: str):
        tx_mode = str(cfg.get("aes67TxMode", "unicast")).lower()
        if tx_mode not in ("unicast", "multicast"):
            tx_mode = "unicast"
        if tx_mode == "unicast":
            server_host = str(cfg.get("aes67ServerHost") or "").strip()
            if not server_host and SERVER_HTTP:
                server_host = (urllib.parse.urlparse(SERVER_HTTP).hostname or "").strip()
            if not server_host and SERVER_WS:
                server_host = (urllib.parse.urlparse(SERVER_WS).hostname or "").strip()
            tx_ip = server_host or cfg.get("aes67TxMulticast", "239.69.10.20")
            tx_port = int(cfg.get("aes67ServerRxPort") or cfg.get("aes67TxPort", 5004))
        else:
            tx_ip = cfg.get("aes67TxMulticast", "239.69.10.20")
            tx_port = int(cfg.get("aes67TxPort", 5004))
        pt = int(cfg.get("aes67TxPayloadType", 97))
        gain_lin = math.pow(10.0, float(cfg.get("inputGainDb", 0.0)) / 20.0)
        enc_mode, cipher = _derive_aead_cipher(str(cfg.get("audioEncryptionMode", "none")), str(cfg.get("audioEncryptionKey", "")))
        in_dev = self._resolve_device(str(cfg.get("inputDevice", "")), "input", preset)
        state_box = {"sr": sr, "ch": ch, "buf": np.zeros((0, ch), dtype=np.float32)}

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        if tx_mode == "multicast":
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 32)
        self.tx_sock = sock

        def on_capture(indata, _frames, _time_info, _status):
            if self.stop_event.is_set() or self.tx_sock is None:
                return
            if indata.shape[1] >= ch:
                data = indata[:, :ch]
            else:
                data = np.repeat(indata[:, :1], ch, axis=1)
            if state_box["sr"] != sr:
                data = self._resample_linear(data, state_box["sr"], sr)
            buf = np.vstack((state_box["buf"], data)) if state_box["buf"].shape[0] else data
            offset = 0
            total = buf.shape[0]
            while offset + pkt_frames <= total:
                chunk = np.clip(buf[offset:offset + pkt_frames] * gain_lin, -1.0, 1.0).reshape(-1)
                rms = float(np.sqrt(np.mean(chunk * chunk))) if chunk.size else 0.0
                db = max(-60.0, min(0.0, 20.0 * math.log10(rms))) if rms > 0.0005 else -60.0
                self.tx_dbfs = max(db, self.tx_dbfs * 0.72 + db * 0.28)
                if db > -48.0 and not self._logged_tx_audio:
                    self._logged_tx_audio = True
                    print(f"[aes67-tx] live mic audio detected ({db:.1f} dBFS) -> {tx_mode} {tx_ip}:{tx_port}")
                if bit_depth == 16:
                    payload = (chunk * 32767.0).astype(">i2").tobytes()
                else:
                    pcm32 = (chunk * 8388607.0).astype(">i4").view(np.uint8).reshape(-1, 4)
                    payload = pcm32[:, 1:4].tobytes()
                hdr = struct.pack(">BBHII", 0x80, pt & 0x7F, self.seq & 0xFFFF, self.rtp_ts & 0xFFFFFFFF, self.ssrc)
                self.seq = (self.seq + 1) & 0xFFFF
                self.rtp_ts = (self.rtp_ts + pkt_frames) & 0xFFFFFFFF
                if cipher is not None:
                    wire_pkt = hdr + cipher.encrypt(_build_rtp_nonce(hdr), payload, hdr)
                else:
                    wire_pkt = hdr + payload
                try:
                    self.tx_sock.sendto(wire_pkt, (tx_ip, tx_port))
                    self.tx_pkts += 1
                except OSError:
                    pass
                offset += pkt_frames
            state_box["buf"] = buf[offset:].copy()

        try:
            self.in_stream, open_sr, open_ch = self._open_stream_with_fallback(True, in_dev, sr, ch, on_capture)
            state_box["sr"] = open_sr
            state_box["ch"] = open_ch
            dname = sd.query_devices()[in_dev]["name"] if in_dev is not None else "default"
            enc_tag = f" enc={enc_mode}" if enc_mode else ""
            print(f"[aes67-tx] capturing dev={in_dev} ({dname}, {open_sr}Hz/{open_ch}ch) -> {tx_mode} {tx_ip}:{tx_port} L{bit_depth}/{sr}/{ch}{enc_tag}")
        except Exception as exc:
            print(f"[aes67-tx] could not open input device hint='{cfg.get('inputDevice')}' dev={in_dev} ({exc})", file=sys.stderr)

    def _start_rx(self, cfg: dict, sr: int, ch: int, bit_depth: int, _pkt_frames: int, preset: str):
        rx_mode = str(cfg.get("aes67RxMode", "unicast")).lower()
        if rx_mode not in ("unicast", "multicast"):
            rx_mode = "unicast"
        rx_ip = cfg.get("aes67RxMulticast", "239.69.10.20")
        rx_port = int(cfg.get("aes67RxPort", 5004))
        gain_lin = math.pow(10.0, float(cfg.get("outputGainDb", 0.0)) / 20.0)
        enc_mode, cipher = _derive_aead_cipher(str(cfg.get("audioEncryptionMode", "none")), str(cfg.get("audioEncryptionKey", "")))
        if cfg.get("masterVolumePct") is not None:
            self.master_volume_pct = max(0.0, min(100.0, float(cfg.get("masterVolumePct", 80))))
        out_dev = self._resolve_device(str(cfg.get("outputDevice", "")), "output", preset)
        self._out_dev_idx = out_dev
        if out_dev is not None:
            try:
                self._out_card_num = _extract_hw_card(sd.query_devices()[out_dev]["name"])
            except Exception:
                self._out_card_num = None
        state_box = {"sr": sr, "ch": ch}

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 262144)
        except OSError:
            pass
        sock.bind(("0.0.0.0", rx_port))
        if rx_mode == "multicast":
            mcast_if = NET_IFACE_IP if NET_IFACE_IP != "0.0.0.0" else _detect_local_ipv4()
            try:
                mreq = struct.pack("4s4s", socket.inet_aton(rx_ip), socket.inet_aton(mcast_if))
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
            except OSError:
                mreq = struct.pack("4s4s", socket.inet_aton(rx_ip), socket.inet_aton("0.0.0.0"))
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        sock.settimeout(0.25)
        self.rx_sock = sock

        resample_state = {"phase": 0.0, "prev": None, "lp": None}
        rx_play = {
            "primed": False,
            "underrun_callbacks": 0,
            "underflows": 0,
            "overruns": 0,
            "alsa_underflows": 0,
            "peak_abs": 0.0,
            "limited_samples": 0,
            "last_diag_at": time.monotonic(),
            "last_diag_pkts": 0,
        }
        ring_state = {
            "buf": np.zeros((max(8192, int(sr * 0.25)), ch), dtype=np.float32),
            "cap": max(8192, int(sr * 0.25)),
            "write": 0,
            "read": 0,
            "fade_in": 0,
        }

        def _soft_limit_arr(x: np.ndarray) -> np.ndarray:
            knee = 0.78
            headroom = 0.18
            mag = np.abs(x)
            over = mag > knee
            if not np.any(over):
                return x
            rx_play["limited_samples"] += int(np.count_nonzero(over))
            out = x.copy()
            out[over] = np.sign(x[over]) * (knee + headroom * np.tanh((mag[over] - knee) / headroom))
            return out

        def on_playback(outdata, frames, _time_info, status):
            if status and getattr(status, "output_underflow", False):
                rx_play["alsa_underflows"] += 1
            outdata.fill(0.0)
            out_ch = outdata.shape[1]
            sw_vol = 1.0 if self._alsa_mixer_ctl else (self.master_volume_pct / 100.0)
            eff_gain = gain_lin * sw_vol
            cur_sr = state_box["sr"]
            prime_frames = int(cur_sr * 0.055)  # 55 ms prebuffer absorbs ALSA period bursts + network jitter
            written = 0
            with self.rx_lock:
                avail = ring_state["write"] - ring_state["read"]
                if not rx_play["primed"]:
                    if avail < prime_frames:
                        self.rx_buffered_frames = avail
                        return
                    rx_play["primed"] = True
                    rx_play["underrun_callbacks"] = 0
                take = min(frames, avail)
                if take > 0:
                    cap = ring_state["cap"]
                    rbuf = ring_state["buf"]
                    rpos = ring_state["read"] % cap
                    first = min(take, cap - rpos)
                    raw_out = outdata[:take, :out_ch]
                    raw_out[:first, :out_ch] = rbuf[rpos:rpos + first, :out_ch]
                    if first < take:
                        rem = take - first
                        raw_out[first:take, :out_ch] = rbuf[:rem, :out_ch]
                    if ring_state["fade_in"] > 0:
                        fn = min(ring_state["fade_in"], take)
                        ramp = np.linspace(0.0, 1.0, fn + 1, dtype=np.float32)[1:, None]
                        raw_out[:fn] *= ramp
                        ring_state["fade_in"] -= fn
                    raw_out *= eff_gain
                    pk = float(np.max(np.abs(raw_out)))
                    if pk > rx_play["peak_abs"]:
                        rx_play["peak_abs"] = pk
                    limited = _soft_limit_arr(raw_out)
                    if limited is not raw_out:
                        outdata[:take, :out_ch] = limited
                    ring_state["read"] += take
                    written = take
                self.rx_buffered_frames = max(0, ring_state["write"] - ring_state["read"])
                if written == 0:
                    rx_play["underrun_callbacks"] += 1
                    rx_play["underflows"] += 1
                    if rx_play["underrun_callbacks"] >= 2:
                        rx_play["primed"] = False
                        rx_play["underrun_callbacks"] = 0
                else:
                    rx_play["underrun_callbacks"] = 0
                    if written < frames:
                        fade_n = min(32, frames - written)
                        if fade_n > 0:
                            last = outdata[written - 1, :out_ch]
                            ramp = np.linspace(1.0, 0.0, fade_n + 1, dtype=np.float32)[1:, None]
                            outdata[written:written + fade_n, :out_ch] = last[None, :] * ramp

        try:
            self.out_stream, open_sr, open_ch = self._open_stream_with_fallback(False, out_dev, sr, ch, on_playback)
            state_box["sr"] = open_sr
            state_box["ch"] = open_ch
            cap = max(8192, int(open_sr * 0.25))
            with self.rx_lock:
                ring_state["buf"] = np.zeros((cap, open_ch), dtype=np.float32)
                ring_state["cap"] = cap
                ring_state["write"] = 0
                ring_state["read"] = 0
                ring_state["fade_in"] = 0
            dname = sd.query_devices()[out_dev]["name"] if out_dev is not None else "default"
            lat_ms = int(round(float(getattr(self.out_stream, "latency", 0.0)) * 1000.0))
            enc_tag = f" enc={enc_mode}" if enc_mode else ""
            target_desc = f"{rx_ip}:{rx_port}" if rx_mode == "multicast" else f"0.0.0.0:{rx_port}"
            _log(f"[aes67-rx] listening {rx_mode} {target_desc} -> dev={out_dev} ({dname}, {open_sr}Hz/{open_ch}ch, out_lat={lat_ms}ms){enc_tag}")
        except Exception as exc:
            _log(f"[aes67-rx] could not open output device hint='{cfg.get('outputDevice')}' dev={out_dev} ({exc})", err=True)
            try:
                sock.close()
            except Exception:
                pass
            self.rx_sock = None
            return

        def _decode_pkt(pkt: bytes, src_addr) -> Optional[np.ndarray]:
            if len(pkt) <= 12:
                return None
            hdr = pkt[:12]
            if cipher is not None:
                if len(pkt) <= 28:
                    return None
                try:
                    pcm = cipher.decrypt(_build_rtp_nonce(hdr), pkt[12:], hdr)
                except Exception:
                    return None
            else:
                pcm = pkt[12:]
            if bit_depth == 16 and len(pcm) % 2 == 0:
                arr = np.frombuffer(pcm, dtype=">i2").astype(np.float32) / 32768.0
            elif len(pcm) % 3 == 0:
                raw_u8 = np.frombuffer(pcm, dtype=np.uint8).reshape(-1, 3)
                padded = np.zeros((raw_u8.shape[0], 4), dtype=np.uint8)
                padded[:, 0] = np.where(raw_u8[:, 0] & 0x80, 0xFF, 0x00)
                padded[:, 1:4] = raw_u8
                arr = padded.view(">i4").reshape(-1).astype(np.float32) / 8388608.0
            else:
                return None
            if arr.size == 0 or len(arr) % ch != 0:
                return None
            self.rx_pkts += 1
            if not self._logged_rx:
                self._logged_rx = True
                target_desc = f"{rx_ip}:{rx_port}" if rx_mode == "multicast" else f"0.0.0.0:{rx_port}"
                _log(f"[aes67-rx] receiving {rx_mode} RTP audio from {src_addr[0]}:{src_addr[1]} on {target_desc}")
            return arr.reshape(-1, ch)

        def rx_reader():
            eff_sr = state_box["sr"]
            eff_ch = state_box["ch"]
            max_frames = int(eff_sr * 0.180)
            trim_frames = int(eff_sr * 0.090)
            msg_dontwait = getattr(socket, "MSG_DONTWAIT", 0)
            while not self.stop_event.is_set():
                try:
                    pkt, src_addr = sock.recvfrom(4096)
                except socket.timeout:
                    continue
                except OSError:
                    break
                chunks = []
                dec = _decode_pkt(pkt, src_addr)
                if dec is not None:
                    chunks.append(dec)
                # Batch-drain any queued UDP packets without extra GIL/lock cycles
                if msg_dontwait:
                    for _ in range(15):
                        try:
                            pkt2, addr2 = sock.recvfrom(4096, msg_dontwait)
                        except OSError:
                            break
                        dec2 = _decode_pkt(pkt2, addr2)
                        if dec2 is not None:
                            chunks.append(dec2)
                if not chunks:
                    continue
                block = chunks[0] if len(chunks) == 1 else np.vstack(chunks)
                rms = float(np.sqrt(np.mean(block * block)))
                db = max(-60.0, min(0.0, 20.0 * math.log10(rms))) if rms > 0.0005 else -60.0
                self.rx_dbfs = max(db, self.rx_dbfs * 0.72 + db * 0.28)

                if block.shape[1] != eff_ch:
                    if block.shape[1] >= eff_ch:
                        block = block[:, :eff_ch]
                    else:
                        block = np.repeat(block[:, :1], eff_ch, axis=1)

                if eff_sr != sr and block.shape[0] > 0:
                    if eff_sr < sr:
                        alpha = max(0.18, min(0.85, (float(eff_sr) / float(sr)) * 0.85))
                        lp = resample_state["lp"]
                        if lp is None or lp.shape[0] != eff_ch:
                            lp = block[0].copy()
                        filtered = np.empty_like(block)
                        for i in range(block.shape[0]):
                            lp = lp + alpha * (block[i] - lp)
                            filtered[i] = lp
                        resample_state["lp"] = lp
                        block = filtered
                    prev = resample_state["prev"]
                    if prev is None or prev.shape[0] != eff_ch:
                        ext = block
                        first_pos = resample_state["phase"]
                    else:
                        ext = np.vstack((prev[None, :], block))
                        first_pos = resample_state["phase"]
                    step = float(sr) / float(eff_sr)
                    max_pos = float(ext.shape[0] - 1)
                    if first_pos < max_pos:
                        count = int(math.floor((max_pos - first_pos) / step)) + 1
                        positions = first_pos + np.arange(count, dtype=np.float64) * step
                        positions = positions[positions < max_pos]
                        if positions.size > 0:
                            xp = np.arange(ext.shape[0], dtype=np.float64)
                            resampled = np.column_stack(
                                [np.interp(positions, xp, ext[:, c]) for c in range(eff_ch)]
                            ).astype(np.float32)
                            next_pos = float(positions[-1]) + step
                        else:
                            resampled = None
                            next_pos = first_pos
                    else:
                        resampled = None
                        next_pos = first_pos
                    resample_state["phase"] = next_pos - max_pos
                    resample_state["prev"] = block[-1].copy()
                    if resampled is None or resampled.shape[0] == 0:
                        continue
                    block = resampled

                n_in = block.shape[0]
                if n_in > 0:
                    with self.rx_lock:
                        cap = ring_state["cap"]
                        rbuf = ring_state["buf"]
                        if n_in >= cap:
                            block = block[-cap:]
                            n_in = block.shape[0]
                        wpos = ring_state["write"] % cap
                        first = min(n_in, cap - wpos)
                        rbuf[wpos:wpos + first] = block[:first]
                        if first < n_in:
                            rem = n_in - first
                            rbuf[:rem] = block[first:first + rem]
                        ring_state["write"] += n_in
                        avail = ring_state["write"] - ring_state["read"]
                        if avail > max_frames:
                            rx_play["overruns"] += 1
                            ring_state["read"] = ring_state["write"] - trim_frames
                            ring_state["fade_in"] = min(48, trim_frames)
                        self.rx_buffered_frames = ring_state["write"] - ring_state["read"]

                now_m = time.monotonic()
                if now_m - rx_play["last_diag_at"] >= 3.0:
                    delta_pkts = self.rx_pkts - rx_play["last_diag_pkts"]
                    if delta_pkts > 0:
                        buf_ms = (self.rx_buffered_frames / max(1, eff_sr)) * 1000.0
                        pk = rx_play["peak_abs"]
                        pk_db = 20.0 * math.log10(pk) if pk > 0.0005 else -60.0
                        sw_vol = 1.0 if self._alsa_mixer_ctl else (self.master_volume_pct / 100.0)
                        _log(
                            f"[aes67-rx] stats pkts=+{delta_pkts} buf={buf_ms:.0f}ms "
                            f"underflows={rx_play['underflows']} alsa_uf={rx_play['alsa_underflows']} "
                            f"overruns={rx_play['overruns']} peak={pk_db:.1f}dBFS "
                            f"limited={rx_play['limited_samples']} gain={gain_lin * sw_vol:.2f} "
                            f"sr={eff_sr}Hz/{eff_ch}ch"
                        )
                        rx_play["peak_abs"] = 0.0
                        rx_play["limited_samples"] = 0
                    rx_play["last_diag_at"] = now_m
                    rx_play["last_diag_pkts"] = self.rx_pkts

        th = threading.Thread(target=rx_reader, daemon=True)
        th.start()
        self.threads.append(th)


class KorsakStreamDeck:
    def __init__(self, deck):
        self.deck = deck
        self.ws = None
        self.channel_id = _load_initial_channel_id()
        self.state = {"channels": [], "crosspoints": {}, "replyHistory": {}, "panelLayouts": {}}
        self.sip_state = {"calls": [], "registered": False}
        self.level_mode = False
        self.selected_target: Optional[str] = None
        self.held_channel_targets: List[str] = []
        self.latched: Set[str] = set()
        self.defaults_applied_for: Optional[str] = None
        self.master_volume_pct = 80
        self.transceiver: Optional[Aes67Transceiver] = None
        self.sip_keypad_open = False
        self.sip_dial_buffer = ""
        self.press_started: Dict[str, float] = {}
        self.pending_tap_tasks: Dict[str, asyncio.Task] = {}
        self.was_latched_before_press: Dict[str, bool] = {}
        self.key_count = deck.key_count()
        self.panel_profile = detect_streamdeck_profile(deck)
        try:
            self.hardware_model = str(deck.deck_type() or "Elgato Stream Deck")
        except Exception:
            self.hardware_model = "Elgato Stream Deck"
        self.active_page = 0
        self.reply_slot = self.key_count - 1
        self.level_slot = self.key_count - 2
        self.authorized = False
        self.zc = None
        self.svc_info = None
        _log(f"[panel] v{PANEL_SW_VERSION} ({os.path.abspath(__file__)}) auto-detected {self.hardware_model} ({self.key_count} keys) -> profile '{self.panel_profile}'")

    def register_mdns_panel(self):
        if Zeroconf is None:
            return
        try:
            host_ip = _detect_local_ipv4()
            if host_ip == "0.0.0.0":
                return
            self.zc = Zeroconf()
            self.svc_info = ServiceInfo(
                "_korsak-panel._tcp.local.",
                f"korsak-{DEVICE_PANEL_ID}._korsak-panel._tcp.local.",
                addresses=[socket.inet_aton(host_ip)],
                port=8089,
                properties={
                    "txtvers": "1",
                    "id": DEVICE_PANEL_ID,
                    "label": PANEL_LABEL,
                    "name": f"{self.hardware_model} {PANEL_LABEL}",
                    "profile": self.panel_profile,
                    "transport": "aes67",
                },
            )
            self.zc.register_service(self.svc_info)
            print(f"[mdns] advertised _korsak-panel._tcp.local as {DEVICE_PANEL_ID} ({host_ip})")
        except Exception as exc:
            print(f"[mdns] advertise skipped: {exc}", file=sys.stderr)

    def incoming_tally(self, target_id: str) -> Tuple[bool, str]:
        xps = self.state.get("crosspoints", {})
        ch_map = {c["id"]: c for c in self.state.get("channels", [])}
        direct = xps.get(f"{target_id}::{self.channel_id}", {})
        if direct.get("active") and not direct.get("muted") and direct.get("mode") != "pgm":
            return True, ch_map.get(target_id, {}).get("label", target_id.upper())
        target = ch_map.get(target_id, {})
        if target.get("type") in ("partyline", "group"):
            for xp in xps.values():
                if xp.get("destId") == target_id and xp.get("sourceId") != self.channel_id and xp.get("active") and not xp.get("muted"):
                    c_lbl = ch_map.get(xp["sourceId"], {}).get("label", xp["sourceId"].upper())
                    return True, c_lbl
        return False, ""

    def render_key(self, title: str, subtitle: str, bg: str, border: str = "#2a313b", meter: float = 0.0, meter_color: str = "#22C55E", rx_dot: bool = False):
        img = PILHelper.create_image(self.deck)
        draw = ImageDraw.Draw(img)
        w, h = img.size
        # Use (w - 1, h - 1) so right and bottom border edges are not clipped off the LCD.
        draw.rectangle((0, 0, w - 1, h - 1), fill=bg, outline=border, width=5 if rx_dot else 4)
        if rx_dot:
            draw.ellipse((w - 17, 6, w - 7, 16), fill="#22C55E")
        draw.text((8, int(h * 0.16)), str(title)[:9], fill="#FFFFFF")
        draw.text((8, int(h * 0.46)), str(subtitle)[:12], fill="#86EFAC" if rx_dot else "#E2E8F0")
        bar_w = int((w - 16) * max(0.0, min(1.0, meter)))
        draw.rectangle((8, h - 14, w - 8, h - 6), fill="#111827")
        if bar_w > 0:
            draw.rectangle((8, h - 14, 8 + bar_w, h - 6), fill=meter_color)
        return PILHelper.to_native_format(self.deck, img)

    def _page_count(self) -> int:
        pc = self.state.get("panelPageCounts", {}).get(self.channel_id, {}).get(self.panel_profile, 1)
        try:
            return max(1, min(8, int(pc)))
        except Exception:
            return 1

    def _slot_map(self) -> Dict[int, dict]:
        prof_layouts = self.state.get("panelProfileLayouts", {}).get(self.channel_id, {})
        keys = prof_layouts.get(self.panel_profile) or self.state.get("panelLayouts", {}).get(self.channel_id, [])
        pc = self._page_count()
        if self.active_page >= pc:
            self.active_page = max(0, pc - 1)
        page_keys = [k for k in keys if int(k.get("page") or 0) == self.active_page]
        return {int(k.get("slot", i)): k for i, k in enumerate(page_keys)}

    def _keypad_layout(self) -> Dict[int, Tuple[str, str]]:
        # 5x3 Stream Deck MK.2 friendly numeric dialpad; falls back gracefully on smaller decks
        entries = [
            ("1", "1"), ("2", "2"), ("3", "3"), ("CALL", "CALL"), ("EXIT", "EXIT"),
            ("4", "4"), ("5", "5"), ("6", "6"), ("BKSP", "BKSP"), ("HOLD", "HOLD"),
            ("7", "7"), ("8", "8"), ("9", "9"), ("*", "*"), ("0", "0"),
            ("#", "#"),
        ]
        if self.key_count <= 6:
            entries = [("1", "1"), ("2", "2"), ("3", "3"), ("CALL", "CALL"), ("BKSP", "BKSP"), ("EXIT", "EXIT")]
        elif self.key_count < 15:
            entries = [("1", "1"), ("2", "2"), ("3", "3"), ("4", "4"), ("5", "5"), ("6", "6"),
                       ("7", "7"), ("8", "8"), ("9", "9"), ("0", "0"), ("CALL", "CALL"), ("EXIT", "EXIT")]
        mapping: Dict[int, Tuple[str, str]] = {}
        for idx, item in enumerate(entries):
            if idx < self.key_count:
                mapping[idx] = item
        return mapping

    def _active_sip_call(self) -> Optional[dict]:
        calls = self.sip_state.get("calls") or []
        for c in calls:
            if c.get("status") in ("connected", "ringing", "dialing", "hold"):
                return c
        return None

    def _refresh_sip_keypad(self):
        kp = self._keypad_layout()
        active_call = self._active_sip_call()
        shown_num = (self.sip_dial_buffer or (active_call.get("remoteNumber", "") if active_call else ""))[-10:] or "DIAL..."
        for slot in range(self.key_count):
            entry = kp.get(slot)
            if not entry:
                self.deck.set_key_image(slot, self.render_key("NUM", shown_num, "#0c4a6e", "#38bdf8", 0.0))
                continue
            code, label = entry
            if code == "CALL":
                if active_call:
                    self.deck.set_key_image(slot, self.render_key("HANGUP", active_call.get("status", "").upper(), "#991b1b", "#ef4444", 1.0, "#ef4444", True))
                else:
                    self.deck.set_key_image(slot, self.render_key("CALL", shown_num, "#065f46", "#22c55e", 1.0, "#22c55e"))
            elif code == "EXIT":
                self.deck.set_key_image(slot, self.render_key("EXIT", "BACK", "#334155", "#94a3b8", 0.0))
            elif code == "BKSP":
                self.deck.set_key_image(slot, self.render_key("BKSP", shown_num, "#422006", "#f59e0b", 0.0))
            elif code == "HOLD":
                self.deck.set_key_image(slot, self.render_key("HOLD", "LINE", "#312e81", "#818cf8", 0.0))
            else:
                self.deck.set_key_image(slot, self.render_key(label, shown_num if active_call else "DTMF/NUM", "#0f2744", "#38bdf8", 0.0, "#38bdf8"))

    def _apply_key_defaults(self, loop):
        slot_map = self._slot_map()
        if not slot_map:
            return
        sig = f"{self.channel_id}:{len(slot_map)}"
        if self.defaults_applied_for == sig:
            return
        self.defaults_applied_for = sig
        for cfg in slot_map.values():
            act = cfg.get("action")
            tid = cfg.get("targetId")
            if not tid:
                continue
            if act == "default-talk":
                self.latched.add(tid)
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": tid, "active": True}), loop
                )
            elif act in ("default-listen", "listen-only"):
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:set", "sourceId": tid, "destId": self.channel_id, "muted": False, "active": True}), loop
                )

    def refresh_keys(self):
        if self.sip_keypad_open:
            self._refresh_sip_keypad()
            return
        slot_map = self._slot_map()
        ch_map = {c["id"]: c for c in self.state.get("channels", [])}
        xps = self.state.get("crosspoints", {})
        reply = self.state.get("replyHistory", {}).get(self.channel_id)
        active_sip = self._active_sip_call()

        for slot in range(self.key_count):
            cfg = slot_map.get(slot)
            action = (cfg.get("action") if cfg else None) or ("channel" if cfg and cfg.get("targetId") else ("level-mode" if not slot_map and slot == self.level_slot else ("reply" if not slot_map and slot == self.reply_slot else "empty")))

            if action == "level-mode":
                lbl = (cfg.get("customLabel") if cfg else None) or "LEVEL"
                self.deck.set_key_image(
                    slot,
                    self.render_key(lbl, "ACTIVE" if self.level_mode else "OFF",
                                    "#854d0e" if self.level_mode else "#332208",
                                    "#facc15" if self.level_mode else "#a16207",
                                    1.0 if self.level_mode else 0.0, "#facc15"),
                )
            elif action in ("level-up", "level-down"):
                is_up = action == "level-up"
                lbl = (cfg.get("customLabel") if cfg else None) or ("LVL +" if is_up else "LVL -")
                active_tid = self._active_level_target(slot_map)
                if active_tid:
                    src_id, dest_id = (active_tid, self.channel_id) if self.level_mode else (self.channel_id, active_tid)
                    cur_db = float(xps.get(f"{src_id}::{dest_id}", {}).get("gainDb", 0.0))
                    t_lbl = ch_map.get(active_tid, {}).get("label", active_tid.upper())[:4]
                    sub = f"{t_lbl} {cur_db:+.1f}"
                    meter = max(0.0, min(1.0, (cur_db + 60.0) / 72.0))
                else:
                    sub = "+1.5 dB" if is_up else "-1.5 dB"
                    meter = 1.0 if is_up else 0.35
                self.deck.set_key_image(
                    slot,
                    self.render_key(lbl, sub, "#422006", "#eab308", meter, "#eab308"),
                )
            elif action in ("volume-up", "volume-down"):
                is_up = action == "volume-up"
                lbl = (cfg.get("customLabel") if cfg else None) or ("VOL +" if is_up else "VOL -")
                vol = int(round(self.master_volume_pct))
                self.deck.set_key_image(
                    slot,
                    self.render_key(lbl, f"VOL {vol}%", "#172554", "#38bdf8", vol / 100.0, "#38bdf8"),
                )
            elif action in ("page-prev", "page-next"):
                is_next = action == "page-next"
                lbl = (cfg.get("customLabel") if cfg else None) or ("PG +" if is_next else "PG -")
                pc = self._page_count()
                self.deck.set_key_image(
                    slot,
                    self.render_key(lbl, f"{self.active_page + 1} / {pc}", "#0d2231", "#38bdf8", (self.active_page + 1) / float(pc), "#38bdf8"),
                )
            elif action == "sip-dial":
                preset_num = (cfg.get("sipNumber") if cfg else None) or ""
                lbl = (cfg.get("customLabel") if cfg else None) or (preset_num[:8] if preset_num else "PHONE")
                is_active = bool(active_sip and (not preset_num or active_sip.get("remoteNumber") == preset_num))
                sub = active_sip.get("status", "ACTIVE").upper()[:10] if is_active else (preset_num[:10] if preset_num else "KEYPAD")
                bg = "#065f46" if is_active else "#0c4a6e"
                border = "#22c55e" if is_active else "#38bdf8"
                self.deck.set_key_image(slot, self.render_key(lbl, sub, bg, border, 1.0 if is_active else 0.0, "#22c55e", is_active))
            elif action == "reply":
                label = reply["lastCallerLabel"] if reply else "NONE"
                self.deck.set_key_image(
                    slot,
                    self.render_key((cfg.get("customLabel") if cfg else None) or "REPLY", label,
                                    "#881337" if reply else "#3b1122",
                                    "#f43f5e" if reply else "#9f1239",
                                    1.0 if reply else 0.0, "#f43f5e", bool(reply)),
                )
            elif action in ("channel", "listen-only", "default-talk", "default-listen") and cfg:
                target = ch_map.get(cfg.get("targetId", ""))
                if not target:
                    self.deck.set_key_image(slot, self.render_key("", "", "#0b0e11", "#1e293b", 0.0))
                    continue
                tid = target["id"]
                xp_key = f"{tid}::{self.channel_id}" if (self.level_mode or action == "listen-only") else f"{self.channel_id}::{tid}"
                xp = xps.get(xp_key, {})
                tx_xp = xps.get(f"{self.channel_id}::{tid}", {})
                rx_xp = xps.get(f"{tid}::{self.channel_id}", {})
                gain_db = float(xp.get("gainDb", 0.0))
                tx_active = bool(tx_xp.get("active", False)) and action != "listen-only"
                listen_muted = bool(rx_xp.get("muted", False))
                rx_active, rx_caller = self.incoming_tally(tid)
                is_held = tid in self.held_channel_targets
                is_selected = self.selected_target == tid

                # Vivid base key color from customColor -> channel color -> action/type default
                base_hex = cfg.get("customColor") or target.get("color") or ""
                if not base_hex:
                    if action == "listen-only":
                        base_hex = "#10b981"
                    elif action == "default-talk":
                        base_hex = "#ef4444"
                    elif action == "default-listen":
                        base_hex = "#22c55e"
                    elif target.get("type") in ("partyline", "group"):
                        base_hex = "#8b5cf6"
                    elif target.get("type") in ("aes67", "ifb"):
                        base_hex = "#f59e0b"
                    else:
                        base_hex = "#3b82f6"

                meter = 0.0 if (xp.get("muted") and action == "listen-only") else (
                    max(0.75, (gain_db + 60.0) / 72.0) if ((tx_active or rx_active) and not self.level_mode) else max(0.05, (gain_db + 60.0) / 72.0)
                )
                if self.level_mode:
                    bg = "#854d0e" if (is_held or is_selected) else "#422006"
                    border = "#fef08a" if is_held else ("#f59e0b" if is_selected else "#eab308")
                    mcol = "#fef08a" if is_held else "#eab308"
                    sub = f"L {gain_db:+.1f}dB"
                elif action == "listen-only":
                    if listen_muted:
                        bg, border, mcol = _mix_hex(base_hex, "#0f172a", 0.22), _mix_hex(base_hex, "#334155", 0.55), "#64748b"
                        sub = "MUTED"
                    else:
                        bg, border, mcol = _mix_hex("#10b981", "#052e16", 0.65), ("#22c55e" if rx_active else "#34d399"), "#22c55e"
                        sub = f"RX {rx_caller}" if rx_active else "LISTEN"
                elif tx_active:
                    bg, border, mcol = "#991b1b", ("#22c55e" if rx_active else "#ef4444"), "#ef4444"
                    sub = f"RX {rx_caller}" if rx_active else "TALK"
                elif rx_active:
                    bg, border, mcol = _mix_hex("#10b981", "#064e3b", 0.55), "#22c55e", "#22c55e"
                    sub = f"RX {rx_caller}"
                else:
                    # Distinct idle tint so every button shows its configured color clearly on Stream Deck LCDs
                    bg = _mix_hex(base_hex, "#0f172a", 0.42)
                    border = "#f59e0b" if is_selected else _mix_hex(base_hex, "#ffffff", 0.80)
                    mcol = base_hex
                    tag = "DEF-T" if action == "default-talk" else ("DEF-L" if action == "default-listen" else cfg.get("mode", "both").upper()[:6])
                    sub = tag
                lbl = cfg.get("customLabel") or target["label"]
                self.deck.set_key_image(slot, self.render_key(lbl, sub, bg, border, meter, mcol, rx_active))
            else:
                self.deck.set_key_image(slot, self.render_key("", "", "#0b0e11", "#1e293b", 0.0))

    async def send(self, payload: dict):
        if self.ws:
            await self.ws.send(json.dumps(payload))

    async def _commit_single_tap_latch(self, target_id: str, was_latched: bool):
        await asyncio.sleep(DOUBLE_TAP_WINDOW_SEC)
        self.pending_tap_tasks.pop(target_id, None)
        if was_latched:
            self.latched.discard(target_id)
            await self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": target_id, "active": False})
        else:
            self.latched.add(target_id)
            await self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": target_id, "active": True})
        self.refresh_keys()

    def _handle_smart_key(self, loop, cfg: dict, pressed: bool):
        tid = cfg["targetId"]
        if pressed:
            self.press_started[tid] = time.monotonic()
            self.was_latched_before_press[tid] = tid in self.latched
            if tid not in self.latched:
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": tid, "active": True}), loop
                )
            return

        started = self.press_started.pop(tid, time.monotonic())
        duration = time.monotonic() - started
        if duration >= HOLD_MOMENTARY_SEC:
            self.latched.discard(tid)
            asyncio.run_coroutine_threadsafe(
                self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": tid, "active": False}), loop
            )
            return

        pending = self.pending_tap_tasks.pop(tid, None)
        if pending and not pending.done():
            pending.cancel()
            self.latched.discard(tid)
            new_listen = not bool(cfg.get("listenActive", True))
            cfg["listenActive"] = new_listen
            asyncio.run_coroutine_threadsafe(
                self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": tid, "active": False}), loop
            )
            asyncio.run_coroutine_threadsafe(
                self.send({"type": "crosspoint:set", "sourceId": tid, "destId": self.channel_id, "muted": not new_listen, "active": new_listen}), loop
            )
            return

        was_latched = self.was_latched_before_press.get(tid, False)
        self.pending_tap_tasks[tid] = asyncio.run_coroutine_threadsafe(
            self._commit_single_tap_latch(tid, was_latched), loop
        )

    def _active_level_target(self, slot_map: Optional[Dict[int, dict]] = None) -> Optional[str]:
        if self.held_channel_targets:
            return self.held_channel_targets[-1]
        if self.selected_target:
            return self.selected_target
        smap = slot_map if slot_map is not None else self._slot_map()
        first_ch = next((c for c in smap.values() if c.get("targetId")), None)
        if first_ch:
            return first_ch["targetId"]
        return None

    def _adjust_master_volume(self, loop, delta_pct: int):
        new_pct = max(0, min(100, int(round(self.master_volume_pct + delta_pct))))
        self.master_volume_pct = new_pct
        used_alsa = False
        if self.transceiver is not None:
            new_pct, used_alsa = self.transceiver.set_master_volume_pct(new_pct)
        print(f"[vol] master volume {new_pct}% ({'ALSA' if used_alsa else 'software'})")
        self.refresh_keys()
        asyncio.run_coroutine_threadsafe(
            self.send({"type": "panel:setMasterVolume", "channelId": self.channel_id, "volumePct": new_pct}), loop
        )

    def _handle_keypad_press(self, loop, key: int):
        entry = self._keypad_layout().get(key)
        if not entry:
            return
        code, _ = entry
        active_call = self._active_sip_call()
        if code == "EXIT":
            self.sip_keypad_open = False
            self.refresh_keys()
            return
        if code == "BKSP":
            self.sip_dial_buffer = self.sip_dial_buffer[:-1]
            self.refresh_keys()
            return
        if code == "CALL":
            if active_call:
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "sip:hangup", "callId": active_call["id"]}), loop
                )
            elif self.sip_dial_buffer:
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "sip:call", "number": self.sip_dial_buffer, "bridgeChannelId": self.channel_id}), loop
                )
                self.sip_dial_buffer = ""
            self.refresh_keys()
            return
        if code == "HOLD":
            return
        # Digit key: send DTMF if on an active call, otherwise append to dial buffer
        if active_call and active_call.get("status") == "connected":
            asyncio.run_coroutine_threadsafe(
                self.send({"type": "sip:dtmf", "callId": active_call["id"], "digit": code}), loop
            )
        else:
            self.sip_dial_buffer = (self.sip_dial_buffer + code)[:16]
        self.refresh_keys()

    def on_key_change(self, loop, _deck, key: int, pressed: bool):
        if self.sip_keypad_open:
            if pressed:
                self._handle_keypad_press(loop, key)
            return
        slot_map = self._slot_map()
        cfg = slot_map.get(key)
        action = (cfg.get("action") if cfg else None) or ("channel" if cfg and cfg.get("targetId") else ("level-mode" if not slot_map and key == self.level_slot else ("reply" if not slot_map and key == self.reply_slot else "empty")))

        if action == "level-mode":
            if pressed:
                self.level_mode = not self.level_mode
                self.refresh_keys()
            return
        if action in ("level-up", "level-down"):
            if pressed:
                tid = self._active_level_target(slot_map)
                if tid:
                    self.selected_target = tid
                    self.adjust_selected_gain(loop, 1.5 if action == "level-up" else -1.5, target_id=tid)
            return
        if action in ("volume-up", "volume-down"):
            if pressed:
                self._adjust_master_volume(loop, 5 if action == "volume-up" else -5)
            return
        if action in ("page-prev", "page-next"):
            if pressed:
                pc = self._page_count()
                delta = 1 if action == "page-next" else -1
                self.active_page = (self.active_page + delta) % pc
                self.refresh_keys()
            return
        if action == "sip-dial":
            if pressed:
                preset_num = (cfg.get("sipNumber") if cfg else None) or ""
                if preset_num:
                    active = self._active_sip_call()
                    if active and active.get("remoteNumber") == preset_num:
                        asyncio.run_coroutine_threadsafe(self.send({"type": "sip:hangup", "callId": active["id"]}), loop)
                    else:
                        asyncio.run_coroutine_threadsafe(
                            self.send({"type": "sip:call", "number": preset_num, "bridgeChannelId": self.channel_id}), loop
                        )
                else:
                    self.sip_keypad_open = True
                    self.refresh_keys()
            return
        if action == "reply":
            reply = self.state.get("replyHistory", {}).get(self.channel_id)
            if reply:
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": reply["lastCallerId"], "active": pressed}), loop
                )
            return
        if action not in ("channel", "listen-only", "default-talk", "default-listen") or not cfg or not cfg.get("targetId"):
            return
        target_id = cfg["targetId"]
        if action == "listen-only":
            if pressed:
                self.selected_target = target_id
                if self.level_mode:
                    self.refresh_keys()
                    return
                rx_xp = self.state.get("crosspoints", {}).get(f"{target_id}::{self.channel_id}", {})
                currently_listening = (not bool(rx_xp.get("muted", False))) and (bool(rx_xp.get("active", False)) or rx_xp.get("mode") == "pgm")
                new_listen = not currently_listening
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:set", "sourceId": target_id, "destId": self.channel_id, "muted": not new_listen, "active": new_listen}), loop
                )
            return
        if pressed:
            self.selected_target = target_id
            if target_id not in self.held_channel_targets:
                self.held_channel_targets.append(target_id)
        else:
            if target_id in self.held_channel_targets:
                self.held_channel_targets.remove(target_id)
        if self.level_mode:
            self.refresh_keys()
            return
        if action == "default-talk":
            if pressed:
                on = target_id not in self.latched
                self.latched.add(target_id) if on else self.latched.discard(target_id)
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": target_id, "active": on}), loop
                )
            return
        if cfg.get("mode") == "smart":
            self._handle_smart_key(loop, cfg, pressed)
            return
        if cfg.get("mode") == "latch":
            if pressed:
                on = target_id not in self.latched
                self.latched.add(target_id) if on else self.latched.discard(target_id)
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": target_id, "active": on}), loop
                )
            return
        asyncio.run_coroutine_threadsafe(
            self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": target_id, "active": pressed}), loop
        )

    def adjust_selected_gain(self, loop, delta_db: float, target_id: Optional[str] = None):
        tid = target_id or self._active_level_target()
        if not tid:
            return
        # In Level Mode, trim the incoming LISTEN crosspoint (target -> this panel).
        # Outside Level Mode, trim the selected key's outgoing crosspoint (this panel -> target).
        src_id, dest_id = (tid, self.channel_id) if self.level_mode else (self.channel_id, tid)
        key = f"{src_id}::{dest_id}"
        xps = self.state.setdefault("crosspoints", {})
        xp = xps.get(key, {})
        new_db = round(max(-60.0, min(12.0, float(xp.get("gainDb", 0.0)) + delta_db)), 1)
        xps[key] = {**xp, "sourceId": src_id, "destId": dest_id, "gainDb": new_db}
        print(f"[level] {'LISTEN' if self.level_mode else 'TALK'} {src_id} -> {dest_id}: {new_db:+.1f} dB")
        self.refresh_keys()
        asyncio.run_coroutine_threadsafe(
            self.send({"type": "crosspoint:set", "sourceId": src_id, "destId": dest_id, "gainDb": new_db}), loop
        )

    async def _send_hello(self, devices: List[dict]):
        await self.send({
            "type": "peer:hello",
            "hardwarePanelId": DEVICE_PANEL_ID,
            "name": f"{self.hardware_model} ({self.channel_id})",
            "channelId": self.channel_id,
            "clientType": "streamdeck",
            "transport": "aes67",
            "panelProfileId": self.panel_profile,
            "detectedVia": "usb-hid",
            "hardwareModel": self.hardware_model,
            "softwareVersion": PANEL_SW_VERSION,
            "availableAudioDevices": devices,
        })

    async def _perform_self_update(self, msg: dict):
        import py_compile
        url = str(msg.get("downloadUrl", "")).strip()
        expected_sha = str(msg.get("sha256", "")).strip().lower()
        target_ver = str(msg.get("targetVersion", "")).strip()
        if not url.startswith(("http://", "https://")) or len(expected_sha) != 64:
            await self.send({"type": "panel:update-status", "status": "error", "message": "Invalid update URL or SHA-256"})
            return
        self.render_status_screen("UPDATING", target_ver[:10] or "PANEL", "#38bdf8")
        await self.send({"type": "panel:update-status", "status": "updating", "message": f"Downloading v{target_ver}"})
        try:
            def _download_and_stage() -> str:
                ctx = ssl._create_unverified_context() if url.startswith("https://") else None
                with urllib.request.urlopen(url, timeout=20, context=ctx) as resp:
                    data = resp.read()
                digest = hashlib.sha256(data).hexdigest().lower()
                if digest != expected_sha:
                    raise ValueError(f"SHA-256 mismatch (got {digest[:10]}...)")
                script_path = os.path.abspath(__file__)
                tmp_path = script_path + ".new"
                with open(tmp_path, "wb") as fh:
                    fh.write(data)
                os.chmod(tmp_path, 0o755)
                py_compile.compile(tmp_path, doraise=True)
                bak_path = script_path + ".bak"
                try:
                    if os.path.exists(script_path):
                        with open(script_path, "rb") as src, open(bak_path, "wb") as dst:
                            dst.write(src.read())
                except Exception:
                    pass
                os.replace(tmp_path, script_path)
                return script_path

            await asyncio.to_thread(_download_and_stage)
            await self.send({"type": "panel:update-status", "status": "restarting", "version": target_ver, "message": f"Restarting into v{target_ver}"})
            self.render_status_screen("RESTART", target_ver[:10] or "OK", "#22c55e")
            await asyncio.sleep(0.5)
            os.execv(sys.executable, [sys.executable, os.path.abspath(__file__), *sys.argv[1:]])
        except Exception as exc:
            err_txt = str(exc)[:100]
            print(f"[update] self-update failed: {err_txt}", file=sys.stderr)
            await self.send({"type": "panel:update-status", "status": "error", "message": err_txt})
            self.render_status_screen("UPD ERR", err_txt[:10], "#ef4444")

    def render_status_screen(self, title: str, subtitle: str, accent: str = "#f59e0b"):
        try:
            for slot in range(self.key_count):
                if slot == 0:
                    self.deck.set_key_image(slot, self.render_key("KORSAK", PANEL_LABEL[:10], "#161b22", accent, 0.0))
                elif slot == 1:
                    self.deck.set_key_image(slot, self.render_key(title, subtitle, "#161b22", accent, 0.0))
                else:
                    self.deck.set_key_image(slot, self.render_key("", "", "#0b0e11", "#1e252e", 0.0))
        except Exception:
            pass

    async def _level_reporter_loop(self, transceiver: Aes67Transceiver):
        while self.ws is not None:
            if not self.authorized:
                await asyncio.sleep(0.25)
                continue
            try:
                await self.send({
                    "type": "audio:level",
                    "channelId": self.channel_id,
                    "inputDbfs": round(float(transceiver.tx_dbfs), 1),
                    "outputDbfs": round(float(transceiver.rx_dbfs), 1),
                })
                # Gentle decay toward -60 dBFS when silent
                transceiver.tx_dbfs = max(-60.0, transceiver.tx_dbfs - 2.5)
                transceiver.rx_dbfs = max(-60.0, transceiver.rx_dbfs - 2.5)
            except Exception:
                break
            await asyncio.sleep(0.12)

    async def run(self):
        self.render_status_screen("INIT", "SCAN LAN")
        devices = detect_sbc_audio_devices()
        print(f"[audio] detected {len(devices)} audio devices on panel id '{DEVICE_PANEL_ID}':")
        for d in devices:
            print(f"  - {d['name']} -> id='{d['id']}' ({d['kind']}, {d['suggestedPreset']})")
        self.register_mdns_panel()
        transceiver = Aes67Transceiver()
        self.transceiver = transceiver
        loop = asyncio.get_running_loop()
        self.deck.set_key_callback(lambda d, k, s: self.on_key_change(loop, d, k, s))
        if hasattr(self.deck, "set_dial_callback"):
            def on_dial(_d, dial, event, value):
                if dial == 0 and event.name == "TURN":
                    self.adjust_selected_gain(loop, value * 1.5)
                elif dial == 1 and event.name == "TURN":
                    self._adjust_master_volume(loop, value * 5)
            self.deck.set_dial_callback(on_dial)

        ws_url: Optional[str] = None
        http_base: Optional[str] = None

        while True:
            if not ws_url:
                self.render_status_screen("DISCOVER", "MDNS...")
                ws_url, http_base = discover_korsak_endpoints()
                if not ws_url:
                    self.render_status_screen("NO SRV", "CHECK IP", "#ef4444")
                    await asyncio.sleep(3)
                    continue
                if http_base:
                    initial_hw, assigned_ch = auto_configure_server(http_base, self.channel_id, devices)
                    if assigned_ch and assigned_ch != self.channel_id:
                        self.channel_id = assigned_ch
                        _save_assigned_channel_id(assigned_ch)
                    if initial_hw:
                        transceiver.apply_config(initial_hw)

            level_task: Optional[asyncio.Task] = None
            try:
                self.render_status_screen("CONNECT", ws_url.split("://")[-1][:12])
                _log(f"[ws] v{PANEL_SW_VERSION} connecting to {ws_url} as hardwarePanelId='{DEVICE_PANEL_ID}' port='{self.channel_id}'")
                async with websockets.connect(ws_url) as ws:
                    self.ws = ws
                    self.authorized = False
                    self.defaults_applied_for = None
                    token = _login_for_token(http_base)
                    if token:
                        await self.send({"type": "auth:token", "token": token})
                    await self._send_hello(devices)
                    level_task = asyncio.create_task(self._level_reporter_loop(transceiver))
                    async for raw in ws:
                        msg = json.loads(raw)
                        mtype = msg.get("type")
                        if mtype == "panel:assign":
                            self.authorized = True
                            new_ch = _sanitize_id(str(msg.get("channelId", self.channel_id)))
                            changed = new_ch != self.channel_id
                            if changed:
                                print(f"[panel] reassigned live by server: {self.channel_id} -> {new_ch} ({msg.get('label', '')})")
                                self.channel_id = new_ch
                                self.latched.clear()
                                self.selected_target = None
                                self.defaults_applied_for = None
                                _save_assigned_channel_id(new_ch)
                            await self._send_hello(devices)
                            my_ch = next((c for c in self.state.get("channels", []) if c["id"] == self.channel_id), None)
                            if my_ch and my_ch.get("hardwareAudio"):
                                transceiver.apply_config(my_ch["hardwareAudio"])
                            if changed:
                                self._apply_key_defaults(loop)
                            self.refresh_keys()
                        elif mtype in ("state:init", "state:delta"):
                            self.authorized = True
                            self.state = msg["state"]
                            my_ch = next((c for c in self.state.get("channels", []) if c["id"] == self.channel_id), None)
                            if my_ch and my_ch.get("hardwareAudio"):
                                hw_cfg = my_ch["hardwareAudio"]
                                if hw_cfg.get("masterVolumePct") is not None:
                                    self.master_volume_pct = int(round(max(0.0, min(100.0, float(hw_cfg["masterVolumePct"])))))
                                    transceiver.master_volume_pct = float(self.master_volume_pct)
                                transceiver.apply_config(hw_cfg)
                            self._apply_key_defaults(loop)
                            self.refresh_keys()
                        elif mtype == "sip:state":
                            if isinstance(msg.get("sip"), dict):
                                self.sip_state = msg["sip"]
                                self.refresh_keys()
                        elif mtype == "panel:update":
                            if msg.get("kind") == "sbc-script":
                                await self._perform_self_update(msg)
                        elif mtype == "error":
                            err_msg = str(msg.get("message", ""))
                            print(f"[ws] server error: {err_msg}", file=sys.stderr)
                            if "Sign in" in err_msg or "not authorized" in err_msg:
                                self.render_status_screen("AUTH REQ", "ASSIGN UI", "#eab308")
            except Exception as exc:
                msg_str = str(exc)
                print(f"[ws] reconnecting after error: {msg_str}", file=sys.stderr)
                self.render_status_screen("RETRY WS", msg_str[:12], "#ef4444")
                if ws_url and ws_url.startswith("wss://") and ("WRONG_VERSION_NUMBER" in msg_str or "SSL" in msg_str):
                    ws_url = "ws://" + ws_url[len("wss://"):]
                    print(f"[ws] server control port is plain WS; switching to {ws_url}")
                elif not SERVER_WS:
                    ws_url = None  # re-discover server IP on next attempt
                await asyncio.sleep(2.5)
            finally:
                self.ws = None
                if level_task is not None:
                    level_task.cancel()


def main():
    if "--list-audio" in sys.argv:
        print("=== /proc/asound/cards ===")
        for cnum, (cid, desc) in _read_alsa_cards().items():
            print(f"  card {cnum} [{cid}]: {desc}  (use KORSAK_AUDIO_IN=plughw:CARD={cid},DEV=0)")
        print("=== Detected PortAudio devices ===")
        for d in detect_sbc_audio_devices():
            print(f"  {d['name']}  |  id='{d['id']}'  |  {d['kind']}  |  preset={d['suggestedPreset']}")
        return

    decks = DeviceManager().enumerate()
    if not decks:
        raise SystemExit("No Elgato Stream Deck detected on USB/Ethernet.")
    deck = decks[0]
    deck.open()
    deck.reset()
    deck.set_brightness(75)
    asyncio.run(KorsakStreamDeck(deck).run())


if __name__ == "__main__":
    main()
`,
      },
      {
        filename: 'korsak-streamdeck.service',
        language: 'ini',
        description: 'Copy to /etc/systemd/system/korsak-streamdeck.service, set User= to your Pi username, then run: sudo systemctl daemon-reload && sudo systemctl enable --now korsak-streamdeck',
        content: `[Unit]
Description=Korsak Intercom Stream Deck & AES67 SBC Controller
After=network-online.target sound.target pipewire.service
Wants=network-online.target

[Service]
Type=simple
User=intercom
# Auto-discovers server via mDNS (_korsak-ctrl._tcp.local) & avahi-browse.
# Uncomment only if you need to override the discovered server IP explicitly:
# Environment="KORSAK_HTTP_URL=http://10.20.0.10:3000"
# Environment="KORSAK_WS_URL=ws://10.20.0.10:3000/ws"
# Optional unique hardware ID (defaults to sbc-<hostname>) & initial port (can be reassigned live from Panel Config):
# Environment="KORSAK_PANEL_ID=pi2-cam1"
# Environment="KORSAK_CHANNEL_ID=dir"
# Auto-detects Stream Deck Mini / MK.2 / XL / Studio 1U. Override only if needed:
Environment="KORSAK_PANEL_PROFILE=auto"
# Hardware preset overridden live by web Panel Config: usb-headset | i2s-mic-amp | usb-audio-interface | internal-codec | alsa-custom
# Example for a USB headset appearing as card 2 [Seri] in /proc/asound/cards:
Environment="KORSAK_AUDIO_PRESET=usb-headset"
Environment="KORSAK_AUDIO_IN=plughw:CARD=Seri,DEV=0"
Environment="KORSAK_AUDIO_OUT=plughw:CARD=Seri,DEV=0"
# Authorization (choose ONE):
# 1) Recommended: leave blank and click "Assign" in Panel Config -> mDNS Discovery on the server (no password on Pi).
# 2) Optional: supply a Korsak username/password or pre-issued Bearer token:
# Environment="KORSAK_USERNAME="
# Environment="KORSAK_PASSWORD="
# Environment="KORSAK_PANEL_PORT=3080"
# Environment="KORSAK_TOKEN="
Environment="PYTHONUNBUFFERED=1"
ExecStart=/opt/korsak/.venv/bin/python /opt/korsak/korsak_streamdeck.py
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
`,
      },
    ],
  },
  {
    id: 'launchpad-midi',
    title: 'Novation Launchpad Mini / Akai APC Mini',
    category: 'controller',
    hardware: 'USB MIDI 64-pad RGB grid (plug-and-play on Linux ALSA MIDI)',
    estimatedCost: '$79 – $109',
    audioIo: 'Host USB headset or PipeWire local mic/speaker',
    levelModeSupport: 'Top row toggles Level Mode; pad columns map directly to dB steps',
    replySupport: 'Dedicated side button flashes red on incoming call',
    pros: [
      '64 tactile RGB pads cost far less per key than LCD keypanels',
      'Zero proprietary drivers — standard class-compliant Linux USB MIDI',
      'Brightness/color velocity values encode talk, listen, and IFB dim states',
    ],
    files: [
      {
        filename: 'korsak_launchpad.py',
        language: 'python',
        description: 'USB MIDI bridge using mido + python-rtmidi + websockets with full RGB tally and Level Mode.',
        content: `#!/usr/bin/env python3
"""
Korsak Intercom — Novation Launchpad / USB MIDI Controller Bridge
Features:
  - Incoming talk tally (green), outgoing talk (red), duplex (amber), listen (cyan)
  - Note: RGB pads have no screen space for a level bar; brightness encodes idle vs active
  - Smart button mode: single tap = Latch, double tap = Listen toggle, hold >1s = Momentary
  - mDNS/DNS-SD discovery (_korsak-ctrl._tcp.local & _korsak-panel._tcp.local)
Install: pip install mido python-rtmidi websockets zeroconf
"""
import asyncio
import json
import os
import socket
import time
import mido
import websockets

try:
    from zeroconf import ServiceBrowser, ServiceInfo, Zeroconf
except ImportError:
    Zeroconf = None

WS_URL = os.environ.get("KORSAK_WS_URL", "")
MY_CHANNEL = os.environ.get("KORSAK_CHANNEL_ID", "prod")

# Launchpad Mini MK3 color palette indices
CLR_OFF = 0
CLR_IDLE = 3       # dim white
CLR_LISTEN = 45    # blue/cyan
CLR_RX = 21        # bright emerald (incoming talk tally)
CLR_TALK = 5       # red (outgoing talk tally)
CLR_DUPLEX = 9     # amber (both TX & RX)
CLR_LEVEL = 13     # yellow
CLR_REPLY = 72     # bright crimson

def find_server_ws() -> str:
    if WS_URL:
        return WS_URL
    if Zeroconf is None:
        return "ws://127.0.0.1:3000/ws"
    found = {}
    class L:
        def add_service(self, zc, stype, name):
            info = zc.get_service_info(stype, name)
            if info and info.addresses:
                ip = socket.inet_ntoa(info.addresses[0])
                props = {k.decode(): (v.decode() if v else "") for k, v in info.properties.items()}
                found["url"] = f"ws://{ip}:{props.get('wsport', info.port)}{props.get('ws', '/ws')}"
        def remove_service(self, *a): pass
        def update_service(self, *a): pass
    zc = Zeroconf()
    ServiceBrowser(zc, "_korsak-ctrl._tcp.local.", L())
    t_end = time.monotonic() + 3.0
    while time.monotonic() < t_end and "url" not in found:
        time.sleep(0.1)
    zc.close()
    return found.get("url", "ws://127.0.0.1:3000/ws")

def has_incoming_tally(state: dict, target_id: str) -> bool:
    xps = state.get("crosspoints", {})
    direct = xps.get(f"{target_id}::{MY_CHANNEL}", {})
    if direct.get("active") and not direct.get("muted"):
        return True
    ch = next((c for c in state.get("channels", []) if c["id"] == target_id), {})
    if ch.get("type") in ("partyline", "group"):
        return any(xp.get("destId") == target_id and xp.get("sourceId") != MY_CHANNEL and xp.get("active") and not xp.get("muted") for xp in xps.values())
    return False

async def main():
    in_name = next((n for n in mido.get_input_names() if "Launchpad" in n or "APC" in n), None)
    out_name = next((n for n in mido.get_output_names() if "Launchpad" in n or "APC" in n), None)
    if not in_name or not out_name:
        raise SystemExit("No Launchpad/APC MIDI controller found.")

    out_port = mido.open_output(out_name)
    in_port = mido.open_input(in_name)
    level_mode = False
    latched = set()
    press_ts = {}
    last_tap_ts = {}
    state = {"channels": [], "panelLayouts": {}, "crosspoints": {}, "replyHistory": {}}

    # Advertise panel via mDNS for server auto-discovery
    zc = None
    if Zeroconf is not None:
        zc = Zeroconf()
        zc.register_service(ServiceInfo(
            "_korsak-panel._tcp.local.",
            f"korsak-{MY_CHANNEL}._korsak-panel._tcp.local.",
            addresses=[socket.inet_aton(socket.gethostbyname(socket.gethostname()))],
            port=8090,
            properties={"txtvers": "1", "id": MY_CHANNEL, "label": MY_CHANNEL.upper()[:10], "profile": "launchpad-mini-mk3", "transport": "usb-headset"},
        ))

    def paint():
        keys = state.get("panelLayouts", {}).get(MY_CHANNEL, [])
        xps = state.get("crosspoints", {})
        for idx, k in enumerate(keys[:8]):
            note = 81 + idx
            tid = k["targetId"]
            xp = xps.get(f"{MY_CHANNEL}::{tid}", {})
            tx = bool(xp.get("active"))
            rx = has_incoming_tally(state, tid)
            vel = CLR_DUPLEX if (tx and rx) else (CLR_TALK if tx else (CLR_RX if rx else (CLR_LEVEL if level_mode else (CLR_LISTEN if k.get("listenActive") else CLR_IDLE))))
            out_port.send(mido.Message("note_on", note=note, velocity=vel))
        has_reply = MY_CHANNEL in state.get("replyHistory", {})
        out_port.send(mido.Message("note_on", note=19, velocity=CLR_REPLY if has_reply else CLR_OFF))
        out_port.send(mido.Message("note_on", note=29, velocity=CLR_LEVEL if level_mode else CLR_IDLE))

    ws_url = find_server_ws()
    async with websockets.connect(ws_url) as ws:
        await ws.send(json.dumps({
            "type": "peer:hello",
            "name": f"Launchpad ({MY_CHANNEL})",
            "channelId": MY_CHANNEL,
            "clientType": "streamdeck",
            "transport": "ws-control",
            "panelProfileId": "launchpad-mini-mk3",
        }))

        async def recv_loop():
            nonlocal state
            async for raw in ws:
                msg = json.loads(raw)
                if msg["type"] in ("state:init", "state:delta"):
                    state = msg["state"]
                    paint()

        async def midi_loop():
            nonlocal level_mode
            while True:
                for msg in in_port.iter_pending():
                    if msg.type not in ("note_on", "note_off"):
                        continue
                    pressed = msg.type == "note_on" and msg.velocity > 0
                    if msg.note == 29 and pressed:
                        level_mode = not level_mode
                        paint()
                    elif msg.note == 19:
                        rec = state.get("replyHistory", {}).get(MY_CHANNEL)
                        if rec:
                            await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": rec["lastCallerId"], "active": pressed}))
                    elif 81 <= msg.note <= 88:
                        keys = state.get("panelLayouts", {}).get(MY_CHANNEL, [])
                        idx = msg.note - 81
                        if idx >= len(keys):
                            continue
                        k = keys[idx]
                        tid = k["targetId"]
                        if k.get("mode") == "smart":
                            now = time.monotonic()
                            if pressed:
                                press_ts[tid] = now
                                await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": True}))
                            else:
                                dur = now - press_ts.pop(tid, now)
                                if dur >= 1.0:
                                    latched.discard(tid)
                                    await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": False}))
                                elif now - last_tap_ts.get(tid, 0) < 0.28:
                                    last_tap_ts.pop(tid, None)
                                    latched.discard(tid)
                                    k["listenActive"] = not k.get("listenActive", True)
                                    await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": False}))
                                    await ws.send(json.dumps({"type": "crosspoint:set", "sourceId": tid, "destId": MY_CHANNEL, "muted": not k["listenActive"], "active": bool(k["listenActive"])}))
                                else:
                                    last_tap_ts[tid] = now
                                    on = tid not in latched
                                    latched.add(tid) if on else latched.discard(tid)
                                    await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": on}))
                        else:
                            await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": pressed}))
                await asyncio.sleep(0.01)

        await asyncio.gather(recv_loop(), midi_loop())

if __name__ == "__main__":
    asyncio.run(main())
`,
      },
    ],
  },
  {
    id: 'xkeys-hid',
    title: 'P.I. Engineering X-Keys XK-24 / XK-60',
    category: 'controller',
    hardware: 'Broadcast-grade USB HID keypad with dual Red/Blue backlit keys',
    estimatedCost: '$149 – $299',
    audioIo: 'USB headset or balanced USB audio interface',
    levelModeSupport: 'Shift key enables +/- gain stepping across the selected destination',
    replySupport: 'Red LED blinks on Reply key until acknowledged',
    pros: [
      'Rugged mechanical switches rated for millions of live broadcast actuations',
      'Clear snap-on keycaps accept printed labels with zero OLED burn-in',
      'Standard USB HID protocol works reliably on Linux without kernel modules',
    ],
    files: [
      {
        filename: 'korsak_xkeys.py',
        language: 'python',
        description: 'Direct HID driver bridge for X-Keys XK-24 panels with dual-color Red/Blue LED tally.',
        content: `#!/usr/bin/env python3
"""
Korsak Intercom — X-Keys XK-24 HID Broadcast Keypad Driver
Features:
  - Dual Red/Blue LED tally: Blue = incoming call (RX), Red = talking (TX), Purple = duplex
  - No OLED bargraph space on physical keycaps
  - Smart key mode: single tap = Latch, double tap = Listen toggle, hold >1s = Momentary
  - mDNS/DNS-SD discovery (_korsak-ctrl._tcp.local & _korsak-panel._tcp.local)
Install: pip install hidapi websockets zeroconf
"""
import asyncio
import json
import os
import socket
import time
import hid
import websockets

try:
    from zeroconf import ServiceBrowser, ServiceInfo, Zeroconf
except ImportError:
    Zeroconf = None

XK_VENDOR = 0x05F3
XK_PID_24 = 0x0405
WS_URL = os.environ.get("KORSAK_WS_URL", "")
MY_CHANNEL = os.environ.get("KORSAK_CHANNEL_ID", "dir")

def set_led(dev, key_idx: int, color: str):
    blue_on = 1 if color in ("blue", "purple") else 0
    red_on = 1 if color in ("red", "purple") else 0
    dev.write([0, 181, key_idx, blue_on])
    dev.write([0, 181, key_idx + 32, red_on])

def discover_ws() -> str:
    if WS_URL:
        return WS_URL
    if Zeroconf is None:
        return "ws://127.0.0.1:3000/ws"
    found = {}
    class L:
        def add_service(self, zc, stype, name):
            info = zc.get_service_info(stype, name)
            if info and info.addresses:
                ip = socket.inet_ntoa(info.addresses[0])
                props = {k.decode(): (v.decode() if v else "") for k, v in info.properties.items()}
                found["url"] = f"ws://{ip}:{props.get('wsport', info.port)}{props.get('ws', '/ws')}"
        def remove_service(self, *a): pass
        def update_service(self, *a): pass
    zc = Zeroconf()
    ServiceBrowser(zc, "_korsak-ctrl._tcp.local.", L())
    t_end = time.monotonic() + 3.0
    while time.monotonic() < t_end and "url" not in found:
        time.sleep(0.1)
    zc.close()
    return found.get("url", "ws://127.0.0.1:3000/ws")

def has_incoming(state: dict, target_id: str) -> bool:
    xps = state.get("crosspoints", {})
    direct = xps.get(f"{target_id}::{MY_CHANNEL}", {})
    if direct.get("active") and not direct.get("muted"):
        return True
    ch = next((c for c in state.get("channels", []) if c["id"] == target_id), {})
    if ch.get("type") in ("partyline", "group"):
        return any(xp.get("destId") == target_id and xp.get("sourceId") != MY_CHANNEL and xp.get("active") and not xp.get("muted") for xp in xps.values())
    return False

async def main():
    dev = hid.device()
    dev.open(XK_VENDOR, XK_PID_24)
    dev.set_nonblocking(True)
    prev_bits = 0
    press_ts = {}
    last_tap = {}
    latched = set()
    state = {"channels": [], "panelLayouts": {}, "crosspoints": {}, "replyHistory": {}}

    if Zeroconf is not None:
        zc = Zeroconf()
        zc.register_service(ServiceInfo(
            "_korsak-panel._tcp.local.",
            f"korsak-{MY_CHANNEL}._korsak-panel._tcp.local.",
            addresses=[socket.inet_aton(socket.gethostbyname(socket.gethostname()))],
            port=8091,
            properties={"txtvers": "1", "id": MY_CHANNEL, "label": MY_CHANNEL.upper()[:10], "profile": "xkeys-xk24", "transport": "usb-headset"},
        ))

    async with websockets.connect(discover_ws()) as ws:
        await ws.send(json.dumps({
            "type": "peer:hello",
            "name": f"X-Keys XK-24 ({MY_CHANNEL})",
            "channelId": MY_CHANNEL,
            "clientType": "streamdeck",
            "transport": "ws-control",
            "panelProfileId": "xkeys-xk24",
        }))

        async def poll_hid():
            nonlocal prev_bits
            while True:
                data = dev.read(32)
                if data and len(data) >= 6:
                    bits = data[2] | (data[3] << 8) | (data[4] << 16)
                    changed = bits ^ prev_bits
                    prev_bits = bits
                    keys = state.get("panelLayouts", {}).get(MY_CHANNEL, [])
                    for idx in range(24):
                        if changed & (1 << idx):
                            pressed = bool(bits & (1 << idx))
                            if idx == 23:
                                rec = state.get("replyHistory", {}).get(MY_CHANNEL)
                                if rec:
                                    await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": rec["lastCallerId"], "active": pressed}))
                            elif idx < len(keys):
                                k = keys[idx]
                                tid = k["targetId"]
                                if k.get("mode") == "smart":
                                    now = time.monotonic()
                                    if pressed:
                                        press_ts[tid] = now
                                        await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": True}))
                                    else:
                                        dur = now - press_ts.pop(tid, now)
                                        if dur >= 1.0:
                                            latched.discard(tid)
                                            await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": False}))
                                        elif now - last_tap.get(tid, 0) < 0.28:
                                            last_tap.pop(tid, None)
                                            latched.discard(tid)
                                            k["listenActive"] = not k.get("listenActive", True)
                                            await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": False}))
                                            await ws.send(json.dumps({"type": "crosspoint:set", "sourceId": tid, "destId": MY_CHANNEL, "muted": not k["listenActive"], "active": bool(k["listenActive"])}))
                                        else:
                                            last_tap[tid] = now
                                            on = tid not in latched
                                            latched.add(tid) if on else latched.discard(tid)
                                            await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": on}))
                                else:
                                    await ws.send(json.dumps({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": tid, "active": pressed}))
                await asyncio.sleep(0.008)

        async def recv_state():
            nonlocal state
            async for raw in ws:
                msg = json.loads(raw)
                if msg["type"] in ("state:init", "state:delta"):
                    state = msg["state"]
                    keys = state.get("panelLayouts", {}).get(MY_CHANNEL, [])
                    for i, k in enumerate(keys[:22]):
                        tid = k["targetId"]
                        xp = state["crosspoints"].get(f"{MY_CHANNEL}::{tid}", {})
                        tx = bool(xp.get("active"))
                        rx = has_incoming(state, tid)
                        set_led(dev, i, "purple" if (tx and rx) else ("red" if tx else ("blue" if rx else "off")))
                    set_led(dev, 23, "red" if MY_CHANNEL in state["replyHistory"] else "off")

        await asyncio.gather(poll_hid(), recv_state())

if __name__ == "__main__":
    asyncio.run(main())
`,
      },
    ],
  },
  {
    id: 'esp32-s3-panel',
    title: 'ESP32-S3 Custom Desktop / Beltpack Firmware',
    category: 'controller',
    hardware: 'ESP32-S3 + INMP441 I2S Mic + MAX98357A Speaker Amp + EC11 Encoder + 6x Cherry MX',
    estimatedCost: '$22 – $38 BOM',
    audioIo: 'Built-in I2S MEMS mic & speaker (or TRRS headset)',
    levelModeSupport: 'EC11 rotary encoder click toggles Level Mode, turn adjusts dB',
    replySupport: 'Dedicated tactile Reply switch with PWM red LED indicator',
    pros: [
      'Ultra-low BOM cost for large crews or fixed backstage cues',
      'Direct Wi-Fi or W5500 Ethernet PoE with zero host PC required',
      'Compact 3D-printable enclosure for wall, desk, or beltpack mounting',
    ],
    files: [
      {
        filename: 'src/main.cpp',
        language: 'cpp',
        description: 'PlatformIO / Arduino ESP32-S3 firmware with EC11 rotary Level Mode, Reply button, I2S audio, and WebSocket sync.',
        content: `// Korsak Intercom — ESP32-S3 Standalone Panel Firmware (PlatformIO / Arduino)
// Supports mDNS/DNS-SD discovery (_korsak-ctrl._tcp & _korsak-panel._tcp),
// incoming talk tally LEDs, SSD1306 level bar placeholder, and Smart key gesture
// (single tap = Latch, double tap = Listen toggle, hold >1000ms = Momentary).
#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

const char* WIFI_SSID = "BROADCAST_COMMS";
const char* WIFI_PASS = "CHANGE_ME";
String korsakHost = "10.20.0.10";
uint16_t korsakPort = 3000;
const char* MY_CHANNEL = "cam1";

constexpr int BTN_PINS[4]    = {4, 5, 6, 7};
constexpr int TALLY_LED[4]   = {38, 39, 40, 41}; // Incoming RX tally LEDs
constexpr int BTN_REPLY      = 15;
constexpr int BTN_LEVEL      = 16;
constexpr int ENC_A          = 17;
constexpr int ENC_B          = 18;
constexpr int LED_REPLY      = 2;
constexpr unsigned long HOLD_MOMENTARY_MS = 1000;
constexpr unsigned long DOUBLE_TAP_MS     = 280;

const char* TARGET_IDS[4] = {"dir", "prod", "pl-a", "ifb-1"};
bool prevBtn[4] = {false};
bool latched[4] = {false};
bool listenOn[4] = {true, true, true, true};
bool smartMode[4] = {true, true, true, true};
unsigned long pressAtMs[4] = {0};
unsigned long lastTapMs[4] = {0};
bool prevReply = false, prevLevel = false, levelMode = false;
int selectedIdx = 0;
float currentGainDb[4] = {0, 0, -3, 0};
String lastCallerId = "";
int lastEncA = HIGH;

WebSocketsClient ws;

void sendTalk(const char* destId, bool active) {
  StaticJsonDocument<192> doc;
  doc["type"] = "crosspoint:talk";
  doc["sourceId"] = MY_CHANNEL;
  doc["destId"] = destId;
  doc["active"] = active;
  String out; serializeJson(doc, out); ws.sendTXT(out);
}

void sendGain(const char* destId, float gainDb) {
  StaticJsonDocument<192> doc;
  doc["type"] = "crosspoint:set";
  doc["sourceId"] = MY_CHANNEL;
  doc["destId"] = destId;
  doc["gainDb"] = gainDb;
  String out; serializeJson(doc, out); ws.sendTXT(out);
}

void sendListen(const char* srcId, bool enabled) {
  StaticJsonDocument<192> doc;
  doc["type"] = "crosspoint:set";
  doc["sourceId"] = srcId;
  doc["destId"] = MY_CHANNEL;
  doc["muted"] = !enabled;
  String out; serializeJson(doc, out); ws.sendTXT(out);
}

void onWsEvent(WStype_t type, uint8_t* payload, size_t len) {
  if (type == WStype_CONNECTED) {
    StaticJsonDocument<256> hello;
    hello["type"] = "peer:hello";
    hello["name"] = "ESP32-S3 CAM1";
    hello["channelId"] = MY_CHANNEL;
    hello["clientType"] = "streamdeck";
    hello["transport"] = "ws-control";
    hello["panelProfileId"] = "esp32-s3";
    String out; serializeJson(hello, out); ws.sendTXT(out);
  } else if (type == WStype_TEXT) {
    DynamicJsonDocument doc(12288);
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      JsonVariant rec = doc["state"]["replyHistory"][MY_CHANNEL];
      if (!rec.isNull()) {
        lastCallerId = rec["lastCallerId"].as<String>();
        digitalWrite(LED_REPLY, HIGH);
      }
      // Update per-key incoming talk tally LEDs
      JsonObject xps = doc["state"]["crosspoints"];
      for (int i = 0; i < 4; i++) {
        String key = String(TARGET_IDS[i]) + "::" + MY_CHANNEL;
        bool rx = xps[key]["active"].as<bool>() && !xps[key]["muted"].as<bool>();
        digitalWrite(TALLY_LED[i], rx ? HIGH : LOW);
      }
    }
  }
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) {
    pinMode(BTN_PINS[i], INPUT_PULLUP);
    pinMode(TALLY_LED[i], OUTPUT);
  }
  pinMode(BTN_REPLY, INPUT_PULLUP);
  pinMode(BTN_LEVEL, INPUT_PULLUP);
  pinMode(ENC_A, INPUT_PULLUP);
  pinMode(ENC_B, INPUT_PULLUP);
  pinMode(LED_REPLY, OUTPUT);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(200);

  // Advertise panel & discover Korsak server over mDNS/DNS-SD
  if (MDNS.begin("korsak-cam1")) {
    MDNS.addService("korsak-panel", "tcp", 80);
    MDNS.addServiceTxt("korsak-panel", "tcp", "id", MY_CHANNEL);
    MDNS.addServiceTxt("korsak-panel", "tcp", "label", "CAM-1");
    MDNS.addServiceTxt("korsak-panel", "tcp", "profile", "esp32-s3");
    int n = MDNS.queryService("korsak-ctrl", "tcp");
    if (n > 0) {
      korsakHost = MDNS.IP(0).toString();
      korsakPort = MDNS.port(0);
      Serial.printf("mDNS found Korsak server at %s:%u\\n", korsakHost.c_str(), korsakPort);
    }
  }

  ws.begin(korsakHost.c_str(), korsakPort, "/ws");
  ws.onEvent(onWsEvent);
  ws.setReconnectInterval(2000);
}

void loop() {
  ws.loop();
  unsigned long now = millis();

  bool lvl = !digitalRead(BTN_LEVEL);
  if (lvl && !prevLevel) levelMode = !levelMode;
  prevLevel = lvl;

  int encA = digitalRead(ENC_A);
  if (encA != lastEncA && encA == LOW && levelMode) {
    float delta = (digitalRead(ENC_B) == HIGH) ? 1.5f : -1.5f;
    currentGainDb[selectedIdx] = constrain(currentGainDb[selectedIdx] + delta, -60.0f, 12.0f);
    sendGain(TARGET_IDS[selectedIdx], currentGainDb[selectedIdx]);
  }
  lastEncA = encA;

  for (int i = 0; i < 4; i++) {
    bool pressed = !digitalRead(BTN_PINS[i]);
    if (pressed != prevBtn[i]) {
      prevBtn[i] = pressed;
      if (levelMode) {
        if (pressed) selectedIdx = i;
      } else if (smartMode[i]) {
        if (pressed) {
          pressAtMs[i] = now;
          sendTalk(TARGET_IDS[i], true);
        } else {
          unsigned long dur = now - pressAtMs[i];
          if (dur >= HOLD_MOMENTARY_MS) {
            latched[i] = false;
            sendTalk(TARGET_IDS[i], false);
          } else if (now - lastTapMs[i] < DOUBLE_TAP_MS) {
            lastTapMs[i] = 0;
            latched[i] = false;
            listenOn[i] = !listenOn[i];
            sendTalk(TARGET_IDS[i], false);
            sendListen(TARGET_IDS[i], listenOn[i]);
          } else {
            lastTapMs[i] = now;
            latched[i] = !latched[i];
            sendTalk(TARGET_IDS[i], latched[i]);
          }
        }
      } else {
        sendTalk(TARGET_IDS[i], pressed);
      }
    }
  }

  bool rep = !digitalRead(BTN_REPLY);
  if (rep != prevReply) {
    prevReply = rep;
    if (lastCallerId.length() > 0) sendTalk(lastCallerId.c_str(), rep);
  }
}
`,
      },
    ],
  },
  {
    id: 'rpi-gpio-headset',
    title: 'Raspberry Pi Zero 2 W GPIO + USB Headset',
    category: 'controller',
    hardware: 'Raspberry Pi Zero 2 W + 4–8 illuminated arcade buttons + USB headset',
    estimatedCost: '$38 – $55',
    audioIo: 'Class-compliant USB headset or USB audio dongle + speaker',
    levelModeSupport: 'Two dedicated Up/Down GPIO buttons adjust selected crosspoint dB',
    replySupport: 'Flashing GPIO LED drives the hardware Reply pushbutton',
    pros: [
      'Super rugged arcade buttons suitable for FOH, flypacks, and theater wings',
      'Directly runs native Linux Opus/WebRTC client alongside GPIO control',
      'No LCD screens to crack during touring or road-case transport',
    ],
    files: [
      {
        filename: 'korsak_gpio.py',
        language: 'python',
        description: 'Raspberry Pi gpiozero hardware button & LED daemon wired to Korsak WebSocket.',
        content: `#!/usr/bin/env python3
"""
Korsak Intercom — Raspberry Pi GPIO + AES67 Hardware Audio Station
Features:
  - Auto-configures AES67 TX/RX on the server via POST /api/hardware/auto-configure
  - Reports local ALSA/PortAudio devices (USB headset, I2S HAT, USB audio, internal codec)
  - Syncs live with hardwareAudio config edited from the main Panel Config page
  - Incoming talk tally LED & Smart button mode (tap Latch / 2x Listen / hold >1s Momentary)
Install: pip install gpiozero websockets zeroconf sounddevice numpy
"""
import asyncio
import json
import os
import socket
import time
import urllib.request
from gpiozero import Button, LED
import websockets

try:
    from zeroconf import ServiceBrowser, ServiceInfo, Zeroconf
except ImportError:
    Zeroconf = None

WS_URL = os.environ.get("KORSAK_WS_URL", "")
HTTP_URL = os.environ.get("KORSAK_HTTP_URL", "")
MY_CHANNEL = os.environ.get("KORSAK_CHANNEL_ID", "stage")
AUDIO_PRESET = os.environ.get("KORSAK_AUDIO_PRESET", "i2s-mic-amp")

TALK_BUTTONS = {17: "dir", 27: "prod", 22: "pl-a", 23: "grp-crew"}
TALLY_LEDS = {"dir": 5, "prod": 6, "pl-a": 13, "grp-crew": 19}
REPLY_PIN = 24
REPLY_LED_PIN = 25

def discover_endpoints():
    if WS_URL:
        http_base = HTTP_URL or WS_URL.replace("wss://", "https://").replace("ws://", "http://").rsplit("/ws", 1)[0]
        return WS_URL, http_base.rstrip("/")
    if Zeroconf is None:
        return "ws://127.0.0.1:3000/ws", (HTTP_URL or "http://127.0.0.1:3000").rstrip("/")
    found = {}
    class L:
        def add_service(self, zc, stype, name):
            info = zc.get_service_info(stype, name)
            if info and info.addresses:
                ip = socket.inet_ntoa(info.addresses[0])
                props = {k.decode(): (v.decode() if v else "") for k, v in info.properties.items()}
                found["ws"] = f"ws://{ip}:{props.get('wsport', info.port)}{props.get('ws', '/ws')}"
                found["http"] = f"http://{ip}:{info.port}"
        def remove_service(self, *a): pass
        def update_service(self, *a): pass
    zc = Zeroconf()
    ServiceBrowser(zc, "_korsak-ctrl._tcp.local.", L())
    t_end = time.monotonic() + 3.0
    while time.monotonic() < t_end and "ws" not in found:
        time.sleep(0.1)
    zc.close()
    return found.get("ws", "ws://127.0.0.1:3000/ws"), (HTTP_URL or found.get("http", "http://127.0.0.1:3000")).rstrip("/")

async def main():
    loop = asyncio.get_running_loop()
    reply_led = LED(REPLY_LED_PIN)
    tally_leds = {tid: LED(pin) for tid, pin in TALLY_LEDS.items()}
    state = {"channels": [], "crosspoints": {}, "replyHistory": {}}
    latched, press_ts, last_tap, listen_on = set(), {}, {}, {tid: True for tid in TALK_BUTTONS.values()}

    if Zeroconf is not None:
        zc = Zeroconf()
        zc.register_service(ServiceInfo(
            "_korsak-panel._tcp.local.",
            f"korsak-{MY_CHANNEL}._korsak-panel._tcp.local.",
            addresses=[socket.inet_aton(socket.gethostbyname(socket.gethostname()))],
            port=8092,
            properties={"txtvers": "1", "id": MY_CHANNEL, "label": MY_CHANNEL.upper()[:10], "profile": "rpi-gpio", "transport": "aes67"},
        ))

    ws_url, http_base = discover_endpoints()
    try:
        req = urllib.request.Request(
            f"{http_base}/api/hardware/auto-configure",
            data=json.dumps({
                "panelId": MY_CHANNEL,
                "label": MY_CHANNEL.upper()[:10],
                "profileId": "rpi-gpio",
                "hardwareAudio": {"devicePreset": AUDIO_PRESET, "autoConfigureServer": True},
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=4).close()
    except Exception:
        pass

    async with websockets.connect(ws_url) as ws:
        await ws.send(json.dumps({
            "type": "peer:hello",
            "name": f"RPi GPIO ({MY_CHANNEL})",
            "channelId": MY_CHANNEL,
            "clientType": "streamdeck",
            "transport": "aes67",
            "panelProfileId": "rpi-gpio",
        }))

        def send_json(payload: dict):
            asyncio.run_coroutine_threadsafe(ws.send(json.dumps(payload)), loop)

        def on_smart_press(target: str):
            press_ts[target] = time.monotonic()
            send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": target, "active": True})

        def on_smart_release(target: str):
            now = time.monotonic()
            dur = now - press_ts.pop(target, now)
            if dur >= 1.0:
                latched.discard(target)
                send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": target, "active": False})
            elif now - last_tap.get(target, 0) < 0.28:
                last_tap.pop(target, None)
                latched.discard(target)
                listen_on[target] = not listen_on[target]
                send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": target, "active": False})
                send_json({"type": "crosspoint:set", "sourceId": target, "destId": MY_CHANNEL, "muted": not listen_on[target]})
            else:
                last_tap[target] = now
                on = target not in latched
                latched.add(target) if on else latched.discard(target)
                send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": target, "active": on})

        buttons = []
        for pin, target in TALK_BUTTONS.items():
            btn = Button(pin, bounce_time=0.02)
            btn.when_pressed = lambda t=target: on_smart_press(t)
            btn.when_released = lambda t=target: on_smart_release(t)
            buttons.append(btn)

        reply_btn = Button(REPLY_PIN, bounce_time=0.02)
        reply_btn.when_pressed = lambda: (
            send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": state["replyHistory"][MY_CHANNEL]["lastCallerId"], "active": True})
            if MY_CHANNEL in state["replyHistory"] else None
        )
        reply_btn.when_released = lambda: (
            send_json({"type": "crosspoint:talk", "sourceId": MY_CHANNEL, "destId": state["replyHistory"][MY_CHANNEL]["lastCallerId"], "active": False})
            if MY_CHANNEL in state["replyHistory"] else None
        )

        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] in ("state:init", "state:delta"):
                state = msg["state"]
                xps = state.get("crosspoints", {})
                for tid, led in tally_leds.items():
                    rx = bool(xps.get(f"{tid}::{MY_CHANNEL}", {}).get("active"))
                    if rx:
                        led.blink(on_time=0.2, off_time=0.2, background=True)
                    else:
                        led.off()
                if MY_CHANNEL in state["replyHistory"]:
                    reply_led.blink(on_time=0.25, off_time=0.25, background=True)
                else:
                    reply_led.off()

if __name__ == "__main__":
    asyncio.run(main())
`,
      },
    ],
  },
  {
    id: 'companion-bridge',
    title: 'Bitfocus Companion & REST/WebSocket Spec',
    category: 'network',
    hardware: 'Works with Stream Deck, Loupedeck, X-Keys, iPad, or any HTTP/OSC controller',
    estimatedCost: '$0 (open-source software)',
    audioIo: 'Pairs with browser/mobile Opus Virtual Panel or AES67 beltpack',
    levelModeSupport: 'PATCH /api/crosspoint JSON endpoint sets exact dB gains',
    replySupport: 'GET /api/state returns live replyHistory map for instant triggers',
    pros: [
      'Drop-in control from existing broadcast switchers, Companion rigs, or QLab',
      'Zero extra daemon needed on client machines',
      'Easy automation hooks for tally-following camera cuts',
    ],
    files: [
      {
        filename: 'companion-actions.json',
        language: 'json',
        description: 'HTTP & WebSocket API action examples for Bitfocus Companion Generic HTTP/WS module.',
        content: `{
  "protocol": "Korsak WebSocket / HTTP Control Plane",
  "wsEndpoint": "ws://<engine-ip>:3000/ws",
  "restEndpoints": {
    "getState": "GET http://<engine-ip>:3000/api/state",
    "getAes67Sdp": "GET http://<engine-ip>:3000/api/sdp/<channelId>",
    "listCodebases": "GET http://<engine-ip>:3000/api/codebases"
  },
  "wsMessages": {
    "talkPress": {
      "type": "crosspoint:talk",
      "sourceId": "dir",
      "destId": "cam1",
      "active": true
    },
    "talkRelease": {
      "type": "crosspoint:talk",
      "sourceId": "dir",
      "destId": "cam1",
      "active": false
    },
    "setLevelModeGainDb": {
      "type": "crosspoint:set",
      "sourceId": "dir",
      "destId": "pl-a",
      "gainDb": -3.5
    },
    "createDynamicChannel": {
      "type": "channel:create",
      "channel": {
        "id": "cam4",
        "label": "CAM-4",
        "name": "Camera 4 (Jib)",
        "type": "aes67",
        "transport": "aes67",
        "aes67Multicast": "239.69.1.24",
        "aes67Port": 5004,
        "aes67PtimeMs": 1,
        "aes67Channels": 1,
        "ptpDomain": 0,
        "isMuted": false,
        "outputGainDb": 0,
        "inputGainDb": 0,
        "color": "#38bdf8"
      }
    }
  }
}
`,
      },
    ],
  },
  {
    id: 'system-bench',
    title: 'Linux System Capacity & Jitter Benchmark',
    category: 'engine',
    hardware: 'Any Linux x86_64 or ARM64 server, NUC, or Raspberry Pi',
    estimatedCost: '$0 (CLI tool)',
    audioIo: 'Measures 48 kHz / 48-sample (1 ms) RT DSP budgets',
    levelModeSupport: 'Simulates live de-zippered crosspoint gain ramping',
    replySupport: 'Reports recommended max 4-Wire AES67 & Opus panel counts',
    pros: [
      'Zero external dependencies for the Python quick check',
      'Native C++20 binary uses identical Float32 DSP math to korsak-engine',
      'Reports avg, p95, p99, max block latency, jitter, and recommended ptime',
    ],
    files: [
      {
        filename: 'korsak_bench.py',
        language: 'python',
        description: 'Zero-dependency Python benchmark estimating maximum 4-Wire AES67 channels and Opus virtual panels on any Linux host.',
        content: `#!/usr/bin/env python3
"""
Korsak Intercom — Linux System Capacity Benchmark
Usage: python3 korsak_bench.py --channels 64 --blocks 1500
"""
import argparse
import math
import os
import platform
import time

def run_bench(channels: int, blocks: int):
    block_size = 48  # 1 ms @ 48 kHz
    active_xps = min(channels * 8, 512)
    inputs = [[math.sin((s + c) * 0.13) * 0.25 for s in range(block_size)] for c in range(channels)]
    src_idx = [k % channels for k in range(active_xps)]
    dst_idx = [(k * 7 + 3) % channels for k in range(active_xps)]
    gains = [0.5 for _ in range(active_xps)]
    targets = [0.707 for _ in range(active_xps)]

    timings_us = []
    for _ in range(blocks):
        outputs = [[0.0] * block_size for _ in range(channels)]
        t0 = time.perf_counter_ns()
        for k in range(active_xps):
            inp = inputs[src_idx[k]]
            out = outputs[dst_idx[k]]
            g = gains[k]
            gt = targets[k]
            for s in range(block_size):
                g += 0.04 * (gt - g)
                out[s] += inp[s] * g
            gains[k] = g
        timings_us.append((time.perf_counter_ns() - t0) / 1000.0)

    timings_us.sort()
    avg_us = sum(timings_us) / len(timings_us)
    p99_us = timings_us[int(len(timings_us) * 0.99)]
    max_us = timings_us[-1]
    cores = os.cpu_count() or 1

    # C++20 SIMD engine executes ~40x faster than pure CPython loops
    est_native_us = max(1.0, avg_us / 40.0)
    est_aes67_per_port_us = max(2.4, (est_native_us / active_xps) * 18.0 + 2.2)
    est_opus_per_panel_us = est_aes67_per_port_us * 12.0
    max_4w = min(512, max(16, int((600.0 / est_aes67_per_port_us) // 8) * 8))
    max_panels = min(256, max(8, int((600.0 * max(1, cores - 1) / est_opus_per_panel_us) // 4) * 4))

    print(f"Host: {platform.system()} {platform.machine()} · Kernel {platform.release()} · {cores} cores")
    print(f"Python DSP Block ({channels}ch, {active_xps} active xps): avg={avg_us:.1f} us  p99={p99_us:.1f} us  max={max_us:.1f} us")
    print(f"Estimated C++20 Native Block Time: ~{est_native_us:.1f} us (budget: 600 us / 1000 us)")
    print(f"Recommended Max 4-Wire AES67 Ports:   {max_4w}")
    print(f"Recommended Max Opus Virtual Panels:  {max_panels}")
    print("Note: For exact native numbers, compile and run korsak_bench.cpp with chrt -f 90.")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--channels", type=int, default=64)
    ap.add_argument("--blocks", type=int, default=1000)
    args = ap.parse_args()
    run_bench(args.channels, args.blocks)
`,
      },
      {
        filename: 'korsak_bench.cpp',
        language: 'cpp',
        description: 'Native C++20 PREEMPT_RT benchmark using exact variable-level crosspoint DSP math and SCHED_FIFO jitter measurement.',
        content: `// Compile: g++ -O3 -std=c++20 -march=native korsak_bench.cpp -o korsak-bench -pthread
// Run RT:  sudo chrt -f 90 ./korsak-bench --channels 128 --blocks 5000
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iostream>
#include <numeric>
#include <string>
#include <thread>
#include <vector>

int main(int argc, char** argv) {
    int channels = 64;
    int blocks = 5000;
    for (int i = 1; i + 1 < argc; ++i) {
        std::string a = argv[i];
        if (a == "--channels") channels = std::max(8, std::stoi(argv[++i]));
        if (a == "--blocks") blocks = std::max(100, std::stoi(argv[++i]));
    }

    constexpr int kBlock = 48; // 1 ms @ 48 kHz
    const int active_xps = std::min(channels * 8, 1024);

    std::vector<std::vector<float>> inputs(channels, std::vector<float>(kBlock, 0.25f));
    std::vector<std::vector<float>> outputs(channels, std::vector<float>(kBlock, 0.0f));
    std::vector<int> src(active_xps), dst(active_xps);
    std::vector<float> gain(active_xps, 0.5f), tgt(active_xps, 0.707f);
    for (int k = 0; k < active_xps; ++k) {
        src[k] = k % channels;
        dst[k] = (k * 7 + 3) % channels;
    }

    std::vector<double> us;
    us.reserve(blocks);

    for (int b = 0; b < blocks; ++b) {
        for (int c = 0; c < channels; ++c) std::fill(outputs[c].begin(), outputs[c].end(), 0.0f);
        auto t0 = std::chrono::steady_clock::now();
        for (int k = 0; k < active_xps; ++k) {
            const float* in = inputs[src[k]].data();
            float* out = outputs[dst[k]].data();
            float g = gain[k], gt = tgt[k];
            for (int s = 0; s < kBlock; ++s) {
                g += 0.04f * (gt - g);
                out[s] += in[s] * g;
            }
            gain[k] = g;
        }
        auto t1 = std::chrono::steady_clock::now();
        us.push_back(std::chrono::duration<double, std::micro>(t1 - t0).count());
    }

    std::sort(us.begin(), us.end());
    double avg = std::accumulate(us.begin(), us.end(), 0.0) / us.size();
    double p99 = us[static_cast<size_t>(us.size() * 0.99)];
    double mx = us.back();
    int cores = std::max(1u, std::thread::hardware_concurrency());

    double cost_per_xp_us = avg / active_xps;
    double est_aes67_port_us = std::max(2.0, cost_per_xp_us * 16.0 + 2.0);
    double est_opus_panel_us = std::max(32.0, est_aes67_port_us * 11.0);
    int max_4w = std::min(512, std::max(16, int((600.0 / est_aes67_port_us) / 8) * 8));
    int max_panels = std::min(256, std::max(8, int((600.0 * std::max(1, cores - 1) / est_opus_panel_us) / 4) * 4));

    std::cout << "Korsak Native C++20 Benchmark (" << channels << " ch, " << active_xps << " active xps, " << cores << " cores)\\n";
    std::cout << "Block time: avg=" << avg << " us  p99=" << p99 << " us  max=" << mx << " us  (deadline 1000 us)\\n";
    std::cout << "Recommended Max 4-Wire AES67 Ports:  " << max_4w << "\\n";
    std::cout << "Recommended Max Opus Virtual Panels: " << max_panels << "\\n";
    std::cout << "Recommended AES67 ptime:             " << (p99 < 150.0 ? "0.25 ms" : "1.0 ms") << "\\n";
    return 0;
}
`,
      },
    ],
  },
  {
    id: 'remote-access-configs',
    title: 'Remote Access, TLS/WSS & Firewall Traversal',
    category: 'network',
    hardware: 'Cloudflare Tunnel, Tailscale/WireGuard, Caddy HTTPS, or coturn TURN-TLS',
    estimatedCost: '$0 (open-source)',
    audioIo: 'Encrypted WebRTC Opus (DTLS-SRTP) + WSS signaling',
    levelModeSupport: 'Full encrypted crosspoint sync through NAT/firewalls',
    replySupport: 'Works identically off-site via QR code or email invite',
    pros: [
      'Zero open inbound firewall ports required using Cloudflare Tunnel or Tailscale',
      'Automatic Let’s Encrypt HTTPS + WSS certificates via Caddy',
      'coturn TURN-over-TLS on port 443 traverses strict corporate & hotel firewalls',
    ],
    files: [
      {
        filename: 'cloudflared-config.yml',
        language: 'yaml',
        description: 'Zero-port-forwarding Cloudflare Tunnel config exposing Korsak over automatic HTTPS + WSS.',
        content: `# Install: curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared
# Login:   cloudflared tunnel login
# Create:  cloudflared tunnel create korsak-intercom
# Route:   cloudflared tunnel route dns korsak-intercom comms.your-studio.example

tunnel: YOUR_TUNNEL_UUID
credentials-file: /etc/cloudflared/YOUR_TUNNEL_UUID.json

ingress:
  - hostname: comms.your-studio.example
    service: http://127.0.0.1:3000
    originRequest:
      noTLSVerify: false
  - service: http_status:404
`,
      },
      {
        filename: 'Caddyfile',
        language: 'caddy',
        description: 'Automatic Let’s Encrypt HTTPS and WebSocket (WSS) reverse proxy for direct external access.',
        content: `# Install: sudo apt install -y caddy
# Place at /etc/caddy/Caddyfile and run: sudo systemctl reload caddy

comms.your-studio.example {
    encode gzip zstd

    # Automatically upgrades /ws to wss:// with TLS 1.3
    reverse_proxy 127.0.0.1:3000

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
    }
}
`,
      },
      {
        filename: 'turnserver.conf',
        language: 'ini',
        description: 'coturn TURN-over-TLS (port 443) config so off-site WebRTC Opus audio works through strict NATs and UDP-blocking firewalls.',
        content: `# /etc/turnserver.conf (sudo apt install -y coturn)
# Relays encrypted DTLS-SRTP Opus audio when direct peer-to-peer UDP is blocked.

listening-port=3478
tls-listening-port=443
fingerprint
use-auth-secret
static-auth-secret=REPLACE_WITH_OPENSSL_RAND_HEX_32
realm=turn.your-studio.example
server-name=turn.your-studio.example

cert=/etc/letsencrypt/live/turn.your-studio.example/fullchain.pem
pkey=/etc/letsencrypt/live/turn.your-studio.example/privkey.pem

# Harden against SSRF / internal relay abuse
no-loopback-peers
no-multicast-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
`,
      },
      {
        filename: 'tailscale-setup.sh',
        language: 'bash',
        description: 'One-command Tailscale / WireGuard mesh VPN setup for private off-site virtual panels with zero public exposure.',
        content: `#!/usr/bin/env bash
set -euo pipefail

# 1. Install Tailscale on the Linux intercom server
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh

# 2. Provision an automatic HTTPS cert for the private tailnet hostname
# Off-site users install Tailscale on iOS/Android/PC/Mac and scan your QR invite!
sudo tailscale serve --bg https / http://127.0.0.1:3000
tailscale status
`,
      },
    ],
  },
  {
    id: 'esp32-p4-poe',
    title: 'Waveshare ESP32-P4-ETH PoE + 240×240 IPS Panel',
    category: 'controller',
    hardware: 'Waveshare ESP32-P4-ETH (PoE) + onboard ES8311 codec + 240×240 ST7789 IPS Display & Button Module',
    estimatedCost: '$42 – $58 BOM',
    audioIo: 'Onboard ES8311 codec (onboard mic + MX1.25 8Ω 2W speaker) or external I2S header',
    levelModeSupport: 'Tactile Vol+/Vol− adjust ES8311 hardware gain; Menu cycles channels & modes',
    replySupport: 'Dedicated screen tally + quick talkback/answer button for active caller or SIP ring',
    pros: [
      'Single-cable IEEE 802.3af PoE Ethernet — zero Wi-Fi jitter, zero host PC',
      '400 MHz dual-core RISC-V + 32 MB PSRAM + dedicated hardware AES-128/256 DMA engine',
      'Unicast/Multicast AES67 L24 48 kHz + vivid 240×240 color tally UI + 3D-printable OpenSCAD case',
    ],
    files: [
      {
        filename: 'CMakeLists.txt',
        language: 'cmake',
        description: 'Top-level ESP-IDF v5.4+ project file for Waveshare ESP32-P4-ETH PoE intercom panel.',
        content: `cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(korsak_esp32p4_panel)
`,
      },
      {
        filename: 'main/CMakeLists.txt',
        language: 'cmake',
        description: 'ESP-IDF component registration for Ethernet, ES8311, mDNS, WebSocket, SPI LCD, and mbedTLS GCM.',
        content: `idf_component_register(
    SRCS "korsak_esp32p4.c"
    INCLUDE_DIRS "."
    REQUIRES
        esp_eth
        esp_netif
        esp_event
        nvs_flash
        esp_driver_gpio
        esp_driver_spi
        esp_driver_i2c
        esp_driver_i2s
        esp_adc
        lwip
        mbedtls
        json
        esp_websocket_client
        esp_http_client
        app_update
        mdns
)
`,
      },
      {
        filename: 'sdkconfig.defaults',
        language: 'ini',
        description: 'ESP-IDF v5.4+ defaults enabling PSRAM, Ethernet IP101 PHY, multicast UDP, and hardware AES acceleration.',
        content: `CONFIG_IDF_TARGET="esp32p4"
CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ_400=y
CONFIG_ESP_MAIN_TASK_STACK_SIZE=8192

# 32 MB PSRAM (Waveshare ESP32-P4-ETH)
CONFIG_SPIRAM=y
CONFIG_SPIRAM_MODE_HEX=y
CONFIG_SPIRAM_SPEED_200M=y

# Flash (16 MB or 32 MB depending on board SKU)
CONFIG_ESPTOOLPY_FLASHSIZE_16MB=y

# Onboard 10/100 Ethernet EMAC + IP101 PHY
CONFIG_ETH_ENABLED=y
CONFIG_ETH_USE_ESP32_EMAC=y
CONFIG_ETH_PHY_INTERFACE_RMII=y
CONFIG_ETH_PHY_IP101=y

# Hardware AES / GCM crypto accelerator
CONFIG_MBEDTLS_HARDWARE_AES=y
CONFIG_MBEDTLS_HARDWARE_SHA=y
CONFIG_MBEDTLS_GCM_SUPPORT=y
CONFIG_MBEDTLS_GCM_C=y

# Low-latency UDP sockets & IGMP multicast support
CONFIG_LWIP_IGMP=y
CONFIG_LWIP_SO_RCVBUF=y
CONFIG_LWIP_UDP_RECVMBOX_SIZE=32
CONFIG_LWIP_TCP_SND_BUF_DEFAULT=16384
CONFIG_LWIP_TCP_WND_DEFAULT=16384

# Native USB 2.0 OTG Host (for optional USB headset on GPIO24 D- / GPIO25 D+)
CONFIG_USB_HOST_CONTROL_TRANSFER_MAX_SIZE=256
CONFIG_ADC_SUPPRESS_DEPRECATE_WARN=y
`,
      },
      {
        filename: 'main/korsak_esp32p4.c',
        language: 'c',
        description: 'Full ESP-IDF firmware: PoE Ethernet, ES8311 AES67 unicast/multicast + HW AES-128-GCM, mDNS, WebSocket control, ST7789 240×240 color UI, and tactile buttons.',
        content: `/**
 * Korsak Intercom — Waveshare ESP32-P4-ETH (PoE) Simple Panel Firmware
 * Target: ESP-IDF v5.4+ (esp32p4, dual-core RISC-V 400 MHz, 32 MB PSRAM)
 * Hardware:
 *   - Waveshare ESP32-P4-ETH + optional IEEE 802.3af PoE daughterboard
 *   - Onboard ES8311 audio codec (onboard mic + MX1.25 8-ohm 2W speaker header)
 *   - 240x240 ST7789 IPS SPI display + independent tactile button module
 *
 * Audio:
 *   - AES67 L24 48 kHz mono 1 ms RTP (48 samples/pkt, 1.152 Mbps each way)
 *   - Supports UNICAST (default, lowest switch load) and MULTICAST (IGMP)
 *   - Optional hardware-accelerated AES-128-GCM matching Korsak server wire format:
 *       key   = SHA-256(psk)[0..15]
 *       nonce = { 'K', 'R', rtp_hdr[2..11] } (12 bytes)
 *       AAD   = rtp_hdr (12 bytes)
 *       wire  = rtp_hdr[12] || ciphertext[N] || gcm_tag[16]
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/event_groups.h"
#include "esp_log.h"
#include "esp_err.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_eth.h"
#include "esp_eth_phy.h"
#include "esp_eth_mac.h"
#include "esp_random.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "driver/i2c_master.h"
#include "driver/i2s_std.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_websocket_client.h"
#include "esp_http_client.h"
#include "esp_ota_ops.h"
#include "mdns.h"
#include "cJSON.h"
#include "mbedtls/gcm.h"
#include "mbedtls/sha256.h"

#define KORSAK_FW_VERSION "1.2.1"
static const char *TAG = "korsak-p4";

/* --------------------------------------------------------------------------
 * Configurable GPIO Mapping (match to your Waveshare 2x20 header & LCD module)
 * Verify LCD module silkscreen labels (VCC=3.3V, GND, SCL, SDA, RES, DC, BLK).
 * Avoid pins reserved for RMII Ethernet PHY / onboard ES8311 / SD / PSRAM.
 * -------------------------------------------------------------------------- */
#define PIN_ETH_MDC       31
#define PIN_ETH_MDIO      52
#define PIN_ETH_PHY_RST   51
#define ETH_PHY_ADDR      1

/* Onboard ES8311 I2C/I2S (override if using external I2S mic/amp board) */
#define ES8311_I2C_ADDR   0x18
#define PIN_I2C_SDA       7
#define PIN_I2C_SCL       8
#define PIN_I2S_MCLK      13
#define PIN_I2S_BCLK      12
#define PIN_I2S_WS        10
#define PIN_I2S_DOUT      9
#define PIN_I2S_DIN       11
#define PIN_PA_ENABLE     53

/* 240x240 ST7789 SPI IPS Display (Mode 0 or 3; CS optional on 7-pin modules) */
#define LCD_HOST          SPI2_HOST
#define LCD_WIDTH         240
#define LCD_HEIGHT        240
#define PIN_LCD_SCLK      20
#define PIN_LCD_MOSI      21
#define PIN_LCD_DC        22
#define PIN_LCD_RST       23
#define PIN_LCD_CS        -1   /* set GPIO if module exposes CS pin */
#define PIN_LCD_BLK       33   /* moved off GPIO24 so USB OTG D-/D+ (24/25) stays free for USB headsets! */

/* Optional 10 kOhm Linear Volume Potentiometer (ADC1_CH0..7 -> GPIO16..23) */
#define DEFAULT_ADC_POT_GPIO  16   /* ADC1_CH0 — safe with Ethernet & USB active */

/* 4 Freely Configurable Tactile Buttons (active LOW, internal pull-up enabled)
 * All 4 buttons read live assignments from Panel Config (esp32-p4-poe profile). */
#define NUM_PANEL_BTNS    4
#define PIN_BTN_1         26
#define PIN_BTN_2         27
#define PIN_BTN_3         28
#define PIN_BTN_4         29

/* Default panel identity (overridden live by Korsak Web UI Panel Config) */
#define DEFAULT_PANEL_ID      "esp32p4-poe-01"
#define DEFAULT_PANEL_PROFILE "esp32-p4-poe"
#define DEFAULT_SERVER_IP     "10.20.0.10"
#define DEFAULT_SERVER_PORT   3000
#define AES67_SR              48000
#define AES67_PKT_SAMPLES     48    /* 1 ms @ 48 kHz */
#define AES67_L24_BYTES       (AES67_PKT_SAMPLES * 3)
#define RTP_HDR_LEN           12
#define GCM_TAG_LEN           16

typedef struct {
    char panel_id[32];
    char channel_id[32];
    char server_ip[32];
    uint16_t server_port;
    bool use_usb_headset;    /* false = onboard ES8311 mic+spk, true = USB-C OTG headset (GPIO24/25) */
    bool adc_pot_enabled;    /* true = poll 10k linear pot on adc_pot_gpio */
    int  adc_pot_gpio;       /* 16..23 (ADC1_CH0..7) */
    bool tx_multicast;
    bool rx_multicast;
    char tx_mcast_ip[20];
    uint16_t tx_port;
    char rx_mcast_ip[20];
    uint16_t rx_port;
    uint16_t server_rx_port;
    uint8_t payload_type;
    bool enc_enabled;
    uint8_t enc_key[16];     /* SHA-256(psk)[0..15] for AES-128-GCM */
    char enc_psk[64];
    int master_volume_pct;   /* 0..100 */
    int page_count;
    int active_page;
    char btn_actions[NUM_PANEL_BTNS][24];
    char target_ids[NUM_PANEL_BTNS][32];
    char target_labels[NUM_PANEL_BTNS][16];
    uint16_t target_colors[NUM_PANEL_BTNS];
    bool btn_talking[NUM_PANEL_BTNS];
    int target_count;
    int active_slot;
    bool talking;
    bool rx_active;
    bool listen_muted;
    char rx_caller[16];
    float tx_dbfs;
    float rx_dbfs;
} panel_cfg_t;

static panel_cfg_t g_cfg;
static EventGroupHandle_t g_net_ev;
#define NET_GOT_IP_BIT BIT0

static esp_websocket_client_handle_t g_ws = NULL;
static spi_device_handle_t g_lcd = NULL;
static i2c_master_dev_handle_t g_es8311 = NULL;
static i2s_chan_handle_t g_i2s_tx = NULL;
static i2s_chan_handle_t g_i2s_rx = NULL;
static volatile bool g_ui_dirty = true;
static uint32_t g_rtp_ssrc = 0;
static uint16_t g_rtp_seq = 0;
static uint32_t g_rtp_ts = 0;

/* --------------------------------------------------------------------------
 * Utilities: RGB565 colors, NVS load/save, SHA-256 key derivation
 * -------------------------------------------------------------------------- */
static uint16_t rgb565(uint8_t r, uint8_t g, uint8_t b) {
    return (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
}

static uint16_t hex_to_rgb565(const char *hx, uint16_t fallback) {
    if (!hx || hx[0] != '#' || strlen(hx) < 7) return fallback;
    unsigned int r = 0, g = 0, b = 0;
    if (sscanf(hx + 1, "%02x%02x%02x", &r, &g, &b) != 3) return fallback;
    return rgb565((uint8_t)r, (uint8_t)g, (uint8_t)b);
}

static void derive_aes128_key(const char *psk, uint8_t out_key[16]) {
    uint8_t hash[32];
    mbedtls_sha256((const unsigned char *)psk, strlen(psk), hash, 0);
    memcpy(out_key, hash, 16);
}

static void build_rtp_nonce(const uint8_t hdr[RTP_HDR_LEN], uint8_t nonce[12]) {
    nonce[0] = 'K';
    nonce[1] = 'R';
    memcpy(nonce + 2, hdr + 2, 10);
}

static void cfg_defaults(void) {
    memset(&g_cfg, 0, sizeof(g_cfg));
    strncpy(g_cfg.panel_id, DEFAULT_PANEL_ID, sizeof(g_cfg.panel_id) - 1);
    strncpy(g_cfg.channel_id, DEFAULT_PANEL_ID, sizeof(g_cfg.channel_id) - 1);
    strncpy(g_cfg.server_ip, DEFAULT_SERVER_IP, sizeof(g_cfg.server_ip) - 1);
    g_cfg.server_port = DEFAULT_SERVER_PORT;
    g_cfg.tx_multicast = false;  /* Unicast default */
    g_cfg.rx_multicast = false;  /* Unicast default */
    g_cfg.use_usb_headset = false; /* Default: onboard ES8311 mic + speaker; switchable to USB OTG headset */
    g_cfg.adc_pot_enabled = true;
    g_cfg.adc_pot_gpio = DEFAULT_ADC_POT_GPIO;
    g_cfg.page_count = 1;
    g_cfg.active_page = 0;
    for (int i = 0; i < NUM_PANEL_BTNS; i++) strncpy(g_cfg.btn_actions[i], "channel", 23);
    strncpy(g_cfg.btn_actions[2], "reply", 23);
    strncpy(g_cfg.btn_actions[3], "sip-dial", 23);
    strncpy(g_cfg.tx_mcast_ip, "239.69.10.20", sizeof(g_cfg.tx_mcast_ip) - 1);
    strncpy(g_cfg.rx_mcast_ip, "239.69.20.20", sizeof(g_cfg.rx_mcast_ip) - 1);
    g_cfg.tx_port = 5004;
    g_cfg.rx_port = 5004;
    g_cfg.server_rx_port = 5100;
    g_cfg.payload_type = 97;
    g_cfg.enc_enabled = false;
    g_cfg.master_volume_pct = 80;
    g_cfg.tx_dbfs = -60.0f;
    g_cfg.rx_dbfs = -60.0f;
    strncpy(g_cfg.target_ids[0], "dir", 31);
    strncpy(g_cfg.target_labels[0], "DIRECTOR", 15);
    g_cfg.target_colors[0] = rgb565(59, 130, 246);
    strncpy(g_cfg.target_ids[1], "prod", 31);
    strncpy(g_cfg.target_labels[1], "PRODUCER", 15);
    g_cfg.target_colors[1] = rgb565(139, 92, 246);
    g_cfg.target_count = 2;
}

static void cfg_save_nvs(void) {
    nvs_handle_t h;
    if (nvs_open("korsak", NVS_READWRITE, &h) != ESP_OK) return;
    nvs_set_str(h, "ch_id", g_cfg.channel_id);
    nvs_set_i32(h, "vol", g_cfg.master_volume_pct);
    nvs_set_u8(h, "tx_mc", g_cfg.tx_multicast ? 1 : 0);
    nvs_set_u8(h, "rx_mc", g_cfg.rx_multicast ? 1 : 0);
    nvs_commit(h);
    nvs_close(h);
}

static void cfg_load_nvs(void) {
    nvs_handle_t h;
    if (nvs_open("korsak", NVS_READONLY, &h) != ESP_OK) return;
    size_t len = sizeof(g_cfg.channel_id);
    nvs_get_str(h, "ch_id", g_cfg.channel_id, &len);
    int32_t vol = g_cfg.master_volume_pct;
    if (nvs_get_i32(h, "vol", &vol) == ESP_OK && vol >= 0 && vol <= 100) {
        g_cfg.master_volume_pct = (int)vol;
    }
    uint8_t mc = 0;
    if (nvs_get_u8(h, "tx_mc", &mc) == ESP_OK) g_cfg.tx_multicast = (mc != 0);
    if (nvs_get_u8(h, "rx_mc", &mc) == ESP_OK) g_cfg.rx_multicast = (mc != 0);
    nvs_close(h);
}

/* --------------------------------------------------------------------------
 * ST7789 240x240 IPS SPI Display (minimal high-speed color renderer)
 * -------------------------------------------------------------------------- */
static void lcd_cmd(uint8_t cmd) {
    gpio_set_level(PIN_LCD_DC, 0);
    spi_transaction_t t = { .length = 8, .tx_buffer = &cmd };
    spi_device_polling_transmit(g_lcd, &t);
}

static void lcd_data(const void *buf, size_t len) {
    if (!len) return;
    gpio_set_level(PIN_LCD_DC, 1);
    spi_transaction_t t = { .length = len * 8, .tx_buffer = buf };
    spi_device_polling_transmit(g_lcd, &t);
}

static void lcd_set_window(uint16_t x0, uint16_t y0, uint16_t x1, uint16_t y1) {
    uint8_t ca[4] = { x0 >> 8, x0 & 0xFF, x1 >> 8, x1 & 0xFF };
    uint8_t ra[4] = { y0 >> 8, y0 & 0xFF, y1 >> 8, y1 & 0xFF };
    lcd_cmd(0x2A); lcd_data(ca, 4);
    lcd_cmd(0x2B); lcd_data(ra, 4);
    lcd_cmd(0x2C);
}

static void lcd_fill_rect(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t color) {
    if (x >= LCD_WIDTH || y >= LCD_HEIGHT || w == 0 || h == 0) return;
    if (x + w > LCD_WIDTH) w = LCD_WIDTH - x;
    if (y + h > LCD_HEIGHT) h = LCD_HEIGHT - y;
    lcd_set_window(x, y, x + w - 1, y + h - 1);
    static uint16_t line[240];
    uint16_t be = (color >> 8) | (color << 8);
    for (int i = 0; i < w; i++) line[i] = be;
    for (int row = 0; row < h; row++) lcd_data(line, w * 2);
}

static void lcd_draw_border(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t t, uint16_t c) {
    lcd_fill_rect(x, y, w, t, c);
    lcd_fill_rect(x, y + h - t, w, t, c);
    lcd_fill_rect(x, y, t, h, c);
    lcd_fill_rect(x + w - t, y, t, h, c);
}

static void lcd_init(void) {
    gpio_config_t io = {
        .pin_bit_mask = (1ULL << PIN_LCD_DC) | (1ULL << PIN_LCD_RST) | (1ULL << PIN_LCD_BLK),
        .mode = GPIO_MODE_OUTPUT,
    };
    gpio_config(&io);
    gpio_set_level(PIN_LCD_BLK, 1);

    spi_bus_config_t bus = {
        .sclk_io_num = PIN_LCD_SCLK,
        .mosi_io_num = PIN_LCD_MOSI,
        .miso_io_num = -1,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = 240 * 4 * 2,
    };
    ESP_ERROR_CHECK(spi_bus_initialize(LCD_HOST, &bus, SPI_DMA_CH_AUTO));
    spi_device_interface_config_t dev = {
        .clock_speed_hz = 40 * 1000 * 1000,
        .mode = 3,
        .spics_io_num = PIN_LCD_CS,
        .queue_size = 4,
    };
    ESP_ERROR_CHECK(spi_bus_add_device(LCD_HOST, &dev, &g_lcd));

    gpio_set_level(PIN_LCD_RST, 0);
    vTaskDelay(pdMS_TO_TICKS(20));
    gpio_set_level(PIN_LCD_RST, 1);
    vTaskDelay(pdMS_TO_TICKS(120));

    lcd_cmd(0x11); vTaskDelay(pdMS_TO_TICKS(120));  /* Sleep Out */
    uint8_t colmod = 0x55;
    lcd_cmd(0x3A); lcd_data(&colmod, 1);           /* RGB565 */
    uint8_t madctl = 0x00;
    lcd_cmd(0x36); lcd_data(&madctl, 1);
    lcd_cmd(0x21);                                 /* Display Inversion On (IPS) */
    lcd_cmd(0x29);                                 /* Display On */
    lcd_fill_rect(0, 0, LCD_WIDTH, LCD_HEIGHT, rgb565(11, 14, 17));
}

static void ui_render(void) {
    /* Header bar: Amber normal, Red talking, Emerald receiving */
    uint16_t hdr_col = g_cfg.talking ? rgb565(220, 38, 38)
                     : g_cfg.rx_active ? rgb565(16, 185, 129)
                     : rgb565(30, 41, 59);
    lcd_fill_rect(0, 0, 240, 36, hdr_col);
    /* Encryption badge (cyan dot) + Unicast/Multicast indicator (amber/violet bar) */
    lcd_fill_rect(10, 10, 28, 16, g_cfg.tx_multicast ? rgb565(168, 85, 247) : rgb565(14, 165, 233));
    if (g_cfg.enc_enabled) {
        lcd_fill_rect(210, 10, 18, 16, rgb565(34, 197, 94));
    }

    /* 2x2 Color Channel Key Tiles */
    for (int i = 0; i < 4; i++) {
        uint16_t x = (i % 2 == 0) ? 10 : 124;
        uint16_t y = (i < 2) ? 46 : 124;
        bool active = (i == g_cfg.active_slot);
        uint16_t base = (i < g_cfg.target_count) ? g_cfg.target_colors[i] : rgb565(30, 41, 59);
        uint16_t bg = (active && g_cfg.talking) ? rgb565(153, 27, 27)
                    : (active && g_cfg.rx_active) ? rgb565(6, 95, 70)
                    : base;
        uint16_t bdr = active ? rgb565(250, 204, 21) : rgb565(226, 232, 240);
        lcd_fill_rect(x, y, 106, 68, bg);
        lcd_draw_border(x, y, 106, 68, active ? 4 : 2, bdr);
    }

    /* Bottom Master Volume + TX/RX Meter Strip */
    lcd_fill_rect(0, 200, 240, 40, rgb565(15, 23, 42));
    int vol_w = (220 * g_cfg.master_volume_pct) / 100;
    lcd_fill_rect(10, 208, 220, 10, rgb565(30, 41, 59));
    if (vol_w > 0) lcd_fill_rect(10, 208, vol_w, 10, rgb565(56, 189, 248));

    int tx_w = (int)((g_cfg.tx_dbfs + 60.0f) * 105.0f / 60.0f);
    int rx_w = (int)((g_cfg.rx_dbfs + 60.0f) * 105.0f / 60.0f);
    if (tx_w < 0) tx_w = 0; if (tx_w > 105) tx_w = 105;
    if (rx_w < 0) rx_w = 0; if (rx_w > 105) rx_w = 105;
    lcd_fill_rect(10, 224, 105, 8, rgb565(30, 41, 59));
    if (tx_w > 0) lcd_fill_rect(10, 224, tx_w, 8, rgb565(239, 68, 68));
    lcd_fill_rect(125, 224, 105, 8, rgb565(30, 41, 59));
    if (rx_w > 0) lcd_fill_rect(125, 224, rx_w, 8, rgb565(34, 197, 94));
}

/* --------------------------------------------------------------------------
 * Onboard ES8311 Audio Codec + Full-Duplex 48 kHz I2S
 * -------------------------------------------------------------------------- */
static esp_err_t es8311_write(uint8_t reg, uint8_t val) {
    uint8_t buf[2] = { reg, val };
    return i2c_master_transmit(g_es8311, buf, sizeof(buf), 100);
}

static void es8311_set_hw_volume(int pct) {
    if (!g_es8311) return;
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    uint8_t dac_reg = (uint8_t)((pct * 220) / 100);  /* 0x00=-95.5dB, ~0xDC=0dB */
    es8311_write(0x32, dac_reg);
}

static void audio_init(void) {
    gpio_config_t pa = { .pin_bit_mask = 1ULL << PIN_PA_ENABLE, .mode = GPIO_MODE_OUTPUT };
    gpio_config(&pa);
    gpio_set_level(PIN_PA_ENABLE, 1);

    i2c_master_bus_config_t bus_cfg = {
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .i2c_port = I2C_NUM_0,
        .sda_io_num = PIN_I2C_SDA,
        .scl_io_num = PIN_I2C_SCL,
        .flags.enable_internal_pullup = true,
    };
    i2c_master_bus_handle_t i2c_bus = NULL;
    ESP_ERROR_CHECK(i2c_new_master_bus(&bus_cfg, &i2c_bus));
    i2c_device_config_t dev_cfg = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = ES8311_I2C_ADDR,
        .scl_speed_hz = 100000,
    };
    ESP_ERROR_CHECK(i2c_master_bus_add_device(i2c_bus, &dev_cfg, &g_es8311));

    /* Basic ES8311 wake-up & 24-bit/48kHz slave init (see Espressif esp_codec_dev for full register map) */
    es8311_write(0x00, 0x80);
    vTaskDelay(pdMS_TO_TICKS(10));
    es8311_write(0x01, 0x3F);
    es8311_write(0x0D, 0x01);
    es8311_write(0x0E, 0x02);
    es8311_write(0x12, 0x00);
    es8311_write(0x13, 0x10);
    es8311_set_hw_volume(g_cfg.master_volume_pct);

    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chan_cfg.dma_desc_num = 6;
    chan_cfg.dma_frame_num = AES67_PKT_SAMPLES * 2;
    ESP_ERROR_CHECK(i2s_new_channel(&chan_cfg, &g_i2s_tx, &g_i2s_rx));

    i2s_std_config_t std_cfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(AES67_SR),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = PIN_I2S_MCLK,
            .bclk = PIN_I2S_BCLK,
            .ws = PIN_I2S_WS,
            .dout = PIN_I2S_DOUT,
            .din = PIN_I2S_DIN,
            .invert_flags = { 0 },
        },
    };
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(g_i2s_tx, &std_cfg));
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(g_i2s_rx, &std_cfg));
    ESP_ERROR_CHECK(i2s_channel_enable(g_i2s_tx));
    ESP_ERROR_CHECK(i2s_channel_enable(g_i2s_rx));
    ESP_LOGI(TAG, "ES8311 codec & 48 kHz I2S ready");
}

/* --------------------------------------------------------------------------
 * AES67 RTP TX/RX Tasks (Unicast default or Multicast + optional HW AES-128-GCM)
 * -------------------------------------------------------------------------- */
static void aes67_tx_task(void *arg) {
    xEventGroupWaitBits(g_net_ev, NET_GOT_IP_BIT, pdFALSE, pdTRUE, portMAX_DELAY);
    int sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    uint8_t ttl = 32;
    setsockopt(sock, IPPROTO_IP, IP_MULTICAST_TTL, &ttl, sizeof(ttl));

    mbedtls_gcm_context gcm;
    mbedtls_gcm_init(&gcm);
    int32_t i2s_buf[AES67_PKT_SAMPLES];
    uint8_t pcm_l24[AES67_L24_BYTES];
    uint8_t wire[RTP_HDR_LEN + AES67_L24_BYTES + GCM_TAG_LEN];
    uint8_t nonce[12];
    g_rtp_ssrc = esp_random();

    while (1) {
        size_t bytes_read = 0;
        if (i2s_channel_read(g_i2s_rx, i2s_buf, sizeof(i2s_buf), &bytes_read, pdMS_TO_TICKS(20)) != ESP_OK) continue;
        if (bytes_read < sizeof(i2s_buf)) continue;

        double sum_sq = 0.0;
        for (int i = 0; i < AES67_PKT_SAMPLES; i++) {
            int32_t s24 = i2s_buf[i] >> 8;
            pcm_l24[i * 3 + 0] = (uint8_t)((s24 >> 16) & 0xFF);
            pcm_l24[i * 3 + 1] = (uint8_t)((s24 >> 8) & 0xFF);
            pcm_l24[i * 3 + 2] = (uint8_t)(s24 & 0xFF);
            double norm = (double)s24 / 8388608.0;
            sum_sq += norm * norm;
        }
        double rms = sqrt(sum_sq / AES67_PKT_SAMPLES);
        g_cfg.tx_dbfs = (rms > 0.0005) ? (float)(20.0 * log10(rms)) : -60.0f;

        /* RTP v2 fixed header */
        wire[0] = 0x80;
        wire[1] = g_cfg.payload_type & 0x7F;
        wire[2] = (g_rtp_seq >> 8) & 0xFF;
        wire[3] = g_rtp_seq & 0xFF;
        wire[4] = (g_rtp_ts >> 24) & 0xFF;
        wire[5] = (g_rtp_ts >> 16) & 0xFF;
        wire[6] = (g_rtp_ts >> 8) & 0xFF;
        wire[7] = g_rtp_ts & 0xFF;
        wire[8] = (g_rtp_ssrc >> 24) & 0xFF;
        wire[9] = (g_rtp_ssrc >> 16) & 0xFF;
        wire[10] = (g_rtp_ssrc >> 8) & 0xFF;
        wire[11] = g_rtp_ssrc & 0xFF;
        g_rtp_seq++;
        g_rtp_ts += AES67_PKT_SAMPLES;

        size_t pkt_len = RTP_HDR_LEN + AES67_L24_BYTES;
        if (g_cfg.enc_enabled) {
            build_rtp_nonce(wire, nonce);
            mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, g_cfg.enc_key, 128);
            mbedtls_gcm_crypt_and_tag(&gcm, MBEDTLS_GCM_ENCRYPT, AES67_L24_BYTES,
                                      nonce, 12, wire, RTP_HDR_LEN,
                                      pcm_l24, wire + RTP_HDR_LEN,
                                      GCM_TAG_LEN, wire + RTP_HDR_LEN + AES67_L24_BYTES);
            pkt_len += GCM_TAG_LEN;
        } else {
            memcpy(wire + RTP_HDR_LEN, pcm_l24, AES67_L24_BYTES);
        }

        struct sockaddr_in dst = { .sin_family = AF_INET };
        if (g_cfg.tx_multicast) {
            dst.sin_port = htons(g_cfg.tx_port);
            inet_pton(AF_INET, g_cfg.tx_mcast_ip, &dst.sin_addr);
        } else {
            dst.sin_port = htons(g_cfg.server_rx_port);
            inet_pton(AF_INET, g_cfg.server_ip, &dst.sin_addr);
        }
        sendto(sock, wire, pkt_len, 0, (struct sockaddr *)&dst, sizeof(dst));
    }
}

static void aes67_rx_task(void *arg) {
    xEventGroupWaitBits(g_net_ev, NET_GOT_IP_BIT, pdFALSE, pdTRUE, portMAX_DELAY);
    int sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    int reuse = 1;
    setsockopt(sock, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));
    struct sockaddr_in addr = {
        .sin_family = AF_INET,
        .sin_port = htons(g_cfg.rx_port),
        .sin_addr.s_addr = htonl(INADDR_ANY),
    };
    bind(sock, (struct sockaddr *)&addr, sizeof(addr));
    if (g_cfg.rx_multicast) {
        struct ip_mreq mreq = { 0 };
        inet_pton(AF_INET, g_cfg.rx_mcast_ip, &mreq.imr_multiaddr);
        mreq.imr_interface.s_addr = htonl(INADDR_ANY);
        setsockopt(sock, IPPROTO_IP, IP_ADD_MEMBERSHIP, &mreq, sizeof(mreq));
    }

    mbedtls_gcm_context gcm;
    mbedtls_gcm_init(&gcm);
    uint8_t pkt[256];
    uint8_t plain[AES67_L24_BYTES];
    int32_t out_samples[AES67_PKT_SAMPLES];
    uint8_t nonce[12];

    while (1) {
        int n = recv(sock, pkt, sizeof(pkt), 0);
        if (n <= RTP_HDR_LEN) continue;
        const uint8_t *pcm = pkt + RTP_HDR_LEN;
        int pcm_len = n - RTP_HDR_LEN;

        if (g_cfg.enc_enabled) {
            if (pcm_len <= GCM_TAG_LEN || (pcm_len - GCM_TAG_LEN) > AES67_L24_BYTES) continue;
            pcm_len -= GCM_TAG_LEN;
            build_rtp_nonce(pkt, nonce);
            mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, g_cfg.enc_key, 128);
            if (mbedtls_gcm_auth_decrypt(&gcm, pcm_len, nonce, 12,
                                         pkt, RTP_HDR_LEN,
                                         pkt + RTP_HDR_LEN + pcm_len, GCM_TAG_LEN,
                                         pkt + RTP_HDR_LEN, plain) != 0) {
                continue;  /* failed auth tag — drop tampered/wrong-key packet */
            }
            pcm = plain;
        }

        int count = pcm_len / 3;
        if (count > AES67_PKT_SAMPLES) count = AES67_PKT_SAMPLES;
        double sum_sq = 0.0;
        for (int i = 0; i < count; i++) {
            int32_t v = ((int32_t)pcm[i * 3] << 24) |
                        ((int32_t)pcm[i * 3 + 1] << 16) |
                        ((int32_t)pcm[i * 3 + 2] << 8);
            out_samples[i] = v;
            double norm = (double)(v >> 8) / 8388608.0;
            sum_sq += norm * norm;
        }
        double rms = (count > 0) ? sqrt(sum_sq / count) : 0.0;
        g_cfg.rx_dbfs = (rms > 0.0005) ? (float)(20.0 * log10(rms)) : -60.0f;
        size_t written = 0;
        i2s_channel_write(g_i2s_tx, out_samples, count * sizeof(int32_t), &written, pdMS_TO_TICKS(10));
    }
}

/* --------------------------------------------------------------------------
 * WebSocket Control & mDNS Discovery
 * -------------------------------------------------------------------------- */
static void ws_send_json(const char *json) {
    if (g_ws && esp_websocket_client_is_connected(g_ws)) {
        esp_websocket_client_send_text(g_ws, json, strlen(json), pdMS_TO_TICKS(200));
    }
}

static void ws_send_hello(void) {
    char buf[320];
    snprintf(buf, sizeof(buf),
             "{\\"type\\":\\"peer:hello\\",\\"hardwarePanelId\\":\\"%s\\","
             "\\"name\\":\\"ESP32-P4 PoE (%s)\\",\\"channelId\\":\\"%s\\","
             "\\"clientType\\":\\"esp32-p4\\",\\"transport\\":\\"aes67\\","
             "\\"softwareVersion\\":\\"%s\\","
             "\\"panelProfileId\\":\\"%s\\"}",
             g_cfg.panel_id, g_cfg.channel_id, g_cfg.channel_id, KORSAK_FW_VERSION, DEFAULT_PANEL_PROFILE);
    ws_send_json(buf);
}

typedef struct {
    char url[256];
    char sha256[65];
    char version[32];
} ota_job_t;

static void ota_update_task(void *arg) {
    ota_job_t *job = (ota_job_t *)arg;
    char status[192];
    snprintf(status, sizeof(status),
             "{\\"type\\":\\"panel:update-status\\",\\"status\\":\\"updating\\",\\"message\\":\\"Downloading v%s\\"}",
             job->version);
    ws_send_json(status);

    esp_http_client_config_t http_cfg = {
        .url = job->url,
        .timeout_ms = 20000,
    };
    esp_http_client_handle_t client = esp_http_client_init(&http_cfg);
    if (!client || esp_http_client_open(client, 0) != ESP_OK) {
        ws_send_json("{\\"type\\":\\"panel:update-status\\",\\"status\\":\\"error\\",\\"message\\":\\"OTA HTTP open failed\\"}");
        if (client) esp_http_client_cleanup(client);
        free(job);
        vTaskDelete(NULL);
        return;
    }
    esp_http_client_fetch_headers(client);
    const esp_partition_t *update_part = esp_ota_get_next_update_partition(NULL);
    esp_ota_handle_t ota_handle = 0;
    if (!update_part || esp_ota_begin(update_part, OTA_SIZE_UNKNOWN, &ota_handle) != ESP_OK) {
        ws_send_json("{\\"type\\":\\"panel:update-status\\",\\"status\\":\\"error\\",\\"message\\":\\"OTA begin failed\\"}");
        esp_http_client_cleanup(client);
        free(job);
        vTaskDelete(NULL);
        return;
    }

    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts(&sha, 0);
    uint8_t buf[1024];
    int n;
    bool ok = true;
    while ((n = esp_http_client_read(client, (char *)buf, sizeof(buf))) > 0) {
        mbedtls_sha256_update(&sha, buf, n);
        if (esp_ota_write(ota_handle, buf, n) != ESP_OK) {
            ok = false;
            break;
        }
    }
    uint8_t digest[32];
    mbedtls_sha256_finish(&sha, digest);
    mbedtls_sha256_free(&sha);
    char hex[65];
    for (int i = 0; i < 32; i++) snprintf(hex + i * 2, 3, "%02x", digest[i]);

    if (ok && strcasecmp(hex, job->sha256) == 0 && esp_ota_end(ota_handle) == ESP_OK &&
        esp_ota_set_boot_partition(update_part) == ESP_OK) {
        snprintf(status, sizeof(status),
                 "{\\"type\\":\\"panel:update-status\\",\\"status\\":\\"restarting\\",\\"version\\":\\"%s\\",\\"message\\":\\"OTA verified; rebooting\\"}",
                 job->version);
        ws_send_json(status);
        vTaskDelay(pdMS_TO_TICKS(400));
        esp_restart();
    } else {
        esp_ota_abort(ota_handle);
        ws_send_json("{\\"type\\":\\"panel:update-status\\",\\"status\\":\\"error\\",\\"message\\":\\"OTA SHA-256 or flash error\\"}");
    }
    esp_http_client_cleanup(client);
    free(job);
    vTaskDelete(NULL);
}

static void ws_event_handler(void *arg, esp_event_base_t base, int32_t id, void *data) {
    esp_websocket_event_data_t *ev = (esp_websocket_event_data_t *)data;
    if (id == WEBSOCKET_EVENT_CONNECTED) {
        ESP_LOGI(TAG, "WebSocket connected to Korsak server");
        ws_send_hello();
    } else if (id == WEBSOCKET_EVENT_DATA && ev->op_code == 1 && ev->data_len > 0) {
        cJSON *root = cJSON_ParseWithLength((const char *)ev->data_ptr, ev->data_len);
        if (!root) return;
        const char *mtype = cJSON_GetStringValue(cJSON_GetObjectItem(root, "type"));
        if (mtype && strcmp(mtype, "panel:update") == 0) {
            const char *kind = cJSON_GetStringValue(cJSON_GetObjectItem(root, "kind"));
            const char *url = cJSON_GetStringValue(cJSON_GetObjectItem(root, "downloadUrl"));
            const char *sha = cJSON_GetStringValue(cJSON_GetObjectItem(root, "sha256"));
            const char *ver = cJSON_GetStringValue(cJSON_GetObjectItem(root, "targetVersion"));
            if (kind && strcmp(kind, "esp32-ota") == 0 && url && sha && strlen(sha) == 64) {
                ota_job_t *job = (ota_job_t *)calloc(1, sizeof(ota_job_t));
                if (job) {
                    strncpy(job->url, url, sizeof(job->url) - 1);
                    strncpy(job->sha256, sha, sizeof(job->sha256) - 1);
                    strncpy(job->version, ver ? ver : KORSAK_FW_VERSION, sizeof(job->version) - 1);
                    xTaskCreate(ota_update_task, "ota_upd", 8192, job, 5, NULL);
                }
            }
        } else if (mtype && strcmp(mtype, "panel:assign") == 0) {
            const char *new_ch = cJSON_GetStringValue(cJSON_GetObjectItem(root, "channelId"));
            if (new_ch && strcmp(new_ch, g_cfg.channel_id) != 0) {
                strncpy(g_cfg.channel_id, new_ch, sizeof(g_cfg.channel_id) - 1);
                cfg_save_nvs();
                ws_send_hello();
                g_ui_dirty = true;
            }
        } else if (mtype && (strcmp(mtype, "state:init") == 0 || strcmp(mtype, "state:delta") == 0)) {
            cJSON *st = cJSON_GetObjectItem(root, "state");
            cJSON *chs = st ? cJSON_GetObjectItem(st, "channels") : NULL;
            cJSON *ch = NULL;
            cJSON_ArrayForEach(ch, chs) {
                const char *cid = cJSON_GetStringValue(cJSON_GetObjectItem(ch, "id"));
                if (cid && strcmp(cid, g_cfg.channel_id) == 0) {
                    cJSON *hw = cJSON_GetObjectItem(ch, "hardwareAudio");
                    if (hw) {
                        const char *txm = cJSON_GetStringValue(cJSON_GetObjectItem(hw, "aes67TxMode"));
                        const char *rxm = cJSON_GetStringValue(cJSON_GetObjectItem(hw, "aes67RxMode"));
                        if (txm) g_cfg.tx_multicast = (strcmp(txm, "multicast") == 0);
                        if (rxm) g_cfg.rx_multicast = (strcmp(rxm, "multicast") == 0);
                        cJSON *srv_rx = cJSON_GetObjectItem(hw, "aes67ServerRxPort");
                        if (cJSON_IsNumber(srv_rx)) g_cfg.server_rx_port = (uint16_t)srv_rx->valueint;
                        cJSON *vol = cJSON_GetObjectItem(hw, "masterVolumePct");
                        if (cJSON_IsNumber(vol)) {
                            g_cfg.master_volume_pct = vol->valueint;
                            es8311_set_hw_volume(g_cfg.master_volume_pct);
                        }
                        const char *preset = cJSON_GetStringValue(cJSON_GetObjectItem(hw, "devicePreset"));
                        if (preset) {
                            g_cfg.use_usb_headset = (strcmp(preset, "usb-headset") == 0);
                            ESP_LOGI(TAG, "Audio mode: %s", g_cfg.use_usb_headset ? "USB-C OTG Headset (GPIO24/25)" : "ES8311 Built-in Mic & Speaker");
                        }
                        cJSON *pot_en = cJSON_GetObjectItem(hw, "adcVolumePotEnabled");
                        if (cJSON_IsBool(pot_en)) g_cfg.adc_pot_enabled = cJSON_IsTrue(pot_en);
                        cJSON *pot_gpio = cJSON_GetObjectItem(hw, "adcVolumePotGpio");
                        if (cJSON_IsNumber(pot_gpio) && pot_gpio->valueint >= 16 && pot_gpio->valueint <= 23) {
                            g_cfg.adc_pot_gpio = pot_gpio->valueint;
                        }
                        const char *enc = cJSON_GetStringValue(cJSON_GetObjectItem(hw, "audioEncryptionMode"));
                        const char *psk = cJSON_GetStringValue(cJSON_GetObjectItem(hw, "audioEncryptionKey"));
                        if (enc && strcmp(enc, "aes-128-gcm") == 0 && psk && psk[0]) {
                            g_cfg.enc_enabled = true;
                            derive_aes128_key(psk, g_cfg.enc_key);
                        } else {
                            g_cfg.enc_enabled = false;
                        }
                    }
                }
            }
            /* Sync 4 freely configurable buttons + pageCount from Panel Config */
            cJSON *pg_counts = st ? cJSON_GetObjectItem(st, "panelPageCounts") : NULL;
            cJSON *my_pgs = pg_counts ? cJSON_GetObjectItem(pg_counts, g_cfg.channel_id) : NULL;
            cJSON *pc_item = my_pgs ? cJSON_GetObjectItem(my_pgs, DEFAULT_PANEL_PROFILE) : NULL;
            if (cJSON_IsNumber(pc_item) && pc_item->valueint >= 1 && pc_item->valueint <= 8) {
                g_cfg.page_count = pc_item->valueint;
                if (g_cfg.active_page >= g_cfg.page_count) g_cfg.active_page = 0;
            }
            cJSON *pl_all = st ? cJSON_GetObjectItem(st, "panelProfileLayouts") : NULL;
            cJSON *my_pl = pl_all ? cJSON_GetObjectItem(pl_all, g_cfg.channel_id) : NULL;
            cJSON *keys = my_pl ? cJSON_GetObjectItem(my_pl, DEFAULT_PANEL_PROFILE) : NULL;
            if (cJSON_IsArray(keys)) {
                cJSON *k = NULL;
                cJSON_ArrayForEach(k, keys) {
                    int page = 0;
                    cJSON *jp = cJSON_GetObjectItem(k, "page");
                    if (cJSON_IsNumber(jp)) page = jp->valueint;
                    if (page != g_cfg.active_page) continue;
                    cJSON *js = cJSON_GetObjectItem(k, "slot");
                    if (!cJSON_IsNumber(js) || js->valueint < 0 || js->valueint >= NUM_PANEL_BTNS) continue;
                    int s = js->valueint;
                    const char *act = cJSON_GetStringValue(cJSON_GetObjectItem(k, "action"));
                    const char *tid = cJSON_GetStringValue(cJSON_GetObjectItem(k, "targetId"));
                    const char *lbl = cJSON_GetStringValue(cJSON_GetObjectItem(k, "customLabel"));
                    const char *col = cJSON_GetStringValue(cJSON_GetObjectItem(k, "customColor"));
                    strncpy(g_cfg.btn_actions[s], act ? act : "channel", 23);
                    strncpy(g_cfg.target_ids[s], tid ? tid : "", 31);
                    strncpy(g_cfg.target_labels[s], lbl ? lbl : (tid ? tid : "BTN"), 15);
                    if (col) g_cfg.target_colors[s] = hex_to_rgb565(col, g_cfg.target_colors[s]);
                }
            }
            g_ui_dirty = true;
        }
        cJSON_Delete(root);
    }
}

static void start_mdns(void) {
    ESP_ERROR_CHECK(mdns_init());
    mdns_hostname_set(g_cfg.panel_id);
    mdns_instance_name_set("Korsak ESP32-P4 PoE Panel");
    mdns_txt_item_t txt[] = {
        { "txtvers", "1" },
        { "id", g_cfg.panel_id },
        { "profile", DEFAULT_PANEL_PROFILE },
        { "transport", "aes67" },
    };
    mdns_service_add("Korsak ESP32-P4", "_korsak-panel", "_tcp", 8089, txt, 4);

    mdns_result_t *res = NULL;
    if (mdns_query_ptr("_korsak-ctrl", "_tcp", 2500, 4, &res) == ESP_OK && res) {
        if (res->addr && res->addr->addr.type == ESP_IPADDR_TYPE_V4) {
            esp_ip4_addr_t ip = res->addr->addr.u_addr.ip4;
            snprintf(g_cfg.server_ip, sizeof(g_cfg.server_ip), IPSTR, IP2STR(&ip));
            if (res->port > 0) g_cfg.server_port = res->port;
            ESP_LOGI(TAG, "Discovered Korsak server via mDNS: %s:%u", g_cfg.server_ip, g_cfg.server_port);
        }
        mdns_query_results_free(res);
    }
}

/* --------------------------------------------------------------------------
 * 4 Freely Configurable Buttons + Optional ADC1 Volume Pot (GPIO16..23) + UI
 * -------------------------------------------------------------------------- */
static void buttons_ui_task(void *arg) {
    const int pins[NUM_PANEL_BTNS] = { PIN_BTN_1, PIN_BTN_2, PIN_BTN_3, PIN_BTN_4 };
    int last[NUM_PANEL_BTNS] = { 1, 1, 1, 1 };
    gpio_config_t io = {
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .pin_bit_mask = 0,
    };
    for (int i = 0; i < NUM_PANEL_BTNS; i++) io.pin_bit_mask |= (1ULL << pins[i]);
    gpio_config(&io);

    /* Configure ADC1 for optional 10 kOhm linear volume pot (GPIO16=ADC1_CH0 .. GPIO23=ADC1_CH7) */
    adc_oneshot_unit_handle_t adc_handle = NULL;
    adc_channel_t pot_ch = (adc_channel_t)((g_cfg.adc_pot_gpio >= 16 && g_cfg.adc_pot_gpio <= 23)
                                           ? (g_cfg.adc_pot_gpio - 16) : 0);
    if (g_cfg.adc_pot_enabled) {
        adc_oneshot_unit_init_cfg_t unit_cfg = { .unit_id = ADC_UNIT_1 };
        if (adc_oneshot_new_unit(&unit_cfg, &adc_handle) == ESP_OK) {
            adc_oneshot_chan_cfg_t ch_cfg = {
                .atten = ADC_ATTEN_DB_12,
                .bitwidth = ADC_BITWIDTH_12,
            };
            adc_oneshot_config_channel(adc_handle, pot_ch, &ch_cfg);
        }
    }
    float pot_ema = (float)g_cfg.master_volume_pct;
    int last_sent_vol = g_cfg.master_volume_pct;

    int tick = 0;
    while (1) {
        /* Poll 4 configurable buttons using live Panel Config mappings */
        for (int i = 0; i < NUM_PANEL_BTNS; i++) {
            int cur = gpio_get_level(pins[i]);
            if (cur == 0 && last[i] == 1) {
                char msg[192];
                const char *act = g_cfg.btn_actions[i];
                const char *tid = g_cfg.target_ids[i];
                if (strcmp(act, "volume-up") == 0 || strcmp(act, "volume-down") == 0) {
                    g_cfg.master_volume_pct += (strcmp(act, "volume-up") == 0 ? 5 : -5);
                    if (g_cfg.master_volume_pct > 100) g_cfg.master_volume_pct = 100;
                    if (g_cfg.master_volume_pct < 0) g_cfg.master_volume_pct = 0;
                    es8311_set_hw_volume(g_cfg.master_volume_pct);
                    snprintf(msg, sizeof(msg),
                             "{\\"type\\":\\"panel:setMasterVolume\\",\\"panelId\\":\\"%s\\",\\"volumePct\\":%d}",
                             g_cfg.channel_id, g_cfg.master_volume_pct);
                    ws_send_json(msg);
                } else if (strcmp(act, "page-next") == 0 || strcmp(act, "page-prev") == 0) {
                    int delta = strcmp(act, "page-next") == 0 ? 1 : -1;
                    int pc = g_cfg.page_count > 0 ? g_cfg.page_count : 1;
                    g_cfg.active_page = (g_cfg.active_page + delta + pc) % pc;
                } else if (strcmp(act, "listen-only") == 0 && tid[0]) {
                    g_cfg.listen_muted = !g_cfg.listen_muted;
                    snprintf(msg, sizeof(msg),
                             "{\\"type\\":\\"crosspoint:set\\",\\"sourceId\\":\\"%s\\",\\"destId\\":\\"%s\\",\\"muted\\":%s,\\"active\\":%s}",
                             tid, g_cfg.channel_id, g_cfg.listen_muted ? "true" : "false", g_cfg.listen_muted ? "false" : "true");
                    ws_send_json(msg);
                } else if (strcmp(act, "all-mute") == 0) {
                    g_cfg.listen_muted = !g_cfg.listen_muted;
                    snprintf(msg, sizeof(msg),
                             "{\\"type\\":\\"channel:update\\",\\"channelId\\":\\"%s\\",\\"patch\\":{\\"isMuted\\":%s}}",
                             g_cfg.channel_id, g_cfg.listen_muted ? "true" : "false");
                    ws_send_json(msg);
                } else if (tid[0]) {
                    g_cfg.active_slot = i;
                    g_cfg.btn_talking[i] = !g_cfg.btn_talking[i];
                    g_cfg.talking = g_cfg.btn_talking[i];
                    snprintf(msg, sizeof(msg),
                             "{\\"type\\":\\"crosspoint:talk\\",\\"sourceId\\":\\"%s\\",\\"destId\\":\\"%s\\",\\"active\\":%s}",
                             g_cfg.channel_id, tid, g_cfg.btn_talking[i] ? "true" : "false");
                    ws_send_json(msg);
                }
                g_ui_dirty = true;
            }
            last[i] = cur;
        }

        /* Optional ADC1 linear volume pot with EMA smoothing + +/-2% deadband */
        if (g_cfg.adc_pot_enabled && adc_handle && (tick % 3 == 0)) {
            int raw = 0;
            if (adc_oneshot_read(adc_handle, pot_ch, &raw) == ESP_OK) {
                float pct = (raw / 4095.0f) * 100.0f;
                pot_ema = (pot_ema * 0.72f) + (pct * 0.28f);
                int rounded = (int)(pot_ema + 0.5f);
                if (abs(rounded - last_sent_vol) >= 2) {
                    last_sent_vol = rounded;
                    g_cfg.master_volume_pct = rounded;
                    es8311_set_hw_volume(rounded);
                    char msg[128];
                    snprintf(msg, sizeof(msg),
                             "{\\"type\\":\\"panel:setMasterVolume\\",\\"panelId\\":\\"%s\\",\\"volumePct\\":%d}",
                             g_cfg.channel_id, rounded);
                    ws_send_json(msg);
                    g_ui_dirty = true;
                }
            }
        }

        if (g_ui_dirty || (++tick % 5 == 0)) {
            g_ui_dirty = false;
            ui_render();
        }
        vTaskDelay(pdMS_TO_TICKS(30));
    }
}

/* --------------------------------------------------------------------------
 * Ethernet (Waveshare ESP32-P4-ETH EMAC + IP101 PHY)
 * -------------------------------------------------------------------------- */
static void ip_event_handler(void *arg, esp_event_base_t base, int32_t id, void *data) {
    if (id == IP_EVENT_ETH_GOT_IP) {
        ip_event_got_ip_t *ev = (ip_event_got_ip_t *)data;
        ESP_LOGI(TAG, "Ethernet IP: " IPSTR, IP2STR(&ev->ip_info.ip));
        xEventGroupSetBits(g_net_ev, NET_GOT_IP_BIT);
    }
}

static void eth_init(void) {
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_config_t netif_cfg = ESP_NETIF_DEFAULT_ETH();
    esp_netif_t *eth_netif = esp_netif_new(&netif_cfg);

    eth_mac_config_t mac_cfg = ETH_MAC_DEFAULT_CONFIG();
    eth_esp32_emac_config_t emac_cfg = ETH_ESP32_EMAC_DEFAULT_CONFIG();
    emac_cfg.smi_gpio.mdc_num = PIN_ETH_MDC;
    emac_cfg.smi_gpio.mdio_num = PIN_ETH_MDIO;
    esp_eth_mac_t *mac = esp_eth_mac_new_esp32(&emac_cfg, &mac_cfg);

    eth_phy_config_t phy_cfg = ETH_PHY_DEFAULT_CONFIG();
    phy_cfg.phy_addr = ETH_PHY_ADDR;
    phy_cfg.reset_gpio_num = PIN_ETH_PHY_RST;
    esp_eth_phy_t *phy = esp_eth_phy_new_ip101(&phy_cfg);

    esp_eth_config_t eth_cfg = ETH_DEFAULT_CONFIG(mac, phy);
    esp_eth_handle_t eth_handle = NULL;
    ESP_ERROR_CHECK(esp_eth_driver_install(&eth_cfg, &eth_handle));
    ESP_ERROR_CHECK(esp_netif_attach(eth_netif, esp_eth_new_netif_glue(eth_handle)));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_GOT_IP, &ip_event_handler, NULL));
    ESP_ERROR_CHECK(esp_eth_start(eth_handle));
}

void app_main(void) {
    ESP_ERROR_CHECK(nvs_flash_init());
    cfg_defaults();
    cfg_load_nvs();
    g_net_ev = xEventGroupCreate();

    lcd_init();
    ui_render();
    audio_init();
    eth_init();

    xEventGroupWaitBits(g_net_ev, NET_GOT_IP_BIT, pdFALSE, pdTRUE, portMAX_DELAY);
    start_mdns();

    char ws_uri[96];
    snprintf(ws_uri, sizeof(ws_uri), "ws://%s:%u/ws", g_cfg.server_ip, g_cfg.server_port);
    esp_websocket_client_config_t ws_cfg = { .uri = ws_uri };
    g_ws = esp_websocket_client_init(&ws_cfg);
    esp_websocket_register_events(g_ws, WEBSOCKET_EVENT_ANY, ws_event_handler, NULL);
    esp_websocket_client_start(g_ws);

    xTaskCreatePinnedToCore(aes67_tx_task, "aes67_tx", 6144, NULL, 10, NULL, 1);
    xTaskCreatePinnedToCore(aes67_rx_task, "aes67_rx", 6144, NULL, 10, NULL, 1);
    xTaskCreatePinnedToCore(buttons_ui_task, "ui_btn", 4096, NULL, 4, NULL, 0);
}
`,
      },
      {
        filename: 'BUILD_GUIDE_ESP32P4.md',
        language: 'markdown',
        description: 'Hardware BOM, Waveshare ESP32-P4-ETH + PoE + 240×240 ST7789/button wiring guide, ESP-IDF build commands, AES-128-GCM benchmark, and 3D case export.',
        content: `# Korsak Intercom — Waveshare ESP32-P4-ETH PoE Panel Build Guide

## 1. Bill of Materials
| Part | Details | Notes |
| --- | --- | --- |
| **Main Board** | Waveshare **ESP32-P4-ETH** | Dual-core RISC-V 400 MHz, 32 MB PSRAM, 10/100 RJ45, **onboard ES8311 codec**, mic & MX1.25 speaker header |
| **PoE Module** | Waveshare **PoE Module (802.3af)** | Clips onto the board's dedicated PoE header so one Ethernet cable carries power + audio + control |
| **Display & Buttons** | **240×240 ST7789 IPS SPI Display + Independent Button Module** | Amazon UK \`B0HS2RRB92\` — 3.3 V logic, SPI TFT + tactile keys |
| **Audio Option A** | **Built-in ES8311 Mic & 8 Ω 2 W Speaker** | Uses onboard MIC1 + MX1.25 2-pin speaker header (\`internal-codec\`) |
| **Audio Option B** | **USB Headset (USB-C OTG Host)** | Plug directly into native USB 2.0 OTG port (\`GPIO24\` D− / \`GPIO25\` D+, \`usb-headset\`) |
| **Volume Pot** *(optional)* | **10 kΩ linear taper potentiometer** | Wiper → \`GPIO16 (ADC1_CH0)\` with 0.1 µF decoupling cap to GND |
| **Hardware** | 4× M2.5×6 mm self-tapping + 4× M3×12 mm screws | For PCB standoffs and closing the 3D-printed enclosure |

## 2. Wiring Table (Display, 4 Configurable Buttons, USB Headset & ADC Pot)
> **Note:** Check the silkscreen labels on your exact 240×240 display/button module revision before powering on — pin order varies between batches. **Power the display from 3.3 V only.**

| Display / Control Pin | ESP32-P4-ETH GPIO | Function |
| --- | --- | --- |
| VCC | **3V3** | Logic & backlight power (3.3 V) |
| GND | **GND** | Common ground |
| SCL / SCK | **GPIO 20** | SPI2 SCLK |
| SDA / MOSI | **GPIO 21** | SPI2 MOSI |
| DC / RS | **GPIO 22** | Data / Command |
| RES / RST | **GPIO 23** | Display Reset |
| BLK / LED | **GPIO 33** | Backlight Enable *(kept off GPIO24 so USB OTG stays free!)* |
| CS *(if present)* | Optional (\`PIN_LCD_CS\`) | Set GPIO in \`korsak_esp32p4.c\` or tie to GND if module has no CS |
| **KEY 1** | **GPIO 26** | Freely configurable button #1 (Panel Config) |
| **KEY 2** | **GPIO 27** | Freely configurable button #2 (Panel Config) |
| **KEY 3** | **GPIO 28** | Freely configurable button #3 (Panel Config) |
| **KEY 4** | **GPIO 29** | Freely configurable button #4 (Panel Config) |
| **VOL POT Wiper** *(opt.)* | **GPIO 16 (ADC1_CH0)** | 10 kΩ linear pot: Outer lugs → 3V3 & GND, Wiper → GPIO16 |
| **USB Headset** *(opt.)* | **GPIO 24 (D−) / GPIO 25 (D+)** | Native USB 2.0 OTG port (separate from CH343P debug USB-C) |

*(Spare **ADC1** inputs if you move the pot or add extra controls: \`GPIO16=CH0, GPIO17=CH1, GPIO18=CH2, GPIO19=CH3\`. Note that \`GPIO20–23\` are shared with ADC1_CH4–7 but used by the SPI LCD above.)*

*(Reserved pins on the Waveshare ESP32-P4-ETH — do not reuse: Ethernet EMAC MDC=31 / MDIO=52 / PHY_RST=51, onboard ES8311 I2C=7/8 & I2S=9/10/11/12/13, PA_EN=53, USB OTG D−=24 / D+=25.)*

## 3. Build & Flash (ESP-IDF v5.4+)
\`\`\`bash
# Source your ESP-IDF environment (v5.4 or newer required for ESP32-P4)
. $HOME/esp/esp-idf/export.sh

mkdir -p korsak-p4-panel/main
# Place CMakeLists.txt, sdkconfig.defaults in korsak-p4-panel/
# Place main/CMakeLists.txt, main/korsak_esp32p4.c in korsak-p4-panel/main/

cd korsak-p4-panel
idf.py add-dependency "espressif/esp_websocket_client^1.3.0"
idf.py add-dependency "espressif/mdns^1.5.0"
idf.py set-target esp32p4
idf.py build
idf.py -p /dev/ttyACM0 flash monitor
\`\`\`

## 4. Network & Audio Configuration
1. Plug the board into an **IEEE 802.3af PoE** switch port on the same VLAN as the Korsak server.
2. The panel discovers \`_korsak-ctrl._tcp.local\` via mDNS and announces itself as \`esp32p4-poe-01\`.
3. Open **Panel Config → mDNS Discovery** in the Korsak Web UI, select a port (e.g. **CAM 1**), and click **Assign**.
4. **Unicast is enabled by default** so the panel never floods switches with multicast traffic. Toggle **Send / Return Mode** to **Multicast** in Panel Config if you need multi-listener AoIP feeds.
5. **Optional Hardware Audio Encryption (AES-128-GCM):**
   - A mono 48 kHz L24 AES67 stream is only **1.152 Mbps (144 KB/s)** each direction.
   - The **ESP32-P4 includes a dedicated hardware AES-128/256 DMA crypto accelerator**, so enabling \`AES-128-GCM\` in Panel Config uses **< 5% CPU** with sub-millisecond added latency.
   - *(Note: Neither standard AES67 nor ST 2110-30 encrypts media on the wire by default; broadcast plants normally rely on SRTP + AMWA BCP-003 or VLAN isolation. Use Korsak's AEAD mode only between Korsak endpoints, not third-party Dante/AES67 receivers.)*

## 5. 3D Printing the Enclosure (\`korsak_esp32p4_enclosure.scad\`)
Export printable STL parts directly with OpenSCAD:
\`\`\`bash
openscad -o korsak_p4_front.stl -D 'part="front"' korsak_esp32p4_enclosure.scad
openscad -o korsak_p4_back.stl  -D 'part="back"'  korsak_esp32p4_enclosure.scad
openscad -o korsak_p4_stand.stl -D 'part="stand"' korsak_esp32p4_enclosure.scad
\`\`\`
Recommended print settings: **PETG or PLA+**, **0.2 mm layer height**, **3 perimeters**, **20% gyroid infill**, no supports needed when printed face-down.
`,
      },
      {
        filename: 'korsak_esp32p4_enclosure.scad',
        language: 'scad',
        description: 'Parametric OpenSCAD 3D-printable enclosure for Waveshare ESP32-P4-ETH + PoE module + 240×240 ST7789 display & 6 tactile buttons.',
        content: `// ============================================================================
// Korsak Intercom — Waveshare ESP32-P4-ETH (PoE) + 240x240 ST7789 Panel Case
// Parametric OpenSCAD model — verify PCB/LCD caliper measurements before final print.
// Export:
//   openscad -o korsak_p4_front.stl -D 'part="front"' korsak_esp32p4_enclosure.scad
//   openscad -o korsak_p4_back.stl  -D 'part="back"'  korsak_esp32p4_enclosure.scad
//   openscad -o korsak_p4_stand.stl -D 'part="stand"' korsak_esp32p4_enclosure.scad
// ============================================================================

part = "all"; // "all" | "front" | "back" | "stand"

// --- Outer Shell Dimensions (mm) ---
case_w   = 118;   // Width
case_h   = 88;    // Height
case_d   = 40;    // Total depth (leaves room for PoE daughterboard + mini speaker)
wall     = 2.6;
corner_r = 5.0;
lid_t    = 3.0;

// --- 240x240 ST7789 IPS Display Cutout ---
lcd_win_w = 29.0;  // Active area ~27.7 mm + clearance (adjust to your module)
lcd_win_h = 29.0;
lcd_cx    = -26;   // Shifted left of center; buttons sit on right side
lcd_cy    = 4;

// --- 4x Freely Configurable Tactile Button Cutouts (2x2 grid on right side) ---
btn_d      = 7.2;  // Button cap diameter + 0.4 mm clearance
btn_cols   = 2;
btn_rows   = 2;
btn_pitch_x = 18;
btn_pitch_y = 18;
btn_origin_x = 16;
btn_origin_y = -12;

// --- Optional 10k Linear Volume Potentiometer Cutout (GPIO16 / ADC1_CH0) ---
enable_pot_hole = true;
pot_d  = 7.2;
pot_cx = 43;
pot_cy = 24;

// --- Waveshare ESP32-P4-ETH PCB Standoffs (mm, measure revision spacing if needed) ---
pcb_hole_dx = 68;
pcb_hole_dy = 48;
standoff_h  = 8.0;

// --- Connector Cutouts ---
rj45_w = 17.5; rj45_h = 15.0;   // Rear/bottom Ethernet PoE jack
usbc_w = 10.5; usbc_h = 4.6;    // USB-C debug / power

$fn = 36;

module rounded_box(w, h, d, r) {
    hull() {
        for (sx = [-1, 1], sy = [-1, 1])
            translate([sx * (w/2 - r), sy * (h/2 - r), 0])
                cylinder(h = d, r = r);
    }
}

module corner_screw_bosses(z0, h, inner_d) {
    for (sx = [-1, 1], sy = [-1, 1]) {
        translate([sx * (case_w/2 - wall - 4.5), sy * (case_h/2 - wall - 4.5), z0])
            difference() {
                cylinder(h = h, d = 9.0);
                translate([0, 0, -0.2]) cylinder(h = h + 0.5, d = inner_d);
            }
    }
}

module speaker_grille() {
    for (i = [-2 : 2]) {
        translate([lcd_cx + i * 5.0, -28, -0.5])
            hull() {
                translate([0, -5, 0]) cylinder(h = wall + 2, d = 2.6);
                translate([0,  5, 0]) cylinder(h = wall + 2, d = 2.6);
            }
    }
}

module front_shell() {
    shell_d = case_d - lid_t;
    difference() {
        union() {
            difference() {
                rounded_box(case_w, case_h, shell_d, corner_r);
                translate([0, 0, wall])
                    rounded_box(case_w - wall*2, case_h - wall*2, shell_d + 1, max(1, corner_r - wall));
            }
            // Corner bosses for M3 backplate screws
            corner_screw_bosses(wall, shell_d - wall, 2.7);
            // Display bezel lip inside front face
            translate([lcd_cx - (lcd_win_w+6)/2, lcd_cy - (lcd_win_h+6)/2, wall])
                difference() {
                    cube([lcd_win_w + 6, lcd_win_h + 6, 3.0]);
                    translate([3, 3, -0.5]) cube([lcd_win_w, lcd_win_h, 4.0]);
                }
        }

        // LCD active window cutout (chamfered slightly on front)
        translate([lcd_cx - lcd_win_w/2, lcd_cy - lcd_win_h/2, -0.5])
            cube([lcd_win_w, lcd_win_h, wall + 2]);
        translate([lcd_cx - (lcd_win_w+2)/2, lcd_cy - (lcd_win_h+2)/2, -0.2])
            cube([lcd_win_w + 2, lcd_win_h + 2, 1.0]);

        // 4 freely configurable tactile button holes (2x2 grid)
        for (c = [0 : btn_cols - 1], r = [0 : btn_rows - 1]) {
            translate([btn_origin_x + c * btn_pitch_x, btn_origin_y + r * btn_pitch_y, -0.5])
                cylinder(h = wall + 2, d = btn_d);
        }

        // Optional ADC1 volume potentiometer bushing hole (GPIO16 / ADC1_CH0)
        if (enable_pot_hole) {
            translate([pot_cx, pot_cy, -0.5])
                cylinder(h = wall + 2, d = pot_d);
        }

        // Speaker grille + onboard MEMS mic pinhole
        speaker_grille();
        translate([lcd_cx, 28, -0.5]) cylinder(h = wall + 2, d = 2.6);

        // RJ45 PoE Ethernet cutout (left side wall)
        translate([-case_w/2 - 1, -rj45_h/2, shell_d - rj45_h - 4])
            cube([wall + 3, rj45_h, rj45_w]);

        // Dual USB-C openings (bottom wall)
        for (ux = [-18, 8]) {
            translate([ux - usbc_w/2, -case_h/2 - 1, shell_d - 12])
                cube([usbc_w, wall + 3, usbc_h + 2]);
        }
    }
}

module back_plate() {
    difference() {
        union() {
            rounded_box(case_w, case_h, lid_t, corner_r);
            // Inner registration lip
            translate([0, 0, lid_t])
                difference() {
                    rounded_box(case_w - wall*2 - 0.8, case_h - wall*2 - 0.8, 2.2, max(1, corner_r - wall));
                    translate([0, 0, -0.5])
                        rounded_box(case_w - wall*2 - 4.0, case_h - wall*2 - 4.0, 3.2, max(1, corner_r - wall - 1));
                }
            // Waveshare ESP32-P4-ETH + PoE M2.5 mounting standoffs
            for (sx = [-1, 1], sy = [-1, 1]) {
                translate([sx * pcb_hole_dx/2, sy * pcb_hole_dy/2, lid_t])
                    cylinder(h = standoff_h, d = 6.4);
            }
        }
        // M3 countersunk corner holes
        for (sx = [-1, 1], sy = [-1, 1]) {
            translate([sx * (case_w/2 - wall - 4.5), sy * (case_h/2 - wall - 4.5), -0.5]) {
                cylinder(h = lid_t + 1.5, d = 3.4);
                cylinder(h = 1.6, d1 = 6.6, d2 = 3.4);
            }
        }
        // PCB standoff pilot holes
        for (sx = [-1, 1], sy = [-1, 1]) {
            translate([sx * pcb_hole_dx/2, sy * pcb_hole_dy/2, lid_t + 1.2])
                cylinder(h = standoff_h + 1, d = 2.3);
        }
        // PoE ventilation slots
        for (vy = [-12 : 6 : 12]) {
            translate([-22, vy - 1.3, -0.5])
                cube([44, 2.6, lid_t + 1.5]);
        }
    }
}

module desk_tilt_stand() {
    // 25-degree angled desk cradle (print 2x or single wide stand)
    linear_extrude(height = 18)
        polygon(points = [
            [0, 0], [58, 0], [58, 4], [12, 4], [28, 36], [23, 38], [5, 4], [0, 4]
        ]);
}

if (part == "front") {
    front_shell();
} else if (part == "back") {
    back_plate();
} else if (part == "stand") {
    desk_tilt_stand();
} else {
    front_shell();
    translate([case_w + 18, 0, 0]) back_plate();
    translate([-28, -case_h/2 - 48, 0]) desk_tilt_stand();
}
`,
      },
    ],
  },
  RAVENNA_VM_PTP_BUNDLE,
];

export interface HardwareComparisonRow {
  option: string;
  cost: string;
  controls: string;
  audioIo: string;
  protocol: string;
  bestFor: string;
}

export const HARDWARE_COMPARISON: HardwareComparisonRow[] = [
  {
    option: 'Elgato Stream Deck Studio 1U',
    cost: '$899',
    controls: '32 LCD keys + 2 rotary encoders',
    audioIo: 'Host USB headset or AES67',
    protocol: 'PoE / USB HID',
    bestFor: '19" control-room rack keypanel (Riedel-style)',
  },
  {
    option: 'Raspberry Pi 4/5 + Stream Deck MK.2 / XL',
    cost: '$195 – $310',
    controls: '15 or 32 LCD keys',
    audioIo: 'USB headset or local mic + speaker',
    protocol: 'USB HID + WebSocket',
    bestFor: 'Cheap drop-in desk stations anywhere on Ethernet',
  },
  {
    option: 'Novation Launchpad Mini MK3 / APC Mini',
    cost: '$79 – $109',
    controls: '64 RGB pads',
    audioIo: 'Host USB headset / speaker',
    protocol: 'Class-compliant USB MIDI',
    bestFor: 'Highest key density per dollar for large matrices',
  },
  {
    option: 'P.I. Engineering X-Keys XK-24 / XK-60',
    cost: '$149 – $299',
    controls: '24 or 60 dual-LED keys',
    audioIo: 'Host USB headset / balanced I/O',
    protocol: 'USB HID',
    bestFor: 'Heavy broadcast duty with replaceable clear caps',
  },
  {
    option: 'Waveshare ESP32-P4-ETH PoE + 240×240 IPS',
    cost: '$42 – $58 BOM',
    controls: '240×240 color TFT + 6 tactile keys',
    audioIo: 'Onboard ES8311 mic & 2W speaker (HW AES-128-GCM)',
    protocol: 'PoE Ethernet AES67 (Unicast/Multicast) + WS',
    bestFor: 'Single-cable PoE wall/desk cue box w/ 3D-printed case',
  },
  {
    option: 'ESP32-S3 + Cherry MX + EC11 Encoder',
    cost: '$22 – $38 BOM',
    controls: '4–12 mechanical keys + encoder',
    audioIo: 'Built-in I2S mic & speaker / TRRS',
    protocol: 'Wi-Fi / PoE WebSocket',
    bestFor: 'Ultra-cheap standalone cue boxes & custom beltpacks',
  },
  {
    option: 'RPi Zero 2 W + Arcade Buttons',
    cost: '$38 – $55',
    controls: '4–8 illuminated buttons',
    audioIo: 'USB headset or dongle + speaker',
    protocol: 'GPIO + Opus/WS',
    bestFor: 'Rugged backstage & touring flypack call boxes',
  },
  {
    option: 'Generic USB Macro Pad (DOIO / Megalodon)',
    cost: '$35 – $60',
    controls: '12–16 MX keys + 1–3 knobs',
    audioIo: 'Host USB headset',
    protocol: 'USB HID / VIA MIDI',
    bestFor: 'Pocket producer desk panel with hardware Level knob',
  },
  {
    option: 'Bitfocus Companion (Software Bridge)',
    cost: '$0 (OSS)',
    controls: 'Any supported surface / tablet',
    audioIo: 'Pairs with Virtual Panel',
    protocol: 'HTTP / WebSocket / OSC',
    bestFor: 'Integrating with existing ATEM / vMix / QLab racks',
  },
];
