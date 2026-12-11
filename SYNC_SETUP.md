# คู่มือติดตั้งและแก้ไขระบบซิงก์ Second Brain (Apps Script v6)

## 1. สาเหตุของปัญหาที่ผ่านมา และสิ่งที่ v6 แก้ไข

### จุดคอขวดเดิมที่ทำให้ชนเพดาน 6 นาที และหลุด `Address unavailable`
1. **อ่าน Google Doc ทีละเซลล์ผ่าน `DocumentApp` (~1,500+ RPC calls ต่อรอบ)**  
   ใน `00_MASTER_LOG_DB` มี 6 ตาราง (~130+ แถว / ~1,350+ เซลล์) และไฟล์ Weekly มีอีก ~70+ เซลล์  
   โค้ดเดิมเรียก `table.getRow(r).getCell(c).getText()` และซ้ำด้วย `editAsText().getLinkUrl()` ทำให้ Apps Script ใช้เวลารันกว่า **5–6 นาที** จนชนเพดาน `Exceeded maximum execution time` หรือพอถึงขั้นตอน Push ขึ้น GitHub หลังผ่านไป ~5 นาที 10–20 วินาที ก็ถูกตัดการเชื่อมต่อจนขึ้น `Exception: Address unavailable`
2. **ดึง SHA ด้วยการโหลด `00_MASTER_DATA.json` ทั้งก้อน (~514 KB)**  
   แทนที่จะดึงเฉพาะรายการไฟล์ของโฟลเดอร์ (metadata เล็กมาก) และไม่มี Retry/Backoff เมื่อ GitHub API หรือเครือข่ายสะดุดชั่วคราว
3. **ไม่มี `LockService` และ Time Budget**  
   หาก Trigger ทำงานซ้อนกันหรือมีการเรียก Web App (`doGet`) พร้อมกัน จะเกิด race condition / SHA 409 conflict และแย่งเวลา Execution จนหมด

### บั๊กแฝงเพิ่มเติมที่ตรวจพบและแก้ใน v6
- **W49 / W50 มี 9 คอลัมน์ (เพิ่ม `Home Ward / Palliative`)** แต่โค้ดเดิมอ้าง index ตายตัว `row.getCell(7)` ทำให้ `issue_action` ดึงค่า `"N / N"` ไปแสดงแทนคอลัมน์ปัญหา/การดำเนินการ และ `date_range` ไม่จับรูปแบบหัวรายงานแบบ `(7 – 13 ธันวาคม 2569)`
- **กรณีตารางถูกแตกเป็นหลายตารางใน Google Docs (เช่น `BRIEF_LOG`)**: โค้ดเดิมเขียนทับ (`briefLog = parsed`) ทำให้แถวที่แยกออกมาหายไป ตอนนี้เปลี่ยนเป็นต่อท้ายรวมกันอัตโนมัติ
- **ฝั่ง `index.html` (v9.9.6)**: ให้ความสำคัญกับคีย์ `weekly_living_schedule` / `weekly_summary_3x3` ก่อนคีย์เก่า `w42_*` และแยกสถานะการซิงก์ชัดเจนระหว่าง `🔄 อัปเดต` (สด), `⚠️ ค้างเกิน 24 ชม.`, และ `📦 แคชออฟไลน์`

### สิ่งที่ v6 ปรับปรุง
- **Google Docs API (`Docs.Documents.get`)**: อ่าน `00_MASTER_LOG_DB` และไฟล์ Weekly เพียง **1 request ต่อเอกสาร** พร้อม `fields` mask และดึง Hyperlink/Smart Chip (`richLink`) มาในรอบเดียว ลดเวลาอ่านเหลือหลักไม่กี่วินาที
- **Retry + Exponential Backoff**: รองรับทั้ง `Docs.Documents.get` (สำหรับ error ชั่วคราวเช่น `Service unavailable` โดยไม่ retry 401/403/404) และ `UrlFetchApp` ตอนเรียก GitHub API (รวมถึง auto-refresh SHA หากเจอ `409`/`422`)
- **Time Budget & `LockService`**: กันการรันซ้อนและหยุดก่อนชนเพดาน 6 นาที บันทึก `LAST_SYNCED_SIGNATURE` เฉพาะเมื่อ Push สำเร็จ พร้อมเก็บสถานะล่าสุดใน `LAST_SYNC_STATUS` และ `metadata.sync`
- **`doGet` เบาและเร็ว**: เรียกดูสถานะล่าสุดจาก `LAST_SYNC_STATUS` ได้ทันทีโดยไม่อ่านเอกสารซ้ำ (ใช้ `?force=1` เฉพาะเมื่อต้องการบังคับซิงก์)

---

## 2. ขั้นตอนอัปเดตโปรเจกต์ Google Apps Script (`Second_brain`)

เปิดโปรเจกต์ Apps Script:  
`https://script.google.com/d/1FaPqFyamTXQeBYQhbfSr3xcgOygP--lJr0wUnowzNFChBjb5em16reZ-/edit`

1. **วางโค้ด `Code.gs`**
   - คัดลอกเนื้อหาทั้งหมดจากไฟล์ `Code.gs` ใน repo นี้ไปวางแทนที่ `Code.gs` เดิมใน Apps Script แล้วกด Save (`Ctrl+S` / `Cmd+S`)

2. **เปิด Advanced Service: Google Docs API (จำเป็น)**
   - วิธีที่ A (แนะนำ): ในแถบซ้ายหัวข้อ **Services (+)** → เลือก **Google Docs API** → ตรวจสอบว่า **Identifier** เป็น `Docs` → กด **Add**
   - วิธีที่ B: ไปที่ **Project Settings (⚙️)** → ติ๊ก **Show "appsscript.json" manifest file in editor** → กลับไปที่ Editor แล้วนำเนื้อหาจาก `appsscript.json` ใน repo นี้ไปวางใน `appsscript.json`

3. **ตรวจสอบ `GITHUB_TOKEN`**
   - ไปที่ **Project Settings (⚙️) → Script Properties** ยืนยันว่ามี `GITHUB_TOKEN` (Fine-grained PAT ที่มีสิทธิ์ **Contents: Read and write** เฉพาะ repo `thanawit1995/second_brain`)
   - ใน Editor เลือกฟังก์ชัน **`testGitHubToken`** แล้วกด **Run** (ระบบอาจขออนุญาตสิทธิ์ OAuth ครั้งแรกสำหรับ Google Docs API ให้กด Allow)  
   - ตรวจสอบ Execution Log ว่าขึ้น `HTTP 200`, `"push": true` และดูวันหมดอายุของ Token

4. **ทดสอบจับเวลา (Dry Run — ยังไม่ Push)**
   - เลือกฟังก์ชัน **`diagnoseSync`** แล้วกด **Run**
   - ตรวจสอบใน Log ว่าเวลารวมลดลงจาก 5–6 นาทีเหลือเพียง **ไม่กี่วินาที**, พบตารางครบ, และเห็นข้อมูล `W50` + `brief_log` ครบถ้วน

5. **ล้าง Trigger ซ้ำซ้อนและตั้งใหม่**
   - เลือกฟังก์ชัน **`installSyncTrigger`** แล้วกด **Run** 1 ครั้ง (จะลบ Trigger เก่าของ `checkAndSyncToGitHub` ทั้งหมดแล้วสร้างใหม่ 1 ตัวทุก 10 นาที)
   - สามารถเลือก **`listSyncTriggers`** เพื่อตรวจซ้ำว่าเหลือ Trigger ที่ต้องการเพียงตัวเดียว

6. **สั่ง Push ข้อมูล W50 ขึ้น GitHub ทันที**
   - เลือกฟังก์ชัน **`forceSyncNow`** แล้วกด **Run** 1 ครั้ง
   - รอสัก ~30–60 วินาทีให้ GitHub Pages rebuild จากนั้นเปิด `https://thanawit1995.github.io/second_brain/` แล้วกดปุ่ม **🔄 ซิงก์** เพื่อตรวจดูข้อมูล W50, แถว `2026-12-02`–`2026-12-04`, และ `EMAIL_DIGEST_LOG` รอบล่าสุด 18 รายการ

---

## 3. ทดสอบ Offline บนเครื่อง (ทางเลือก)

สามารถรันชุดทดสอบ Unit Test ของ `Code.gs` ได้โดยไม่ต้องเชื่อมต่อ Google/GitHub:

```bash
node tests/sync.test.js
```
