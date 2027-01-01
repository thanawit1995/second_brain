# Second Brain WebApp (Private Drive + Authenticated PWA v9.21.0)

ระบบฐานข้อมูลกลางและแดชบอร์ดส่วนบุคคลแบบ **Private Owner-Only**

## คุณสมบัติเด่น (Features)
- 🔒 **เข้าสู่ระบบง่าย & ปลอดภัย (Owner-Only):** ล็อกอินด้วย **Username + Password** (เข้ารหัส salted HMAC-SHA256 ฝั่ง Apps Script, รองรับ Autofill/สแกนนิ้ว, rate limit ล็อก 15 นาทีเมื่อใส่ผิด 10 ครั้ง) ข้อมูลจริงเก็บใน **Private Google Drive** เท่านั้น กด **Logout** (เฉพาะเครื่องนี้หรือทุกเครื่อง) เพื่อเพิกถอน Session token บนเซิร์ฟเวอร์และล้างข้อมูลแคชทันที
- ☁️ **ซิงก์ข้ามเครื่องอัตโนมัติ (LWW Tombstones):** กดติ๊กถูกอีเมล ยกเลิกติ๊ก หรือปักหมุดที่เครื่องไหน จะซิงก์ไปทุกเครื่องอัตโนมัติ พร้อมลิงก์เปิดแอปข้ามเครื่องแบบปลอดภัย (`#server=...` ไม่มีรหัสผ่านติดลิงก์)
- 🩺 **คลินิก:** แตะแก้ไขตัวเลขผู้ป่วย/ข้อมูลได้ตรงในรายการ (Today, ตารางสัปดาห์, Brief Log) พร้อมปุ่ม `−`/`+` และซิงก์เข้าไฟล์ Weekly Doc อัตโนมัติ, วิเคราะห์ภาระงานห้องตรวจรวม **เช้า–บ่าย**, Heatmap และ 3x3 Summary
- 📧 **เมล & Gmail Sync:** ปุ่ม **`✓ อ่านทั้งหมด`** (Read All), เปิดแอป Gmail และซิงก์สถานะอ่านแล้ว 2 ทางผ่าน Apps Script (`GmailApp`)
- 🚀 **ระบบ / หุ้น / Watchlist / โน้ต:** แก้ไขโครงการระบบได้ตรงบน Kanban/ตาราง พร้อมอัปเดตราคาสินทรัพย์อัตโนมัติเวลา 04:00 น.

## การตั้งค่าใช้งานครั้งแรก
ดูขั้นตอนครบถ้วนใน [SYNC_SETUP.md](SYNC_SETUP.md) (หัวข้อ **5–7**):
1. วาง `appsscript.json` และ `Code.gs` v6.5.0 ลงใน Google Apps Script แล้วกด Save
2. รันฟังก์ชัน **`authorizeGmailSync()`** 1 ครั้งเพื่ออนุมัติสิทธิ์ซิงก์สถานะอ่านแล้วกับ Gmail
3. Deploy Web App เวอร์ชันใหม่ (`Execute as: Me`, `Who has access: Anyone`)
4. ตั้ง **Username + Password** ในเมนู **แตะรูปอวตาร → `🛡️ ความเป็นส่วนตัว`** (หรือรัน `setupOwnerLogin()` ใน Apps Script)

## ทดสอบ Offline
```bash
node tests/sync.test.js
```
