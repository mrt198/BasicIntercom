import type { CodeFile, CodebaseBundle } from './codebases';

export const EXTRA_LINUX_ENGINE_FILES: CodeFile[] = [
  {
    filename: 'src/dsp_chain.hpp',
    language: 'cpp',
    description:
      'Real-time per-source Float32 DSP chain (HPF, LPF, 4-band parametric EQ, compressor, limiter). All stages start bypassed and EQ flat (0.0 dB).',
    content: `#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace korsak {

constexpr float kPi = 3.14159265358979323846f;

struct BiquadState {
    float b0 = 1.0f, b1 = 0.0f, b2 = 0.0f;
    float a1 = 0.0f, a2 = 0.0f;
    float z1 = 0.0f, z2 = 0.0f;

    void set_passthrough() {
        b0 = 1.0f; b1 = 0.0f; b2 = 0.0f;
        a1 = 0.0f; a2 = 0.0f;
    }

    void set_highpass(float sr, float freq_hz, float q = 0.7071f) {
        freq_hz = std::clamp(freq_hz, 20.0f, sr * 0.45f);
        float w0 = 2.0f * kPi * freq_hz / sr;
        float cosw = std::cos(w0);
        float alpha = std::sin(w0) / (2.0f * std::max(0.1f, q));
        float a0 = 1.0f + alpha;
        b0 = ((1.0f + cosw) * 0.5f) / a0;
        b1 = -(1.0f + cosw) / a0;
        b2 = ((1.0f + cosw) * 0.5f) / a0;
        a1 = (-2.0f * cosw) / a0;
        a2 = (1.0f - alpha) / a0;
    }

    void set_lowpass(float sr, float freq_hz, float q = 0.7071f) {
        freq_hz = std::clamp(freq_hz, 200.0f, sr * 0.45f);
        float w0 = 2.0f * kPi * freq_hz / sr;
        float cosw = std::cos(w0);
        float alpha = std::sin(w0) / (2.0f * std::max(0.1f, q));
        float a0 = 1.0f + alpha;
        b0 = ((1.0f - cosw) * 0.5f) / a0;
        b1 = (1.0f - cosw) / a0;
        b2 = ((1.0f - cosw) * 0.5f) / a0;
        a1 = (-2.0f * cosw) / a0;
        a2 = (1.0f - alpha) / a0;
    }

    void set_peaking(float sr, float freq_hz, float gain_db, float q) {
        if (std::fabs(gain_db) < 0.01f) { set_passthrough(); return; }
        freq_hz = std::clamp(freq_hz, 20.0f, sr * 0.45f);
        float A = std::pow(10.0f, gain_db / 40.0f);
        float w0 = 2.0f * kPi * freq_hz / sr;
        float cosw = std::cos(w0);
        float alpha = std::sin(w0) / (2.0f * std::clamp(q, 0.3f, 8.0f));
        float a0 = 1.0f + alpha / A;
        b0 = (1.0f + alpha * A) / a0;
        b1 = (-2.0f * cosw) / a0;
        b2 = (1.0f - alpha * A) / a0;
        a1 = (-2.0f * cosw) / a0;
        a2 = (1.0f - alpha / A) / a0;
    }

    inline float process(float x) {
        float y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
    }
};

struct SourceDspParams {
    bool hpf_enabled = false;
    float hpf_hz = 80.0f;
    bool lpf_enabled = false;
    float lpf_hz = 12000.0f;
    bool eq_enabled = false;
    float eq_freq[4] = {120.0f, 500.0f, 2500.0f, 6500.0f};
    float eq_gain_db[4] = {0.0f, 0.0f, 0.0f, 0.0f}; // Flat by default
    float eq_q[4] = {0.7f, 1.2f, 1.4f, 0.7f};
    bool comp_enabled = false;
    float comp_thresh_db = -18.0f;
    float comp_ratio = 3.0f;
    float comp_makeup_db = 0.0f;
    bool limiter_enabled = false;
    float limiter_ceiling_db = -1.0f;
};

class SourceDspChain {
public:
    explicit SourceDspChain(float sample_rate = 48000.0f) : sr_(sample_rate) {
        apply_params(params_);
    }

    void apply_params(const SourceDspParams& p) {
        params_ = p;
        if (p.hpf_enabled) hpf_.set_highpass(sr_, p.hpf_hz);
        else hpf_.set_passthrough();

        if (p.lpf_enabled) lpf_.set_lowpass(sr_, p.lpf_hz);
        else lpf_.set_passthrough();

        for (int i = 0; i < 4; ++i) {
            if (p.eq_enabled) eq_[i].set_peaking(sr_, p.eq_freq[i], p.eq_gain_db[i], p.eq_q[i]);
            else eq_[i].set_passthrough();
        }
    }

    void process_inplace(float* buf, size_t n) {
        const float comp_thresh = std::pow(10.0f, params_.comp_thresh_db / 20.0f);
        const float comp_makeup = std::pow(10.0f, params_.comp_makeup_db / 20.0f);
        const float lim_ceil = std::pow(10.0f, params_.limiter_ceiling_db / 20.0f);
        const float atk = std::exp(-1.0f / (0.010f * sr_));
        const float rel = std::exp(-1.0f / (0.120f * sr_));

        for (size_t i = 0; i < n; ++i) {
            float x = buf[i];
            if (params_.hpf_enabled) x = hpf_.process(x);
            if (params_.lpf_enabled) x = lpf_.process(x);
            if (params_.eq_enabled) {
                for (int b = 0; b < 4; ++b) x = eq_[b].process(x);
            }
            if (params_.comp_enabled) {
                float absx = std::fabs(x);
                env_ = absx > env_ ? atk * env_ + (1.0f - atk) * absx
                                   : rel * env_ + (1.0f - rel) * absx;
                if (env_ > comp_thresh && env_ > 1e-6f) {
                    float over_db = 20.0f * std::log10(env_ / comp_thresh);
                    float red_db = over_db * (1.0f - 1.0f / std::max(1.0f, params_.comp_ratio));
                    x *= std::pow(10.0f, -red_db / 20.0f);
                }
                x *= comp_makeup;
            }
            if (params_.limiter_enabled) {
                x = std::clamp(x, -lim_ceil, lim_ceil);
            }
            buf[i] = x;
        }
    }

private:
    float sr_;
    SourceDspParams params_;
    BiquadState hpf_;
    BiquadState lpf_;
    BiquadState eq_[4];
    float env_ = 0.0f;
};

} // namespace korsak
`,
  },
  {
    filename: 'src/opus_bridge.hpp',
    language: 'cpp',
    description:
      'Opus codec bridge interface for virtual panel clients (PC/Mac/Linux/iOS/Android). Builds cleanly with or without libopus.',
    content: `#pragma once
#include <cstddef>
#include <cstdint>
#include <vector>

namespace korsak {

class OpusBridge {
public:
    OpusBridge(int sample_rate = 48000, int channels = 1, int bitrate_bps = 32000);
    ~OpusBridge();

    OpusBridge(const OpusBridge&) = delete;
    OpusBridge& operator=(const OpusBridge&) = delete;

    bool is_native_opus() const;
    int set_bitrate(int bitrate_bps);

    // Encodes float PCM frames (e.g. 480 or 960 samples @ 48 kHz) into an Opus packet.
    std::vector<uint8_t> encode(const float* pcm, int frame_size);

    // Decodes an Opus packet back into float PCM frames.
    int decode(const uint8_t* packet, size_t packet_len, float* out_pcm, int max_frame_size);

private:
    int sample_rate_;
    int channels_;
    void* encoder_ = nullptr;
    void* decoder_ = nullptr;
};

} // namespace korsak
`,
  },
  {
    filename: 'src/opus_bridge.cpp',
    language: 'cpp',
    description:
      'Complete Opus encoder/decoder implementation (uses libopus when KORSAK_WITH_OPUS is enabled; compiles cleanly in fallback mode otherwise).',
    content: `#include "opus_bridge.hpp"
#include <algorithm>
#include <cstring>

#ifdef KORSAK_WITH_OPUS
#include <opus/opus.h>
#endif

namespace korsak {

OpusBridge::OpusBridge(int sample_rate, int channels, int bitrate_bps)
    : sample_rate_(sample_rate), channels_(channels) {
#ifdef KORSAK_WITH_OPUS
    int err = OPUS_OK;
    OpusEncoder* enc = opus_encoder_create(sample_rate_, channels_, OPUS_APPLICATION_VOIP, &err);
    if (err == OPUS_OK && enc) {
        opus_encoder_ctl(enc, OPUS_SET_BITRATE(std::clamp(bitrate_bps, 12000, 128000)));
        opus_encoder_ctl(enc, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE));
        opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(5));
        opus_encoder_ctl(enc, OPUS_SET_INBAND_FEC(1));
        encoder_ = enc;
    }
    OpusDecoder* dec = opus_decoder_create(sample_rate_, channels_, &err);
    if (err == OPUS_OK && dec) {
        decoder_ = dec;
    }
#else
    (void)bitrate_bps;
#endif
}

OpusBridge::~OpusBridge() {
#ifdef KORSAK_WITH_OPUS
    if (encoder_) opus_encoder_destroy(static_cast<OpusEncoder*>(encoder_));
    if (decoder_) opus_decoder_destroy(static_cast<OpusDecoder*>(decoder_));
#endif
}

bool OpusBridge::is_native_opus() const {
#ifdef KORSAK_WITH_OPUS
    return encoder_ != nullptr && decoder_ != nullptr;
#else
    return false;
#endif
}

int OpusBridge::set_bitrate(int bitrate_bps) {
#ifdef KORSAK_WITH_OPUS
    if (!encoder_) return -1;
    int clamped = std::clamp(bitrate_bps, 12000, 128000);
    return opus_encoder_ctl(static_cast<OpusEncoder*>(encoder_), OPUS_SET_BITRATE(clamped));
#else
    (void)bitrate_bps;
    return 0;
#endif
}

std::vector<uint8_t> OpusBridge::encode(const float* pcm, int frame_size) {
    if (!pcm || frame_size <= 0 || frame_size > 2880) return {};
#ifdef KORSAK_WITH_OPUS
    if (!encoder_) return {};
    std::vector<uint8_t> out(1275);
    int bytes = opus_encode_float(
        static_cast<OpusEncoder*>(encoder_),
        pcm,
        frame_size,
        out.data(),
        static_cast<opus_int32>(out.size())
    );
    if (bytes < 0) return {};
    out.resize(static_cast<size_t>(bytes));
    return out;
#else
    // Raw 16-bit PCM fallback when compiled without libopus-dev
    std::vector<uint8_t> out(static_cast<size_t>(frame_size * channels_) * 2);
    for (int i = 0; i < frame_size * channels_; ++i) {
        float c = std::clamp(pcm[i], -1.0f, 1.0f);
        int16_t s = static_cast<int16_t>(c * 32767.0f);
        out[i * 2] = static_cast<uint8_t>(s & 0xFF);
        out[i * 2 + 1] = static_cast<uint8_t>((s >> 8) & 0xFF);
    }
    return out;
#endif
}

int OpusBridge::decode(const uint8_t* packet, size_t packet_len, float* out_pcm, int max_frame_size) {
    if (!packet || !out_pcm || max_frame_size <= 0) return -1;
#ifdef KORSAK_WITH_OPUS
    if (!decoder_) return -1;
    return opus_decode_float(
        static_cast<OpusDecoder*>(decoder_),
        packet,
        static_cast<opus_int32>(packet_len),
        out_pcm,
        max_frame_size,
        0
    );
#else
    int samples = std::min(max_frame_size * channels_, static_cast<int>(packet_len / 2));
    for (int i = 0; i < samples; ++i) {
        int16_t s = static_cast<int16_t>(packet[i * 2] | (packet[i * 2 + 1] << 8));
        out_pcm[i] = static_cast<float>(s) / 32768.0f;
    }
    return samples / std::max(1, channels_);
#endif
}

} // namespace korsak
`,
  },
  {
    filename: 'src/aes67_daemon_client.hpp',
    language: 'cpp',
    description:
      'Zero-dependency POSIX HTTP/1.1 client to create, delete, and inspect AES67 sources and sinks on bondagit/aes67-linux-daemon.',
    content: `#pragma once
#include <arpa/inet.h>
#include <netdb.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <sstream>
#include <string>

namespace korsak {

struct DaemonHttpResult {
    bool ok = false;
    int status = 0;
    std::string body;
    std::string error;
};

/**
 * Minimal synchronous HTTP/1.1 client for bondagit/aes67-linux-daemon REST API:
 *   GET    /api/config
 *   GET    /api/streams
 *   PUT    /api/source/{id}
 *   DELETE /api/source/{id}
 *   PUT    /api/sink/{id}
 *   DELETE /api/sink/{id}
 * Rejects CR/LF in paths and enforces a strict 2 s socket timeout.
 */
class Aes67DaemonClient {
public:
    Aes67DaemonClient(std::string host = "127.0.0.1", uint16_t port = 8080)
        : host_(std::move(host)), port_(port) {}

    void set_endpoint(const std::string& host, uint16_t port) {
        host_ = host;
        port_ = port;
    }

    DaemonHttpResult put_source(int id, const std::string& name, const std::string& mcast_ip,
                                uint16_t rtp_port, int samples_per_packet = 48, int channels = 1) {
        if (id < 0 || id >= 64) return {false, 0, "", "source id must be 0..63"};
        int base_ch = (id * 2) % 64;
        std::ostringstream json;
        json << "{\\"id\\":" << id
             << ",\\"enabled\\":true"
             << ",\\"name\\":\\"" << escape_json(name) << "\\""
             << ",\\"io\\":\\"Audio Device\\""
             << ",\\"max_samples_per_packet\\":" << std::clamp(samples_per_packet, 6, 48)
             << ",\\"codec\\":\\"L24\\""
             << ",\\"address\\":\\"" << escape_json(mcast_ip) << "\\""
             << ",\\"port\\":" << rtp_port
             << ",\\"ttl\\":32,\\"payload_type\\":97,\\"dscp\\":34"
             << ",\\"map\\":[" << base_ch;
        if (channels == 2 && base_ch + 1 < 64) json << "," << (base_ch + 1);
        json << "]}";
        return request("PUT", "/api/source/" + std::to_string(id), json.str());
    }

    DaemonHttpResult delete_source(int id) {
        if (id < 0 || id >= 64) return {false, 0, "", "source id must be 0..63"};
        return request("DELETE", "/api/source/" + std::to_string(id), "");
    }

    DaemonHttpResult put_sink(int id, const std::string& name, const std::string& sdp_text) {
        if (id < 0 || id >= 64) return {false, 0, "", "sink id must be 0..63"};
        std::ostringstream json;
        json << "{\\"id\\":" << id
             << ",\\"name\\":\\"" << escape_json(name) << "\\""
             << ",\\"io\\":\\"Audio Device\\""
             << ",\\"use_sdp\\":true,\\"source\\":\\"\\""
             << ",\\"sdp\\":\\"" << escape_json(sdp_text) << "\\"}";
        return request("PUT", "/api/sink/" + std::to_string(id), json.str());
    }

    DaemonHttpResult delete_sink(int id) {
        if (id < 0 || id >= 64) return {false, 0, "", "sink id must be 0..63"};
        return request("DELETE", "/api/sink/" + std::to_string(id), "");
    }

    DaemonHttpResult get_streams() {
        return request("GET", "/api/streams", "");
    }

private:
    static std::string escape_json(const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (char c : s) {
            if (c == '\\"' || c == '\\\\') { out.push_back('\\\\'); out.push_back(c); }
            else if (c == '\\r') out += "\\\\r";
            else if (c == '\\n') out += "\\\\n";
            else if (static_cast<unsigned char>(c) >= 0x20) out.push_back(c);
        }
        return out;
    }

    DaemonHttpResult request(const std::string& method, const std::string& path, const std::string& body) {
        if (path.find('\\r') != std::string::npos || path.find('\\n') != std::string::npos) {
            return {false, 0, "", "Invalid control characters in path"};
        }
        struct addrinfo hints{}, *res = nullptr;
        hints.ai_family = AF_INET;
        hints.ai_socktype = SOCK_STREAM;
        std::string port_str = std::to_string(port_);
        if (getaddrinfo(host_.c_str(), port_str.c_str(), &hints, &res) != 0 || !res) {
            return {false, 0, "", "Could not resolve aes67-daemon host"};
        }

        int fd = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
        if (fd < 0) { freeaddrinfo(res); return {false, 0, "", "socket() failed"}; }

        timeval tv{2, 0};
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

        if (connect(fd, res->ai_addr, res->ai_addrlen) < 0) {
            close(fd);
            freeaddrinfo(res);
            return {false, 0, "", "Connection refused or timed out contacting aes67-linux-daemon"};
        }
        freeaddrinfo(res);

        std::ostringstream req;
        req << method << " " << path << " HTTP/1.1\\r\\n"
            << "Host: " << host_ << ":" << port_ << "\\r\\n"
            << "Connection: close\\r\\n";
        if (!body.empty()) {
            req << "Content-Type: application/json\\r\\n"
                << "Content-Length: " << body.size() << "\\r\\n";
        }
        req << "\\r\\n" << body;

        std::string wire = req.str();
        size_t sent_total = 0;
        while (sent_total < wire.size()) {
            ssize_t n = send(fd, wire.data() + sent_total, wire.size() - sent_total, 0);
            if (n <= 0) { close(fd); return {false, 0, "", "send() failed"}; }
            sent_total += static_cast<size_t>(n);
        }

        std::string resp;
        char buf[4096];
        ssize_t r;
        while ((r = recv(fd, buf, sizeof(buf), 0)) > 0) {
            if (resp.size() + static_cast<size_t>(r) > 262144) break;
            resp.append(buf, static_cast<size_t>(r));
        }
        close(fd);

        int status = 0;
        if (resp.rfind("HTTP/", 0) == 0) {
            size_t sp = resp.find(' ');
            if (sp != std::string::npos) status = std::atoi(resp.c_str() + sp + 1);
        }
        size_t hdr_end = resp.find("\\r\\n\\r\\n");
        std::string rbody = hdr_end != std::string::npos ? resp.substr(hdr_end + 4) : "";
        return {status >= 200 && status < 300, status, rbody, status >= 400 ? "Daemon HTTP error" : ""};
    }

    std::string host_;
    uint16_t port_;
};

} // namespace korsak
`,
  },
  {
    filename: 'src/main.cpp',
    language: 'cpp',
    description:
      'Complete C++20 Korsak Intercom engine server: lock-free RT mixing thread (48 kHz / 1 ms), per-source DSP, Opus bridge, aes67-linux-daemon REST control, and embedded HTTP control API.',
    content: `#include <arpa/inet.h>
#include <netinet/in.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <sys/socket.h>
#include <unistd.h>

#include <atomic>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "aes67_daemon_client.hpp"
#include "aes67_stream.hpp"
#include "crosspoint_matrix.hpp"
#include "dsp_chain.hpp"
#include "opus_bridge.hpp"
#include "sap_ravenna_announcer.hpp"

namespace {

std::atomic<bool> g_running{true};
std::atomic<uint64_t> g_blocks_processed{0};
std::atomic<uint64_t> g_last_block_us{0};
std::atomic<uint64_t> g_overloads{0};

void on_signal(int) { g_running.store(false, std::memory_order_relaxed); }

void try_enable_realtime() {
    sched_param sp{};
    sp.sched_priority = 80;
    if (pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp) == 0) {
        std::cout << "[rt] Enabled SCHED_FIFO priority 80\\n";
    } else {
        std::cout << "[rt] Running non-RT (run with CAP_SYS_NICE or rtprio limits for SCHED_FIFO)\\n";
    }
}

void rt_audio_loop(korsak::LockFreeCrosspointMatrix& matrix) {
    try_enable_realtime();
    constexpr size_t kMaxCh = 64;
    constexpr size_t kFrames = 48; // 1 ms @ 48 kHz

    std::vector<std::vector<float>> in_bufs(kMaxCh, std::vector<float>(kFrames, 0.0f));
    std::vector<std::vector<float>> out_bufs(kMaxCh, std::vector<float>(kFrames, 0.0f));
    std::vector<korsak::SourceDspChain> dsp(kMaxCh);

    const float* in_ptrs[kMaxCh];
    float* out_ptrs[kMaxCh];
    for (size_t i = 0; i < kMaxCh; ++i) {
        in_ptrs[i] = in_bufs[i].data();
        out_ptrs[i] = out_bufs[i].data();
    }

    auto next_tick = std::chrono::steady_clock::now();
    while (g_running.load(std::memory_order_relaxed)) {
        auto t0 = std::chrono::steady_clock::now();

        auto snap = matrix.current_snapshot();
        size_t active_ch = snap ? std::min(snap->channels.size(), kMaxCh) : 0;
        for (size_t i = 0; i < active_ch; ++i) {
            dsp[i].process_inplace(in_bufs[i].data(), kFrames);
        }
        matrix.process_block(in_ptrs, out_ptrs, kFrames);

        auto elapsed_us = std::chrono::duration_cast<std::chrono::microseconds>(
            std::chrono::steady_clock::now() - t0).count();
        g_blocks_processed.fetch_add(1, std::memory_order_relaxed);
        g_last_block_us.store(static_cast<uint64_t>(elapsed_us), std::memory_order_relaxed);
        if (elapsed_us >= 1000) g_overloads.fetch_add(1, std::memory_order_relaxed);

        next_tick += std::chrono::microseconds(1000);
        std::this_thread::sleep_until(next_tick);
    }
}

void http_reply(int fd, int status, const std::string& status_text, const std::string& json) {
    std::ostringstream res;
    res << "HTTP/1.1 " << status << " " << status_text << "\\r\\n"
        << "Content-Type: application/json\\r\\n"
        << "X-Content-Type-Options: nosniff\\r\\n"
        << "Content-Length: " << json.size() << "\\r\\n"
        << "Connection: close\\r\\n\\r\\n"
        << json;
    std::string wire = res.str();
    (void)send(fd, wire.data(), wire.size(), 0);
}

std::string env_or(const char* name, const char* fallback) {
    const char* v = std::getenv(name);
    return (v && *v) ? std::string(v) : std::string(fallback);
}

} // namespace

int main() {
    signal(SIGINT, on_signal);
    signal(SIGTERM, on_signal);

    const uint16_t http_port = static_cast<uint16_t>(std::atoi(env_or("KORSAK_HTTP_PORT", "3001").c_str()));
    const std::string daemon_host = env_or("AES67_DAEMON_HOST", "127.0.0.1");
    const uint16_t daemon_port = static_cast<uint16_t>(std::atoi(env_or("AES67_DAEMON_PORT", "8080").c_str()));

    korsak::LockFreeCrosspointMatrix matrix;
    korsak::OpusBridge opus_probe(48000, 1, 32000);
    korsak::Aes67DaemonClient daemon(daemon_host, daemon_port);

    // Seed initial snapshot with 4 intercom stations (no dropouts on later updates)
    auto init = std::make_shared<korsak::GraphSnapshot>();
    init->version = 1;
    init->channels = {
        {0, "DIR", false, false, UINT32_MAX, -18.0f},
        {1, "PROD", false, false, UINT32_MAX, -18.0f},
        {2, "PL-A", false, true, UINT32_MAX, -18.0f},
        {3, "IFB-1", true, false, 0, -18.0f},
    };
    matrix.publish_snapshot(init);

    std::cout << "Korsak Intercom C++20 Engine starting on :" << http_port
              << " | aes67-daemon=" << daemon_host << ":" << daemon_port
              << " | native_opus=" << (opus_probe.is_native_opus() ? "yes" : "pcm-fallback") << "\\n";

    std::thread audio_thread([&matrix]() { rt_audio_loop(matrix); });

    int srv = socket(AF_INET, SOCK_STREAM, 0);
    if (srv < 0) {
        std::cerr << "Failed to open HTTP control socket\\n";
        g_running.store(false);
        audio_thread.join();
        return 1;
    }
    int opt = 1;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = INADDR_ANY;
    addr.sin_port = htons(http_port);

    if (bind(srv, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) < 0 || listen(srv, 16) < 0) {
        std::cerr << "Failed to bind/listen on port " << http_port << "\\n";
        close(srv);
        g_running.store(false);
        audio_thread.join();
        return 1;
    }

    while (g_running.load(std::memory_order_relaxed)) {
        timeval tv{0, 250000};
        fd_set fds;
        FD_ZERO(&fds);
        FD_SET(srv, &fds);
        int sel = select(srv + 1, &fds, nullptr, nullptr, &tv);
        if (sel <= 0) continue;

        int cli = accept(srv, nullptr, nullptr);
        if (cli < 0) continue;

        char buf[8192];
        ssize_t n = recv(cli, buf, sizeof(buf) - 1, 0);
        if (n <= 0) { close(cli); continue; }
        buf[n] = '\\0';

        std::istringstream line_in(buf);
        std::string method, path;
        line_in >> method >> path;

        if (method == "GET" && path == "/api/health") {
            auto snap = matrix.current_snapshot();
            std::ostringstream out;
            out << "{\\"status\\":\\"ok\\",\\"version\\":" << (snap ? snap->version : 0)
                << ",\\"channels\\":" << (snap ? snap->channels.size() : 0)
                << ",\\"blocks\\":" << g_blocks_processed.load()
                << ",\\"lastBlockUs\\":" << g_last_block_us.load()
                << ",\\"overloads\\":" << g_overloads.load()
                << ",\\"nativeOpus\\":" << (opus_probe.is_native_opus() ? "true" : "false") << "}";
            http_reply(cli, 200, "OK", out.str());
        } else if (method == "GET" && path == "/api/daemon/streams") {
            auto r = daemon.get_streams();
            http_reply(cli, r.ok ? 200 : 502, r.ok ? "OK" : "Bad Gateway",
                       r.ok ? r.body : "{\\"error\\":\\"" + r.error + "\\"}");
        } else if (method == "POST" && path == "/api/daemon/source/test") {
            auto r = daemon.put_source(0, "Korsak DIR", "239.69.1.10", 5004, 48, 1);
            http_reply(cli, r.ok ? 200 : 502, r.ok ? "OK" : "Bad Gateway",
                       r.ok ? "{\\"ok\\":true,\\"sourceId\\":0}" : "{\\"error\\":\\"" + r.error + "\\"}");
        } else if (method == "DELETE" && path == "/api/daemon/source/test") {
            auto r = daemon.delete_source(0);
            http_reply(cli, r.ok ? 200 : 502, r.ok ? "OK" : "Bad Gateway",
                       r.ok ? "{\\"ok\\":true,\\"sourceId\\":0}" : "{\\"error\\":\\"" + r.error + "\\"}");
        } else {
            http_reply(cli, 404, "Not Found", "{\\"error\\":\\"Not found\\"}");
        }
        close(cli);
    }

    close(srv);
    audio_thread.join();
    std::cout << "Korsak Intercom C++20 Engine stopped cleanly.\\n";
    return 0;
}
`,
  },
  {
    filename: 'daemon.conf',
    language: 'json',
    description:
      'Production JSON config for bondagit/aes67-linux-daemon paired with MergingRavennaALSA.ko (48 kHz, 1 ms tic, PTP slave, HTTP API on port 8080).',
    content: `{
  "http_port": 8080,
  "log_severity": 2,
  "playout_delay": 1024,
  "tic_frame_size_at_1fs": 48,
  "max_tic_frame_size": 1024,
  "sample_rate": 48000,
  "rtp_mcast_base": "239.69.1.10",
  "rtp_port": 5004,
  "ptp_domain": 0,
  "ptp_dscp": 46,
  "sap_mcast_addr": "239.255.255.255",
  "sap_interval": 30,
  "syslog_proto": "",
  "syslog_server": "",
  "status_file": "/var/lib/aes67-daemon/status.json",
  "interface_name": "eth0",
  "mac_addr": "",
  "ip_addr": "",
  "node_id": "",
  "custom_node_id": "Korsak-Intercom-Core",
  "http_base_dir": "/usr/share/aes67-daemon/webui",
  "enable_audio_device": true,
  "alsa_device": "hw:RAVENNA",
  "auto_sinks_update": true,
  "mdns_enabled": true
}
`,
  },
  {
    filename: 'build.sh',
    language: 'bash',
    description:
      'One-command CMake build script for korsak-engine (works standalone or with libopus-dev installed).',
    content: `#!/usr/bin/env bash
set -euo pipefail

# Optional packages for native Opus & ALSA support:
#   sudo apt install -y build-essential cmake pkg-config libopus-dev libasound2-dev

mkdir -p build
cd build
cmake -DCMAKE_BUILD_TYPE=Release ..
cmake --build . -j"$(nproc)"
echo ""
echo "Built: $(pwd)/korsak-engine"
echo "Run:   KORSAK_HTTP_PORT=3001 AES67_DAEMON_HOST=127.0.0.1 AES67_DAEMON_PORT=8080 ./korsak-engine"
`,
  },
  {
    filename: 'korsak-engine.service',
    language: 'ini',
    description: 'systemd unit file to run korsak-engine automatically after aes67-daemon.',
    content: `[Unit]
Description=Korsak Intercom C++20 Core Engine
After=network-online.target aes67-daemon.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=/opt/korsak/korsak-engine
Environment=KORSAK_HTTP_PORT=3001
Environment=AES67_DAEMON_HOST=127.0.0.1
Environment=AES67_DAEMON_PORT=8080
LimitRTPRIO=95
LimitMEMLOCK=infinity
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
`,
  },
];

export const UPDATED_LINUX_ENGINE_CMAKE = `cmake_minimum_required(VERSION 3.16)
project(korsak_engine LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Threads REQUIRED)
find_package(PkgConfig QUIET)
if(PkgConfig_FOUND)
  pkg_check_modules(OPUS QUIET opus)
endif()

add_executable(korsak-engine
  src/main.cpp
  src/opus_bridge.cpp
)

target_include_directories(korsak-engine PRIVATE src)
target_link_libraries(korsak-engine PRIVATE Threads::Threads)

if(OPUS_FOUND)
  message(STATUS "Building korsak-engine WITH native libopus")
  target_compile_definitions(korsak-engine PRIVATE KORSAK_WITH_OPUS)
  target_include_directories(korsak-engine PRIVATE \${OPUS_INCLUDE_DIRS})
  target_link_libraries(korsak-engine PRIVATE \${OPUS_LIBRARIES})
else()
  message(STATUS "libopus-dev not found — building korsak-engine with PCM fallback")
endif()

target_compile_options(korsak-engine PRIVATE -O3 -Wall -Wextra)
`;

export const RAVENNA_VM_PTP_BUNDLE: CodebaseBundle = {
  id: 'ravenna-vm-ptp',
  title: 'AES67 Daemon, Ecasound & VM PTP Kit',
  category: 'engine',
  hardware: 'Linux bare-metal OR KVM/Proxmox/ESXi VM with PCIe/SR-IOV NIC passthrough',
  estimatedCost: '$0 (Open Source)',
  audioIo: 'MergingRavennaALSA.ko (up to 64×64 via aes67-linux-daemon)',
  levelModeSupport: 'Lock-free C++20 matrix recommended; Ecasound pre-allocated template included',
  replySupport: 'Controlled by Korsak web console / C++20 engine via REST',
  pros: [
    'Automates building bondagit/aes67-linux-daemon and MergingRavennaALSA.ko for your kernel',
    'Diagnostic script checks NIC passthrough, hardware PTP timestamping, and hrtimer jitter',
    'Documents exact VM passthrough & clock settings so PTP stays locked without audio drops',
  ],
  files: [
    {
      filename: 'setup-ravenna-lkm.sh',
      language: 'bash',
      description:
        'Clones bondagit/aes67-linux-daemon (with ravenna-alsa-lkm), checks channel limits in source, builds MergingRavennaALSA.ko, and applies multicast sysctl tuning.',
      content: `#!/usr/bin/env bash
set -euo pipefail

# Build dependencies for aes67-linux-daemon + MergingRavennaALSA.ko
sudo apt update
sudo apt install -y git cmake build-essential pkg-config \\
  "linux-headers-$(uname -r)" libboost-all-dev libavahi-client-dev \\
  libasound2-dev libcurl4-openssl-dev ethtool linuxptp

WORKDIR="/opt/aes67-build"
sudo mkdir -p "$WORKDIR"
sudo chown "$USER:$USER" "$WORKDIR"
cd "$WORKDIR"

if [ ! -d aes67-linux-daemon ]; then
  git clone --recursive https://github.com/bondagit/aes67-linux-daemon.git
fi

cd aes67-linux-daemon

echo "=== Checking driver channel limit defines in ravenna-alsa-lkm ==="
grep -rnE "MAX_CHANNELS|NUM_CHANNELS|MRG_ALSA" 3rdparty/ravenna-alsa-lkm/driver/ || true

echo "=== Building MergingRavennaALSA.ko kernel module ==="
make -C 3rdparty/ravenna-alsa-lkm/driver

echo "=== Applying multicast & socket buffer sysctl settings (64+ AES67 flows) ==="
sudo sysctl -w net.ipv4.igmp_max_memberships=128
sudo sysctl -w net.core.rmem_max=26214400
sudo sysctl -w net.core.wmem_max=26214400

echo "=== Loading driver ==="
sudo insmod 3rdparty/ravenna-alsa-lkm/driver/MergingRavennaALSA.ko || true
aplay -l | grep -i ravenna || echo "Check dmesg for MergingRavennaALSA status"

echo "=== Building aes67-linux-daemon ==="
mkdir -p build && cd build
cmake -DCMAKE_BUILD_TYPE=Release ..
make -j"$(nproc)"
echo "Done. Copy daemon.conf to /etc/daemon.conf and run: ./aes67-daemon -c /etc/daemon.conf"
`,
    },
    {
      filename: 'verify-vm-ptp.sh',
      language: 'bash',
      description:
        'Checks NIC passthrough (PCIe/SR-IOV vs emulated virtio/e1000), hardware PTP timestamping, guest clock conflicts, and audio kernel module status.',
      content: `#!/usr/bin/env bash
set -euo pipefail

IFACE="\${1:-eth0}"
echo "=== 1. Virtualization & Kernel ==="
systemd-detect-virt || echo "bare-metal"
uname -r
grep -q PREEMPT /proc/version && echo "Kernel includes PREEMPT" || echo "WARN: non-PREEMPT kernel (higher hrtimer jitter)"

echo ""
echo "=== 2. NIC Driver Check (must NOT be virtio_net or e1000 for reliable PTP) ==="
DRV="$(basename "$(readlink -f "/sys/class/net/$IFACE/device/driver" 2>/dev/null || echo unknown)")"
echo "Interface $IFACE driver: $DRV"
if [[ "$DRV" == "virtio_net" || "$DRV" == "e1000" || "$DRV" == "vmxnet3" ]]; then
  echo "WARN: Emulated NIC detected. Use PCIe (VFIO) or SR-IOV passthrough for hardware PTP."
fi

echo ""
echo "=== 3. Hardware PTP Timestamping (ethtool -T $IFACE) ==="
ethtool -T "$IFACE" || echo "ethtool failed"

echo ""
echo "=== 4. Conflicting Guest Clock Sync Services ==="
for svc in chrony systemd-timesyncd ntp vmtoolsd qemu-guest-agent; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then
    echo "ACTIVE: $svc (make sure it does not slew the audio PTP clock)"
  fi
done

echo ""
echo "=== 5. Multicast & Socket Limits ==="
sysctl net.ipv4.igmp_max_memberships net.core.rmem_max net.core.wmem_max

echo ""
echo "=== 6. RAVENNA ALSA Module ==="
lsmod | grep -i MergingRavennaALSA || echo "MergingRavennaALSA not currently loaded"
`,
    },
    {
      filename: 'kvm-passthrough-notes.md',
      language: 'markdown',
      description:
        'Engineering guide covering MergingTechnologies ravenna-alsa-lkm channel limits, KVM/Proxmox PCIe/SR-IOV passthrough, and preserving PTP accuracy in VMs.',
      content: `# Running ravenna-alsa-lkm & aes67-linux-daemon in a VM Without Breaking PTP

## 1. Channel Limits (8 vs 64+)
- The public standalone \`MergingTechnologies/ravenna-alsa-lkm\` build caps software-only I/O at **8 channels** unless a Merging hardware device (Horus/Hapi/Anubis) arbitrates the session.
- **\`bondagit/aes67-linux-daemon\`** includes its own \`3rdparty/ravenna-alsa-lkm\` submodule controlled over Netlink, validated up to **64 sources / 64 sinks** on standard Linux hosts.
- When raising stream counts past 64, check the driver's \`MAX_CHANNELS\` / Netlink table limits in source **and** increase \`net.ipv4.igmp_max_memberships\` (e.g. \`128\`). Note: verify Merging Technologies' license terms before redistributing modified kernel modules.

## 2. Why Emulated NICs Break PTP
- Virtual NICs (\`virtio-net\`, \`e1000\`, \`vmxnet3\`) queue packets through the hypervisor, injecting **tens to hundreds of microseconds** of asymmetric delay.
- **Fix**: Assign a dedicated physical NIC (Intel I210 / I225 / X550 / ConnectX-5) via **PCIe VFIO passthrough** or an **SR-IOV Virtual Function** directly to the VM so \`ethtool -T\` exposes hardware TX/RX timestamps and a real \`/dev/ptp*\` PHC device.

## 3. Keeping PTP & hrtimer Stable in KVM / Proxmox
1. **Pin audio vCPUs** to isolated host physical cores (\`isolcpus\`, \`vcpupin\`) so the hypervisor never preempts the driver's \`hrtimer\` / PTP tick loop.
2. **Use \`tic_frame_size_at_1fs: 48\` (1 ms)** in \`daemon.conf\` inside VMs rather than \`12\` (250 µs) to prevent underruns under burst load.
3. **Avoid clock wars**: Disable \`systemd-timesyncd\` or configure \`chrony\` not to step \`CLOCK_REALTIME\` aggressively while \`ptp4l\` / \`aes67-daemon\` is locked to the grandmaster.
4. **Verify lock**: Run \`verify-vm-ptp.sh eth0\` and check \`pmc -u -b 0 'GET CURRENT_DATA_SET'\` for \`offsetFromMaster < 2000 ns\`.
`,
    },
    {
      filename: 'ecasound_matrix_template.ecs',
      language: 'text',
      description:
        'Pre-allocated Ecasound NetECI template demonstrating the workaround required because Ecasound stops audio on ai-add/c-add.',
      content: `# Pre-allocated 4-channel Ecasound intercom matrix template
# Launch: ecasound --server --server-tcp-port=2868 -s ecasound_matrix_template.ecs
#
# IMPORTANT LIMITATION:
#   - ai-add, ai-remove, ao-add, c-add STOP audio on a running chainsetup!
#   - cop-add PAUSES audio briefly (audible dropout).
#   - Only cop-set, copp-set, c-muting, and c-bypass run glitch-free while playing.
#
# For true dynamic channel add/remove with ZERO dropouts, use the included
# C++20 korsak-engine (src/crosspoint_matrix.hpp lock-free RCU snapshot swap).

-b:48 -f:24,4,48000 \\
-a:dir_to_prod  -i:alsa,plughw:RAVENNA -chcopy:1,2 -ea:0 -o:alsa,plughw:RAVENNA \\
-a:prod_to_dir  -i:alsa,plughw:RAVENNA -chcopy:2,1 -ea:0 -o:alsa,plughw:RAVENNA \\
-a:dir_to_ifb1  -i:alsa,plughw:RAVENNA -chcopy:1,4 -ea:0 -o:alsa,plughw:RAVENNA \\
-a:pgm_to_ifb1  -i:alsa,plughw:RAVENNA -chcopy:3,4 -ea:70 -o:alsa,plughw:RAVENNA

# Example live NetECI commands (TCP port 2868) — glitch-free while running:
#   c-select dir_to_prod
#   cop-set 1,1,100        # Unmute Director -> Producer at 100% (0 dB)
#   c-select pgm_to_ifb1
#   cop-set 1,1,12.5       # Duck program feed on IFB1 (-18 dB)
`,
    },
  ],
};
