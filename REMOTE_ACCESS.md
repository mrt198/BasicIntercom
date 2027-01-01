# Korsak Intercom — Remote Access & Firewall Traversal Guide

Connect off-site producers, commentary teams, roaming camera operators, and OB trucks back to your studio **Korsak Intercom** engine with encrypted sign-in, TLS/WSS signaling, and encrypted **WebRTC Opus (`DTLS-SRTP`)** audio.

![Korsak Intercom Remote Access Architecture and Firewall Traversal Options](public/docs/images/remote-access-topology.svg)

---

## 1. How Remote Access Works (Ports & Protocols)

| Service / Port | Protocol | Purpose | External Exposure Advice |
| --- | --- | --- | --- |
| **Control & API (`3000`)** | HTTP + `ws://` | Admin console, REST API, hardware panels, and optional reverse-proxy upstream | Keep bound to LAN/localhost behind a TLS tunnel or reverse proxy |
| **Virtual Panel Gateway (`3080`)** | HTTPS + `wss://` | Panel-only UI (`__KORSAK_PANEL_ONLY__`) + `/ws` with built-in self-signed cert | Safe upstream for remote Virtual Panels (`noTLSVerify` / `tls_insecure_skip_verify`) |
| **WebRTC Audio Media** | DTLS-SRTP UDP (Opus `48 kHz`) | Low-latency encrypted voice between off-site browsers and the engine | Direct UDP via STUN, or relayed via **`coturn` TURN-over-TLS (`443/tcp`)** on strict firewalls |
| **AES67 Hardware Audio (`5004–5200`)** | Unicast/Multicast UDP RTP | Hardware SBC / Stream Deck / ESP32-P4 panels | LAN or **Site-to-Site VPN (WireGuard / Tailscale)** only — not for open public internet |

- **Why HTTPS/WSS is mandatory off-site**: Modern browsers (Chrome, Edge, Safari on iOS/Android) block `navigator.mediaDevices.getUserMedia()` on non-local `http://` origins. Korsak also enforces HTTPS/WSS when **Require Encrypted External Links** is enabled.
- **Control vs. Panel-Only Upstream**: Forwarding your tunnel or reverse proxy to `http://127.0.0.1:3000` serves the full Korsak app (with RBAC restricting `user` accounts to Virtual Panel operation). Forwarding to `https://127.0.0.1:3080` exposes **Virtual Panel-only mode** (`__KORSAK_PANEL_ONLY__ = true`) and hides all admin/configuration views completely.

---

## 2. Comparison of Remote Access Options

| Option | Open Router Ports | Public DNS Required | Strict UDP Firewall Support | Best For |
| --- | --- | --- | --- | --- |
| **A. Cloudflare Tunnel** | None (outbound `443` only) | Yes (Cloudflare DNS) | High for HTTPS/WSS; add `coturn` if mobile network blocks WebRTC UDP | Quickest zero-port-forwarding setup for studio servers behind ISP NAT / CGNAT |
| **B. Tailscale Mesh VPN** | None (zero public surface) | Optional (uses `*.ts.net` MagicDNS) | High (built-in DERP relay + NAT traversal) | Private crews & engineering teams who can install the Tailscale app |
| **C. Caddy HTTPS + `coturn` TURN-TLS** | `80/tcp`, `443/tcp`, `3478/udp+tcp` | Yes (any DNS provider) | **Highest** (`turns:...:443?transport=tcp` tunnels media over TLS 443) | Stadiums, hotels, broadcasters, and corporate networks blocking WebRTC UDP |
| **D. WireGuard Site-to-Site VPN** | `51820/udp` on hub router/VPS | Optional (static IP or DDNS) | Depends on `51820/udp` | Linking remote OB trucks, remote galleries, and remote **SBC / ESP32-P4** hardware panels |

---

## 3. Step 1 — Configure Security Policy & Accounts in Korsak

Before exposing the engine off-site, open **Remote Access** in the Korsak console and configure authentication:

1. **Enable Security Policies**:
   - **Require Username & Password**: Gates all Virtual Panels behind salted `scrypt` authentication (`data/auth-store.json`).
   - **Require Encrypted External Links**: Rejects off-site logins (`403 Encrypted HTTPS/WSS connection is required`) unless the request arrives over HTTPS or through a TLS-terminating proxy (`X-Forwarded-Proto: https`).
   - **Encrypt Off-Site Control & Media**: Enforces TLS/WSS keypanel signaling paired with WebRTC DTLS-SRTP Opus frames.
2. **Create Off-Site User Accounts**:
   - Scroll to **Virtual Panel Users (Username & Password)** inside **Remote Access** (or open **Access Control** for granular role permissions, per-panel restrictions, or **LDAP / LDAPS** sign-in).
   - Add each remote operator with an 8+ character password. Passwords are stored only as salted `scrypt` hashes (`0600`) and are never embedded in invite links or QR codes.
3. **Set Public External Server URL**:
   - Enter your external HTTPS base URL (for example `https://comms.your-studio.example` or `https://korsak-server.tailnet-abc.ts.net`) in **Public External Server URL** and blur/save the field.
   - All generated QR codes and email invites will automatically use this URL.

---

## 4. Option A — Cloudflare Tunnel (Zero Open Ports)

Cloudflare Tunnel creates an outbound encrypted connection from your Korsak host to Cloudflare's edge. You do **not** need a static public IP or router port forwarding, and Cloudflare provides automatic TLS certificates.

### 1. Install `cloudflared` and authenticate

```bash
# Debian / Ubuntu / Raspberry Pi OS (amd64 shown; use arm64 on Pi 4/5):
curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o cloudflared
sudo install -m 0755 cloudflared /usr/local/bin/cloudflared

# Authenticate with your Cloudflare account and create a named tunnel:
cloudflared tunnel login
cloudflared tunnel create korsak-intercom
cloudflared tunnel route dns korsak-intercom comms.your-studio.example
```

### 2. Write `/etc/cloudflared/config.yml`

Download the starter template from **Remote Access → Cloudflare Tunnel (`cloudflared-config.yml`)** or create `/etc/cloudflared/config.yml` using the tunnel UUID printed above:

```yaml
tunnel: YOUR_TUNNEL_UUID
credentials-file: /root/.cloudflared/YOUR_TUNNEL_UUID.json

ingress:
  # Option 1: Expose full Korsak (RBAC restricts 'user' logins to Virtual Panel)
  - hostname: comms.your-studio.example
    service: http://127.0.0.1:3000

  # Option 2: Expose Virtual Panel-only gateway (:3080) instead of :3000:
  # - hostname: comms.your-studio.example
  #   service: https://127.0.0.1:3080
  #   originRequest:
  #     noTLSVerify: true

  - service: http_status:404
```

### 3. Run as a system service and finish Korsak setup

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared
```

In Korsak **Remote Access**:
- Click **Cloudflare Tunnel (Zero Open Ports)**.
- Set **Public External Server URL** to `https://comms.your-studio.example` (or `https://comms.your-studio.example/?mode=panel` if forwarding to `:3000` and you want every invite link to land directly in panel-only layout).

---

## 5. Option B — Tailscale Mesh VPN (Zero Public Exposure)

Tailscale puts your Korsak server and off-site phones/laptops onto an encrypted WireGuard mesh (`100.64.0.0/10`) with **zero public internet exposure**. Only authenticated members of your tailnet can reach the server.

### 1. Enable Tailscale & HTTPS Serve on the Korsak host

Download `tailscale-setup.sh` from **Remote Access → Tailscale Mesh VPN** or run:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh

# Expose local port 3000 inside your private tailnet with automatic Let's Encrypt HTTPS:
sudo tailscale serve --bg http://127.0.0.1:3000
tailscale serve status
```

To expose Virtual Panel-only mode (`:3080`) on Tailscale instead:

```bash
sudo tailscale serve --bg https+insecure://127.0.0.1:3080
```

### 2. Enable HTTPS Certificates in Tailscale Admin

- In the Tailscale Admin Console under **DNS**, ensure **MagicDNS** and **HTTPS Certificates** are enabled.
- `tailscale serve status` will display your private URL, such as `https://korsak-studio.tail1a2b3.ts.net`.

### 3. Configure Korsak & Connect Crew Devices

- In Korsak **Remote Access**, select **Tailscale Mesh VPN (Private)** and set **Public External Server URL** to `https://korsak-studio.tail1a2b3.ts.net`.
- Off-site operators install the **Tailscale** app (iOS, Android, macOS, Windows), sign in to your tailnet, and open/scan the Korsak invite link.

### Optional: Remote Hardware SBC Panels over Tailscale Subnet Router

If a remote Pi / Stream Deck needs AES67 audio over Tailscale, advertise the studio LAN on the Korsak host (`sudo tailscale up --advertise-routes=192.168.8.0/24`) and set `KORSAK_WS_URL=ws://<tailscale-ip>:3000/ws` on the remote Pi. Unicast AES67 works best when both sites have low, steady latency (`< 25 ms`).

---

## 6. Option C — Direct HTTPS (Caddy) + `coturn` TURN-over-TLS (`443`)

Use this setup when you own a public domain and want **maximum firewall compatibility** (including hotel Wi-Fi, corporate networks, and stadium media LANs that block outbound UDP for WebRTC).

### 1. DNS & Firewall Prerequisites

Create two DNS `A` records pointing to your studio public IP:
- `comms.your-studio.example` → public IP
- `turn.your-studio.example` → public IP

Forward or allow these ports to the Korsak / proxy host:
- `80/tcp` and `443/tcp` → Caddy (HTTPS + WSS + Let's Encrypt ACME)
- `3478/tcp+udp` and `5349/tcp` (or `443/tcp` on a second IP / SNI) → `coturn` TURN/STUN

### 2. Configure Caddy Reverse Proxy (`/etc/caddy/Caddyfile`)

Download `Caddyfile` from **Remote Access** or use this configuration (automatically handles TLS 1.3 and `ws://` → `wss://` upgrades):

```caddy
comms.your-studio.example {
    encode gzip zstd

    # Standard upstream (full console with RBAC):
    reverse_proxy 127.0.0.1:3000

    # Or use Virtual Panel-only gateway (:3080) instead:
    # reverse_proxy https://127.0.0.1:3080 {
    #     transport http {
    #         tls_insecure_skip_verify
    #     }
    # }

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
    }
}

# Separate ACME cert host for coturn if sharing the same server:
turn.your-studio.example {
    respond "TURN endpoint" 200
}
```

Reload Caddy after saving:

```bash
sudo apt install -y caddy
sudo systemctl reload caddy
```

### 3. Configure `coturn` (`/etc/turnserver.conf`)

Download `turnserver.conf` from **Remote Access** and customize the realm, secret, and certificates:

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=REPLACE_WITH_OPENSSL_RAND_HEX_32
realm=turn.your-studio.example
server-name=turn.your-studio.example

cert=/etc/letsencrypt/live/turn.your-studio.example/fullchain.pem
pkey=/etc/letsencrypt/live/turn.your-studio.example/privkey.pem

# Prevent SSRF / private LAN relay abuse
no-loopback-peers
no-multicast-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
```

Note: If `turn.your-studio.example` has its own public IP, set `tls-listening-port=443` so TURN media traverses firewalls that only allow TCP port `443`. If Caddy shares port `443` on a single IP, run `coturn` TLS on `5349` (or put `caddy` / `haproxy` SNI multiplexing in front).

Enable and start `coturn`:

```bash
sudo apt install -y coturn
sudo sed -i 's/#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn
sudo systemctl enable --now coturn
```

In Korsak **Remote Access**:
- Select **Direct HTTPS + coturn TURN-TLS (443)**.
- Set **Public External Server URL** to `https://comms.your-studio.example`.
- Set **TURN-over-TLS Relay Server** to `turns:turn.your-studio.example:443?transport=tcp` (or `:5349?transport=tcp` if sharing port 443 with Caddy).

---

## 7. Option D — WireGuard Site-to-Site (OB Trucks & Remote Galleries)

Use WireGuard when connecting a remote control room or OB truck subnet directly to your main studio LAN so both **Virtual Panels** and **hardware SBC / ESP32-P4 panels** work seamlessly across locations.

### Example Studio Hub (`/etc/wireguard/wg0.conf`)

```ini
[Interface]
Address = 10.77.0.1/24
ListenPort = 51820
PrivateKey = <STUDIO_PRIVATE_KEY>
MTU = 1420

[Peer]
# OB Truck Router / Host
PublicKey = <OB_TRUCK_PUBLIC_KEY>
AllowedIPs = 10.77.0.2/32, 192.168.40.0/24
PersistentKeepalive = 25
```

### Example OB Truck Peer (`/etc/wireguard/wg0.conf`)

```ini
[Interface]
Address = 10.77.0.2/24
PrivateKey = <OB_TRUCK_PRIVATE_KEY>
MTU = 1420

[Peer]
PublicKey = <STUDIO_PUBLIC_KEY>
Endpoint = studio.your-studio.example:51820
AllowedIPs = 10.77.0.0/24, 192.168.8.0/24
PersistentKeepalive = 25
```

### Connecting Panels Across the Tunnel

- **Virtual Panels in the OB truck**: Open `https://10.77.0.1:3080` (trust the Korsak `.crt` downloaded from **General Options**, or terminate Caddy/TLS for an internal domain pointing to `10.77.0.1`).
- **Remote Hardware SBC Panel (Stream Deck / GPIO)**: Set `Environment="KORSAK_WS_URL=ws://10.77.0.1:3000/ws"` in `/etc/systemd/system/korsak-streamdeck.service` and use **Unicast** AES67 mode in **Panel Config** (multicast does not cross routed Layer-3 WireGuard tunnels without PIM/GRE).

---

## 8. Issuing QR Code & Email Invites

Once your external HTTPS URL is active, open **Remote Access → Create Off-Site Invite (QR Code & Email Link)**:

1. **Assigned Panel Port**: Pick the user's station (`DIR`, `PROD`, `CAM1`, etc.).
2. **Link Expiry**: Choose `1 Hour` (guest), `24 Hours` (show day), or `7 Days` (production week).
3. **Invite Label & Username Hint**: Optionally pre-fill the username (e.g. `sarah.prod`) so the login prompt on the phone opens with the panel and username ready.
4. **Recipient Email (Optional)**: Click **Generate QR & Invite Link**, then use **Copy Link**, **Save QR**, or **Send Email Invite**.

### How Invite Links Work

Korsak creates an opaque token link:

```text
https://comms.your-studio.example/?invite=<opaque-token>&panel=dir&user=sarah.prod
```

- Opening the link validates the invite token against `/api/invites/verify`, switches the browser directly to the **Virtual Panel** tab, selects the assigned Panel Port, and prompts for the user's password.
- **No passwords are ever stored inside the URL, QR image, or email text.**
- If a device is lost or someone leaves a production early, click **Revoke** next to the invite in **Issued Invites** to invalidate the link immediately.

---

## 9. Quick Verification Checklist & Troubleshooting

### Verification Steps

1. Browse to your external URL (`https://comms.your-studio.example`) from a phone on cellular data (Wi-Fi disabled).
2. Confirm the lock icon is valid (no TLS certificate error).
3. Confirm the **Remote Access** header shows **HTTPS / WSS Active** when opened via your external link.
4. Sign in with a test `user` account, tap **Enable Mic / Audio**, and verify two-way talk & meter movement on **Meterbridge**.

### Common Issues

| Symptom | Cause & Fix |
| --- | --- |
| **`Encrypted HTTPS/WSS connection is required for external panel sign-in`** | External traffic reached Korsak over plain HTTP or the proxy stripped `X-Forwarded-Proto: https`. Ensure Caddy, Cloudflare Tunnel, or Tailscale Serve terminates HTTPS and forwards `X-Forwarded-Proto: https`. |
| **`Media Devices API not available` on phone/laptop** | Browser blocked mic capture on plain `http://`. Always distribute `https://...` links externally; for LAN-only self-signed `:3080`, install the `.crt` from **General Options**. |
| **Sign-in works, but WebSocket stays Disconnected** | Reverse proxy is not forwarding WebSocket upgrades on `/ws`. Caddy and `cloudflared` support WebSockets automatically; if using Nginx, add `proxy_http_version 1.1`, `Upgrade $http_upgrade`, and `Connection "upgrade"`. |
| **Keys toggle cleanly, but remote audio is silent or one-way** | Strict firewall is blocking WebRTC UDP media. Deploy **Option C (`coturn` TURN-over-TLS on port `443`/`5349`)** or connect via **Option B (Tailscale)**. |
| **QR invite points to `http://localhost:3000` or LAN IP** | Fill in **Public External Server URL** in **Remote Access** (with `https://...`) before generating the invite. |
