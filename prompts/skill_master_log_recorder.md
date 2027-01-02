# Master Log Recorder (`Living Weekly` & `00_MASTER_LOG_DB` — v6.9)

บันทึกภาระงานคลินิกรายวัน ยอดผู้ป่วย และประเด็นพัฒนาระบบ ลงไฟล์ **Living Weekly** (`YYYY-MM-DD_SYS_Weekly-Work-Wxx` ใน `weekly_work` ID: `1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN`) และ **`00_MASTER_LOG_DB`** (ID: `1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8` ใน `00_Index` ID: `13VZbYJjdb71lYcL4Qdgs7pMDNN_PdK6W`) — **ไม่ใช้ Google Sheets และไม่สร้าง Daily Doc แยก**

> **สถาปัตยกรรมซิงก์ (Apps Script `Code.gs` v6.9.0):**
> - หลังบ้านซิงก์ `00_MASTER_LOG_DB` + `Weekly-Work-Wxx` + `00_EMAIL_DIGEST_LATEST` (`1L-FhH55xfY2WrRCflcwxoLm60xa_HAJLzCJ4YMSVkuY`) เข้า **Private Drive (`00_MASTER_DATA_LIVE.json`)** และให้บริการผ่าน Web App ที่ยืนยันตัวตนแล้วทุก **10 นาที** (สร้างไฟล์ Weekly ล่วงหน้าทุกวันจันทร์ 06:00 น. `Asia/Bangkok`)
> - `Code.gs` มี defensive normalizer, calendar-date validation, `ot_volume` count replacement และ Regression Guardrail อัตโนมัติ แต่ AI ต้องเขียนค่าตาม Schema ด้านล่างตั้งแต่ต้น
> - ขอบเขต: แก้เฉพาะ **Living Weekly สัปดาห์ปัจจุบัน** และตาราง **`2. BRIEF_LOG`** เท่านั้น ห้ามแก้ตาราง 3–7 หรือ `00_EMAIL_DIGEST_LATEST`

## Trigger
ใช้เมื่อผู้ใช้แจ้งยอดผู้ป่วย (เช่น `"เช้า 20 บ่าย 0"`), สรุปปิดวัน, หรือเริ่มสัปดาห์ใหม่/แจ้งยอดวันจันทร์ใหม่

## Autonomous Weekly Rollover (ห้ามปฏิเสธการสร้างไฟล์)
1. หาวันศุกร์ของสัปดาห์ ISO นั้น → ชื่อไฟล์ `YYYY-MM-DD_SYS_Weekly-Work-Wxx` (เช่น `2026-12-18_SYS_Weekly-Work-W51`)
2. ค้นหาใน `weekly_work` (`1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN`) ก่อนเสมอ — **พบแล้วใช้ทันที ห้ามสร้างซ้ำ**
3. **Fallback (เฉพาะกรณีไม่พบไฟล์จริงเท่านั้น):**
   - `drive:copy_file` จาก Weekly ล่าสุด แล้วเปลี่ยนชื่อเป็น `YYYY-MM-DD_SYS_Weekly-Work-Wxx`
   - ดึงตารางงานจาก Google Calendar (`JOB`, `Pealpeal-JOB`) เป็น **P1** และชีต **"ตารางงาน FM Sukhothai 2569"** (`1RaR4JBKmPKo4ga9eV1FVLxng34YQOr8ICvWXJnNqCw4`) เป็น **P2**
   - รีเซ็ตทั้ง 3 ส่วนด้วย `docs_agent:call`:
     - **หัวรายงาน & Key Metrics:** อัปเดตช่วงวันที่ และรีเซ็ตยอดเป็น `0 ราย (รออัปเดต)`
     - **ตาราง 9 คอลัมน์:** อัปเดต 7 วัน (จันทร์–อาทิตย์ ใส่ `(YYYY-MM-DD)` ในคอลัมน์แรก), เสาร์–อาทิตย์เป็น `วันหยุดสุดสัปดาห์`, วันทำงานที่ยังไม่มีตัวเลขใส่ `(รออัปเดต)`, วันหยุดใส่ `-`
     - **3x3:** คงหัวข้ออังกฤษ+ไทยทั้ง 3 และรีเซ็ตข้อย่อยเป็น `1. (รอสรุปปิดสัปดาห์ที่ xx)`
4. นำยอดที่ผู้ใช้แจ้งบันทึกทับแถวของวันนั้นทันที

## Schema Lock
- **Living Weekly (9 คอลัมน์เป๊ะ):**
  `วัน / วันที่ | งานเช้า (am_work) | ยอดเช้า (am_vol) | งานบ่าย (pm_work) | ยอดบ่าย (pm_vol) | เวรนอกเวลา (overtime / ot_vol) | รวม (ราย) | Home Ward / Palliative | ปัญหาคอขวด (Issues) & การดำเนินการ (Actions)`
- **`2. BRIEF_LOG` (13 คอลัมน์เป๊ะ):**
  `date | am_work | am_volume | pm_work | pm_volume | overtime | ot_volume | home_ward | palliative | issue | action | link_proj | doc_url`
- **รูปแบบค่า:**
  - `date`: ค.ศ. `YYYY-MM-DD` (ห้าม พ.ศ./`DD/MM/YYYY` และต้องมีอยู่จริงในปฏิทิน)
  - `am_volume` / `pm_volume` / `ot_volume`: จำนวนเต็มล้วน (ห้าม `"ราย"`, `"~"`, `"ประมาณ"`; ไม่มีใส่ `0` ใน `BRIEF_LOG`)
  - `overtime`: `BRIEF_LOG` ใช้ `ไม่มี` หรือ `OPD นอกเวลา` | Weekly ใช้ `-` หรือ `OPD นอกเวลา (<ตัวเลข> ราย)`
  - `home_ward` / `palliative`: `BRIEF_LOG` ใช้ `Y` / `N` | Weekly ใช้ `N / N`, `Y / N`, `N / Y`, `Y / Y`
  - `doc_url`: URL เต็มของไฟล์ Living Weekly (`https://docs.google.com/document/d/<FILE_ID>/edit`)
  - **Partial-Day Update-in-Place:** แก้เฉพาะช่องใหม่ในแถวเดิม **ห้ามทับค่าเช้า/บ่ายที่มีอยู่แล้วด้วย `0` หรือ `-` และห้ามเพิ่มแถวซ้ำ**

## ขั้นตอนบันทึก & ตรวจไฟล์จริง
1. อัปเดตแถววันนี้ + ช่อง `รวม (ราย)` + `Key Metrics` ใน Living Weekly ด้วย `docs_agent:call`
2. อัปเดต/แทรกแถวใน `2. BRIEF_LOG` ด้วย **Anchor Rule**:
   *"Locate the 13-column table under `2. BRIEF_LOG`. Last row has date `YYYY-MM-DD`. Update that row in place (preserving existing morning/afternoon fields) or insert directly INSIDE this exact 13-column table after the last row. DO NOT create a separate table or delete existing rows."*
3. **Mandatory Verification:** เรียก `drive:download_file_content` (`export_mime_type: "text/plain"`) ตรวจทั้ง `00_MASTER_LOG_DB` และ `Weekly-Work-Wxx`: (1) ตัวเลขล้วน + `Y`/`N` + `doc_url` เต็ม (2) มี 1 แถวเดียวไม่แตกตาราง (3) ยอดเช้า/บ่ายเดิมไม่หาย (4) สองไฟล์ตรงกัน

## Gotchas & Safety
- ช่วงบ่ายมีหลายงาน → รวมยอดใน `pm_volume`, ตั้ง `palliative = Y` ถ้ามีเคส, แยกรายละเอียดใน `pm_work`/`issue`
- **PDPA:** ห้ามบันทึกชื่อ/HN ผู้ป่วย | ห้ามลบแถวเก่าหรือแก้ตารางอื่น (ลด >50% ถูก Guardrail บล็อกซิงก์)
