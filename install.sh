#!/usr/bin/env bash
# WinNet Tunnel — interactive installer / uninstaller for Ubuntu/Debian (run as root)
#
# Install (one-liner):
#   bash <(curl -fsSL https://raw.githubusercontent.com/WinNet2/winnet-tunnel/main/install.sh)
#
# Install from local copy:
#   sudo bash install.sh
#
# Non-interactive install (empty PANEL_PORT / PANEL_PATH = random):
#   ADMIN_USERNAME=admin ADMIN_PASSWORD='...' PANEL_PORT='' PANEL_PATH='' PANEL_DOMAIN='' sudo -E bash install.sh
#
# Complete removal:
#   sudo bash install.sh --uninstall      (or: winnet-tunnel uninstall)
#   sudo bash install.sh --uninstall --yes   (skip the first confirmation)
set -euo pipefail

REPO="${WINNET_REPO:-https://github.com/WinNet2/winnet-tunnel.git}"
RAW_URL="https://raw.githubusercontent.com/WinNet2/winnet-tunnel"
BRANCH="${WINNET_BRANCH:-main}"
APP=/opt/winnet-panel
ETC=/etc/winnet-tunnel
SHARE=/usr/local/share/winnet-tunnel
LOG_DIR=/var/log/winnet-tunnel
CADDY_STATE=/var/lib/winnet-caddy
PSI_DIR=/opt/winnet-psiphon
PSI_VAR=/var/lib/winnet-tunnel
CERT_DIR="$ETC/cert"
ACME_HOME=/root/.acme.sh
ACME="$ACME_HOME/acme.sh"
ACME_MARK="$ETC/.acme-installed-by-winnet"
XRAY_MARK="$ETC/.xray-installed-by-winnet"
UFW80_STATE="$ETC/.ufw80-state"

c_ok() { printf '\033[32m[OK]\033[0m %s\n' "$*"; }
c_info() { printf '\033[36m[*]\033[0m %s\n' "$*"; }
c_warn() { printf '\033[33m[!]\033[0m %s\n' "$*"; }
die() { printf '\033[31m[X]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "This installer must be run as root."
command -v apt-get >/dev/null || die "Only Ubuntu/Debian are supported."

is_ip() { [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; }

acme() { HOME=/root LE_WORKING_DIR="$ACME_HOME" "$ACME" "$@"; }

# ask_yes "prompt" y|n  → returns 0 for yes
ask_yes() {
  local prompt="$1" def="$2" ans=""
  if [ ! -r /dev/tty ]; then [ "$def" = y ]; return; fi
  local hint="y/N"; [ "$def" = y ] && hint="Y/n"
  IFS= read -r -p "$prompt [$hint]: " ans </dev/tty || true
  ans="${ans:-$def}"
  case "$ans" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
}

# ── Complete removal ──────────────────────────────────────────────────────────
uninstall_winnet() {
  local assume_yes=0 a
  for a in "$@"; do
    case "$a" in --yes|-y) assume_yes=1 ;; esac
  done

  printf '\n\033[1;31m  WinNet Tunnel — complete removal\033[0m\n'
  printf '  ─────────────────────────────────────────────\n'
  if [ "$assume_yes" -ne 1 ]; then
    ask_yes "This removes WinNet Tunnel completely (files, database, certificates, logs, services, links, firewall rules). Continue?" n \
      || { echo "Cancelled."; exit 0; }
  fi

  # ── Read everything we need BEFORE deleting files ──
  local port="" tports="" fports="" phost="" own_acme=0 own_xray=0 had_caddy=0 ufw80=""
  if [ -f "$ETC/panel.json" ]; then
    port="$(grep -oE '"port": *[0-9]+' "$ETC/panel.json" 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)"
    phost="$(grep -oE '"host": *"[^"]*"' "$ETC/panel.json" 2>/dev/null | sed -E 's/.*: *"([^"]*)"/\1/' | head -1 || true)"
  fi
  if [ -z "$port" ] && [ -f "$APP/.env" ]; then
    port="$(grep -E '^PANEL_PORT=' "$APP/.env" | cut -d= -f2 || true)"
  fi
  if [ -f "$ETC/xray.json" ]; then
    if command -v node >/dev/null 2>&1; then
      tports="$(node -e '
        try {
          const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
          const s = new Set();
          for (const i of c.inbounds || []) {
            if (i.listen && /^(127\.|::1|localhost)/.test(String(i.listen))) continue;
            if (Number.isInteger(i.port)) s.add(i.port);
          }
          console.log([...s].join(" "));
        } catch (e) {}
      ' "$ETC/xray.json" 2>/dev/null || true)"
    else
      tports="$(grep -oE '"port": *[0-9]+' "$ETC/xray.json" 2>/dev/null | grep -oE '[0-9]+' | sort -u | tr '\n' ' ' || true)"
    fi
  fi
  if [ -f "$ETC/fou-up.sh" ]; then
    fports="$(grep -oE 'fou add port +[0-9]+' "$ETC/fou-up.sh" 2>/dev/null | grep -oE '[0-9]+$' | sort -u | tr '\n' ' ' || true)"
  fi
  [ -f "$ACME_MARK" ] && own_acme=1
  [ -f "$XRAY_MARK" ] && own_xray=1
  [ -f /etc/systemd/system/winnet-caddy.service ] && had_caddy=1
  [ -f "$UFW80_STATE" ] && ufw80="$(cat "$UFW80_STATE" 2>/dev/null || true)"

  # ── Services ──
  c_info "Stopping and removing services..."
  systemctl disable --now winnet-panel winnet-caddy winnet-xray winnet-fou winnet-tor >/dev/null 2>&1 || true
  while read -r unit; do
    [ -n "$unit" ] || continue
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
    rm -f "/etc/systemd/system/$unit"
  done < <(systemctl list-unit-files 'winnet-psi-*.service' --no-legend 2>/dev/null | awk '{print $1}' || true)
  rm -f /etc/systemd/system/winnet-panel.service \
        /etc/systemd/system/winnet-xray.service \
        /etc/systemd/system/winnet-caddy.service \
        /etc/systemd/system/winnet-fou.service \
        /etc/systemd/system/winnet-tor.service \
        /etc/systemd/system/multi-user.target.wants/winnet-*.service
  rm -rf /etc/systemd/system/winnet-*.service.d
  systemctl daemon-reload || true
  systemctl reset-failed >/dev/null 2>&1 || true

  # ── FOU / IPIP / SIT / GRE / GRETAP / VXLAN ──
  c_info "Removing FOU/IPIP/GRE/VXLAN links (wn-*)..."
  while read -r name; do
    if [ -n "$name" ]; then ip link del "$name" >/dev/null 2>&1 || true; fi
  done < <(ip -br link 2>/dev/null | awk '{print $1}' | sed 's/@.*//' | grep '^wn-' || true)
  for p in $fports; do
    ip fou del port "$p" >/dev/null 2>&1 || true
  done

  # ── Database ──
  c_info "Removing database and database user..."
  if command -v psql >/dev/null 2>&1; then
    systemctl is-active --quiet postgresql 2>/dev/null || systemctl start postgresql >/dev/null 2>&1 || true
    sudo -u postgres psql -qc "DROP DATABASE IF EXISTS winnet WITH (FORCE);" >/dev/null 2>&1 || true
    sudo -u postgres psql -qc "DROP ROLE IF EXISTS winnet;" >/dev/null 2>&1 || true
  fi

  # ── Certificates and acme.sh ──
  c_info "Removing certificates and acme.sh..."
  if [ -x "$ACME" ]; then
    if [ "$own_acme" -eq 1 ]; then
      HOME=/root LE_WORKING_DIR="$ACME_HOME" "$ACME" --uninstall >/dev/null 2>&1 || true
    elif [ -n "$phost" ] && [[ "$phost" =~ ^[A-Za-z0-9.:-]+$ ]]; then
      HOME=/root LE_WORKING_DIR="$ACME_HOME" "$ACME" --remove --ecc -d "$phost" >/dev/null 2>&1 || true
      rm -rf "$ACME_HOME/${phost}_ecc"
    fi
  fi
  if [ "$own_acme" -eq 1 ]; then
    if command -v crontab >/dev/null 2>&1 && crontab -l 2>/dev/null | grep -q 'acme.sh'; then
      crontab -l 2>/dev/null | grep -v 'acme.sh' | crontab - 2>/dev/null || true
    fi
    rm -rf "$ACME_HOME"
    sed -i '/acme\.sh/d' /root/.bashrc /root/.profile 2>/dev/null || true
  fi

  # ── Files ──
  c_info "Removing files, folders and logs..."
  rm -rf "$APP" "$ETC" "$LOG_DIR" "$CADDY_STATE" "$PSI_DIR" "$PSI_VAR"
  rm -f /usr/local/bin/winnet-tunnel /tmp/winnet-*.log
  if [ "$had_caddy" -eq 1 ]; then
    rm -f /etc/caddy/Caddyfile /usr/local/bin/caddy
    rmdir /etc/caddy 2>/dev/null || true
  fi
  rm -rf "$SHARE"

  # ── Firewall ──
  c_info "Removing firewall rules added by WinNet..."
  if command -v ufw >/dev/null; then
    if [ -n "$port" ]; then
      ufw delete allow "$port"/tcp >/dev/null 2>&1 || true
    fi
    for p in $tports $fports; do
      [ "$p" = "22" ] && continue
      ufw delete allow "$p"/tcp >/dev/null 2>&1 || true
      ufw delete allow "$p"/udp >/dev/null 2>&1 || true
    done
    if [ "$ufw80" != "preexisting" ] && ! ss -ltnH "sport = :80" 2>/dev/null | grep -q .; then
      ufw delete allow 80/tcp >/dev/null 2>&1 || true
    fi
    if [ "$had_caddy" -eq 1 ] && ! ss -ltnH "sport = :443" 2>/dev/null | grep -q .; then
      ufw delete allow 443/tcp >/dev/null 2>&1 || true
    fi
  fi

  # ── Xray ──
  local xdef=n
  [ "$own_xray" -eq 1 ] && xdef=y
  if ask_yes "Remove Xray binary and its data$([ "$own_xray" -eq 1 ] || echo ' (it was already on this server before WinNet)')? (x-ui/3x-ui are not touched)" "$xdef"; then
    c_info "Removing Xray..."
    systemctl disable --now xray >/dev/null 2>&1 || true
    rm -f /usr/local/bin/xray \
          /etc/systemd/system/xray.service \
          /etc/systemd/system/xray@.service \
          /etc/systemd/system/multi-user.target.wants/xray.service
    rm -rf /etc/systemd/system/xray.service.d /etc/systemd/system/xray@.service.d \
           /usr/local/etc/xray /usr/local/share/xray /var/log/xray
    systemctl daemon-reload || true
  fi

  # ── Packages ──
  if ask_yes "Purge PostgreSQL, Tor, Node.js and socat packages too? (other programs may use them)" n; then
    c_info "Purging packages..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get purge -y -qq postgresql 'postgresql-*' tor nodejs socat >/dev/null 2>&1 || true
    rm -f /etc/apt/sources.list.d/nodesource.list /etc/apt/keyrings/nodesource.gpg /usr/share/keyrings/nodesource.gpg
    rm -rf /var/lib/postgresql /etc/postgresql /var/log/postgresql /root/.npm
    apt-get autoremove -y -qq >/dev/null 2>&1 || true
  fi

  # ── Verify ──
  local left=0 f
  for f in "$APP" "$ETC" "$LOG_DIR" "$CADDY_STATE" "$SHARE" "$PSI_DIR" "$PSI_VAR" /usr/local/bin/winnet-tunnel \
           /etc/systemd/system/winnet-panel.service /etc/systemd/system/winnet-xray.service \
           /etc/systemd/system/winnet-fou.service /etc/systemd/system/winnet-caddy.service \
           /etc/systemd/system/winnet-tor.service; do
    if [ -e "$f" ]; then c_warn "Still present: $f"; left=1; fi
  done
  if ip -br link 2>/dev/null | awk '{print $1}' | grep -q '^wn-'; then
    c_warn "Some wn-* links still exist."; left=1
  fi

  printf '\n'
  if [ "$left" -eq 0 ]; then
    c_ok "WinNet Tunnel was removed completely."
  else
    c_warn "Removal finished, but some items could not be removed (see above)."
  fi
  c_warn "Note: systemd journal entries for WinNet units are kept until journald rotates them."
  exit 0
}

if [ "${1:-}" = "--uninstall" ]; then
  shift
  uninstall_winnet "$@"
fi

# ── Install modes: fresh / reinstall (existing data is kept) / --update ───────
UPDATE_MODE=0
if [ "${1:-}" = "--update" ]; then
  UPDATE_MODE=1
  shift
fi

EXISTING_INSTALL=0
OLD_PORT="" OLD_PATH="" OLD_HOST=""
if [ -f "$ETC/panel.json" ]; then
  EXISTING_INSTALL=1
  OLD_PORT="$(grep -oE '"port": *[0-9]+' "$ETC/panel.json" 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)"
  OLD_PATH="$(grep -oE '"path": *"[^"]*"' "$ETC/panel.json" 2>/dev/null | sed -E 's/.*"path": *"([^"]*)".*/\1/' | head -1 || true)"
  OLD_HOST="$(grep -oE '"host": *"[^"]*"' "$ETC/panel.json" 2>/dev/null | sed -E 's/.*"host": *"([^"]*)".*/\1/' | head -1 || true)"
fi
if [ "$UPDATE_MODE" -eq 1 ] && [ "$EXISTING_INSTALL" -ne 1 ]; then
  die "--update needs an existing installation at $ETC/panel.json (run the normal installer first)."
fi
if [ "$EXISTING_INSTALL" -eq 1 ]; then
  c_info "Existing installation detected — keeping its port, secret path, host, database and admin account."
  [ -n "${PANEL_PORT:-}" ] || PANEL_PORT="$OLD_PORT"
  [ -n "${PANEL_PATH:-}" ] || PANEL_PATH="$OLD_PATH"
  if [ -z "${PANEL_DOMAIN:-}" ] && [ -n "$OLD_HOST" ] && [[ "$OLD_HOST" =~ [A-Za-z] ]]; then
    PANEL_DOMAIN="$OLD_HOST"
  fi
fi

# ── Install ────────────────────────────────────────────────────────────────────
ask_value() {
  local var="$1" prompt="$2" def="${3:-}" val=""
  if [ -n "${!var:-}" ]; then return; fi
  [ -r /dev/tty ] || die "$var is not set and no terminal is available."
  IFS= read -r -p "$prompt${def:+ [$def]}: " val </dev/tty || true
  printf -v "$var" '%s' "${val:-$def}"
}

# Optional value: empty answer (or no terminal) leaves the variable empty.
ask_optional() {
  local var="$1" prompt="$2" val=""
  if [ -n "${!var:-}" ]; then return; fi
  if [ -r /dev/tty ]; then
    IFS= read -r -p "$prompt: " val </dev/tty || true
  fi
  printf -v "$var" '%s' "$val"
}

ask_secret() {
  local var="$1" prompt="$2" val=""
  if [ -n "${!var:-}" ]; then return; fi
  [ -r /dev/tty ] || die "$var is not set and no terminal is available."
  IFS= read -r -s -p "$prompt: " val </dev/tty || true
  printf '\n' >&2
  printf -v "$var" '%s' "$val"
}

random_path() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-12; }

random_port() {
  local p tries=0
  while [ "$tries" -lt 200 ]; do
    p="$(shuf -i 20000-60000 -n 1)"
    if ! ss -ltnH "sport = :$p" 2>/dev/null | grep -q .; then
      printf '%s' "$p"
      return 0
    fi
    tries=$((tries + 1))
  done
  return 1
}

# Psiphon ConsoleClient from the regionhop release (best effort; returns non-zero on failure).
install_psiphon() {
  local arch tmp bin
  case "$(uname -m)" in
    x86_64|amd64) arch=amd64 ;;
    aarch64|arm64) arch=arm64 ;;
    armv7l) arch=armv7 ;;
    *) return 1 ;;
  esac
  if [ -x "$PSI_DIR/ConsoleClient" ]; then return 0; fi
  tmp="$(mktemp -d)"
  curl -fsSL "https://github.com/freeb5d/regionhop/releases/latest/download/regionhop-linux-${arch}.tar.gz" -o "$tmp/rh.tgz" || { rm -rf "$tmp"; return 1; }
  tar -xzf "$tmp/rh.tgz" -C "$tmp" || { rm -rf "$tmp"; return 1; }
  bin="$(find "$tmp" -type f -name ConsoleClient | head -1)"
  if [ -z "$bin" ]; then rm -rf "$tmp"; return 1; fi
  mkdir -p "$PSI_DIR"
  install -m 755 "$bin" "$PSI_DIR/ConsoleClient"
  rm -rf "$tmp"
}

printf '\n\033[1;36m  WinNet Tunnel — installer\033[0m\n'
printf '  ─────────────────────────────────────────────\n'

# ── Mandatory interactive questions ───────────────────────────────────────────
NEED_ADMIN=1
if [ "$EXISTING_INSTALL" -eq 1 ] && [ -z "${ADMIN_USERNAME:-}" ] && [ -z "${ADMIN_PASSWORD:-}" ]; then
  NEED_ADMIN=0
fi
if [ "$NEED_ADMIN" -eq 1 ]; then
  ask_value ADMIN_USERNAME "Admin username" admin
  if [ -n "${ADMIN_PASSWORD:-}" ]; then
    ADMIN_PASSWORD_CONFIRM="$ADMIN_PASSWORD"
  else
    ask_secret ADMIN_PASSWORD "Admin password (input is hidden)"
    ask_secret ADMIN_PASSWORD_CONFIRM "Confirm admin password"
  fi
  [ -n "$ADMIN_USERNAME" ] || die "Username cannot be empty."
  [[ "$ADMIN_USERNAME" =~ ^[A-Za-z0-9_.-]{3,32}$ ]] || die "Username must be 3-32 English letters, numbers, dot, dash or underscore."
  [ "${#ADMIN_PASSWORD}" -ge 8 ] || die "Password must contain at least 8 characters."
  [ "$ADMIN_PASSWORD" = "$ADMIN_PASSWORD_CONFIRM" ] || die "Password confirmation does not match."
  unset ADMIN_PASSWORD_CONFIRM
else
  c_info "Keeping the existing admin account (use 'winnet-tunnel reset-password' to change its password)."
fi

ask_optional PANEL_PORT "Panel HTTPS port (1-65535, empty = random)"
ask_optional PANEL_PATH "Panel secret path (6-64 letters/numbers, empty = random)"
ask_optional PANEL_DOMAIN "Panel domain (optional; empty = public IP certificate)"

PORT_RANDOM=0
if [ -z "${PANEL_PORT:-}" ]; then
  PANEL_PORT="$(random_port)" || die "Could not find a free random port."
  PORT_RANDOM=1
fi
[[ "$PANEL_PORT" =~ ^[0-9]{1,5}$ ]] || die "Panel port must be a number between 1 and 65535."
PANEL_PORT=$((10#$PANEL_PORT))
{ [ "$PANEL_PORT" -ge 1 ] && [ "$PANEL_PORT" -le 65535 ]; } || die "Panel port must be between 1 and 65535."
case "$PANEL_PORT" in
  22|80|2053|2083|2087|2096|10085) die "Port $PANEL_PORT is reserved for SSH, HTTP/ACME or the tunnel. Choose another panel port." ;;
esac

PATH_RANDOM=0
if [ -z "${PANEL_PATH:-}" ]; then
  PANEL_PATH="$(random_path)"
  PATH_RANDOM=1
fi
PANEL_PATH="${PANEL_PATH#/}"
[[ "$PANEL_PATH" =~ ^[A-Za-z0-9]{6,64}$ ]] || die "Panel path must be 6-64 English letters or numbers (no slash or symbols)."

if [ -n "${PANEL_DOMAIN:-}" ] && ! [[ "$PANEL_DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  die "Invalid panel domain."
fi
PANEL_DOMAIN="${PANEL_DOMAIN:-}"

printf '\n  Username : %s\n  Port     : %s%s\n  Path     : /%s%s\n  Address  : %s\n' \
  "${ADMIN_USERNAME:-(existing admin)}" \
  "$PANEL_PORT" "$([ "$PORT_RANDOM" -eq 1 ] && echo ' (random)')" \
  "$PANEL_PATH" "$([ "$PATH_RANDOM" -eq 1 ] && echo ' (random)')" \
  "${PANEL_DOMAIN:-public IP}"
if [ "$UPDATE_MODE" -eq 1 ]; then
  CONFIRM="y"
elif [ -r /dev/tty ]; then
  IFS= read -r -p "  Continue? [Y/n]: " CONFIRM </dev/tty || CONFIRM="y"
else
  CONFIRM="y"
fi
case "$CONFIRM" in n|N|no|NO) die "Cancelled." ;; esac
printf '\n'

# ── Packages ──────────────────────────────────────────────────────────────────
c_info "Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates git openssl tar unzip postgresql postgresql-contrib iproute2 socat cron coreutils tor >/dev/null
systemctl enable --now cron >/dev/null 2>&1 || true
# Tor runs as WinNet's own winnet-tor unit; the packaged tor service is not used.
systemctl disable --now tor >/dev/null 2>&1 || true

# ── Previous install: stop the panel and remove the legacy Caddy layer ────────
systemctl stop winnet-panel >/dev/null 2>&1 || true
if [ -f /etc/systemd/system/winnet-caddy.service ]; then
  c_info "Removing the legacy Caddy HTTPS layer..."
  systemctl disable --now winnet-caddy >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/winnet-caddy.service /usr/local/bin/caddy /etc/caddy/Caddyfile
  rmdir /etc/caddy 2>/dev/null || true
  rm -rf "$CADDY_STATE"
  systemctl daemon-reload || true
fi

if ss -ltnH "sport = :$PANEL_PORT" 2>/dev/null | grep -q .; then
  die "Panel port $PANEL_PORT is already in use. Stop that service or choose another port."
fi
# ACME HTTP-01 needs public port 80. Refuse to break an existing web server.
if ss -ltnH "sport = :80" 2>/dev/null | grep -q .; then
  if [ -f "$CERT_DIR/fullchain.pem" ] && openssl x509 -in "$CERT_DIR/fullchain.pem" -noout -checkend 3600 >/dev/null 2>&1; then
    c_warn "Port 80 is in use, but a valid existing certificate was found; no new ACME request unless it is needed."
  else
    die "Port 80 is already in use. ACME certificate validation needs it; stop the existing web server first."
  fi
fi

# ── Node.js >= 20 ─────────────────────────────────────────────────────────────
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  c_info "Installing Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
c_ok "Node $(node -v)"

# ── Xray-core ─────────────────────────────────────────────────────────────────
mkdir -p "$ETC"
if [ ! -x /usr/local/bin/xray ]; then
  c_info "Installing Xray-core..."
  bash -c "$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install >/dev/null 2>&1 \
    || die "Xray installation failed."
  touch "$XRAY_MARK"
fi
# The official Xray service is not used; WinNet runs its own winnet-xray unit.
systemctl disable --now xray >/dev/null 2>&1 || true
c_ok "$(/usr/local/bin/xray version | head -1)"

# ── Psiphon (regionhop ConsoleClient) ─────────────────────────────────────────
if install_psiphon; then
  c_ok "Psiphon ConsoleClient ready ($PSI_DIR/ConsoleClient)"
else
  c_warn "Psiphon ConsoleClient could not be downloaded. Put it at $PSI_DIR/ConsoleClient manually; Psiphon exits will not start until then."
fi

# ── PostgreSQL ─────────────────────────────────────────────────────────────────
systemctl enable --now postgresql >/dev/null 2>&1
mkdir -p "$ETC" "$ETC/tls"
if [ -f "$ETC/db.pass" ]; then
  DB_PASS="$(cat "$ETC/db.pass")"
else
  DB_PASS="$(openssl rand -hex 16)"
  printf '%s' "$DB_PASS" > "$ETC/db.pass"
  chmod 600 "$ETC/db.pass"
fi
sudo -u postgres psql -qtc "select 1 from pg_roles where rolname='winnet'" | grep -q 1 \
  && sudo -u postgres psql -qc "alter role winnet with password '$DB_PASS'" >/dev/null \
  || sudo -u postgres psql -qc "create role winnet login password '$DB_PASS'" >/dev/null
sudo -u postgres psql -qtc "select 1 from pg_database where datname='winnet'" | grep -q 1 \
  || sudo -u postgres createdb -O winnet winnet
c_ok "Database ready"

# Origin certificate for the reverse tunnel. Cloudflare/Arvan must use SSL "Full"
# (not "Full strict") with this self-signed origin certificate.
if [ ! -f "$ETC/tls/cert.pem" ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
    -subj "/CN=winnet-tunnel" -keyout "$ETC/tls/key.pem" -out "$ETC/tls/cert.pem" >/dev/null 2>&1
  chmod 600 "$ETC/tls/key.pem"
fi

# ── Source: prefer the local repository when install.sh is run from it ──────────
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" 2>/dev/null && pwd || true)"
LOCAL_SOURCE=0
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/package.json" ] && [ -d "$SCRIPT_DIR/src/app" ]; then
  LOCAL_SOURCE=1
fi

if [ "$LOCAL_SOURCE" -eq 1 ]; then
  c_info "Installing from local source: $SCRIPT_DIR"
  if [ "$SCRIPT_DIR" != "$APP" ]; then
    rm -rf "$APP"
    mkdir -p "$APP"
    tar -C "$SCRIPT_DIR" \
      --exclude='./node_modules' --exclude='./.next' --exclude='./.env' \
      --exclude='./.env.local' --exclude='./.env.production' \
      -cf - . | tar -C "$APP" -xf -
  fi
else
  c_info "Downloading source from GitHub..."
  if [ -d "$APP/.git" ]; then
    git -C "$APP" fetch -q origin "$BRANCH"
    git -C "$APP" reset -q --hard "origin/$BRANCH"
  else
    rm -rf "$APP"
    git clone -q --depth 1 -b "$BRANCH" "$REPO" "$APP"
  fi
fi
[ -f "$APP/server.mjs" ] || die "server.mjs is missing from the source. Add it to the project root and run the installer again."

# Keep a copy of the installer on the system so `winnet-tunnel uninstall` works later.
mkdir -p "$SHARE"
if [ -f "${BASH_SOURCE[0]}" ] && [ "$LOCAL_SOURCE" -eq 1 ]; then
  install -m 755 "${BASH_SOURCE[0]}" "$SHARE/install.sh"
else
  curl -fsSL "$RAW_URL/$BRANCH/install.sh" -o "$SHARE/install.sh" && chmod 755 "$SHARE/install.sh" \
    || c_warn "Could not store installer copy; uninstall will use the GitHub version."
fi

SERVER_IP="$(curl -fsS4 -m 8 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
[ -n "$SERVER_IP" ] || die "Could not determine the public IPv4 address."
HOST="${PANEL_DOMAIN:-$SERVER_IP}"

cat > "$APP/.env" <<EOF
DATABASE_URL=postgresql://winnet:${DB_PASS}@127.0.0.1:5432/winnet
WINNET_DIR=$ETC
PANEL_PORT=$PANEL_PORT
COOKIE_SECURE=1
NODE_ENV=production
EOF
chmod 600 "$APP/.env"

c_info "Building the panel (this may take a few minutes)..."
cd "$APP"
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund >/dev/null 2>&1 || npm install --no-audit --no-fund >/dev/null 2>&1
else
  npm install --no-audit --no-fund >/dev/null 2>&1
fi
npm run build >/tmp/winnet-build.log 2>&1 || { tail -40 /tmp/winnet-build.log; die "Panel build failed."; }
c_ok "Panel built"

if [ "$NEED_ADMIN" -eq 1 ]; then
  node scripts/admin.mjs set "$ADMIN_USERNAME" "$ADMIN_PASSWORD" >/dev/null
  unset ADMIN_PASSWORD
  c_ok "Admin account created"
else
  c_ok "Existing admin account kept"
fi

# ── Firewall ──────────────────────────────────────────────────────────────────
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  # Remember whether port 80 was already allowed before WinNet (uninstall keeps it then).
  if [ ! -f "$UFW80_STATE" ]; then
    if ufw status 2>/dev/null | grep -Eq '^80/tcp[[:space:]]+ALLOW'; then
      echo preexisting > "$UFW80_STATE"
    else
      echo added > "$UFW80_STATE"
    fi
  fi
  ufw allow "$PANEL_PORT"/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
fi

# ── Trusted certificate (acme.sh, Let's Encrypt) ──────────────────────────────
mkdir -p "$CERT_DIR"
chmod 700 "$CERT_DIR"

cert_ok() {
  local f="$CERT_DIR/fullchain.pem"
  [ -f "$f" ] && [ -f "$CERT_DIR/key.pem" ] && [ -d "$ACME_HOME/${HOST}_ecc" ] || return 1
  openssl x509 -in "$f" -noout -checkend 3600 >/dev/null 2>&1 || return 1
  if is_ip "$HOST"; then
    openssl x509 -in "$f" -noout -checkip "$HOST" 2>/dev/null | grep -q 'does match'
  else
    openssl x509 -in "$f" -noout -checkhost "$HOST" 2>/dev/null | grep -q 'does match'
  fi
}

TRUSTED=1
if cert_ok; then
  c_ok "Existing trusted certificate for $HOST is still valid"
else
  if [ ! -x "$ACME" ]; then
    c_info "Installing acme.sh..."
    curl -fsSL https://get.acme.sh | HOME=/root sh >/dev/null 2>&1 || true
    [ -x "$ACME" ] || die "acme.sh installation failed. Check the server's internet access."
    touch "$ACME_MARK"
  fi
  acme --set-default-ca --server letsencrypt >/dev/null 2>&1 || true
  (crontab -l 2>/dev/null | grep -q 'acme.sh') || acme --install-cronjob >/dev/null 2>&1 || true

  PROFILE=""
  is_ip "$HOST" && PROFILE="--certificate-profile shortlived --days 3"

  c_info "Requesting a trusted certificate for $HOST (Let's Encrypt, HTTP-01 on port 80)..."
  # shellcheck disable=SC2086
  if acme --issue --server letsencrypt -d "$HOST" --standalone --keylength ec-256 $PROFILE --force >/tmp/winnet-acme.log 2>&1 \
     && acme --install-cert --ecc -d "$HOST" \
          --fullchain-file "$CERT_DIR/fullchain.pem" --key-file "$CERT_DIR/key.pem" \
          --reloadcmd "chmod 600 $CERT_DIR/key.pem" >>/tmp/winnet-acme.log 2>&1; then
    chmod 600 "$CERT_DIR/key.pem"
    c_ok "Trusted certificate issued"
  else
    c_warn "Certificate request failed. Last log lines:"
    tail -20 /tmp/winnet-acme.log || true
    if [ "${PANEL_INSECURE:-0}" = "1" ]; then
      c_warn "PANEL_INSECURE=1: using an explicitly requested self-signed certificate."
      if is_ip "$HOST"; then SAN="IP:$HOST"; else SAN="DNS:$HOST"; fi
      openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 825 \
        -subj "/CN=$HOST" -addext "subjectAltName=$SAN" \
        -keyout "$CERT_DIR/key.pem" -out "$CERT_DIR/fullchain.pem" >/dev/null 2>&1
      chmod 600 "$CERT_DIR/key.pem"
      TRUSTED=0
    else
      die "Could not obtain a trusted certificate. Public port 80 must be open and reachable (check the cloud firewall/NAT); for a domain, its DNS must point to this server. No silent self-signed fallback was used."
    fi
  fi
fi

# ── Panel configuration ───────────────────────────────────────────────────────
cat > "$ETC/panel.json" <<EOF
{
  "port": $PANEL_PORT,
  "path": "$PANEL_PATH",
  "host": "$HOST"
}
EOF
chmod 600 "$ETC/panel.json"

# ── systemd ───────────────────────────────────────────────────────────────────
cat > /etc/systemd/system/winnet-panel.service <<EOF
[Unit]
Description=WinNet Tunnel panel (HTTPS)
After=network.target postgresql.service
[Service]
WorkingDirectory=$APP
EnvironmentFile=$APP/.env
ExecStart=/usr/bin/env node server.mjs
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
EOF

# winnet-xray is intentionally not enabled here: it needs a generated config first.
cat > /etc/systemd/system/winnet-xray.service <<EOF
[Unit]
Description=WinNet Xray (tunnel)
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/usr/local/bin/xray run -c $ETC/xray.json
Restart=always
RestartSec=3
LimitNOFILE=1048576
[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable winnet-panel >/dev/null 2>&1
systemctl restart winnet-panel

# ── Verify HTTPS through the secret path ───────────────────────────────────────
c_info "Waiting for the panel..."
PANEL_OK=0
CURL_TLS=""
[ "$TRUSTED" -eq 1 ] || CURL_TLS="-k"
for _ in $(seq 1 40); do
  # shellcheck disable=SC2086
  CODE="$(curl --noproxy '*' $CURL_TLS -sS -o /dev/null -w '%{http_code}' --max-time 5 \
    --resolve "${HOST}:${PANEL_PORT}:127.0.0.1" "https://${HOST}:${PANEL_PORT}/${PANEL_PATH}" 2>/dev/null || true)"
  case "$CODE" in 200|302|307) PANEL_OK=1; break ;; esac
  sleep 2
done
if [ "$PANEL_OK" -ne 1 ]; then
  c_warn "The panel did not answer. Recent logs:"
  journalctl -u winnet-panel -n 30 --no-pager || true
  die "Panel HTTPS check failed."
fi
c_ok "HTTPS panel is ready"

# ── CLI ───────────────────────────────────────────────────────────────────────
cat > /usr/local/bin/winnet-tunnel <<'EOF'
#!/usr/bin/env bash
APP=/opt/winnet-panel
ETC=/etc/winnet-tunnel
SHARE=/usr/local/share/winnet-tunnel
RAW_URL="https://raw.githubusercontent.com/WinNet2/winnet-tunnel/main/install.sh"
panel_url() {
  node -e 'const c=JSON.parse(require("fs").readFileSync("/etc/winnet-tunnel/panel.json","utf8"));console.log("https://"+c.host+":"+c.port+(c.path?"/"+c.path:""))' 2>/dev/null
}
case "${1:-info}" in
  info)    systemctl is-active winnet-panel winnet-xray; echo "Panel: $(panel_url)" ;;
  restart) systemctl restart winnet-panel; systemctl restart winnet-xray 2>/dev/null; echo restarted ;;
  logs)    journalctl -u winnet-panel -u winnet-xray -n 120 --no-pager ;;
  reset-password)
    read -r -p "username [admin]: " u
    read -r -s -p "new password: " p; echo
    cd "$APP" && node scripts/admin.mjs set "${u:-admin}" "$p" ;;
  update)
    exec bash <(curl -fsSL "$RAW_URL") --update ;;
  uninstall)
    if [ -f "$SHARE/install.sh" ]; then
      exec bash "$SHARE/install.sh" --uninstall "${@:2}"
    else
      exec bash <(curl -fsSL "$RAW_URL") --uninstall "${@:2}"
    fi ;;
  *) echo "winnet-tunnel info | restart | logs | reset-password | update | uninstall" ;;
esac
EOF
chmod +x /usr/local/bin/winnet-tunnel

printf '\n'
c_ok "WinNet Tunnel installed successfully."
echo "   Panel : https://${HOST}:${PANEL_PORT}/${PANEL_PATH}"
if [ "$NEED_ADMIN" -eq 1 ]; then echo "   User  : ${ADMIN_USERNAME}"; else echo "   User  : (existing admin kept)"; fi
[ "$TRUSTED" -eq 1 ] || c_warn "Self-signed certificate in use (PANEL_INSECURE=1); the browser will show a warning."
echo "   Next  : open the panel, choose Iran/Foreign role, then configure the tunnel."
echo "   CLI   : winnet-tunnel info | restart | logs | reset-password | update | uninstall"
