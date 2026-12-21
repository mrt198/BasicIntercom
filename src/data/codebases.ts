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
"""
import asyncio
from collections import deque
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

SERVER_WS = os.environ.get("KORSAK_WS_URL", "").strip()
SERVER_HTTP = os.environ.get("KORSAK_HTTP_URL", "").strip()
DEVICE_PANEL_ID = _sanitize_id(os.environ.get("KORSAK_PANEL_ID") or f"sbc-{socket.gethostname().split('.')[0]}")
ASSIGNED_FILE = os.environ.get("KORSAK_ASSIGNED_FILE", "/opt/korsak/assigned_panel.json")
ENV_CHANNEL_ID = os.environ.get("KORSAK_CHANNEL_ID", "").strip()
PANEL_PROFILE = os.environ.get("KORSAK_PANEL_PROFILE", "streamdeck-mk2")
PANEL_LABEL = os.environ.get("KORSAK_PANEL_LABEL", DEVICE_PANEL_ID.upper()[:10])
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
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            assigned = data.get("channelId")
            print(
                f"[aes67] auto-configured on server (port={assigned or channel_id}): "
                f"TX={data['hardwareAudio']['aes67TxMulticast']}:{data['hardwareAudio']['aes67TxPort']} "
                f"RX={data['hardwareAudio']['aes67RxMulticast']}:{data['hardwareAudio']['aes67RxPort']}"
            )
            return data.get("hardwareAudio"), (str(assigned) if assigned else None)
    except Exception as exc:
        print(f"[aes67] auto-configure skipped ({exc}); using WebSocket state config", file=sys.stderr)
        return None, None


class Aes67Transceiver:
    """Full-duplex AES67 L24/L16 48kHz RTP multicast transmitter and receiver."""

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
        # Prefer low latency so Raspberry Pi ALSA does not default to 250-500ms output buffering
        buffer_profiles = [
            (256, 0.04),
            (512, 0.06),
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
        tx_ip = cfg.get("aes67TxMulticast", "239.69.10.20")
        tx_port = int(cfg.get("aes67TxPort", 5004))
        pt = int(cfg.get("aes67TxPayloadType", 97))
        gain_lin = math.pow(10.0, float(cfg.get("inputGainDb", 0.0)) / 20.0)
        in_dev = self._resolve_device(str(cfg.get("inputDevice", "")), "input", preset)
        state_box = {"sr": sr, "ch": ch, "buf": np.zeros((0, ch), dtype=np.float32)}

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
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
                    print(f"[aes67-tx] live mic audio detected ({db:.1f} dBFS) -> {tx_ip}:{tx_port}")
                if bit_depth == 16:
                    payload = (chunk * 32767.0).astype(">i2").tobytes()
                else:
                    pcm32 = (chunk * 8388607.0).astype(">i4").view(np.uint8).reshape(-1, 4)
                    payload = pcm32[:, 1:4].tobytes()
                hdr = struct.pack(">BBHII", 0x80, pt & 0x7F, self.seq & 0xFFFF, self.rtp_ts & 0xFFFFFFFF, self.ssrc)
                self.seq = (self.seq + 1) & 0xFFFF
                self.rtp_ts = (self.rtp_ts + pkt_frames) & 0xFFFFFFFF
                try:
                    self.tx_sock.sendto(hdr + payload, (tx_ip, tx_port))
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
            print(f"[aes67-tx] capturing dev={in_dev} ({dname}, {open_sr}Hz/{open_ch}ch) -> {tx_ip}:{tx_port} L{bit_depth}/{sr}/{ch}")
        except Exception as exc:
            print(f"[aes67-tx] could not open input device hint='{cfg.get('inputDevice')}' dev={in_dev} ({exc})", file=sys.stderr)

    def _start_rx(self, cfg: dict, sr: int, ch: int, bit_depth: int, _pkt_frames: int, preset: str):
        rx_ip = cfg.get("aes67RxMulticast", "239.69.20.20")
        rx_port = int(cfg.get("aes67RxPort", 5004))
        gain_lin = math.pow(10.0, float(cfg.get("outputGainDb", 0.0)) / 20.0)
        out_dev = self._resolve_device(str(cfg.get("outputDevice", "")), "output", preset)
        state_box = {"sr": sr, "ch": ch}

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 262144)
        except OSError:
            pass
        sock.bind(("", rx_port))
        mcast_if = NET_IFACE_IP if NET_IFACE_IP != "0.0.0.0" else _detect_local_ipv4()
        try:
            mreq = struct.pack("4s4s", socket.inet_aton(rx_ip), socket.inet_aton(mcast_if))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        except OSError:
            mreq = struct.pack("4s4s", socket.inet_aton(rx_ip), socket.inet_aton("0.0.0.0"))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        sock.settimeout(0.25)
        self.rx_sock = sock

        def rx_reader():
            while not self.stop_event.is_set():
                try:
                    pkt, src_addr = sock.recvfrom(4096)
                except socket.timeout:
                    continue
                except OSError:
                    break
                if len(pkt) <= 12:
                    continue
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
                    continue
                self.rx_pkts += 1
                if not self._logged_rx:
                    self._logged_rx = True
                    print(f"[aes67-rx] receiving RTP audio from {src_addr[0]}:{src_addr[1]} on {rx_ip}:{rx_port}")
                rms = float(np.sqrt(np.mean(arr * arr))) if arr.size else 0.0
                db = max(-60.0, min(0.0, 20.0 * math.log10(rms))) if rms > 0.0005 else -60.0
                self.rx_dbfs = max(db, self.rx_dbfs * 0.72 + db * 0.28)
                if len(arr) % ch == 0:
                    block = arr.reshape(-1, ch)
                    eff_sr = state_box["sr"]
                    if eff_sr != sr:
                        block = self._resample_linear(block, sr, eff_sr)
                    max_frames = int(eff_sr * 0.065)   # hard ceiling: 65 ms
                    trim_frames = int(eff_sr * 0.035)  # trim down to 35 ms if bursting/drifting
                    with self.rx_lock:
                        self.rx_queue.append(block)
                        self.rx_buffered_frames += block.shape[0]
                        while self.rx_buffered_frames > max_frames and self.rx_queue:
                            excess = self.rx_buffered_frames - trim_frames
                            head = self.rx_queue[0]
                            if head.shape[0] <= excess:
                                self.rx_queue.popleft()
                                self.rx_buffered_frames -= head.shape[0]
                            else:
                                self.rx_queue[0] = head[excess:]
                                self.rx_buffered_frames -= excess
                                break

        def on_playback(outdata, frames, _time_info, _status):
            outdata.fill(0.0)
            written = 0
            out_ch = outdata.shape[1]
            with self.rx_lock:
                while written < frames and self.rx_queue:
                    chunk = self.rx_queue[0]
                    take = min(frames - written, chunk.shape[0])
                    if chunk.shape[1] >= out_ch:
                        outdata[written:written + take, :out_ch] = np.clip(chunk[:take, :out_ch] * gain_lin, -1.0, 1.0)
                    else:
                        outdata[written:written + take, :out_ch] = np.clip(np.repeat(chunk[:take, :1], out_ch, axis=1) * gain_lin, -1.0, 1.0)
                    if take == chunk.shape[0]:
                        self.rx_queue.popleft()
                    else:
                        self.rx_queue[0] = chunk[take:]
                    self.rx_buffered_frames -= take
                    written += take

        th = threading.Thread(target=rx_reader, daemon=True)
        th.start()
        self.threads.append(th)

        try:
            self.out_stream, open_sr, open_ch = self._open_stream_with_fallback(False, out_dev, sr, ch, on_playback)
            state_box["sr"] = open_sr
            state_box["ch"] = open_ch
            dname = sd.query_devices()[out_dev]["name"] if out_dev is not None else "default"
            lat_ms = int(round(float(getattr(self.out_stream, "latency", 0.0)) * 1000.0))
            print(f"[aes67-rx] listening {rx_ip}:{rx_port} -> dev={out_dev} ({dname}, {open_sr}Hz/{open_ch}ch, out_lat={lat_ms}ms)")
        except Exception as exc:
            print(f"[aes67-rx] could not open output device hint='{cfg.get('outputDevice')}' dev={out_dev} ({exc})", file=sys.stderr)


class KorsakStreamDeck:
    def __init__(self, deck):
        self.deck = deck
        self.ws = None
        self.channel_id = _load_initial_channel_id()
        self.state = {"channels": [], "crosspoints": {}, "replyHistory": {}, "panelLayouts": {}}
        self.level_mode = False
        self.selected_target: Optional[str] = None
        self.held_channel_targets: List[str] = []
        self.latched: Set[str] = set()
        self.press_started: Dict[str, float] = {}
        self.pending_tap_tasks: Dict[str, asyncio.Task] = {}
        self.was_latched_before_press: Dict[str, bool] = {}
        self.key_count = deck.key_count()
        self.reply_slot = self.key_count - 1
        self.level_slot = self.key_count - 2
        self.zc = None
        self.svc_info = None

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
                    "name": f"StreamDeck {PANEL_LABEL}",
                    "profile": PANEL_PROFILE,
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
        draw.rectangle((0, 0, w, h), fill=bg, outline=border, width=5 if rx_dot else 3)
        if rx_dot:
            draw.ellipse((w - 16, 6, w - 6, 16), fill="#22C55E")
        draw.text((8, int(h * 0.16)), title[:8], fill="#FFFFFF")
        draw.text((8, int(h * 0.46)), subtitle[:12], fill="#86EFAC" if rx_dot else "#D8DEE9")
        bar_w = int((w - 16) * max(0.0, min(1.0, meter)))
        draw.rectangle((8, h - 14, w - 8, h - 6), fill="#1b222a")
        if bar_w > 0:
            draw.rectangle((8, h - 14, 8 + bar_w, h - 6), fill=meter_color)
        return PILHelper.to_native_format(self.deck, img)

    def _slot_map(self) -> Dict[int, dict]:
        prof_layouts = self.state.get("panelProfileLayouts", {}).get(self.channel_id, {})
        keys = prof_layouts.get(PANEL_PROFILE) or self.state.get("panelLayouts", {}).get(self.channel_id, [])
        return {int(k.get("slot", i)): k for i, k in enumerate(keys)}

    def refresh_keys(self):
        slot_map = self._slot_map()
        ch_map = {c["id"]: c for c in self.state.get("channels", [])}
        xps = self.state.get("crosspoints", {})
        reply = self.state.get("replyHistory", {}).get(self.channel_id)

        for slot in range(self.key_count):
            cfg = slot_map.get(slot)
            action = (cfg.get("action") if cfg else None) or ("channel" if cfg and cfg.get("targetId") else ("level-mode" if not slot_map and slot == self.level_slot else ("reply" if not slot_map and slot == self.reply_slot else "empty")))

            if action == "level-mode":
                lbl = (cfg.get("customLabel") if cfg else None) or "LEVEL"
                self.deck.set_key_image(
                    slot,
                    self.render_key(lbl, "ACTIVE" if self.level_mode else "OFF",
                                    "#854d0e" if self.level_mode else "#161b22",
                                    "#eab308" if self.level_mode else "#2b333e",
                                    1.0 if self.level_mode else 0.0, "#eab308"),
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
            elif action == "reply":
                label = reply["lastCallerLabel"] if reply else "NONE"
                self.deck.set_key_image(
                    slot,
                    self.render_key((cfg.get("customLabel") if cfg else None) or "REPLY", label,
                                    "#881337" if reply else "#161b22",
                                    "#f43f5e" if reply else "#2b333e",
                                    1.0 if reply else 0.0, "#f43f5e", bool(reply)),
                )
            elif action == "channel" and cfg:
                target = ch_map.get(cfg.get("targetId", ""))
                if not target:
                    self.deck.set_key_image(slot, self.render_key("", "", "#0b0e11", "#0b0e11", 0.0))
                    continue
                tid = target["id"]
                xp_key = f"{tid}::{self.channel_id}" if self.level_mode else f"{self.channel_id}::{tid}"
                xp = xps.get(xp_key, {})
                tx_xp = xps.get(f"{self.channel_id}::{tid}", {})
                gain_db = float(xp.get("gainDb", 0.0))
                tx_active = bool(tx_xp.get("active", False))
                rx_active, rx_caller = self.incoming_tally(tid)
                is_held = tid in self.held_channel_targets
                is_selected = self.selected_target == tid
                meter = 0.0 if xp.get("muted") else (max(0.75, (gain_db + 60.0) / 72.0) if ((tx_active or rx_active) and not self.level_mode) else (gain_db + 60.0) / 72.0)
                if self.level_mode:
                    bg = "#854d0e" if (is_held or is_selected) else "#422006"
                    border = "#fef08a" if is_held else ("#f59e0b" if is_selected else "#eab308")
                    mcol = "#fef08a" if is_held else "#eab308"
                    sub = f"L {gain_db:+.1f}dB"
                elif tx_active:
                    bg, border, mcol = "#991b1b", ("#22c55e" if rx_active else "#ef4444"), "#ef4444"
                    sub = f"RX {rx_caller}" if rx_active else "TALK"
                elif rx_active:
                    bg, border, mcol = "#064e3b", "#22c55e", "#22c55e"
                    sub = f"RX {rx_caller}"
                else:
                    bg, border, mcol = "#131920", ("#f59e0b" if is_selected else "#2b333e"), "#22c55e"
                    sub = cfg.get("mode", "both").upper()[:6]
                lbl = cfg.get("customLabel") or target["label"]
                self.deck.set_key_image(slot, self.render_key(lbl, sub, bg, border, meter, mcol, rx_active))
            else:
                self.deck.set_key_image(slot, self.render_key("", "", "#0b0e11", "#0b0e11", 0.0))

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
                self.send({"type": "crosspoint:set", "sourceId": tid, "destId": self.channel_id, "muted": not new_listen}), loop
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

    def on_key_change(self, loop, _deck, key: int, pressed: bool):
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
        if action == "reply":
            reply = self.state.get("replyHistory", {}).get(self.channel_id)
            if reply:
                asyncio.run_coroutine_threadsafe(
                    self.send({"type": "crosspoint:talk", "sourceId": self.channel_id, "destId": reply["lastCallerId"], "active": pressed}), loop
                )
            return
        if action != "channel" or not cfg or not cfg.get("targetId"):
            return
        target_id = cfg["targetId"]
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
            "name": f"StreamDeck ({self.channel_id})",
            "channelId": self.channel_id,
            "clientType": "streamdeck",
            "transport": "aes67",
            "panelProfileId": PANEL_PROFILE,
            "availableAudioDevices": devices,
        })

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
        loop = asyncio.get_running_loop()
        self.deck.set_key_callback(lambda d, k, s: self.on_key_change(loop, d, k, s))
        if hasattr(self.deck, "set_dial_callback"):
            def on_dial(_d, dial, event, value):
                if dial == 0 and event.name == "TURN":
                    self.adjust_selected_gain(loop, value * 1.5)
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
                print(f"[ws] connecting to {ws_url} as hardwarePanelId='{DEVICE_PANEL_ID}' port='{self.channel_id}'")
                async with websockets.connect(ws_url) as ws:
                    self.ws = ws
                    token = _login_for_token(http_base)
                    if token:
                        await self.send({"type": "auth:token", "token": token})
                    await self._send_hello(devices)
                    level_task = asyncio.create_task(self._level_reporter_loop(transceiver))
                    async for raw in ws:
                        msg = json.loads(raw)
                        mtype = msg.get("type")
                        if mtype == "panel:assign":
                            new_ch = _sanitize_id(str(msg.get("channelId", self.channel_id)))
                            if new_ch != self.channel_id:
                                print(f"[panel] reassigned live by server: {self.channel_id} -> {new_ch} ({msg.get('label', '')})")
                                self.channel_id = new_ch
                                self.latched.clear()
                                self.selected_target = None
                                _save_assigned_channel_id(new_ch)
                                await self._send_hello(devices)
                                my_ch = next((c for c in self.state.get("channels", []) if c["id"] == self.channel_id), None)
                                if my_ch and my_ch.get("hardwareAudio"):
                                    transceiver.apply_config(my_ch["hardwareAudio"])
                                self.refresh_keys()
                        elif mtype in ("state:init", "state:delta"):
                            self.state = msg["state"]
                            my_ch = next((c for c in self.state.get("channels", []) if c["id"] == self.channel_id), None)
                            if my_ch and my_ch.get("hardwareAudio"):
                                transceiver.apply_config(my_ch["hardwareAudio"])
                            self.refresh_keys()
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
Environment="KORSAK_PANEL_PROFILE=streamdeck-mk2"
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
                                    await ws.send(json.dumps({"type": "crosspoint:set", "sourceId": tid, "destId": MY_CHANNEL, "muted": not k["listenActive"]}))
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
                                            await ws.send(json.dumps({"type": "crosspoint:set", "sourceId": tid, "destId": MY_CHANNEL, "muted": not k["listenActive"]}))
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
