---
name: project-log-recorder
description: บันทึกงานพัฒนาระบบปฐมภูมิลง Rolling Log (YYYYQx_SYS_ROLLING), ตาราง 3. PROJECT_BOARD ใน 00_MASTER_LOG_DB และเอกสารใน 03_Project ใช้เมื่อแจ้งความคืบหน้าโครงการ ผลประชุม หรือ CPG ใหม่
---
# Project Log Recorder (`Rolling Log` & `Project Board` — v6.9)

บันทึกความคืบหน้าโครงการพัฒนาระบบบริการปฐมภูมิลง Rolling Log รายไตรมาส (`YYYYQx_SYS_ROLLING` ใน `03_Project` ID: `1yeEiK5hqTuPRfth1ssW_kXxVyepDMLOg`) และตาราง `3. PROJECT_BOARD` ใน `00_MASTER_LOG_DB` (`1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) — **ไม่บันทึกยอดผู้ป่วยรายวัน ไม่แก้ Living Weekly (`Weekly-Work-Wxx`) ไม่แก้ `2. BRIEF_LOG` (เว้นแต่สั่ง Cross-Link) และไม่แก้ตาราง 4–7 หรือ `00_EMAIL_DIGEST_LATEST`**

## 1) สกัดข้อมูล & โฟลเดอร์ `03_Project`
- อ่าน `3. PROJECT_BOARD` ก่อนเพื่อใช้ `proj_id` เดิมที่ตรงกัน; โครงการใหม่ตั้ง `<PREFIX>-NNN` (ตัวพิมพ์ใหญ่ เช่น `NCD-003`, `TM-002`, `PAL-001`, `GER-002`)
- **Domain & Folder IDs (`03_Project` = `1yeEiK5hqTuPRfth1ssW_kXxVyepDMLOg`):**
  - `ncd-clinic`: `1U-Akgrlsx97cSzcEm5zGVPT9lwdKUvML` | `telemedicine`: `1JNnNvk-AKiav1FxpfbALjvbe6TsPLBfR` *(ห้ามใช้ `telemed`)*
  - `home-ward`: `1qbYCf0gGZkq_DPsM0c_5JVMdf7btTrT-` | `pcu-service`: `1S-ljD3yVnCp7W6TcqIPrMcwy6RJU_XVq`
  - `geriatric`: `1qHogvexW97WNJb7a2N717_K6PJg1IXVh` | `palliative`: `1bp8ujwo4T9Bt3sedjqLQm1xRmGqcm3oM`
  - `others`: `1eCzgEwsTvbU_ERFkKunVl4mrxU_6uLeF` | `meetings` (บันทึกประชุมแยก): `1QZlFEeDsFXNTlKHcq3HF2gmocUqR31jL`

## 2) Rolling Log รายไตรมาส (`YYYYQx_SYS_ROLLING` — Append-Only)
- คำนวณไตรมาส (`01–03=Q1`, `04–06=Q2`, `07–09=Q3`, `10–12=Q4`); `2026Q4` = `1GIDMD2eewys27z4-MGpc0leYDUEwSx1tofT6ZjDSLA0`
- **ไตรมาสใหม่ (เช่น `2027Q1_SYS_ROLLING`):** ค้นใน `03_Project` ก่อน พบใช้ทันที; ไม่พบให้สร้าง Google Doc ใหม่ชื่อ `YYYYQ<n>_SYS_ROLLING` (มีหัวข้อ `QUARTER: YYYYQn | SCHEMA: v1 | MODE: APPEND-ONLY`, `# SYSTEM LOG RULES`, `# CARRY FORWARD PROJECTS` จากแถวที่ไม่ใช่ `done`/`dropped`, และ `# SYSTEM ENTRIES LOG`)
- ต่อท้ายไฟล์ด้วย `docs_agent:call` (*"Append directly after `<LAST_ENTRY_HEADER>`. DO NOT edit, delete, or reorder previous entries."*):
```markdown
## ENTRY | YYYY-MM-DD | SYS | <PROJ_ID> | Phase: <phase> | Impact: <High/Medium/Low>
**Project:** <ชื่อ> | **Domain:** <domain> | **Site:** <หน่วยบริการ>
- **Summary:** <ความคืบหน้าและการตัดสินใจ>
- **Metrics:** <ตัวชี้วัด: สถานะ>
- **Finding:** <ข้อค้นพบ> | **Blocker:** <ปัญหา หรือ -> | **Stakeholders:** <ผู้เกี่ยวข้อง>
- **Next Action:** <ก้าวถัดไป> | **Due:** <YYYY-MM-DD หรือ ->
- **Lesson Learned:** <บทเรียน> | **Ref:** [<Title>](<Full Google Doc URL>)
```

## 3) อัปเดต `3. PROJECT_BOARD` (11 คอลัมน์) + เอกสารแยก
- **Schema Lock:** `proj_id | name | domain | phase | stakeholder | blocker | next_action | due | last_update | impact | doc_url`
  - `proj_id`: `<PREFIX>-NNN` พิมพ์ใหญ่ | `domain`: ตรงรายการด้านบน (ห้าม `telemed`)
  - `phase`: **พิมพ์เล็กเท่านั้น** (`planning` | `in-progress` | `pilot` | `blocked` | `done` | `dropped`)
  - `blocker`: ไม่มีปัญหาใส่ **`-`** *(ห้าม `None`/`N/A`/`ไม่มีปัญหา`)*
  - `due`, `last_update`: ค.ศ. `YYYY-MM-DD` (`due` ใส่ `-` ได้) | `impact`: `High` | `Medium` | `Low`
  - `doc_url`: URL เต็ม (`https://docs.google.com/document/d/<FILE_ID>/edit`) ลำดับ: เอกสารแยก → Rolling Log → Living Weekly
- **หมายเหตุ Backend:** `Code.gs` v6.9.0 มี auto-normalizer ช่วยกันพลาดอยู่แล้ว แต่ AI ควรเขียนค่าตรงตาม Schema ตั้งแต่ต้นเพื่อลด warning
- **Update-in-Place & Anchor Rule:** มี `proj_id` เดิมแก้ในแถวเดิม (คงค่าที่ไม่เปลี่ยน); ใหม่ใช้ `docs_agent:call`: *"Locate the 11-column table under `3. PROJECT_BOARD`. Last non-empty row has `proj_id` = `<LAST_PROJ_ID>`. Insert new row directly INSIDE this exact 11-column table immediately after `<LAST_PROJ_ID>` (or update `<PROJ_ID>` in place). DO NOT create a separate table, blank rows, or delete existing rows."*
- **เอกสารแยก:** สร้างเฉพาะสเปกโครงการใหญ่ / CPG / แบบฟอร์มสำคัญ ตั้งชื่อ `YYYY-MM-DD_SYS_<PROJ_ID>_<Short-Title>` ใน `03_Project/<domain>/` แล้วผูก URL ในทั้ง `doc_url` และ Rolling Log
- **Cross-Link `2. BRIEF_LOG` (ทำเมื่อสั่ง):** เพิ่ม `<PROJ_ID>` ในช่อง `link_proj` ของแถว `YYYY-MM-DD` เดิมเท่านั้น

## 4) ตรวจไฟล์จริง & Safety
- เรียก `drive:download_file_content` (`export_mime_type: "text/plain"`) ตรวจ `00_MASTER_LOG_DB` และ `YYYYQx_SYS_ROLLING`: Entry อยู่ท้ายสุด, `PROJ_ID` มี 1 แถวเดียวไม่แตกตาราง, `phase` พิมพ์เล็ก, `blocker` ใช้ `-` เมื่อไม่มี, วันที่ `YYYY-MM-DD`, `doc_url` เต็ม
- ตอบสรุปด้วยตาราง `PROJ_ID | Phase | Next Action (Due)` + ลิงก์เอกสาร
- **Safety:** ห้ามบันทึกชื่อ/HN (PDPA), ไม่ใช้ Google Sheets, ห้ามลบแถวเก่าหรือแก้ตารางอื่น (ลด >50% ถูก Guardrail ใน `Code.gs` บล็อกซิงก์)
