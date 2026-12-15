# Istiqlol stadioni — 3D chipta ilovasi, Payme/Click va admin panel

- **Ilova (PWA):** kirish animatsiyasi → Farg'ona xaritasi va o'yinlar → tribuna → blok → o'rindiq → joydan ko'rinish → to'lov → QR chipta.
- **Server (Node.js + SQLite):** o'yinlar, narxlar, joylarni band qilish (15 daqiqa), Payme Merchant API va Click SHOP API, chiptalar.
- **Admin panel (`/admin`):** bosh sahifa (tushum, bandlik), o'yinlar va narxlar, joylarni yopish/ochish, kassadan sotish, buyurtmalar va qaytarish, darvozada QR tekshirish, foydalanuvchilar.

Server topilmasa (masalan GitHub Pages'da) ilova **namuna rejimida** ishlaydi.

## Ishga tushirish (kompyuterda)

```
npm install
copy .env.example .env      # ADMIN_PASSWORD ni yozing, sinov uchun TEST_PAYMENTS=1
npm run server              # API: http://127.0.0.1:8787
npm run dev                 # ilova: http://127.0.0.1:5173 , admin: http://127.0.0.1:5173/admin.html
```

## Serverga joylash (haqiqiy sotuv)

1. HTTPS'li server (VPS yoki Node.js hosting) kerak — GitHub Pages server kodini ishga tushira olmaydi.
2. `npm install && npm run build && npm run server` — bitta server ilovani, `/admin`ni va API'ni beradi.
3. `.env`: `PUBLIC_URL`, `ADMIN_PASSWORD`, `TEST_PAYMENTS=0`, Payme va Click kalitlari.
4. **Payme Business** kabinetida endpoint: `https://<domen>/api/payments/payme`, hisob maydoni `order_id`.
   Fiskal chek uchun `PAYME_IKPU`, `PAYME_PACKAGE_CODE` kerak. Avval `PAYME_TEST=1` bilan test.paycom.uz sandbox'da sinang.
5. **Click Merchant** kabinetida Prepare: `https://<domen>/api/payments/click/prepare`, Complete: `https://<domen>/api/payments/click/complete`.
6. Ma'lumotlar bazasi: `server/data/istiqlol.db` — muntazam zaxira nusxa oling.

Payme va Click merchant shartnomasi yuridik shaxs (stadion yoki klub) nomiga tuziladi.

## Tuzilishi
- `src/` — 3D ilova (`stadium.js`, `city.js`, `main.js`), `src/admin/` — admin panel
- `src/layout.js` + `src/data/layout.json` — o'rindiqlar xaritasi (ilova va server uchun yagona manba; `npm run layout`)
- `server/` — `index.js`, `store.js` (buyurtmalar), `payme.js`, `click.js`, `admin.js`, `db.js`
- `tools/` — xarita (OpenStreetMap) va ikonkalar generatori

Xarita ma'lumotlari © OpenStreetMap hissadorlari (ODbL).
