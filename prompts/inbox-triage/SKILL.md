---
name: inbox-triage
description: คัดแยกไฟล์ในโฟลเดอร์ 04_Inbox-Notes ย้ายเข้า 05_Reference หรือ 99_Archive บันทึกลงตาราง 6. NOTE_INBOX_LOG ใน 00_MASTER_LOG_DB และจัดการรายการผูก Gemini Notebook ใช้เมื่อสั่ง triage หรือจัดระเบียบไฟล์ใน inbox
---
# Inbox Triage & Auto-Filing (04_Inbox-Notes v6.3)
คัดแยกไฟล์ใน `04_Inbox-Notes` (`1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H`) ย้ายเข้า `05_Reference` (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) หรือ `99_Archive` (`1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl`) จัดการ Gemini Notebook และลง `6. NOTE_INBOX_LOG` ใน `00_MASTER_LOG_DB` (`1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) ไม่ใช้ Google Sheets (ซิงก์เว็บทุก 10 นาที ห้ามลบแถวเดิม/แก้ตารางอื่น)

## โหมดการทำงาน
- **อัตโนมัติ (Auto-Triage):** เมื่อสั่ง `"อัตโนมัติ"`, `"auto"`, `"จัดเลย"` หรือรันตามเวลา ทำครบทุกขั้นรวดเดียวไม่ต้องรอถาม
- **ตรวจสอบ (Interactive):** เรียกปกติ แสดงตารางไม่เกิน 10 ไฟล์ รอพิมพ์ `"ตกลง"`, แก้ข้อ, หรือสั่งสร้างหมวดใหม่ (เช่น `"ข้อ 3 สร้างโฟลเดอร์ใหม่ชื่อ Dermatology"`)

## ขั้นที่ 1: สแกนและจัดหมวด (ล็อตละไม่เกิน 10 ไฟล์)
1. ค้นไฟล์ใน `04_Inbox-Notes` (`1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H`) ตรวจ Metadata (`title`, `mimeType`, `modifiedTime`, `contentSnippet`) ไม่ต้องอ่านทั้งไฟล์เว้นแต่ชื่อไม่สื่อความหมาย
2. action: `archive` (ชั่วคราว/จบ/สลิป/ไฟล์ซ้ำหรือฉบับย่อ -> `99_Archive` ไม่ผูก Notebook) หรือ `ref:<ชื่อหมวด>` -> `05_Reference` + จัดการ Notebook

### 23 หมวดมาตรฐาน + Archive (ตัวอักษรตรงเป๊ะ ห้ามคิดชื่อใหม่เอง; Auto ใช้ `others` หากไม่แน่ใจ)
- `Alternative medicine` = `1kFzROakOIeUtV72VmKyzlUQYnvm6C_Sj` (สมุนไพร/ฝังเข็ม)
- `ENT` = `1jEbJ1jThjSlGz1ibJ0AISthJsX4mMBaQ` (หูคอจมูก)
- `ER` = `1p4gP29Iz2bHWoR7CY_o4NwTY68fffrPg` (ฉุกเฉิน/ACLS)
- `Eye` = `1P-4L9QULTgbIiWMVW2UdkMS2USEfpsnw` (จักษุ)
- `Fammed knowledge` = `19uth5ZKzcAl6h5hK-yQWkCmkGWQ_IrU8` (เวชศาสตร์ครอบครัว/PCU)
- `Forensic medicine` = `1wjRFqcZMl96iewFI3jHTfQWc_Y_AIfRZ` (นิติเวช/กฎหมายแพทย์)
- `Geriatric Care` = `1zmO419_d8SrR3AlWgH4k0g1QavkdTOeP` (ผู้สูงอายุ/CGA)
- `Home Ward Project` = `1y0OjANNTIghH92ocBW1WNN_vAhqqUS0H` (Home Ward)
- `Internal medicine` = `1zu0KEFM0cdaj5xKqjWNiQHjTD1Ja7Eo0` (อายุรกรรม)
- `Investing` = `1NTSR0pdk41hMFCtWhUd--EVD1fzSDywf` (หุ้น/การเงิน)
- `Learning` = `18g5-JD3di53KysCffqezFQu5L7falznt` (ทักษะ/AI/ทั่วไป)
- `Medical guideline` = `1vK-Gy8m887aHPxRlvo7f-IitJC_5Mzkm` (CPG)
- `OB-GYN` = `1v39UI2fY0GFFyleyowMnIoT6s081PBd5` (สูตินรีเวช)
- `Occmed` = `1FzqIbF8McQmdA1Ly4_fAexw5JO2wst2R` (อาชีวเวชฯ)
- `Ortho and Rehab` = `1ztengu7EjgeG0kd7ZsvsyCj-jW10cEWH` (กระดูก/ฟื้นฟู)
- `Palliative care` = `113oEfm_c8Ek39vB_aOT-3tiAnhbU10Vf` (ประคับประคอง)
- `Pediatrics` = `1EPPLx8Z_Ou76RbysG0a68EXcfynEvlKR` (กุมารฯ/วัคซีน)
- `Psychiatry` = `1m32OTeLLrKVm_5yBlbfPCCRYAlzeQJud` (จิตเวช)
- `Radiology` = `11UPLnJoLkhHc_msUywMCNIuZwMYADJyC` (รังสี/US)
- `Research & EBM` = `1kTXAvakSCoT2CLngwLuoWC-NL0cufnI8` (วิจัย/STATA/EBM)
- `Surgery` = `13fJaqTT6eNE01hN-hAmkeN1d9X0p2NnO` (ศัลย์/แผล)
- `ประเมินสูญเสียสมรรถภาพ` = `1MbwdiMLDzjI3s2vuhC7wKECpbppyoa5F` (ประเมินสมรรถภาพ)
- `others` = `1dnod7SZsT1RF2IVJ52A_rGc0iYTE2KyK` (อ้างอิงอื่นๆ)
- `99_Archive` = `1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl` (เก็บถาวร ไม่ผูก Notebook)

## ขั้นที่ 2: นำเสนอหรือทำทันที
- อัตโนมัติ: ข้ามไปขั้นที่ 3 ทันที
- Interactive: แสดง `ลำดับ | ชื่อไฟล์ | ประเภท/วันที่ | สรุปย่อ | ปลายทาง | Notebook` รอ `"ตกลง"`, แก้ข้อ หรือสั่งสร้างหมวดใหม่

## ขั้นที่ 3: ย้ายไฟล์, จัดการ Notebook, บันทึกและตรวจ DB

### 3.1 ย้ายไฟล์ และสร้างหมวดใหม่เมื่อผู้ใช้สั่ง
- **หมวดมาตรฐาน:** ใช้ `drive:update_file` ย้าย `parentId` เข้า Folder ID ปลายทาง
- **สร้างหมวดใหม่ (เฉพาะโหมด Interactive):** (1) เช็กซ้ำใน `05_Reference` (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) แบบไม่สนตัวใหญ่-เล็ก ถ้ามีใช้ ID เดิม (2) ถ้าไม่มี สร้างโฟลเดอร์ย่อย `<ชื่อหมวดใหม่>` ตรงตัวอักษรใน `05_Reference` เก็บ `NEW_FOLDER_ID` (3) ย้ายไฟล์ด้วย `drive:update_file` เข้า ID นั้น

### 3.2 ผูก Gemini Notebook แยกตามประเภทไฟล์ (Smart Routing)
ทำกับไฟล์ใน `05_Reference` (23 หมวด + หมวดใหม่ที่ผู้ใช้สั่ง) ยกเว้น `99_Archive` โดยค้นหา/สร้าง Notebook ชื่อตรงหมวดปลายทางเป๊ะ:
1. **Google Docs / Slides:** ผูกเข้า Notebook อัตโนมัติผ่านลิงก์ที่รองรับ
2. **ไฟล์ `.txt` / `.md`:** อ่านเนื้อหาส่งเป็น Text/Markdown Source อัตโนมัติ
3. **PDF ที่ผู้ใช้แนบส่งในแชทโดยตรง:** ผูกอัตโนมัติผ่าน File attachment
4. **PDF ส่วนตัวใน Drive (`application/pdf` เช่น Notability/สไลด์/CPG):** **ห้ามส่งลิงก์ `drive.google.com` เข้า Web URL และห้ามเปิดเบราว์เซอร์** (ติด Sign-in `The source is unreachable` / บล็อก `gemini.google.com`) ให้ข้ามการผูก ย้ายไฟล์ + ลง Master DB (`processed = Y`) แล้วติด `[PDF-MANUAL]` (ดึงเป็น Text Source เฉพาะเมื่อผู้ใช้สั่งชัดแจ้ง)
- **เบรกเกอร์ 1 ไฟล์:** ลองผูกข้อ 1-2 กับไฟล์แรกก่อน ถ้าติด error URL/สิทธิ์ ให้หยุดผูกที่เหลือทันทีแล้วไปลง Checklist
- สถานะ: `[OK] ผูกเข้า Notebook "<ชื่อหมวด>" แล้ว` | `[PDF-MANUAL] รอเพิ่มผ่าน Google Drive ใน NotebookLM` | `[NEW-NB] สร้างโฟลเดอร์ "<ชื่อหมวดใหม่>" แล้ว ต้องสร้าง Notebook ชื่อเดียวกันเอง 1 ครั้ง` | `[WARN] ผูกไม่สำเร็จ (<เหตุผล>)` | `[SKIP] ไม่ต้องผูก (99_Archive)`

### 3.3 บันทึก 00_MASTER_LOG_DB หัวข้อ 6. NOTE_INBOX_LOG (Schema Lock)
ใช้ `docs_agent:call` เพิ่มแถวในตาราง `6. NOTE_INBOX_LOG` (`1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) ครบ **7 คอลัมน์**: `captured | source_file | origin | topic | processed | links_to | doc_url`
- `captured`: ค.ศ. `YYYY-MM-DD` (ห้าม พ.ศ.) | `source_file`: ชื่อไฟล์+นามสกุล | `origin`: `notability` | `meeting` | `lecture` | `literature` | `web`
- `topic`: สรุป 1 บรรทัด (PDPA ห้ามมีชื่อ/HN ผู้ป่วย) | `processed`: `Y`/`N` | `links_to`: ชื่อหมวดมาตรฐานเป๊ะ หรือ `<ชื่อหมวดใหม่>` หรือ `99_Archive` (ห้ามใส่ `ref:`)
- `doc_url`: `https://drive.google.com/file/d/<FILE_ID>/view?usp=drivesdk`
- **Anchor Rule:** ระบุชื่อแถวสุดท้ายเดิมใน `docs_agent:call`: *"Locate the 7-column table under `6. NOTE_INBOX_LOG`. The current last row has `source_file` = `<LAST_FILENAME>`. Insert the new row(s) directly INSIDE this exact 7-column table immediately after `<LAST_FILENAME>`. DO NOT create a separate standalone table and DO NOT delete existing rows."*

### 3.4 ตรวจไฟล์จริงหลังบันทึก (Mandatory Verification)
เรียก `drive:download_file_content` (`export_mime_type: "text/plain"`) บน `00_MASTER_LOG_DB` ตรวจท้าย `6. NOTE_INBOX_LOG` ทุกครั้ง: (1) ครบทุกไฟล์ (2) ไม่ซ้ำและอยู่ในตารางเดิมเดียว (3) `captured` เป็น `YYYY-MM-DD` ค.ศ. และ `links_to` ถูก (ไม่มี `ref:`) (4) `doc_url` เต็มรูปแบบ — ตกหล่นให้แทรกซ้ำและตรวจใหม่ก่อนตอบ

### 3.5 สรุปผลลัพธ์
แสดงตาราง `ไฟล์ | หมวด / โฟลเดอร์ | สถานะ Notebook | Master DB` พร้อม: (1) ยอดสำเร็จ (2) Checklist ไฟล์ `[PDF-MANUAL]`/`[WARN]` จัดกลุ่มตาม `05_Reference/<ชื่อหมวด>` ให้เปิด notebooklm.google.com -> `+ Add source` -> `Google Drive` แล้วเลือกตามรายการ (3) หากสร้างหมวดใหม่ให้พิมพ์ `- \`<ชื่อหมวดใหม่>\` = \`<NEW_FOLDER_ID>\` (<แนวทาง>)` (4) จำนวนไฟล์ที่เหลือใน `04_Inbox-Notes` พร้อมถามทำล็อตถัดไป

## Gotchas & Safety
- ห้ามบันทึกชื่อ/HN ผู้ป่วย (PDPA) และห้ามเปลี่ยนแชร์ Drive เป็น `Anyone with the link` เพื่อแก้ error ดึง URL ให้เพิ่มผ่านปุ่ม Google Drive บนเว็บ NotebookLM เท่านั้น
- ไม่ใช้ Google Sheets (`PERMISSION_DENIED`) ห้ามลบแถวเก่าหรือแก้ตารางอื่นใน `00_MASTER_LOG_DB` (ลด >50% ถูก Guardrail บล็อกซิงก์) ไฟล์ซ้ำ/ฉบับย่อลง `99_Archive`
