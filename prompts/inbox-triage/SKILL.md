---
name: inbox-triage
description: คัดแยกไฟล์ในโฟลเดอร์ 04_Inbox-Notes ย้ายเข้า 05_Reference หรือ 99_Archive และจัดการรายการผูก Gemini Notebook (Code.gs v6.10.0 สแกน 05_Reference ขึ้น PWA อัตโนมัติแล้ว ไม่ต้องเขียนตาราง 6. NOTE_INBOX_LOG) ใช้เมื่อสั่ง triage หรือจัดระเบียบไฟล์ใน inbox
---
# Inbox Triage & Auto-Filing (`04_Inbox-Notes` — v6.10)

> **โหมด Inbox Zero (v6.10):**
> - **ไฟล์ที่รู้หมวดอยู่แล้ว (Zero-AI):** เซฟ PDF/Notability/CPG เข้าโฟลเดอร์ `05_Reference/<หมวด>` โดยตรงได้เลย — `Code.gs` v6.10.0 จะสแกนและ auto-index ขึ้น PWA Notes ให้อัตโนมัติทุก ~20 นาที (หรือทันทีเมื่อกด Sync) และแสดงคิวไฟล์ PDF ใหม่ที่รอเข้า NotebookLM ในแท็บ Notes
> - **หน้าที่ของ `@inbox-triage` เหลือเพียง "คัดแยก + ย้ายไฟล์จริง"** จาก `04_Inbox-Notes` (`1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H`) ไป `05_Reference` (`12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN`) หรือ `99_Archive` (`1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl`) — **ไม่ต้องแก้ตาราง `6. NOTE_INBOX_LOG` ใน `00_MASTER_LOG_DB` และไม่ต้องเรียก `drive:download_file_content` ตรวจ DB เว้นแต่ผู้ใช้สั่งชัดเจน** (ประหยัด token ~70% และลดความเสี่ยงตารางพัง)

## โหมดการทำงาน
- **Auto:** เมื่อสั่ง `"อัตโนมัติ"`, `"auto"`, `"จัดเลย"` หรือรันตามเวลา — ทำครบทุกขั้นรวดเดียว (ใช้ `others` เมื่อไม่แน่ใจ)
- **Interactive (ค่าเริ่มต้น):** แสดงตารางไม่เกิน 10 ไฟล์ รอ `"ตกลง"`, แก้ข้อ, หรือสั่งสร้างหมวดใหม่

## 1) สแกนแบบ Recursive (สูงสุด 10 ไฟล์จริง/รอบ)
1. เจาะเข้าโฟลเดอร์ย่อย (`application/vnd.google-apps.folder`) จนได้ไฟล์จริงครบ 10 ไฟล์ — **ห้ามหยุดแค่โฟลเดอร์ชั้นบนหรือย้ายโฟลเดอร์ทั้งก้อน** (ถ้าผู้ใช้ระบุโฟลเดอร์ย่อย ให้เริ่มที่โฟลเดอร์นั้นก่อน)
2. ตรวจเฉพาะ Metadata (`title`, `mimeType`, `modifiedTime`, `contentSnippet`) — ไม่อ่านทั้งไฟล์เว้นแต่ชื่อไม่ชัด
3. กำหนดปลายทาง: `archive` (ชั่วคราว/จบ/สลิป/ซ้ำ → `99_Archive`) หรือ `<ชื่อหมวดมาตรฐาน>` → `05_Reference`

### หมวดมาตรฐาน (ชื่อตรงเป๊ะ ห้ามคิดเอง)
| หมวด | Folder ID | คีย์เวิร์ด |
| :--- | :--- | :--- |
| `Alternative medicine` | `1kFzROakOIeUtV72VmKyzlUQYnvm6C_Sj` | สมุนไพร |
| `ENT` | `1jEbJ1jThjSlGz1ibJ0AISthJsX4mMBaQ` | หูคอจมูก |
| `ER` | `1p4gP29Iz2bHWoR7CY_o4NwTY68fffrPg` | ฉุกเฉิน |
| `Eye` | `1P-4L9QULTgbIiWMVW2UdkMS2USEfpsnw` | ตา |
| `Fammed knowledge` | `19uth5ZKzcAl6h5hK-yQWkCmkGWQ_IrU8` | FM/PCU |
| `Forensic medicine` | `1wjRFqcZMl96iewFI3jHTfQWc_Y_AIfRZ` | นิติเวช |
| `Geriatric Care` | `1zmO419_d8SrR3AlWgH4k0g1QavkdTOeP` | ผู้สูงอายุ |
| `Home Ward Project` | `1y0OjANNTIghH92ocBW1WNN_vAhqqUS0H` | Home Ward |
| `Internal medicine` | `1zu0KEFM0cdaj5xKqjWNiQHjTD1Ja7Eo0` | อายุรกรรม |
| `Investing` | `1NTSR0pdk41hMFCtWhUd--EVD1fzSDywf` | ลงทุน |
| `Learning` | `18g5-JD3di53KysCffqezFQu5L7falznt` | ทั่วไป/AI |
| `Medical guideline` | `1vK-Gy8m887aHPxRlvo7f-IitJC_5Mzkm` | CPG |
| `OB-GYN` | `1v39UI2fY0GFFyleyowMnIoT6s081PBd5` | สูตินรีเวช |
| `Occmed` | `1FzqIbF8McQmdA1Ly4_fAexw5JO2wst2R` | อาชีวเวชฯ |
| `Ortho and Rehab` | `1ztengu7EjgeG0kd7ZsvsyCj-jW10cEWH` | กระดูก/ฟื้นฟู |
| `Palliative care` | `113oEfm_c8Ek39vB_aOT-3tiAnhbU10Vf` | ประคับประคอง |
| `Pediatrics` | `1EPPLx8Z_Ou76RbysG0a68EXcfynEvlKR` | กุมารฯ |
| `Psychiatry` | `1m32OTeLLrKVm_5yBlbfPCCRYAlzeQJud` | จิตเวช |
| `Radiology` | `11UPLnJoLkhHc_msUywMCNIuZwMYADJyC` | รังสี/US |
| `Research & EBM` | `1kTXAvakSCoT2CLngwLuoWC-NL0cufnI8` | วิจัย/STATA |
| `Surgery` | `13fJaqTT6eNE01hN-hAmkeN1d9X0p2NnO` | ศัลย์ |
| `ประเมินสูญเสียสมรรถภาพ` | `1MbwdiMLDzjI3s2vuhC7wKECpbppyoa5F` | ประเมินสูญเสีย |
| `others` | `1dnod7SZsT1RF2IVJ52A_rGc0iYTE2KyK` | อื่นๆ |
| `99_Archive` | `1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl` | เก็บถาวร (ไม่ผูก NB) |

## 2) ย้ายไฟล์ & Smart Routing เข้า Notebook
- Interactive: แสดง `ข้อ | ต้นทาง/ชื่อไฟล์ | ชนิด/วันที่ | สรุป | ปลายทาง | Notebook` รอยืนยันก่อน
- ย้ายด้วย `drive:update_file` เฉพาะ **ไฟล์จริง** เข้า Folder ID ปลายทาง (**ห้ามย้าย/ลบโฟลเดอร์ที่ยังมีไฟล์**)
- สร้างหมวดใหม่ (Interactive เท่านั้น): เช็กซ้ำใน `05_Reference` แบบไม่สนพิมพ์ใหญ่-เล็ก → ไม่มีจึงสร้างโฟลเดอร์ `<ชื่อหมวดใหม่>` → ย้ายไฟล์เข้า `NEW_FOLDER_ID`
- **ผูก Gemini Notebook** (เฉพาะ `05_Reference`, ยกเว้น `99_Archive`):
  - Google Docs / Slides → ผูกผ่านลิงก์ที่รองรับ | `.txt` / `.md` → ส่งเป็น Text/Markdown Source | PDF แนบในแชท → File attachment
  - **PDF ส่วนตัวใน Drive (`application/pdf`):** **ห้ามส่ง `drive.google.com` เข้า Web URL และห้ามเปิดเบราว์เซอร์** — ข้ามการผูกและติด `[PDF-MANUAL]` (ไฟล์จะไปขึ้นในคิว `🧠 รอเข้า NotebookLM` บน PWA Notes อัตโนมัติเพื่อ batch เพิ่มทีเดียว)
  - **เบรกเกอร์:** ทดลองผูกไฟล์แรกก่อน ถ้าติด error URL/สิทธิ์ ให้หยุดผูกที่เหลือทันทีแล้วสรุปเป็น Checklist

## 3) การบันทึกฐานข้อมูล (Optional — เฉพาะเมื่อผู้ใช้สั่งลง DB)
- **ค่าเริ่มต้น:** **ข้ามขั้นนี้** เพราะ `Code.gs` v6.10.0 auto-index ทุกไฟล์ใน `05_Reference` เข้า `00_MASTER_DATA_LIVE.json` ให้เองแล้ว (คง `topic` เดิมไว้เมื่อจับคู่ File ID ตรงกัน)
- **เฉพาะเมื่อผู้ใช้สั่งเขียนลง `00_MASTER_LOG_DB` (`1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) ด้วยตัวเอง:** เพิ่มแถวในตาราง `6. NOTE_INBOX_LOG` (7 คอลัมน์: `captured | source_file | origin | topic | processed | links_to | doc_url`, `captured` = `YYYY-MM-DD`, `links_to` = ชื่อหมวดไม่มี `ref:`, `doc_url` = URL เต็ม) โดยใช้ Anchor Rule และตรวจทานด้วย `drive:download_file_content`

## 4) สรุปผล & Safety
- แสดงตาราง `ไฟล์ | หมวด/โฟลเดอร์ | สถานะ Notebook` + ยอดสำเร็จ + Checklist `[PDF-MANUAL]`/`[WARN]` (แยกตาม `05_Reference/<ชื่อหมวด>`) + ID หมวดใหม่ (ถ้ามี) + ยอดคงเหลือใน `04_Inbox-Notes`
- **Safety:** ห้ามบันทึกชื่อ/HN (PDPA), ห้ามเปลี่ยนแชร์เป็น `Anyone with the link`, ไม่ใช้ Google Sheets, ห้ามลบแถวเก่าใน `00_MASTER_LOG_DB`
