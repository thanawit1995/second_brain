# Second Brain WebApp (Private Drive + Authenticated PWA v9.19.0)

ระบบฐานข้อมูลกลางและแดชบอร์ดส่วนบุคคลแบบ **Private Owner-Only**

## คุณสมบัติเด่น (Features)
- 🔒 **ความเป็นส่วนตัวสูงสุด (Owner-Only):** ข้อมูลจริงถูกย้ายออกจาก GitHub สาธารณะไปเก็บใน **Private Google Drive** (`00_MASTER_DATA_LIVE.json` เฉพาะบัญชีเจ้าของ) เสิร์ฟผ่าน Google Apps Script Web App ที่ยืนยันตัวตนด้วย `CAPTURE_TOKEN` (constant-time + rate limit) พร้อมหน้าจอล็อกแอป, PIN เครื่อง (PBKDF2 SHA-256), ล็อกอัตโนมัติ และ `noindex` / `robots.txt`
- ☁️ **ซิงก์ข้ามเครื่องอัตโนมัติ (LWW Tombstones):** กดติ๊กถูกอีเมล ยกเลิกติ๊ก หรือปักหมุดที่เครื่องไหน จะซิงก์ไปทุกเครื่องอัตโนมัติ พร้อมระบบจับคู่อุปกรณ์แบบ 1-tap pairing link (`#pair=...`)
- 🩺 **คลินิก:** วิเคราะห์ภาระงานห้องตรวจรวม **เช้า–บ่าย** จัดอันดับตามยอดผู้ป่วยรวม แตะเพื่อกรองได้ทั้งคาบเช้า–บ่าย, Heatmap, ตารางสัปดาห์ และ 3x3 Summary
- 🚀 **ระบบ / หุ้น / Watchlist / เมล / โน้ต:** ครบทุกมิติ พร้อม Quick Capture และอัปเดตราคาสินทรัพย์อัตโนมัติเวลา 04:00 น.

## การตั้งค่าใช้งานครั้งแรก
ดูขั้นตอนครบถ้วนใน [SYNC_SETUP.md](SYNC_SETUP.md) (หัวข้อ **5. อัปเกรดเป็น v6.3.0 / v9.19.0**):
1. วาง `Code.gs` v6.3.0 ลงใน Google Apps Script แล้วกด Save
2. รันฟังก์ชัน **`setupPrivateMode`** 1 ครั้ง แล้วคัดลอก `CAPTURE_TOKEN`
3. Deploy Web App เวอร์ชันใหม่ (`Execute as: Me`, `Who has access: Anyone`)
4. กรอก **Web App URL** + **`CAPTURE_TOKEN`** บนหน้าล็อกแอป แล้วใช้ปุ่ม **`🔗 คัดลอกลิงก์จับคู่`** (แตะรูปอวตาร → **`🛡️ ความเป็นส่วนตัว`**) สำหรับอุปกรณ์อื่น

## ทดสอบ Offline
```bash
node tests/sync.test.js
```
