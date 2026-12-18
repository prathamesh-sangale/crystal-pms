#!/usr/bin/env bash
# Installed on the VPS as /usr/local/sbin/pms-deploy.sh (root-owned, mode 755 — it runs as root, so
# the `pms` user must never be able to edit it). Also the forced command of the GitHub Actions deploy
# key (authorized_keys: command="/usr/local/sbin/pms-deploy.sh",no-pty,...), so that key can do
# exactly this and nothing else.
#
# The code arrives as a .tar.gz on stdin (`git archive` of the commit to deploy), so the server needs
# no GitHub access at all:
#     git archive --format=tar.gz HEAD | ssh -i <deploy key> root@<vps> deploy
#
# What it does: unpack -> keep a copy of the current build -> npm ci (only when package-lock.json
# changed) -> build shared + api + web -> swap the web build in -> restart pms-api -> health check.
# If the build or the health check fails, the previous build is put back and the service restarted.
#
# Deliberately NOT touched: /etc/pms/pms.env (settings), apps/api/credentials/ (Google service
# account file, git-ignored), node_modules (reused unless the lockfile changed).
set -euo pipefail

# The box is shared (~20 apps) and already swapping, so the whole deploy runs inside a memory-capped
# systemd scope: if a build ever balloons, the kernel kills the build, not somebody else's app.
# stdin (the package) passes straight through.
if [ -z "${PMS_DEPLOY_SCOPED:-}" ] && command -v systemd-run >/dev/null 2>&1; then
  exec systemd-run --scope --quiet -p MemoryMax=4G -p MemorySwapMax=0 env PMS_DEPLOY_SCOPED=1 "$0" "$@"
fi

APP_DIR=/home/pms/app
APP_USER=pms
# The pms user's own Node 22 (supabase-js needs 22+; /usr/bin/node is 20 and shared by every other
# app on this box). Keep in step with ExecStart in pms-api.service.
NODE_BIN=/home/pms/.nvm/versions/node/v22.23.5/bin
SERVICE=pms-api
ENV_FILE=/etc/pms/pms.env
LOG=/var/log/pms-deploy.log
STATE=/var/lib/pms-deploy
LOCK=/var/lock/pms-deploy.lock

# Take the package off stdin before anything else touches it.
PKG=""
if [ ! -t 0 ]; then
  PKG=$(mktemp /tmp/pms-pkg.XXXXXX)
  cat > "$PKG"
  [ -s "$PKG" ] || { rm -f "$PKG"; PKG=""; }
fi
trap '[ -n "$PKG" ] && rm -f "$PKG"' EXIT
[ -n "$PKG" ] || { echo "no code package on stdin — nothing to deploy (git archive --format=tar.gz HEAD | ssh root@vps deploy)" >&2; exit 1; }

install -d -m 755 "$STATE"
exec >>"$LOG" 2>&1
echo "=== deploy $(date -Is) ==="

# The box runs ~20 other apps: never run two PMS builds at once.
exec 9>"$LOCK"
flock -n 9 || { echo "another PMS deploy is running — stopping"; exit 1; }

PORT=$(grep -E '^PORT=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"' || true)
PORT=${PORT:-4020}

STAGE=$(mktemp -d)
# rsync -a copies this folder's own mode onto $APP_DIR. mktemp makes it 700, which would lock nginx
# (www-data) out of /home/pms/app/apps/web/dist. 751 = pms full, group read, everyone else may only
# pass through to a path they already know.
chmod 751 "$STAGE"
trap '[ -n "$PKG" ] && rm -f "$PKG"; rm -rf "$STAGE"' EXIT
tar -xzf "$PKG" -C "$STAGE"
[ -f "$STAGE/package.json" ] && [ -f "$STAGE/apps/api/package.json" ] || { echo "package is not the PMS code — refusing"; exit 1; }
echo "package sha256 $(sha256sum "$PKG" | cut -c1-12)"

# Keep what is live now, so a bad deploy can be undone.
PREV="$STATE/prev-build.tgz"
BUILT=()
for d in apps/api/dist apps/web/dist packages/shared/dist; do [ -d "$APP_DIR/$d" ] && BUILT+=("$d"); done
if [ ${#BUILT[@]} -gt 0 ]; then tar -czf "$PREV" -C "$APP_DIR" "${BUILT[@]}"; else rm -f "$PREV"; fi

rollback() {
  echo "ROLLING BACK to the previous build"
  if [ -f "$PREV" ]; then
    rm -rf "$APP_DIR/apps/api/dist" "$APP_DIR/apps/web/dist" "$APP_DIR/packages/shared/dist" "$APP_DIR/apps/web/dist-next"
    tar -xzf "$PREV" -C "$APP_DIR"
    chown -R "$APP_USER:$APP_USER" "$APP_DIR/apps/api/dist" "$APP_DIR/apps/web/dist" "$APP_DIR/packages/shared/dist" 2>/dev/null || true
    systemctl restart "$SERVICE" || true
    for _ in $(seq 1 30); do
      if curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/api/health"; then echo "rolled back — previous build is healthy"; return 0; fi
      sleep 2
    done
    echo "ROLLBACK DID NOT COME UP HEALTHY — check: journalctl -u $SERVICE -n 50"
  else
    echo "no previous build was kept — nothing to roll back to"
  fi
}

# Unpack over the app directory. Build output, installed packages and the Google credentials file are
# not in the package, so they are excluded (otherwise --delete would remove them).
rsync -a --delete --chown="$APP_USER:$APP_USER" \
  --exclude node_modules --exclude dist --exclude dist-next \
  --exclude '*.tsbuildinfo' --exclude .git --exclude .lockhash --exclude 'apps/api/credentials' \
  "$STAGE"/ "$APP_DIR"/
echo "code unpacked"

build() {
  # NOTE: `set -e` does NOT apply inside a function that is called from `if !`, so every step below
  # ends in `|| return 1` — otherwise a failed step is silently ignored and the deploy "succeeds".
  cd "$APP_DIR" || return 1
  # Build as the pms user with ITS OWN home and npm cache, never root's (shared with other apps).
  # NODE_ENV must stay UNSET here: Vite keeps an externally set NODE_ENV, so "development" would
  # produce a development bundle and "production" would make npm ci skip the build tools.
  # Heap: inside the memory-capped scope Node defaults to ~1.5 GB, which tsc needs more than.
  local AS_PMS=(sudo -u "$APP_USER" env -u NODE_ENV "HOME=/home/$APP_USER" "PATH=$NODE_BIN:/usr/local/bin:/usr/bin:/bin"
                "npm_config_cache=/home/$APP_USER/.npm" npm_config_update_notifier=false NODE_OPTIONS=--max-old-space-size=2560)
  local LOCKHASH; LOCKHASH=$(sha256sum package-lock.json | cut -d' ' -f1) || return 1
  if [ ! -d node_modules ] || [ "$(cat .lockhash 2>/dev/null || true)" != "$LOCKHASH" ]; then
    echo "installing packages (package-lock.json changed)"
    "${AS_PMS[@]}" nice -n 10 npm ci --include=dev --no-audit --no-fund || return 1
    printf '%s' "$LOCKHASH" | sudo -u "$APP_USER" tee .lockhash >/dev/null || return 1
  else
    echo "packages unchanged — skipping npm ci"
  fi
  "${AS_PMS[@]}" npm run tokens || return 1
  # --force: `tsc -b` decides "up to date" from file timestamps, and `git archive` stamps every file with
  # the commit time — so a redeploy of an older commit (or a quick follow-up) could silently reuse the
  # previous build output. Forcing costs seconds and removes that whole class of stale deploys.
  "${AS_PMS[@]}" nice -n 10 npm run build -w @pms/shared -- --force || return 1
  "${AS_PMS[@]}" nice -n 10 npm run build -w @pms/api -- --force || return 1
  # The web build goes into dist-next and is swapped in only once everything has built, so visitors
  # never see a half-written site.
  rm -rf apps/web/dist-next
  "${AS_PMS[@]}" nice -n 10 npm run build -w @pms/web -- --outDir dist-next --emptyOutDir || return 1
  [ -f apps/web/dist-next/index.html ] || { echo "web build produced no index.html"; return 1; }
  [ -f apps/api/dist/src/server.js ] || { echo "api build produced no dist/src/server.js"; return 1; }
  rm -rf apps/web/dist && mv apps/web/dist-next apps/web/dist || return 1
}

if ! build; then echo "BUILD FAILED"; rollback; exit 1; fi

systemctl restart "$SERVICE"
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/api/health"; then
    echo "healthy — deployed $(date -Is)"
    exit 0
  fi
  sleep 2
done
echo "UNHEALTHY after restart"
rollback
exit 1
