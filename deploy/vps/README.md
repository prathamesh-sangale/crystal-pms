# Running PMS on the VPS

PMS runs on the shared company VPS (`2.25.173.238`) at **https://pms.crystalgrp.xyz**, set up like OMS and TMS. Supabase, Google Drive/Sheets and OMS stay where they are — nothing about the data moves, only the machine that runs the code.

```
browser ──https──► nginx (pms.crystalgrp.xyz)
                     ├─ /            static web build   /home/pms/app/apps/web/dist
                     └─ /api/*  ──►  pms-api (Fastify, 127.0.0.1:4020, user "pms", Node 22)
                                        └─► Supabase · Google Drive/Sheets · OMS API · SMTP
```

| Thing | Where |
|---|---|
| Code + build | `/home/pms/app` (owner `pms`) — **not** a git checkout; deploys arrive as a package |
| Service | `pms-api.service` (`systemctl status pms-api`, `journalctl -u pms-api -f`) |
| Settings / secrets | `/etc/pms/pms.env` (root:pms, 640) — template: [`pms.env.example`](pms.env.example) |
| Google credentials | `/home/pms/app/apps/api/credentials/google-service-account.json` (the deploy script never touches it) |
| nginx site | `/etc/nginx/sites-available/pms` — source: [`nginx-pms.conf`](nginx-pms.conf) |
| Deploy script | `/usr/local/sbin/pms-deploy.sh` (root-owned) — source: [`deploy.sh`](deploy.sh); log `/var/log/pms-deploy.log` |
| Node | the `pms` user's own nvm Node 22 (`/usr/bin/node` is 20 and shared by every other app; supabase-js needs 22) |

## Deploying

```sh
# from a checkout of the commit to deploy (on Windows add: -c core.autocrlf=false)
git archive --format=tar.gz HEAD | ssh root@2.25.173.238 /usr/local/sbin/pms-deploy.sh
```

[`deploy.sh`](deploy.sh) unpacks the package over `/home/pms/app`, runs `npm ci` only when `package-lock.json` changed, force-rebuilds shared + api + web, swaps the web build in, restarts `pms-api`, and waits for `/api/health`. If the build fails or the service does not come up, it puts the previous build back and exits non-zero. The whole run is capped at 4 GB of memory (the box is shared and already swapping) and refuses to run twice at once.

**Automatic deploys on push** ([`.github/workflows/deploy-vps.yml`](../../.github/workflows/deploy-vps.yml)): the job does nothing until the repo has the secret `VPS_SSH_KEY` and the variable `VPS_HOST` (`2.25.173.238`), so it is safe in any remote that is not set up. To switch it on:

1. Make a key pair for it and add the public half to `/root/.ssh/authorized_keys` **locked to the deploy script**, exactly like OMS and TMS:
   `command="/usr/local/sbin/pms-deploy.sh",no-port-forwarding,no-agent-forwarding,no-pty,no-X11-forwarding ssh-ed25519 AAAA… pms-actions`
2. In the GitHub repo: Settings → Secrets and variables → Actions → secret `VPS_SSH_KEY` = the private key; variable `VPS_HOST` = `2.25.173.238` (optionally `VPS_HOST_KEY` = the server's `ssh-ed25519` host-key line, to avoid trusting the first connection blindly).
3. Delete the private key from wherever it was generated.

## One-time setup (already done — kept so it can be repeated)

1. `pms` user with its own Node 22 (nvm); `/home/pms/app` owned by it; `/etc/pms/pms.env` from `pms.env.example` (root:pms 640); the Google credentials file in `apps/api/credentials/`.
2. `install -m 755 deploy/vps/deploy.sh /usr/local/sbin/pms-deploy.sh`
3. `install -m 644 deploy/vps/pms-api.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now pms-api`
4. `install -m 644 deploy/vps/nginx-pms.conf /etc/nginx/sites-available/pms`, symlink into `sites-enabled`, `nginx -t && systemctl reload nginx`
5. **DNS** (GoDaddy, where `crystalgrp.xyz` is managed): add an `A` record, name `pms`, value `2.25.173.238`.
6. Once the name resolves: `certbot --nginx -d pms.crystalgrp.xyz` (adds the 443 block and the redirect). After this nginx-pms.conf in the repo is the *starting point*, not a copy of the live file — edit the live one in place.

## Switching over from Vercel

PMS has no Google sign-in, so nothing to change at Google. Everyone logs in again on the new address (the session lives in the browser, per address).

Vercel stays up untouched until the end — both copies use the same Supabase, so running side by side is safe **except for the legacy gate-sync**, which writes to the shared ledger / IMS sheets. Those switches must be on in exactly one PMS at a time:

1. Check the VPS copy end to end at `https://pms.crystalgrp.xyz` (login, Live board, a gate entry on a test container, photo upload, an export) with the `LEGACY_*` lines **unset** in `/etc/pms/pms.env`.
2. Tell users the new address.
3. On Vercel, switch the sync off (remove `LEGACY_SYNC_ENABLED`, `LEGACY_IMS_WRITE`, `LEGACY_AUTOCLOSE`, `LEGACY_IMPORT`) and redeploy.
4. On the VPS, add them to `/etc/pms/pms.env` — `LEGACY_SYNC_ENABLED=true`, `LEGACY_SYNC_SINCE=2026-11-26T05:29:10.760Z`, `LEGACY_IMS_WRITE=true`, `LEGACY_AUTOCLOSE=true`, `LEGACY_AUTOCLOSE_URL=<main portal URL>`, `LEGACY_IMPORT=true`, `LEGACY_IMPORT_SINCE=2026-11-26T05:29:10.760Z` — then `systemctl restart pms-api`. (Vercel's values cannot be read back — they are write-only there — so the since-times come from the 2026-11-26 switch-on record and the auto-close URL must be supplied by whoever owns the main portal.)
5. Anything entered between 3 and 4 is picked up by the app's catch-up (`POST /api/v2/legacy-sync/catch-up`, or the sync status panel).
6. Keep the Vercel project for about a week as the fallback, then pause it.

**Rollback** to Vercel: point users back at the Vercel address, and move the sync switches back with the same two-step order (off on the VPS first, then on in Vercel).

## Checking it

```sh
curl -s https://pms.crystalgrp.xyz/api/health                      # {"ok":true,"service":"crystal-pms"}
systemctl status pms-api --no-pager ; journalctl -u pms-api -n 50
tail -n 40 /var/log/pms-deploy.log
nginx -t && tail /var/log/nginx/error.log
```

## Things this setup learned the hard way

- **`X-Forwarded-For` must be overwritten, not appended** (`proxy_set_header X-Forwarded-For $remote_addr`). The API trusts the header for the visitor's IP; appending lets a visitor choose their own and dodge the login and email-code limits.
- **`/home/pms/app` must stay traversable (751) for nginx.** `rsync -a` copies the staging folder's mode onto it; the script stages at 751.
- **`tsc -b` trusts file timestamps, and `git archive` stamps every file with the commit time**, so the script forces a full rebuild (`--force`) on every deploy.
- **`set -e` does not apply inside a function called from `if !`**, so every build step ends in `|| return 1`.
- **The build output is `dist/src/server.js`** (tsc keeps the `src/` folder), not `dist/server.js`.
- Inside the memory-capped scope Node's default heap is about 1.5 GB, too small for `tsc`; the script sets 2.5 GB.
