# Second Brain WebApp (Private Drive + Authenticated PWA v9.20.0)

ระบบฐานข้อมูลกลางและแดชบอร์ดส่วนบุคคลแบบ **Private Owner-Only**

## คุณสมบัติเด่น (Features)
- 🔒 **เข้าสู่ระบบง่าย & ปลอดภัย (Owner-Only):** ล็อกอินด้วย **Username + Password** (เข้ารหัส salted HMAC-SHA256 ฝั่ง Apps Script, รองรับ Autofill/สแกนนิ้ว, rate limit ล็อก 15 นาทีเมื่อใส่ผิด 10 ครั้ง) ข้อมูลจริงเก็บใน **Private Google Drive** เท่านั้น กด **Logout** (เฉพาะเครื่องนี้หรือทุกเครื่อง) เพื่อเพิกถอน Session token บนเซิร์ฟเวอร์และล้างข้อมูลแคชทันที
- ☁️ **ซิงก์ข้ามเครื่องอัตโนมัติ (LWW Tombstones):** กดติ๊กถูกอีเมล ยกเลิกติ๊ก หรือปักหมุดที่เครื่องไหน จะซิงก์ไปทุกเครื่องอัตโนมัติ พร้อมลิงก์เปิดแอปข้ามเครื่องแบบปลอดภัย (`#server=...` ไม่มีรหัสผ่านติดลิงก์)
- 🩺 **คลินิก:** วิเคราะห์ภาระงานห้องตรวจรวม **เช้า–บ่าย** จัดอันดับตามยอดผู้ป่วยรวม แตะเพื่อกรองได้ทั้งคาบเช้า–บ่าย, Heatmap, ตารางสัปดาห์ และ 3x3 Summary
- 🚀 **ระบบ / หุ้น / Watchlist / เมล / โน้ต:** ครบทุกมิติ พร้อม Quick Capture และอัปเดตราคาสินทรัพย์อัตโนมัติเวลา 04:00 น.

## การตั้งค่าใช้งานครั้งแรก
ดูขั้นตอนครบถ้วนใน [SYNC_SETUP.md](SYNC_SETUP.md) (หัวข้อ **5–6**):
1. วาง `Code.gs` v6.4.0 ลงใน Google Apps Script แล้วกด Save
2. Deploy Web App เวอร์ชันใหม่ (`Execute as: Me`, `Who has access: Anyone`)
3. ตั้ง **Username + Password** ในเมนู **แตะรูปอวตาร → `🛡️ ความเป็นส่วนตัว`** (หรือรัน `setupOwnerLogin()` ใน Apps Script)

## ทดสอบ Offline
```bash
node tests/sync.test.js
```
