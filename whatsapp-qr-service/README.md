# Delta WhatsApp QR Connect Service

Panel/CRM থেকে **QR স্ক্যান করে WhatsApp Business নম্বর যুক্ত করা**, status দেখা, incoming message পাওয়া এবং message পাঠানোর backend microservice (Node.js + Express + Socket.IO + Baileys)।

> ⚠️ **গুরুত্বপূর্ণ:** Official WhatsApp Cloud API-তে QR linking হয় না (সেখানে Meta Business Manager + Phone Number ID লাগে)। QR দিয়ে যুক্ত করতে Baileys ব্যবহার করা হয়েছে — এটি unofficial library। Account ban-এর ঝুঁকি এড়াতে:
> - dedicated VPS/IP ব্যবহার করুন, এক IP থেকে অনেক নম্বর চালাবেন না
> - rate-limit মেনে চলুন (এই service-এ প্রতি IP 120 req/min সীমা আছে)
> - `sessions/` ফোল্ডার (auth creds) নিরাপদে backup রাখুন
> - **Vercel-এর মতো serverless-এ চলবে না** — VPS / Render / Railway / Docker-এ host করুন

---

## দ্রুত শুরু (Local / VPS)

> দরকার: **Node.js 22+** (Baileys 7-এর dependency Node 22 চায়) — অথবা Docker ব্যবহার করুন।

```bash
cd delta-whatsapp-qr-service
npm install
cp .env.example .env     # WA_API_KEY ও CORS_ORIGIN বসান
WA_API_KEY=আপনার-গোপন-key node server.js
# অথবা .env অনুযায়ী:  npm start
```

পরীক্ষা: `curl http://localhost:4001/health` → `{ok:true,...}`

## Docker দিয়ে (সবচেয়ে সহজ VPS deploy)

```bash
cd delta-whatsapp-qr-service
export WA_API_KEY=আপনার-গোপন-key
export CORS_ORIGIN=https://আপনার-panel-domain
docker compose up -d --build
docker logs -f delta-whatsapp-qr
```

## Panel-এ যুক্ত করা (কোনো code change লাগবে না)

1. Panel খুলুন → **Help** page → “📱 WhatsApp Business QR Connect” card
2. **Service URL** দিন (যেমন `http://localhost:4001` অথবা VPS-এর `https://wa.example.com:4001`)
3. **API Key** দিন (server-এর `WA_API_KEY`-এর সমান)
4. **Tenant ID** — default `delta-main` (প্রতি operator/reseller-এর জন্য আলাদা tenant দিলে আলাদা session হবে)
5. **QR Connect** button → QR আসলে ফোনের WhatsApp → **Linked Devices → Link a Device** দিয়ে স্ক্যান করুন
6. Connected হলে একই card থেকে test message পাঠাতে পারবেন

Settings browser-এ save থাকে (localStorage)। Socket.IO থাকলে realtime update আসবে, না থাকলে panel auto-polling করবে।

---

## API

সব `/api/*` route-এ header লাগবে: `x-api-key: <WA_API_KEY>`

| Method | Endpoint | Body / Header | Response |
|---|---|---|---|
| GET | `/health` | — (public) | `{ok, service, sessions:[{tenantId,status,user}]}` |
| POST | `/api/whatsapp/connect` | `{tenantId}` | `{status, qrDataUrl, user}` — QR তৈরি/ফেরত দেয় |
| GET | `/api/whatsapp/status/:tenantId` | — | `{status, qrDataUrl, user}` (session না থাকলে `idle`) |
| POST | `/api/whatsapp/send` | `{tenantId, phone, message}` | `{ok:true, jid, id}` |
| POST | `/api/whatsapp/disconnect` | `{tenantId}` | `{ok:true, status:'logged_out'}` (creds মুছে যায়) |

Status values: `idle` · `initializing` · `qr_ready` · `connected` · `reconnecting` · `logged_out` · `error`

Phone number format: `01719-394430`, `88017193944430`, `1719394430` — সবই normalize হয়।

### Socket.IO events (room = tenantId)

- `wa:qr` `{tenantId, qrDataUrl}`
- `wa:connected` `{tenantId, user}`
- `wa:status` `{tenantId, status}`
- `wa:message` `{tenantId, from, text, pushName}` — incoming message (CRM DB-তে save করতে এখানে webhook যুক্ত করুন)

Client side: `socket.emit('join:tenant', tenantId)` দিয়ে room-এ join করুন।

---

## Developer handover checklist

- [ ] **Session storage:** এখন local `./sessions/<tenantId>` ফাইলে creds থাকে। Multi-instance হলে Redis/S3/encrypted DB-তে নিন। Session folder কখনো git-এ তুলবেন না (`.gitignore`-এ আছে)।
- [ ] **CRM sync:** `connected` হলে panel DB-তে `whatsapp_connected=true` update করুন; `wa:message` event থেকে incoming message save করুন, অথবা server.js-এর `messages.upsert` handler-এ আপনার CRM webhook URL-এ POST করুন।
- [ ] **Auth:** production-এ `WA_API_KEY` set করা বাধ্যতামূলক; panel domain ছাড়া CORS খুলবেন না।
- [ ] **Reverse proxy:** VPS-এ nginx দিয়ে `https://wa.your-domain.com` → `:4001` proxy করুন (panel HTTPS হলে mixed-content এড়াতে service-ও HTTPS লাগবে)।
- [ ] **Ban সতর্কতা:** bulk/spam message পাঠালে নম্বর ban হতে পারে — rate ধীর রাখুন, শুধু opted-in customer-দের পাঠান।

## Troubleshooting

| সমস্যা | কারণ / সমাধান |
|---|---|
| Panel-এ “service-এ connect করা যাচ্ছে না” | Service চালু আছে কিনা (`/health`), URL ঠিক কিনা, browser console দেখুন |
| 401 unauthorized | Panel-এর API Key-এর সাথে server-এর `WA_API_KEY` মিলছে না |
| QR আসে না | `/status` poll করুন; server log দেখুন; WhatsApp server থেকে disconnect হলে auto-reconnect হয় (3s) |
| QR স্ক্যানের পর আবার QR আসে | Phone-এ Linked Devices থেকে পুরনো session মুছে আবার স্ক্যান করুন |
| ভুল নম্বর connected দেখাচ্ছে | Disconnect → creds মুছে যাবে → নতুন QR স্ক্যান করুন |
