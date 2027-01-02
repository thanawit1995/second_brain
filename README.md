# Second Brain WebApp (Private Drive + Authenticated PWA v9.24.0)

ระบบฐานข้อมูลกลางและแดชบอร์ดส่วนบุคคลแบบ **Private Owner-Only** (Static zero-build: `index.html`, `styles.css`, `js/core.js`, `js/auth-edit.js`, `js/views.js`)

## คุณสมบัติเด่น (Features)
- 🔒 **เข้าสู่ระบบง่าย & ปลอดภัย (Owner-Only):** ล็อกอินด้วย **Username + Password** (เข้ารหัส salted HMAC-SHA256 ฝั่ง Apps Script, รองรับ Autofill/สแกนนิ้ว, rate limit ล็อก 15 นาทีเมื่อใส่ผิด 10 ครั้ง) ข้อมูลจริงเก็บใน **Private Google Drive** เท่านั้น พร้อม Native Dialog สำหรับตั้ง PIN, **ปลดล็อกด้วยสแกนนิ้ว / Face ID (WebAuthn Platform Authenticator)** และยืนยันออกจากระบบ
- ☁️ **ซิงก์ข้ามเครื่องอัตโนมัติ (LWW Tombstones):** กดติ๊กถูกอีเมล ยกเลิกติ๊ก หรือปักหมุดที่เครื่องไหน จะซิงก์ไปทุกเครื่องอัตโนมัติ พร้อมแจ้งเตือนคิวออฟไลน์, ตรวจสถานะหลังบ้าน (`ping.health`), และแจ้งเตือนอัปเดตเวอร์ชันใหม่ผ่าน Service Worker
- 🩺 **คลินิก:** แตะแก้ไขตัวเลขผู้ป่วย/ข้อมูลได้ตรงในรายการ (Today, ตารางสัปดาห์, Brief Log), กรองช่วงเวลา (`ทั้งหมด` / `เดือนนี้` / `ไตรมาสนี้` / `ปีงบฯ ไทย`), และแก้ไขสรุป **3x3 Summary** บันทึกกลับไฟล์ Weekly Doc ได้โดยตรง
- 📧 **เมล & Gmail Sync:** ปุ่ม **`✓ อ่านทั้งหมด`** พร้อมปุ่ม **`↩️ เลิกทำ`** (ซิงก์ `mark_unread` กลับ Gmail), สลับ **`👁️ ซ่อนที่อ่านแล้ว`**, และซิงก์สถานะอ่านแล้ว 2 ทางผ่าน Apps Script (`GmailApp`)
- 📝 **โน้ต, Notion & Share Target:** จดโน้ตด่วนเข้า `04_Inbox-Notes` ได้ตรงจากแอปหรือกด Share ลิงก์จากมือถือ (`share_target`), ค้นหาคลัง **Notion Read-Only** + Drive รวมกัน, และ **Daily Rediscovery** แบบสมดุลพร้อมปุ่ม **`✓ ทบทวนแล้ว (ซ่อน 30 วัน)`** ซิงก์ข้ามเครื่อง
- 🚀 **ระบบ / หุ้น / Watchlist:** ปุ่มลัด 1-tap บน System Board (`▶ เริ่มทำ`, `✅ เสร็จ`, `🔓 ปลด Blocker`) พร้อมอัปเดตราคาสินทรัพย์อัตโนมัติเวลา 04:00 น.

## การตั้งค่าใช้งานครั้งแรก
ดูขั้นตอนครบถ้วนใน [SYNC_SETUP.md](SYNC_SETUP.md) (หัวข้อ **5–8**):
1. วาง `appsscript.json` และ `Code.gs` v6.7.0 ลงใน Google Apps Script แล้วกด Save
2. รันฟังก์ชัน **`authorizeGmailSync()`** 1 ครั้งเพื่ออนุมัติสิทธิ์ซิงก์สถานะอ่านแล้วกับ Gmail
3. Deploy Web App เวอร์ชันใหม่ (`Execute as: Me`, `Who has access: Anyone`)
4. ตั้ง **Username + Password** ในเมนู **แตะรูปอวตาร → `🛡️ ความเป็นส่วนตัว`** (หรือรัน `setupOwnerLogin()` ใน Apps Script)

## ทดสอบ Offline
```bash
node tests/sync.test.js
node tests/frontend.test.js
node tests/notion-sync.test.js
```
