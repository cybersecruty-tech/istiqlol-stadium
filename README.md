# Istiqlol stadioni — 3D chipta ilovasi (PWA)

Neftchi (Farg'ona) o'yinlariga chiptani 3D Istiqlol stadionida tanlash ilovasi:
kirish animatsiyasi → Farg'ona xaritasi va o'yinlar → tribuna → blok → o'rindiq → joydan ko'rinish → to'lov (namuna) → QR chipta.

## Ishga tushirish

```
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # tayyor PWA -> dist/
npm run preview    # dist/ ni tekshirish (service worker shu yerda ishlaydi)
```

## Tuzilishi
- `src/stadium.js` — Istiqlol stadioni 3D modeli (tribunalar, 26 blok, ~21 700 o'rindiq, tom, projektorlar)
- `src/city.js` — atrofdagi Farg'ona (OpenStreetMap ma'lumotlari, `src/data/fergana.json`)
- `src/main.js` — ekranlar va bosqichlar; `src/data.js` — o'yinlar va narxlar (namuna)
- `public/` — manifest, service worker, ikonkalar
- `tools/osm2json.py`, `tools/make_icons.py` — xarita ma'lumoti va ikonkalarni qayta yaratish

Xarita ma'lumotlari © OpenStreetMap hissadorlari (ODbL). To'lov namuna rejimida — haqiqiy pul yechilmaydi.
