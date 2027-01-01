# คู่มือติดตั้งและดูแลระบบซิงก์ Second Brain (Apps Script v6.2.0)

## 1. ภาพรวมความสามารถ (v6.0 + v6.1.2 + v6.2.0)

### จุดคอขวดเดิมที่แก้ไขแล้วใน v6.0
1. **Google Docs API (`Docs.Documents.get`)**: อ่าน `00_MASTER_LOG_DB` และไฟล์ Living Weekly เพียง **1 request ต่อเอกสาร** พร้อม `DOCS_FIELDS` mask และดึง Hyperlink/Smart Chip (`richLink`) ในรอบเดียว ลดเวลาจาก 5–6 นาทีเหลือเพียง **~5 วินาที**
2. **Retry + Exponential Backoff**: รองรับทั้ง `Docs.Documents.get` และ `UrlFetchApp` (GitHub API) พร้อม auto-refresh SHA และ `LockService` + Time Budget
3. **ตาราง Weekly 9 คอลัมน์ & ตารางแตกส่วน**: อ่านคอลัมน์ตามชื่อหัวตาราง (ไม่หลุด `N / N` อีก) และรวมตารางที่แตกเป็นหลายส่วนอัตโนมัติ

### เกราะป้องกันและระบบอัตโนมัติที่เพิ่มใน v6.1 – v6.2.0
- **ระดับ 1 (Defensive Sync + Guardrail)**:
  - Normalize ค่าอัตโนมัติเมื่อ LLM เขียนผิดรูป: `"30 ราย"` / `"~25"` → `"30"` / `"25"`, วันที่ พ.ศ./`DD/MM/YYYY` → ISO `YYYY-MM-DD`, `"ใช่"`/`"ไม่มี"` → `Y`/`N`
  - **PROJECT_BOARD Defensive Sync (v6.1.2)**: Normalize `due`/`last_update` → ISO `YYYY-MM-DD`, `phase` → ตัวพิมพ์เล็ก (`in-progress`, `done`, ...), `domain` (`telemed` → `telemedicine`), `blocker` (`None`/`ไม่มีปัญหา` → `-`) และรวมแถว `proj_id` ซ้ำอัตโนมัติ
  - Smart Field-Level Merge เมื่อวันเดียวกันใน `BRIEF_LOG` มีแถวซ้ำ (ไม่ให้ช่อง `0`/`-` จากแถวช่วงบ่ายทับยอดเช้า)
  - 3x3 Parser รองรับทั้งหัวข้ออังกฤษและไทย
  - **Regression Guardrail**: ยกเลิกการ Push อัตโนมัติหากตารางหลักลดฮวบผิดปกติ (เช่น เหลือ `0` หรือหายเกิน 50%) พร้อมบันทึกคำเตือนใน `metadata.sync.warnings` แสดงบนหน้าเว็บ `index.html` v9.9.7
- **ระดับ 2 (แยก Email Doc + สร้าง Weekly Doc อัตโนมัติ)**:
  - แยกตารางอีเมลรายวันไปเก็บในไฟล์ **`00_EMAIL_DIGEST_LATEST`** ในโฟลเดอร์ `00_Index` เพื่อไม่ให้การลบ-เขียนทับรายวันไปกระทบ `00_MASTER_LOG_DB` (หากยังไม่มีจะ fallback กลับไปอ่าน Section 7 ตามเดิม)
  - สร้างไฟล์ **`YYYY-MM-DD_SYS_Weekly-Work-Wxx`** อัตโนมัติทุกเช้าวันจันทร์เวลา 06:00 น. จาก Google Calendar (`JOB`, `Pealpeal-JOB`) และสเปรดชีต `ตารางงาน FM Sukhothai 2569`
- **v6.2.0 (Safe Archiving & `doc_url`-Keyed Upsert Merge)**:
  - ดึงไฟล์ `00_MASTER_DATA.json` เดิมบน GitHub มาทำ **upsert merge ตาม `doc_url`** (canonicalized ตาม Drive File ID) กับ `00_MASTER_DATA_BASE.json` และแถวล่าสุดใน `00_MASTER_LOG_DB`
  - แยกแยะไฟล์ชื่อซ้ำแต่คนละ `doc_url` ได้ครบ ไม่ตกหล่น และอนุญาตให้ตัด/archive แถวเก่าออกจาก `6. NOTE_INBOX_LOG` เพื่อป้องกันปัญหา `MAX_TOKENS` โดยไม่ทำให้ประวัติบนหน้าเว็บหายและไม่ติด Guardrail >50%
  - ตรวจจับการแก้ไข `00_MASTER_DATA_BASE.json` ใน sync signature อัตโนมัติ

---

## 2. ขั้นตอนอัปเกรด Google Apps Script (`Second_brain` → v6.2.0)

เปิดโปรเจกต์ Apps Script:  
`https://script.google.com/d/1FaPqFyamTXQeBYQhbfSr3xcgOygP--lJr0wUnowzNFChBjb5em16reZ-/edit`

1. **วางโค้ด `Code.gs` และอัปเดต `appsscript.json` (สำคัญ — เพิ่มสิทธิ์ Calendar/Sheets/Docs Write)**
   - ก๊อปปี้เนื้อหาจาก [Code.gs](Code.gs) ไปวางทับไฟล์ `Code.gs` ใน Apps Script แล้วกด Save
   - ไปที่ **Project Settings (⚙️)** → ติ๊ก **Show "appsscript.json" manifest file in editor**
   - กลับไปที่ Editor → เปิดไฟล์ `appsscript.json` → ก๊อปปี้เนื้อหาจาก [appsscript.json](appsscript.json) ไปวางทับแล้วกด Save  
     *(หรือตรวจสอบใน **Services (+)** ว่ามี **Google Docs API** identifier `Docs` เปิดอยู่แล้ว)*

2. **สร้างไฟล์ `00_EMAIL_DIGEST_LATEST` (ทำครั้งเดียว)**
   - เลือกฟังก์ชัน **`initEmailDigestDoc`** → กด **▶ Run**
   - ระบบจะขออนุญาต OAuth เพิ่ม (Docs/Drive write, Calendar read, Sheets read) → กด **Review permissions → Allow**
   - ดู **Execution log**: คัดลอกค่า `id` ของเอกสารใหม่ที่ได้ (เช่น `1abc...`) เตรียมไว้ใส่ใน Prompt สรุปอีเมล

3. **ทดสอบสร้างไฟล์ Weekly ล่วงหน้า (ไม่บังคับ แต่แนะนำ)**
   - เลือกฟังก์ชัน **`createNextWeekDoc`** → กด **▶ Run** เพื่อลองสร้างไฟล์สัปดาห์ถัดไปล่วงหน้าในโฟลเดอร์ `weekly_work` และเปิดเช็คความถูกต้องของตาราง 9 คอลัมน์ *(หากมีไฟล์อยู่แล้วฟังก์ชันจะไม่สร้างซ้ำ)*

4. **ติดตั้ง Trigger อัตโนมัติทั้งหมด**
   - เลือกฟังก์ชัน **`installAllTriggers`** → กด **▶ Run**
   - จะตั้ง Trigger ให้ครบ 2 ตัวแบบไม่ซ้ำซ้อน (ตรวจดูด้วย **`listSyncTriggers`**):
     1. `checkAndSyncToGitHub` ทุก **10 นาที**
     2. `createCurrentWeekDoc` ทุก **วันจันทร์ เวลา 06:00–07:00 น.**

5. **ซ้อมจับเวลาและสั่ง Push**
   - รัน **`diagnoseSync`** เพื่อเช็คเวลารัน, `warnings`, และแหล่งอีเมล
   - รัน **`forceSyncNow`** เพื่อ Push เวอร์ชัน `6.1-AutoSync-PWA` ขึ้น GitHub

> **หมายเหตุกรณีตั้งใจลบข้อมูลจำนวนมากจริง:** หาก Guardrail บล็อกการ Push เพราะจำนวนแถวลดลงเกิน 50% และคุณตรวจสอบแล้วว่าตั้งใจลบเอง ให้เลือกฟังก์ชัน **`forceSyncBypassGuardrail`** แล้วกด Run 1 ครั้ง

---

## 3. อัปเดต Gemini Scheduled Prompts (6 ไฟล์) และ Skills (`@master-log-recorder`, `@project-log-recorder`, `@inbox-triage`)

ชุด Prompt และ Skill ฉบับปรับปรุง (Schema-Locked) อยู่ในโฟลเดอร์ [`prompts/`](prompts/):

| ไฟล์ | ประเภท / Schedule ใน Gemini | หมายเหตุสำคัญ |
|---|---|---|
| [`skill_master_log_recorder.md`](prompts/skill_master_log_recorder.md) | Skill (`@master-log-recorder`) | เช็คไฟล์ Weekly ที่สร้างไว้ก่อน, ล็อก 9/13 คอลัมน์, Update-in-Place, ตรวจ 4 ข้อหลังเขียน |
| [`skill_project_log_recorder.md`](prompts/skill_project_log_recorder.md) / [`SKILL.md`](prompts/project-log-recorder/SKILL.md) | Skill (`@project-log-recorder`) | บันทึก Rolling Log รายไตรมาส (`YYYYQx_SYS_ROLLING`), `3. PROJECT_BOARD` 11 คอลัมน์ และไฟล์ใน `03_Project/` |
| [`skill_inbox_triage.md`](prompts/skill_inbox_triage.md) / [`SKILL.md`](prompts/inbox-triage/SKILL.md) | Skill (`@inbox-triage`) | ย้ายไฟล์ตามตาราง 23 หมวดใน `05_Reference`, ผูกเข้า Gemini Notebook ชื่อเดียวกัน, ลง `6. NOTE_INBOX_LOG` |
| [`01_weekly_init_reminder.txt`](prompts/01_weekly_init_reminder.txt) | Prompt เช้าวันจันทร์ | ตรวจไฟล์ที่ Apps Script สร้างไว้ก่อน ไม่สร้างซ้ำ |
| [`02_check_morning_patient_volume.txt`](prompts/02_check_morning_patient_volume.txt) | Prompt จบตรวจเช้า (~12:00) | ล็อก Update-in-Place, ตัวเลขล้วน, ISO `YYYY-MM-DD`, `Y`/`N` |
| [`03_conduct_daily_work_debrief.txt`](prompts/03_conduct_daily_work_debrief.txt) | Prompt ปิดวันช่วงบ่าย (~16:30) | ล็อก Update-in-Place ห้ามทับยอดเช้า |
| [`04_check_overtime_patient_volume.txt`](prompts/04_check_overtime_patient_volume.txt) | Prompt ออกเวรนอกเวลา (~20:30) | ล็อก Update-in-Place คงค่าเช้า/บ่ายเดิม |
| [`05_deliver_weekly_work_report.txt`](prompts/05_deliver_weekly_work_report.txt) | Prompt ปิดสัปดาห์ (ศุกร์ ~17:00) | ล็อกหัวข้อ `3 Bottlenecks` / `3 Systems Wins` / `3 Next Actions` |
| [`06_daily_email_digest.txt`](prompts/06_daily_email_digest.txt) | Prompt สรุปอีเมลประจำวัน | ใส่ ID `1L-FhH55xfY2WrRCflcwxoLm60xa_HAJLzCJ4YMSVkuY` (`00_EMAIL_DIGEST_LATEST`) พร้อมใช้แล้ว |

---

## 4. อัปเกรดเป็น v6.2.0 (Live Asset Price 04:00 น. + Quick Capture `doPost`)

1. **อัปเดต `Code.gs` และ `appsscript.json`**
   - วาง [Code.gs](Code.gs) และ [appsscript.json](appsscript.json) (เพิ่มสิทธิ์ `script.send_mail` สำหรับอีเมลแจ้งเตือนเมื่อซิงก์ราคาพลาด) ทับของเดิมแล้วกด Save
2. **ติดตั้ง Trigger ทั้ง 3 ตัว (รันครั้งเดียว)**
   - เลือกฟังก์ชัน **`installAllTriggers`** → กด **▶ Run** (อนุญาตสิทธิ์ `MailApp` เมื่อระบบถาม)
   - Trigger ที่จะถูกสร้าง (ตรวจสอบได้ด้วย **`listSyncTriggers`**):
     1. `checkAndSyncToGitHub` ทุก **10 นาที** (และดึงราคาสินทรัพย์ใหม่ที่ยังไม่มีแคชอัตโนมัติ)
     2. `createCurrentWeekDoc` ทุก **วันจันทร์ เวลา 06:00–07:00 น.**
     3. `dailyPriceRefresh` ทุก **วัน เวลา 04:00 น. (`Asia/Bangkok`)** — อัปเดตราคาสินทรัพย์ทั้งหมดใน `stock_master` และ `watchlist`
3. **ทดสอบดึงราคาทันที (ไม่บังคับ)**
   - รัน **`forceRefreshPrices`** ใน Apps Script Editor แล้วเช็ค `Execution log`
   - หากมีสินทรัพย์ชื่อไม่ตรงกับ Yahoo Finance (เช่น ทองคำ คริปโต หรือ DR บางตัว) สามารถเพิ่ม Script Property ชื่อ **`PRICE_SYMBOL_OVERRIDES`** เป็น JSON เช่น `{"GOLD":"GC=F","BTC":"BTC-USD"}`
   - **การแจ้งเตือนเมื่อซิงก์ราคาไม่สำเร็จ:** ระบบจะเก็บราคาเดิมไว้ (`stale`), แนบ `PRICE_SYNC[...]` ลง `metadata.sync.warnings`, แสดงแถบแจ้งเตือนสีส้มทั้งในหน้า **Today**, **Stock**, **Watchlist** และ **รายละเอียดการซิงก์**, พร้อมส่งอีเมลแจ้งเจ้าของบัญชีอัตโนมัติ (ตั้ง `ALERT_EMAIL` เพื่อระบุอีเมลอื่น, `ALERT_WEBHOOK_URL` สำหรับส่งเข้า Webhook เสริม, หรือ `DISABLE_PRICE_FAILURE_EMAIL=true` หากต้องการปิดอีเมล)
4. **เปิดใช้งาน Quick Capture & Cross-Device Marks (`doPost`)**
   - รันฟังก์ชัน **`setupCaptureToken`** ใน Editor แล้วคัดลอกค่า Token จาก Execution Log
   - กด **Deploy → Manage deployments → Edit (หรือ New deployment) → Web app**:
     - Execute as: **Me**
     - Who has access: **Anyone** *(ปลอดภัยด้วย `CAPTURE_TOKEN`)*
   - คัดลอก **Web App URL** และ **Token** ไปกรอกในแตะรูปอวตาร → **`🛡️ ความเป็นส่วนตัว`** ในแอป แล้วกด **`🧪 ทดสอบเชื่อมต่อ`**

---

## 5. อัปเกรดเป็น v6.3.0 / v9.19.0 (Private Mode + Auto-Sync Email Marks + AM/PM Room Analytics)

### สิ่งที่เปลี่ยนใน v6.3.0
- **ความเป็นส่วนตัวระดับเจ้าของคนเดียว (Owner-Only Privacy)**:
  - ย้ายข้อมูลจริงจากไฟล์สาธารณะบน GitHub (`00_MASTER_DATA.json`) ไปเก็บเฉพาะใน **Private Google Drive** (`00_MASTER_DATA_LIVE.json` ในโฟลเดอร์ `00_Index`)
  - เสิร์ฟข้อมูลผ่าน Apps Script Web App (`doPost` action `get_data`) ที่ตรวจ **`CAPTURE_TOKEN`** แบบ constant-time พร้อม rate limit ล็อก 15 นาทีเมื่อใส่ผิด 10 ครั้ง
  - ปิดการเข้าถึง `doGet` แบบไม่ส่ง `token` และเพิ่มหน้าจอล็อก (`#auth-gate`), PIN เครื่อง (PBKDF2 SHA-256), ล็อกอัตโนมัติ, ปุ่มล้างข้อมูลเครื่อง และ `robots.txt` (`Disallow: /`)
- **ซิงก์ติ๊กถูกอีเมล & หมุดปักข้ามเครื่องอัตโนมัติ (LWW + Tombstones)**:
  - แก้บั๊กตัวแปรเดิม (`doneMarks`/`pinMarks`) ให้ส่งค่าจริงพร้อม tombstone (`done_del`/`pins_del`)
  - ซิงก์อัตโนมัติทันทีที่กดติ๊ก/ยกเลิกติ๊ก, ตอนเปิดแอป และตอนสลับกลับเข้ามาใช้งาน พร้อมระบบ Last-Write-Wins (ติ๊กหรือยกเลิกติ๊กที่ใหม่กว่าชนะเสมอ)
- **วิเคราะห์ภาระงานห้องตรวจรวมเช้า–บ่าย**:
  - นับทั้ง `am_work` และ `pm_work` จัดอันดับตามยอดผู้ป่วยรวม และแตะกรองได้ทั้งคาบเช้า–บ่าย

### ขั้นตอนเปิดใช้งานโหมดส่วนตัว (ทำครั้งเดียว ~2 นาที)
1. **อัปเดต `Code.gs` ใน Apps Script**:
   - เปิดโปรเจกต์ Apps Script `Second_brain` → วาง [Code.gs](Code.gs) เวอร์ชัน **v6.3.0** ทับของเดิมแล้วกด **Save**
2. **รัน `setupPrivateMode` (1 คลิก)**:
   - เลือกฟังก์ชัน **`setupPrivateMode`** → กด **▶ Run**
   - ระบบจะสร้าง `CAPTURE_TOKEN` (หากยังไม่มี), เปลี่ยนเป้าหมายซิงก์เป็น `private_drive`, สร้าง/อัปเดตไฟล์ `00_MASTER_DATA_LIVE.json` ในโฟลเดอร์ `00_Index` และลบ `00_MASTER_DATA.json` ออกจาก GitHub ให้อัตโนมัติ (หากมี `GITHUB_TOKEN` อยู่)
   - คัดลอกค่า **`CAPTURE_TOKEN`** จาก **Execution log**
3. **Deploy Web App เวอร์ชันใหม่**:
   - กด **Deploy → Manage deployments → Edit (ดินสอ) → Version: New version**
   - ตรวจสอบ **Execute as: Me** และ **Who has access: Anyone** *(ปลอดภัยด้วย `CAPTURE_TOKEN`)* → กด **Deploy**
   - คัดลอก **Web App URL** (`https://script.google.com/macros/s/.../exec`)
4. **เข้าสู่ระบบในเครื่องแรกและจับคู่เครื่องอื่น**:
   - เปิดแอป Second Brain → กรอก **Web App URL** และ **`CAPTURE_TOKEN`** → กด **`🔓 ยืนยันตัวตน & เปิดใช้งาน`**
   - สำหรับเครื่องที่ 2 (มือถือ/แท็บเล็ต/คอมอื่น): แตะรูปอวตาร → **`🛡️ ความเป็นส่วนตัว`** → **`🔗 คัดลอกลิงก์จับคู่`** บนเครื่องแรก แล้วนำลิงก์ไปเปิดบนอีกเครื่องเพื่อเชื่อมต่อทันที *(ระบบจะล้าง `#pair=...` ออกจากแถบ URL อัตโนมัติ และห้ามส่งลิงก์นี้ให้ผู้อื่น)*
   - *(แนะนำ)* ตั้ง **PIN เครื่องนี้** และ **ล็อกอัตโนมัติ** ในเมนูเดียวกันเพื่อป้องกันคนมาหยิบเครื่องไปเปิดดู

---

## 6. อัปเกรดเป็น v6.4.0 / v9.20.0 (เข้าสู่ระบบด้วย Username / Password + Logout เพิกถอนสิทธิ์จริง)

- **เข้าสู่ระบบง่ายขึ้น:** กรอกเพียง **Username + Password** (รองรับ Autofill / สแกนนิ้วของบราวเซอร์), เข้ารหัสรหัสผ่านฝั่งเซิร์ฟเวอร์แบบ salted iterated HMAC-SHA256 (`AUTH_CRED_JSON`)
- **Logout ตัดสิทธิ์จริงทุกเครื่อง:** กด **`🚪 ออกจากระบบ`** (เฉพาะเครื่องนี้) หรือ **`🚫 ออกทุกเครื่อง`** (เพิกถอน Session token บนเซิร์ฟเวอร์ทันที) คนอื่นเปิดต่อไม่ได้และข้อมูลแคชถูกล้างออกหมด
- **แชร์ลิงก์เปิดแอปข้ามเครื่องแบบปลอดภัย (`#server=...`):** ไม่มีรหัสผ่านติดไปกับลิงก์ กดเปิดบนเครื่องอื่นแล้วล็อกอินด้วย Username / Password ได้ทันที

### ขั้นตอนอัปเกรด (ครั้งเดียว)
1. วาง [Code.gs](Code.gs) เวอร์ชัน **v6.4.0** ทับของเดิมใน Apps Script แล้วกด **Save**
2. กด **Deploy → Manage deployments → Edit (ดินสอ) → Version: New version** → กด **Deploy**
3. รีเฟรชแอป → แตะรูปอวตาร → **`🛡️ ความเป็นส่วนตัว`** → **`🔑 ตั้ง / เปลี่ยนชื่อผู้ใช้ & รหัสผ่าน`** *(หรือรันฟังก์ชัน `setupOwnerLogin` ใน Apps Script)*

---

## 7. อัปเกรดเป็น v6.5.0 / v9.21.0 (แก้ไขตัวเลข/ข้อมูลตรงในรายการ + อ่านทั้งหมด & ซิงก์ Gmail)

- **แก้ไขตรงในรายการ (Direct Edit):** ถอดปุ่มลอย "จดด่วน" และฟอร์มจดโน้ตออก เปลี่ยนเป็นแตะตัวเลขผู้ป่วยหรือปุ่ม **`✏️`** บนการ์ด/ตารางของแท็บ **Today**, **Clinic** (ทั้งตารางสัปดาห์ & Brief Log), **System** (ทั้ง Kanban & รายการ) และหน้าต่าง **ดูรายละเอียด** เพื่อแก้ไขค่าและบันทึกทับได้ทันที (รองรับปุ่ม `−`/`+`, อัปเดตไฟล์ Weekly Doc อัตโนมัติ, และเคลียร์ช่อง Blocker/ปัญหาได้จริง)
- **อีเมล อ่านทั้งหมด & ซิงก์ Gmail:** เพิ่มปุ่ม **`✓ อ่านทั้งหมด`** (ในแท็บ Mail และ Today), ปุ่ม **`🔄 ซิงก์ Gmail`**, และปุ่ม **`✉️ เปิด Gmail`** ที่เปิดแอป Gmail บนมือถือและดึงสถานะอ่านแล้วกลับมาซิงก์อัตโนมัติ

### ขั้นตอนเปิดใช้ Gmail Sync (ทำครั้งเดียว)
1. วาง [appsscript.json](appsscript.json) (เพิ่มสิทธิ์ `https://mail.google.com/`) และ [Code.gs](Code.gs) เวอร์ชัน **v6.5.0** ทับของเดิมใน Apps Script แล้วกด **Save**
2. เลือกฟังก์ชัน **`authorizeGmailSync`** → กด **▶ Run** → กด **Review permissions → Allow** เพื่ออนุมัติสิทธิ์อ่าน/ทำเครื่องหมายอ่านแล้วใน Gmail
3. กด **Deploy → Manage deployments → Edit (ดินสอ) → Version: New version** → กด **Deploy**

---

## 8. อัปเกรดเป็น v6.6.0 / v9.22.0 (Modular Static, Health Check, 3x3 Editor, Quick Actions & Period Filter)

- **แยกไฟล์แบบ Zero-Build:** แยกออกจาก `index.html` เป็น `styles.css`, `js/core.js`, `js/auth-edit.js`, `js/views.js` พร้อม Service Worker แบบ Network-First สำหรับ HTML/CSS/JS และแถบแจ้งเตือน **`✨ มีเวอร์ชันใหม่พร้อมใช้งาน`** + ปุ่ม **`รีโหลดเลย`**
- **Native Dialogs & Offline Queue:** แทนที่ `window.prompt` / `window.confirm` ด้วย `<dialog id="pin-dialog">` และ `<dialog id="confirm-dialog">` และแสดงคิวรอส่งออฟไลน์บน Mascot Popup
- **System 1-Tap Quick Actions:** ปุ่ม **`▶ เริ่มทำ`**, **`✅ เสร็จ`**, และ **`🔓 ปลด Blocker`** บน Kanban, รายการ และ Today
- **Mail Undo & Hide-Read:** ปุ่ม **`↩️ เลิกทำ`** หลังกดอ่านทั้งหมด (ซิงก์ `mark_unread` กลับ Gmail), ปุ่ม **`👁️ ซ่อนที่อ่านแล้ว`** (จำค่าข้ามเซสชัน) และ **System Health Check** ในหน้าต่าง Diagnostics (`ping.health`)
- **Clinic Period Filter & 3x3 Editor:** กรองช่วงเวลา (`ทั้งหมด` / `เดือนนี้` / `ไตรมาสนี้` / `ปีงบฯ ไทย 1 ต.ค.–30 ก.ย.`) และแก้ไขสรุป **3x3 Summary** บันทึกกลับไฟล์ Weekly Doc ผ่าน `capture_weekly_3x3`

### ขั้นตอนเปิดใช้ฝั่ง Apps Script (ทำครั้งเดียว)
1. วาง [Code.gs](Code.gs) เวอร์ชัน **v6.6.0** ทับของเดิมใน Apps Script แล้วกด **Save**
2. กด **Deploy → Manage deployments → Edit (ดินสอ) → Version: New version** → กด **Deploy**

---

## 9. ทดสอบ Offline บนเครื่อง

```bash
node tests/sync.test.js
node tests/frontend.test.js
```
