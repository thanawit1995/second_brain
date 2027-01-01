# คู่มือติดตั้งระบบซิงก์ Notion Knowledge Base (Option B — Private Google Drive)

ระบบนี้ออกแบบให้ดึงดัชนีความรู้จาก Notion แบบ **Read-Only** เฉพาะ **5 แหล่งที่อนุญาต** ผ่าน GitHub Actions แล้วส่งไปเก็บในไฟล์ส่วนตัว **`NOTION_INDEX_LIVE.json`** บน Google Drive (`00_Index`) ผ่าน Google Apps Script (`Code.gs` v6.7.0) **โดยไม่ commit ข้อมูล Notion ลงใน GitHub repo สาธารณะ**

---

## 1. อัปเดต Google Apps Script เป็น `v6.7.0`

1. เปิดโปรเจกต์ Apps Script `Second_brain`
2. วางโค้ดล่าสุดจาก [`Code.gs`](Code.gs) (`SYNC_VERSION = '6.7.0'`) ทับของเดิมแล้วกด **Save**
3. กด **Deploy → Manage deployments → Edit (ดินสอ) → Version: New version → Deploy**
   - `Execute as`: **Me**
   - `Who has access`: **Anyone** (ปลอดภัยด้วย `CAPTURE_TOKEN` / session token)
4. จดค่า **Apps Script Web App URL** (`https://script.google.com/macros/s/.../exec`) และ **`CAPTURE_TOKEN`** (จาก Script Properties)

---

## 2. สร้าง Notion Internal Integration (Read-Only)

1. ไปที่ [https://www.notion.so/profile/integrations](https://www.notion.so/profile/integrations) → **New integration**
2. ตั้งชื่อ เช่น `Second Brain Read-Only Index`
3. เลือก Workspace ของคุณ
4. **Capabilities (สำคัญเพื่อความปลอดภัย):**
   - ✅ เปิดเฉพาะ **`Read content`**
   - ❌ ปิด `Update content`, `Insert content`, `Read user information`
5. กด Save แล้วคัดลอก **Internal Integration Secret** → เก็บไว้เป็น `NOTION_TOKEN`

---

## 3. เชื่อม Integration เฉพาะ 5 แหล่งที่อนุญาตเท่านั้น

เปิดแต่ละหน้า/ฐานข้อมูลต่อไปนี้ใน Notion → กด **`•••`** มุมขวาบน → **Connections → Connect to → `Second Brain Read-Only Index`**:

1. ✅ **`Inbox`** (Database)
2. ✅ **`Medical knowledge`** (Page — ไม่ใช่ Database)
3. ✅ **`Resource`** (Database — ระบบจะกรองแถวที่ `Archives = true` ออกให้อัตโนมัติ)
4. ✅ **`Book Tracker`** (Database)
5. ✅ **`Online Course`** (Database)

> **⚠️ ข้อห้ามด้านความเป็นส่วนตัว (PDPA & Privacy):**  
> **ห้าม Connect Integration** กับฐานข้อมูลผู้ป่วย (`Home visit`, `Palliative case`), การเงิน/การลงทุน (`Finance`, `Expense logs`, `Investment Tracker v2`), หรือข้อมูลชีวิตส่วนตัว (`Daily & Habit`, `Mood`, `Life Tracker`, `Activities`) โดยเด็ดขาด — และสคริปต์จะไม่เรียก workspace-wide `/v1/search` และจะข้าม `child_database` ภายในหน้า `Medical knowledge` เสมอ

---

## 4. วิธีหา ID ของแต่ละ Database / Page

คัดลอกลิงก์จาก Notion (**Share → Copy link**):

- รูปแบบ Database/Page: `https://www.notion.so/workspace/1234567890abcdef1234567890abcdef?v=...`
- ค่า ID คือรหัส **32 ตัวอักษร** ก่อนเครื่องหมาย `?` (สคริปต์รองรับทั้งแบบมีขีดและไม่มีขีด)

---

## 5. ตั้งค่า GitHub Secrets

ไปที่ Repository บน GitHub → **Settings → Secrets and variables → Actions → New repository secret** แล้วเพิ่มครบ **8 ตัว**:

| Secret Name | ค่า |
|---|---|
| `NOTION_TOKEN` | Internal Integration Secret จากข้อ 2 |
| `NOTION_DB_INBOX_ID` | ID ของ Database `Inbox` |
| `NOTION_PAGE_MEDICAL_ID` | ID ของ Page `Medical knowledge` |
| `NOTION_DB_RESOURCE_ID` | ID ของ Database `Resource` |
| `NOTION_DB_BOOK_ID` | ID ของ Database `Book Tracker` |
| `NOTION_DB_COURSE_ID` | ID ของ Database `Online Course` |
| `APPS_SCRIPT_WEBAPP_URL` | Web App URL (`https://script.google.com/macros/s/.../exec`) |
| `CAPTURE_TOKEN` | Token จาก Script Properties ของ Apps Script |

---

## 6. ทดสอบรันครั้งแรก

1. ไปที่แท็บ **Actions** บน GitHub → เลือก **`Sync Notion Knowledge Base (Private Drive)`**
2. กด **Run workflow → Run workflow**
3. หลังรันเสร็จ ระบบจะแสดงเฉพาะจำนวนรายการรวมแต่ละหมวดใน Log (ไม่แสดงชื่อโน้ตหรือ secret)
4. เปิดแอป Second Brain → กด **🔄 ซิงก์ตอนนี้** → เข้าแท็บ **📥 Notes** เพื่อตรวจผลลัพธ์ (และตรวจสอบเวลาซิงก์ล่าสุดได้ใน **รายละเอียดการซิงก์**)

> ระบบจะรันซิงก์อัตโนมัติทุก **6 ชั่วโมง** (`0 */6 * * *`)

---

## 7. ทดสอบ Dry-Run บนเครื่อง (ตัวเลือกเสริม)

```bash
cp .env.example .env
# กรอกค่าใน .env (ไฟล์นี้ถูก .gitignore ไม่ถูก commit)
set -a && source .env && set +a
node scripts/sync-notion.mjs --dry-run --out notion_index.json
```

*(อย่าลืมลบ `notion_index.json` เมื่อตรวจเสร็จ แม้จะถูก `.gitignore` แล้วก็ตาม)*
