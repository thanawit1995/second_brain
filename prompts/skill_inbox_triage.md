# Inbox Triage, Notebook Linking & Auto-Filing (`04_Inbox-Notes` — v6.1)

สกิลสำหรับคัดแยกไฟล์ใหม่ใน **`04_Inbox-Notes`** (ID: `1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H`), ย้ายเข้าโฟลเดอร์ปลายทาง (`05_Reference` หรือ `99_Archive`), **ผูกไฟล์ความรู้เข้ากับ Gemini Notebook (NotebookLM) ที่มีชื่อตรงกับหมวดหมู่โดยอัตโนมัติ**, และบันทึกดัชนีลงหัวข้อ **`6. NOTE_INBOX_LOG`** ของ **`00_MASTER_LOG_DB`** (ID: `1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) โดยไม่ใช้ Google Sheets

> **สถาปัตยกรรมการซิงก์อัตโนมัติ (Apps Script v6.1.1):**
> - ระบบซิงก์ข้อมูลจาก `00_MASTER_LOG_DB` + `Weekly-Work-Wxx` + `00_EMAIL_DIGEST_LATEST` ขึ้น GitHub Pages อัตโนมัติทุก **10 นาที**
> - สกิลนี้ต้องแก้ไขเฉพาะ **ตารางหัวข้อ `6. NOTE_INBOX_LOG`** ใน `00_MASTER_LOG_DB` เท่านั้น ห้ามลบแถวเดิมหรือแก้ไขตารางอื่น (`2. BRIEF_LOG` – `5. WATCHLIST`, `7. EMAIL_DIGEST_LOG`) หรือไฟล์ `00_EMAIL_DIGEST_LATEST`

---

## โหมดการทำงาน (Execution Modes)
1. **โหมดอัตโนมัติ (Auto-Triage Mode)**:
   - หากผู้ใช้สั่งรันแบบอัตโนมัติ (เช่น มีคำว่า `"อัตโนมัติ"`, `"auto"`, `"จัดเลย"`, หรือรันผ่านการทำงานแบบกำหนดเวลา) **ให้ดำเนินการคัดแยก ย้ายไฟล์ ผูกเข้า Gemini Notebook และบันทึกลง `00_MASTER_LOG_DB` (`6. NOTE_INBOX_LOG`) ตาม `default_action` ทันทีในรวดเดียว โดยไม่ต้องหยุดรอให้ผู้ใช้พิมพ์ตกลง**
2. **โหมดตรวจสอบก่อนย้าย (Interactive Mode)**:
   - หากผู้ใช้เรียกใช้งานปกติโดยไม่ได้สั่งให้ทำอัตโนมัติทันที ให้แสดงตารางสรุป 10 ไฟล์พร้อมปลายทางและชื่อ Gemini Notebook เพื่อให้ผู้ใช้พิมพ์ `"ตกลง"` หรือแก้ไขเฉพาะข้อก่อนย้ายจริง

---

## ขั้นตอนที่ 1: สแกนและวิเคราะห์ไฟล์ (Scan & Metadata Triage)
1. ค้นหาไฟล์ในโฟลเดอร์ **`04_Inbox-Notes`** (ID: `1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H`) ใน Google Drive (ดึงทีละล็อต ล็อตละไม่เกิน **10 ไฟล์**)
2. ตรวจสอบ Metadata ของแต่ละไฟล์ (`title`, `mimeType`, `modifiedTime`, `contentSnippet`) โดย**ไม่ต้องอ่านเนื้อหาไฟล์ทั้งหมด** เว้นแต่ชื่อไฟล์ไม่สื่อความหมายเลย
3. ประเมินและกำหนดค่าเริ่มต้น (`default_action`) ให้แต่ละไฟล์:
   - **`archive`**: ไฟล์บันทึกชั่วคราว, งานที่จบไปแล้ว, สลิป/เอกสารทั่วไป, หรือไฟล์ซ้ำ/ฉบับย่อที่มีฉบับเต็มอยู่แล้ว -> ย้ายไป **`99_Archive`** (`1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl`) และ **ไม่ต้องผูกเข้า Gemini Notebook**
   - **`ref:<ชื่อหมวดมาตรฐาน>`**: เอกสารความรู้, แนวทางเวชปฏิบัติ (CPG), บทความวิชาการ, งานวิจัย/สถิติ, งานระบบปฐมภูมิ, หรือการลงทุน -> ย้ายไปโฟลเดอร์ย่อยที่ตรงกันใน **`05_Reference`** (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) และ **ต้องผูกเข้า Gemini Notebook ชื่อเดียวกัน**

### ตารางหมวดหมู่มาตรฐาน 23 หมวด (ต้องใช้ชื่อตัวสะกด/ตัวพิมพ์ใหญ่-เล็กให้ตรงเป๊ะ)
> ชื่อในคอลัมน์นี้ใช้เป็นทั้ง **(1) โฟลเดอร์ปลายทางใน Drive**, **(2) ชื่อ Gemini Notebook เป้าหมาย**, และ **(3) ค่า `links_to` ใน `00_MASTER_LOG_DB`** (ห้ามตั้งชื่อใหม่หรือสะกดคล้ายกันเองเด็ดขาด และในโหมดอัตโนมัติหากไม่เข้าหมวดไหนให้ใช้ `others` — **ยกเว้นกรณีผู้ใช้สั่งสร้างหมวดหมู่ใหม่เองอย่างชัดแจ้งในโหมด Interactive** ให้ทำตามขั้นตอนหมวดหมู่ใหม่ในข้อ 3.1)

| ชื่อหมวดมาตรฐาน (`links_to` / Gemini Notebook) | Folder ID ใน `05_Reference` | แนวทางเนื้อหา |
|---|---|---|
| `Alternative medicine` | `1kFzROakOIeUtV72VmKyzlUQYnvm6C_Sj` | แพทย์ทางเลือก, สมุนไพร, ฝังเข็ม |
| `ENT` | `1jEbJ1jThjSlGz1ibJ0AISthJsX4mMBaQ` | หู คอ จมูก |
| `ER` | `1p4gP29Iz2bHWoR7CY_o4NwTY68fffrPg` | เวชศาสตร์ฉุกเฉิน, อุบัติเหตุ, ACLS |
| `Eye` | `1P-4L9QULTgbIiWMVW2UdkMS2USEfpsnw` | จักษุวิทยา |
| `Fammed knowledge` | `19uth5ZKzcAl6h5hK-yQWkCmkGWQ_IrU8` | เวชศาสตร์ครอบครัว, ระบบปฐมภูมิ, PCU |
| `Forensic medicine` | `1wjRFqcZMl96iewFI3jHTfQWc_Y_AIfRZ` | นิติเวชศาสตร์, กฎหมายแพทย์ |
| `Geriatric Care` | `1zmO419_d8SrR3AlWgH4k0g1QavkdTOeP` | เวชศาสตร์ผู้สูงอายุ, CGA, ภาวะสมองเสื่อม |
| `Home Ward Project` | `1y0OjANNTIghH92ocBW1WNN_vAhqqUS0H` | ระบบดูแลผู้ป่วยที่บ้าน (Home Ward) |
| `Internal medicine` | `1zu0KEFM0cdaj5xKqjWNiQHjTD1Ja7Eo0` | อายุรศาสตร์, หัตถการอายุรกรรม |
| `Investing` | `1NTSR0pdk41hMFCtWhUd--EVD1fzSDywf` | การเงิน, หุ้น, การลงทุน |
| `Learning` | `18g5-JD3di53KysCffqezFQu5L7falznt` | การเรียนรู้ทั่วไป, ทักษะ, ภาษา, AI |
| `Medical guideline` | `1vK-Gy8m887aHPxRlvo7f-IitJC_5Mzkm` | แนวทางเวชปฏิบัติ (CPG) โรคต่างๆ |
| `OB-GYN` | `1v39UI2fY0GFFyleyowMnIoT6s081PBd5` | สูติศาสตร์และนรีเวชวิทยา |
| `Occmed` | `1FzqIbF8McQmdA1Ly4_fAexw5JO2wst2R` | อาชีวเวชศาสตร์, โรคจากการทำงาน |
| `Ortho and Rehab` | `1ztengu7EjgeG0kd7ZsvsyCj-jW10cEWH` | ออร์โธปิดิกส์และเวชศาสตร์ฟื้นฟู |
| `Palliative care` | `113oEfm_c8Ek39vB_aOT-3tiAnhbU10Vf` | การดูแลแบบประคับประคอง |
| `Pediatrics` | `1EPPLx8Z_Ou76RbysG0a68EXcfynEvlKR` | กุมารเวชศาสตร์, วัคซีนเด็ก |
| `Psychiatry` | `1m32OTeLLrKVm_5yBlbfPCCRYAlzeQJud` | จิตเวชศาสตร์ |
| `Radiology` | `11UPLnJoLkhHc_msUywMCNIuZwMYADJyC` | รังสีวิทยา, เอกซเรย์, อัลตราซาวด์ |
| `Research & EBM` | `1kTXAvakSCoT2CLngwLuoWC-NL0cufnI8` | วิจัย, ชีวสถิติ, STATA, EBM |
| `Surgery` | `13fJaqTT6eNE01hN-hAmkeN1d9X0p2NnO` | ศัลยศาสตร์, แผล, หัตถการศัลยกรรม |
| `ประเมินสูญเสียสมรรถภาพ` | `1MbwdiMLDzjI3s2vuhC7wKECpbppyoa5F` | การประเมินการสูญเสียสมรรถภาพฯ |
| `others` | `1dnod7SZsT1RF2IVJ52A_rGc0iYTE2KyK` | เอกสารอ้างอิงอื่นๆ ที่ไม่เข้าหมวดข้างต้น |
| `99_Archive` | `1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl` | เก็บถาวร (ไม่ต้องผูกเข้า Gemini Notebook) |

---

## ขั้นตอนที่ 2: การนำเสนอหรือดำเนินการทันที (Execute or Present)
- **กรณีโหมดอัตโนมัติ (Auto-Triage):** ข้ามการรอถามยืนยัน และเข้าสู่ **ขั้นตอนที่ 3** ทันที พร้อมแสดงตารางสรุปผลลัพธ์หลังทำครบทุกขั้นแล้ว
- **กรณีโหมดปกติ (Interactive):** แสดงตาราง Markdown สรุปทั้ง 10 ไฟล์:
  `ลำดับ | ชื่อไฟล์ | ประเภท/วันที่ | สรุปย่อ | ปลายทาง (Folder) | Gemini Notebook เป้าหมาย`
  และแจ้งให้ผู้ใช้พิมพ์ `"ตกลง"` เพื่อยืนยันทั้งหมด พิมพ์เลขข้อเพื่อเปลี่ยนหมวด/คำสั่ง หรือสั่งสร้างหมวดหมู่ใหม่ได้ (เช่น `"ข้อ 3 สร้างโฟลเดอร์ใหม่ชื่อ Dermatology"`)

---

## ขั้นตอนที่ 3: ย้ายไฟล์, ผูกเข้า Gemini Notebook, และบันทึกลง `00_MASTER_LOG_DB`

เมื่อดำเนินการ (จากโหมดอัตโนมัติ หรือหลังผู้ใช้ยืนยัน) **ต้องทำครบทั้ง 4 ขั้นตอนย่อยตามลำดับนี้**:

### 3.1 ย้ายไฟล์ (Move Files) และสร้างโฟลเดอร์หมวดใหม่เมื่อผู้ใช้สั่ง
- **กรณีหมวดหมู่มาตรฐานที่มีอยู่แล้ว:** ใช้เครื่องมือ `drive:update_file` ย้ายตำแหน่งไฟล์ (`parentId`) จาก `04_Inbox-Notes` ไปยัง Folder ID ของหมวดปลายทางตามตารางข้างต้น (`05_Reference/<ชื่อหมวด>` หรือ `99_Archive`)
- **กรณีผู้ใช้สั่งสร้างหมวดหมู่ใหม่ (User-Requested New Category Protocol — ทำเฉพาะเมื่อผู้ใช้สั่งอย่างชัดแจ้งในโหมด Interactive เท่านั้น ห้ามสร้างโฟลเดอร์ใหม่เองในโหมดอัตโนมัติ):**
  1. ตรวจสอบภายในโฟลเดอร์ `05_Reference` (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) ก่อนว่ามีโฟลเดอร์ชื่อนั้นอยู่แล้วหรือไม่ (เทียบทั้งตรงตัวและไม่สนตัวพิมพ์ใหญ่-เล็ก เพื่อป้องกันโฟลเดอร์ซ้ำ หากมีอยู่แล้วให้ใช้ Folder ID เดิมทันที)
  2. หากยังไม่มี ให้สร้างโฟลเดอร์ย่อยใหม่ชื่อ `<ชื่อหมวดใหม่>` (สะกดตรงตามที่ผู้ใช้ระบุทุกตัวอักษร) ภายใน `05_Reference` (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) และเก็บค่า `NEW_FOLDER_ID` ไว้
  3. ใช้ `drive:update_file` ย้ายไฟล์จาก `04_Inbox-Notes` เข้าไปใน `NEW_FOLDER_ID` นั้น

### 3.2 ผูกไฟล์เข้ากับ Gemini Notebook ชื่อเดียวกัน (Safe Native-Only Notebook Linking)
- **ทำกับทุกไฟล์ที่ย้ายไปใน `05_Reference` (ทั้ง 23 หมวดมาตรฐาน และหมวดใหม่ที่ผู้ใช้สั่งสร้างในข้อ 3.1) — ยกเว้นไฟล์ที่ย้ายไป `99_Archive`:**
  1. **กฎเหล็กห้ามส่ง Drive URL เข้าช่อง Web URL เด็ดขาด (No Drive-URL-as-Web-URL):** อนุญาตให้ผูกไฟล์อัตโนมัติ **เฉพาะเมื่อเครื่องมือ Gemini Notebook ในเซสชันนั้นมีตัวเลือก/พารามิเตอร์นำเข้าจาก Google Drive โดยตรง (Native Google Drive source / Drive File ID)** เท่านั้น — **ห้ามนำลิงก์ `https://drive.google.com/...` หรือ `https://docs.google.com/...` ไปส่งเข้าช่องเพิ่ม Web URL เด็ดขาด** เพราะไฟล์ใน Drive เป็นส่วนตัว (Private) จะติดหน้า Sign-in ของ Google ทำให้เกิด error *"เกิดข้อผิดพลาดในการดึงข้อมูล URL"* และทิ้งรายการ `!` สีแดงค้างใน Notebook
  2. ค้นหา Gemini Notebook ที่มี **ชื่อตรงกับชื่อหมวดหมู่ปลายทาง** (`<ชื่อหมวดมาตรฐาน>` หรือ `<ชื่อหมวดใหม่>`) หากยังไม่มีให้สร้างใหม่ด้วยชื่อนั้นตรงเป๊ะ
  3. **กฎเบรกเกอร์กันแดงยกล็อต (1-File Circuit Breaker):** ทดสอบผูกด้วย Native Google Drive source กับ **ไฟล์แรก 1 ไฟล์ก่อน** หากพบ error เกี่ยวกับ URL / ดึงข้อมูลไม่ได้ / สิทธิ์เข้าถึง / ไม่มีเครื่องมือ Drive import **ให้หยุดการผูกไฟล์ที่เหลือในรอบนั้นทันที** (ห้ามวนยิงซ้ำทีละหลายไฟล์จนเกิด `!` สีแดงเต็ม Notebook)
  4. หากเครื่องมือในเซสชันนั้นไม่มี Native Google Drive import หรือทดสอบไฟล์แรกแล้วติด error ดึงข้อมูล URL: **ให้ข้ามการยิงเพิ่ม Source เข้า Notebook** (เพื่อไม่สร้างรายการแดงค้าง), ดำเนินการย้ายไฟล์ + บันทึก `00_MASTER_LOG_DB` ให้เสร็จตามปกติ (`processed = Y`), และระบุสถานะเป็น `⏸️ รอเพิ่มเองผ่านปุ่ม Google Drive ใน NotebookLM (หลีกเลี่ยงบั๊กดึง URL)`
- **ห้ามข้ามขั้นตอนผูก Notebook แบบเงียบๆ เด็ดขาด:**
  - ต้องบันทึกสถานะรายไฟล์ไว้แสดงในตารางสรุปท้ายงาน:
    - `✅ ผูกเข้า Notebook "<ชื่อหมวด>" แล้ว` (หรือ `✅ สร้างและผูกเข้า Notebook "<ชื่อหมวดใหม่>" แล้ว` กรณีเพิ่งสร้าง Notebook ใหม่)
    - `⏸️ รอเพิ่มเองผ่าน Google Drive ใน NotebookLM (<เหตุผล เช่น เซสชันนี้รองรับเฉพาะ Web URL>)`
    - `⚠️ สร้างโฟลเดอร์ "<ชื่อหมวดใหม่>" ใน Drive แล้ว แต่ยังต้องสร้าง Gemini Notebook ชื่อ "<ชื่อหมวดใหม่>" เอง 1 ครั้งก่อน`
    - `⚠️ ผูกไม่สำเร็จ (<เหตุผลอื่น เช่น ไฟล์ใหญ่เกิน / ประเภทไฟล์ไม่รองรับ>)`
    - `➖ ไม่ต้องผูก (99_Archive)`

### 3.3 บันทึกประวัติลงฐานข้อมูลกลาง `00_MASTER_LOG_DB` (Schema Lock)
ใช้ `docs_agent:call` เพิ่มแถวข้อมูลลงในตารางหัวข้อ **`6. NOTE_INBOX_LOG`** ของ **`00_MASTER_LOG_DB`** (ID: `1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) ตามคอลัมน์มาตรฐาน **7 คอลัมน์เป๊ะ**:
`captured | source_file | origin | topic | processed | links_to | doc_url`

**กฎรูปแบบค่าที่ต้องปฏิบัติทุกครั้ง:**
- **`captured`**: วันที่ ค.ศ. รูปแบบ `YYYY-MM-DD` เท่านั้น (วันที่ปัจจุบันเวลาไทย ห้ามใส่ พ.ศ. `2569-...` หรือ `DD/MM/YYYY`)
- **`source_file`**: ชื่อไฟล์จริงพร้อมนามสกุล (ใช้เป็นคีย์กันซ้ำใน `Code.gs`)
- **`origin`**: เลือกจากค่ามาตรฐาน `notability`, `meeting`, `lecture`, `literature`, `web` (โน้ต/PDF จาก iPad ใช้ `notability`)
- **`topic`**: สรุปใจความสำคัญสั้นๆ 1 บรรทัด (ห้ามมีชื่อ-สกุล หรือเลข HN ของผู้ป่วยตามหลัก PDPA)
- **`processed`**: `Y` หรือ `N` (ตัวพิมพ์ใหญ่)
- **`links_to`**: ชื่อหมวดมาตรฐานจากตารางด้านบนเป๊ะๆ (เช่น `Palliative care`, `Research & EBM`, `others`), **หรือ `<ชื่อหมวดใหม่>` ที่ผู้ใช้สั่งให้สร้าง (ต้องตรงกับชื่อโฟลเดอร์ใน Drive และชื่อ Gemini Notebook ทุกตัวอักษร)**, หรือ `99_Archive` (**ห้ามใส่คำนำหน้า `ref:`**)
- **`doc_url`**: ลิงก์ Drive เต็มรูปแบบ `https://drive.google.com/file/d/<FILE_ID>/view?usp=drivesdk`

**กฎเหล็กด้านโครงสร้างตาราง (Strict Table Integrity & Anchor Rule):**
ต้องระบุชื่อไฟล์ของแถวสุดท้ายเดิมใน `6. NOTE_INBOX_LOG` ในคำสั่ง `docs_agent:call` ให้ชัดเจนทุกครั้ง เช่น:
*"Locate the 7-column table under `6. NOTE_INBOX_LOG`. The current last row has `source_file` = `<LAST_FILENAME>`. Insert the new row(s) directly INSIDE this exact 7-column table immediately after `<LAST_FILENAME>`. DO NOT create a separate standalone table and DO NOT delete existing rows."*

### 3.4 กฎบังคับตรวจสอบไฟล์จริงหลังบันทึก (Mandatory Post-Edit Verification)
เนื่องจาก `docs_agent:call` อาจเกิดอาการ Silent Failure (ตอบว่าสำเร็จแต่แถวไม่เข้าจริง):
- ทุกครั้งหลังสั่งแก้ไข `00_MASTER_LOG_DB` **ต้องเรียก `drive:download_file_content` (`export_mime_type: "text/plain"`)** มาตรวจสอบท้ายตาราง `6. NOTE_INBOX_LOG` ทันที โดยเช็คให้ครบ 4 ข้อก่อนตอบผู้ใช้:
  1. มีแถวของไฟล์ใหม่ครบทุกไฟล์
  2. ไม่มีแถว `source_file` ซ้ำ และอยู่ในตาราง `6. NOTE_INBOX_LOG` เดิมเพียงตารางเดียว (ไม่แตกตารางใหม่)
  3. วันที่ `captured` เป็น ค.ศ. `YYYY-MM-DD` และ `links_to` ตรงกับชื่อหมวดมาตรฐานหรือ `<ชื่อหมวดใหม่>` ที่ผู้ใช้สั่งสร้าง (ไม่มี `ref:`)
  4. `doc_url` เป็นลิงก์ Drive เต็มรูปแบบ
- หากพบว่าตกหล่น ให้สั่ง `docs_agent:call` แทรกซ้ำและตรวจยืนยันใหม่ก่อนตอบผู้ใช้

### 3.5 สรุปผลลัพธ์
แสดงตารางผลลัพธ์: `ไฟล์ | หมวด / โฟลเดอร์ | สถานะ Gemini Notebook | บันทึก Master DB` พร้อมแจ้ง:
- จำนวนไฟล์ที่ย้ายและผูก Notebook สำเร็จ
- **หากมีไฟล์สถานะ `⏸️` หรือ `⚠️` (ยังไม่ได้ผูกเข้า Notebook):** ให้สรุปเป็น **Checklist จัดกลุ่มตามโฟลเดอร์ปลายทาง (`05_Reference/<ชื่อหมวด>`) / ชื่อ Notebook** พร้อมรายชื่อไฟล์ที่เพิ่งย้ายเข้าโฟลเดอร์นั้นๆ แล้วแนะนำผู้ใช้เปิดเว็บ `notebooklm.google.com` → กด **`+ Add source`** → เลือก **`Google Drive`** → เข้าโฟลเดอร์ `05_Reference/<ชื่อหมวด>` แล้วเลือกไฟล์ตามรายการดังกล่าว (ห้ามใช้ URL ไปวางในช่อง Web Link)
- **หากมีการสร้างโฟลเดอร์หมวดหมู่ใหม่ในรอบนี้:** ให้แสดงแถวตาราง Markdown สำเร็จรูปไว้ท้ายสรุปเพื่อให้ผู้ใช้ก๊อปปี้ไปเติมในตารางหมวดมาตรฐานของสกิลได้ทันที:
  `| `<ชื่อหมวดใหม่>` | `<NEW_FOLDER_ID>` | <แนวทางเนื้อหาสั้นๆ> |`
- จำนวนไฟล์ที่ยังเหลือใน `04_Inbox-Notes` พร้อมถามว่าต้องการให้จัดการล็อตถัดไปเลยหรือไม่

---

## Gotchas & Safety
- ห้ามบันทึกข้อมูลระบุตัวตนผู้ป่วย (ชื่อ นามสกุล หรือเลข HN) ลงใน `topic` หรือชื่อไฟล์ที่บันทึกเด็ดขาดตามหลัก PDPA
- **ห้ามแก้ปัญหาดึงข้อมูล URL ไม่ได้ด้วยการเปลี่ยนสิทธิ์แชร์ไฟล์ใน Google Drive เป็นสาธารณะ (`Anyone with the link`) เด็ดขาด** เพื่อความปลอดภัยของข้อมูลการแพทย์และ PDPA — ให้เพิ่มผ่านตัวเลือก `Google Drive` บนเว็บ Gemini Notebook (`notebooklm.google.com`) แทนเสมอ
- ไม่ใช้ Google Sheets (`00_MASTER_INDEX`) เพื่อป้องกัน `PERMISSION_DENIED`
- ห้ามลบแถวเก่าหรือแก้ไขตารางอื่นใน `00_MASTER_LOG_DB` (หากจำนวนแถวลดลงเกิน 50% ระบบ Regression Guardrail ใน `Code.gs` จะบล็อกการซิงก์ขึ้นเว็บอัตโนมัติ)
- หากเจอไฟล์ซ้ำหรือฉบับย่อที่มีฉบับเต็มอยู่แล้ว ให้จัดลง `99_Archive` เพื่อไม่ให้ข้อมูลใน Gemini Notebook ซ้ำซ้อน
