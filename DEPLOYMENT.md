# Deployment — moving from Vercel to the company VPS

PMS runs on **Vercel** today and is being moved to the shared company VPS (`2.25.173.238`) at **https://pms.crystalgrp.xyz**, set up the same way as OMS and TMS. The VPS files, the one-time setup and the cut-over steps are in [`deploy/vps/README.md`](deploy/vps/README.md).

## Why the move needs no data migration and no code changes

- **All real data lives in Supabase** — a separate, independently-hosted Postgres project (`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`). Neither Vercel nor the VPS stores anything; both just talk to the same project over the network.
- **Uploaded files (photos, PDFs) live in Google Drive**, and the **Google Sheets integrations** (PMS export, IMS lookup, the legacy gate ledger) use the same service account. Also independent of where the app runs.
- **The API has zero Vercel-specific logic.** `api/[...path].ts` (the only Vercel-specific file) is a thin wrapper that hands requests to `apps/api/src/app.ts`'s `buildApp()`. `apps/api/src/server.ts` runs that same app as a plain, long-running Node/Fastify server — which is what the VPS runs.
- **The rate limiter is Supabase-backed**, not in-memory (`SupabaseRateLimitStore`), so behaviour doesn't depend on how many instances run or where.

## How it is built and run (anywhere that isn't Vercel)

```
npm run tokens
npm run build -w @pms/shared
npm run build -w @pms/api      # -> apps/api/dist/src/server.js   (tsc keeps the src/ folder)
npm run build -w @pms/web      # -> apps/web/dist  (static files)
```

- The API is **one long-lived process**: `npm run start -w @pms/api`, i.e. `node dist/src/server.js`, listening on `PORT`.
- The web app is **static files** served by a web server, which also forwards `/api/*` to the API and falls back to `index.html` for every other path (what `vercel.json` does on Vercel). It must also send the security headers `vercel.json` sets.
- Settings are environment variables — `apps/api/.env.example` lists them all. On the VPS they live in `/etc/pms/pms.env` (see `deploy/vps/pms.env.example`).

## Things that are different from Vercel

- **The proxy must overwrite `X-Forwarded-For`.** The API trusts that header for the visitor's IP (login and email-code throttling, the action log). Vercel's edge overwrites it; nginx has to be told to (`proxy_set_header X-Forwarded-For $remote_addr`) — `deploy/vps/nginx-pms.conf` does.
- **Google credentials come from a file.** `GOOGLE_SERVICE_ACCOUNT_JSON` (a Vercel workaround for having no disk) is not needed on the VPS: `apps/api/credentials/google-service-account.json` is read directly. The deploy script never touches that file.
- **The legacy gate-sync must be on in only one place.** `LEGACY_SYNC_*`, `LEGACY_IMPORT*`, `LEGACY_IMS_WRITE` and `LEGACY_AUTOCLOSE` write to shared sheets. While Vercel and the VPS both run, keep them off on the VPS and switch them over together (see the VPS README).
- **Node 22.** `@supabase/supabase-js` needs Node 22+. The VPS's shared system Node is 20, so the `pms` user has its own Node 22 (nvm) and the service points at it.
