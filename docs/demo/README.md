# Demo for the proof of concept

Runs the web app on this computer with fictional data. Nothing is sent to WhatsApp: the demo uses its own database and Redis database, a fake Meta token, and no worker.

## Prepare once

```bash
docker compose up -d postgres redis
docker exec whatsapp_gateway_self-postgres-1 psql -U postgres -c "CREATE DATABASE whatsapp_gateway_demo"
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway_demo npm run db:migrate
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway_demo npm run db:seed:dev
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway_demo npm run db:seed:demo
```

`db:seed:demo` can run again before each demo: it replaces the demo campaigns and conversations, so read marks and owners start fresh.

## Start

Two terminals. Use the database and Redis URLs of your `.env`, with the database name `whatsapp_gateway_demo` and Redis database `1`.

```bash
# 1. API, never with the real Meta token
DATABASE_URL=…/whatsapp_gateway_demo REDIS_URL=redis://localhost:6379/1 WHATSAPP_ACCESS_TOKEN=demo-not-a-token \
  WHATSAPP_SENDER_ID=<the ID db:seed:dev printed> node --env-file=.env --import tsx src/api/main.ts

# 2. Web app
cd apps/web && DEV_LOGIN=1 npx next dev -p 3001 -H 127.0.0.1
```

Open http://127.0.0.1:3001/dev-login. It signs in as "Admin Demo".

**Do not start the worker** (`npm run start:worker`) with the demo database: the phone numbers are made up.

## What to show

1. **Dashboard:** messages sent, delivery and read rates, replies, conversations waiting, and results per campaign.
2. **Percakapan:** the tabs (unassigned, mine, waiting, resolved); open Agus Pratama, take it, and resolve it. Replies are accepted and queued, but without the worker they stay queued.
3. **Campaign:** the list with status chips, then "Pengingat Jadwal Sesi Pembukaan" for its delivery report and CSV download.
4. **Daftar peserta:** upload `docs/demo/peserta-contoh.csv`. The preview shows valid rows, a number written with dashes, and an invalid number.
5. **Kontak, Segment, Katalog template, Tim:** participants, saved audiences, approved templates, and roles.

## Screenshots

`docs/demo/screenshots/` holds each page at 1280 px wide, made from this data.
