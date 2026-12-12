---
name: project-log-recorder
description: บันทึกงานพัฒนาระบบปฐมภูมิลง Rolling Log (YYYYQx_SYS_ROLLING), ตาราง 3. PROJECT_BOARD ใน 00_MASTER_LOG_DB และเอกสารใน 03_Project ใช้เมื่อแจ้งความคืบหน้าโครงการ ผลประชุม หรือ CPG ใหม่
---
# Project Log Recorder (Rolling Log & Project Board — v6.2)

บันทึกความคืบหน้าโครงการพัฒนาระบบบริการปฐมภูมิลง Rolling Log รายไตรมาส (`YYYYQx_SYS_ROLLING` ใน `03_Project` ID: `1yeEiK5hqTuPRfth1ssW_kXxVyepDMLOg`; Q4/2026: `1GIDMD2eewys27z4-MGpc0leYDUEwSx1tofT6ZjDSLA0`) และตาราง `3. PROJECT_BOARD` ใน `00_MASTER_LOG_DB` (`1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8`) พร้อมไฟล์แยกเฉพาะชิ้นสำคัญ

## โหมดการทำงาน & ขอบเขต (Scope Boundary)
- **อัตโนมัติ (Auto):** เมื่อแจ้งความคืบหน้าโครงการ ผลประชุม แนวทาง/CPG ใหม่ หรือปัญหาเชิงระบบ ให้บันทึกทันทีไม่ต้องรอถามซ้ำ (ถามเฉพาะกรณีไม่แน่ชัดว่าอัปเดต `proj_id` เดิมหรือเปิดใหม่)
- **แยกหน้าที่จาก `@master-log-recorder`:** สกิลนี้ **ไม่บันทึกยอดผู้ป่วยรายวัน ไม่สร้าง/แก้ไฟล์ Living Weekly (`Weekly-Work-Wxx`) ไม่เพิ่มแถว `2. BRIEF_LOG` และไม่แก้ตาราง 4–7 หรือ `00_EMAIL_DIGEST_LATEST`** (งานยอดรายวัน/สัปดาห์ใหม่ให้ใช้ `@master-log-recorder` v6.1.1 ที่ใช้ตาราง Weekly 9 คอลัมน์และเช็กไฟล์ที่ Apps Script สร้างไว้ก่อน)
- **Cross-Link `2. BRIEF_LOG` (ทำเมื่อสั่ง):** หากมีแถวของวันนั้น (`YYYY-MM-DD`) อยู่แล้ว แก้เฉพาะช่อง `link_proj` เพิ่ม `<PROJ_ID>` ในแถวเดิม ห้ามทับยอด/ภาระงานอื่น

## ขั้นที่ 1: สกัดข้อมูล, เทียบ `proj_id` และหมวด `03_Project`
1. อ่าน `3. PROJECT_BOARD` ก่อนเพื่อใช้ `proj_id` เดิมที่ตรงกัน (เช่น `DM-001`, `PED-001`, `SMC-001`, `NCD-002`, `HA-001`, `COC-001`, `TM-001`, `EDU-001`; Rolling เดิมมี `GER-001`, `HW-001`, `PC-003`) โครงการใหม่ตั้ง `<PREFIX>-NNN` (เช่น `NCD-003`, `TM-002`, `PAL-001`, `GER-002`)
2. สกัด: วันที่ ค.ศ. (`YYYY-MM-DD`), `domain`, `phase`, `impact`, `stakeholder`, `blocker`, `next_action`, `due` (`YYYY-MM-DD` หรือ `-`), สรุปผล/ตัวชี้วัด และบทเรียน
3. **Domain & Folder IDs ใน `03_Project` (`1yeEiK5hqTuPRfth1ssW_kXxVyepDMLOg`):**
   - `ncd-clinic` = `1U-Akgrlsx97cSzcEm5zGVPT9lwdKUvML`
   - `telemedicine` = `1JNnNvk-AKiav1FxpfbALjvbe6TsPLBfR` *(ห้ามใช้ `telemed`)*
   - `home-ward` = `1qbYCf0gGZkq_DPsM0c_5JVMdf7btTrT-`
   - `pcu-service` = `1S-ljD3yVnCp7W6TcqIPrMcwy6RJU_XVq`
   - `geriatric` = `1qHogvexW97WNJb7a2N717_K6PJg1IXVh`
   - `others` = `1eCzgEwsTvbU_ERFkKunVl4mrxU_6uLeF`
   - `meetings` = `1QZlFEeDsFXNTlKHcq3HF2gmocUqR31jL` *(บันทึกประชุมแยก)*
   - `palliative` = `1bp8ujwo4T9Bt3sedjqLQm1xRmGqcm3oM` *(ประคับประคอง)*

## ขั้นที่ 2: เปลี่ยนผ่าน Rolling Log รายไตรมาส (`YYYYQx_SYS_ROLLING`)
คำนวณไตรมาสจากวันที่ (`01–03=Q1`, `04–06=Q2`, `07–09=Q3`, `10–12=Q4`) -> `YYYYQ<n>_SYS_ROLLING` ใน `03_Project` (`1yeEiK5hqTuPRfth1ssW_kXxVyepDMLOg`):
- `2026Q4` ใช้ `1GIDMD2eewys27z4-MGpc0leYDUEwSx1tofT6ZjDSLA0`
- **ไตรมาสใหม่ (เช่น `2027Q1_SYS_ROLLING`):** ค้นใน `03_Project` ก่อน พบใช้ทันที; ไม่พบ **ห้ามปฏิเสธ** ให้สร้าง Google Doc ใหม่ชื่อ `YYYYQ<n>_SYS_ROLLING` ใน `03_Project` มีหัวข้อมาตรฐาน: `QUARTER: YYYYQn | SCHEMA: v1 | MODE: APPEND-ONLY`, `# SYSTEM LOG RULES`, `# CARRY FORWARD PROJECTS` (ดึงจาก `3. PROJECT_BOARD` ที่ไม่ใช่ `done`/`dropped`) และ `# SYSTEM ENTRIES LOG`

## ขั้นที่ 3: ต่อท้าย `YYYYQx_SYS_ROLLING` (Append-Only)
ใช้ `docs_agent:call` ต่อท้ายสุดของไฟล์พร้อม Anchor Entry สุดท้ายเดิม: *"Append directly at the very end of the document after the last entry (<LAST_ENTRY_HEADER>). DO NOT edit, delete, or reorder any previous entries."* รูปแบบ:
```markdown
## ENTRY | YYYY-MM-DD | SYS | <PROJ_ID> | Phase: <Phase> | Impact: <High/Medium/Low>
**Project:** <ชื่อโครงการ> | **Domain:** <domain> | **Site:** <หน่วยบริการ>
### Change Summary
<สรุปความคืบหน้าและผลการตัดสินใจ>
### Metrics & Status
| Metric Indicator | Current Status |
| :---- | :---- |
| <ตัวชี้วัด> | <สถานะปัจจุบัน> |
### Analysis & Action Items
* **Finding:** <ข้อค้นพบ> | **Blocker:** <ปัญหา หรือ None> | **Stakeholders:** <ผู้เกี่ยวข้อง>
* **Next Action:** <ก้าวถัดไป> | **Due:** YYYY-MM-DD
* **Lesson Learned:** <บทเรียน>
**Reference Documentation:** [<Title>](<Full Google Doc URL>)
```

## ขั้นที่ 4: อัปเดต `3. PROJECT_BOARD` ใน `00_MASTER_LOG_DB` (11 คอลัมน์)
- **Schema Lock:** `proj_id | name | domain | phase | stakeholder | blocker | next_action | due | last_update | impact | doc_url`
- **กฎรูปแบบค่า (ให้ WebApp & `Code.gs` ซิงก์ตรง):**
  - `proj_id`: พิมพ์ใหญ่ `<PREFIX>-NNN`
  - `domain`: `ncd-clinic` | `telemedicine` | `home-ward` | `pcu-service` | `geriatric` | `palliative` | `others`
  - `phase`: **ตัวพิมพ์เล็กเท่านั้น** (`planning` | `in-progress` | `pilot` | `blocked` | `done` | `dropped`) กันชิปกรองแตก
  - `blocker`: ไม่มีปัญหาให้ใส่ **`-`** (**ห้าม**ใส่ `None`, `N/A`, `ไม่มีปัญหา` เพราะหน้าเว็บนับเป็นติดขัดสีแดง)
  - `due`, `last_update`: ค.ศ. **`YYYY-MM-DD`** (`due` ใส่ `-` ได้; ห้าม พ.ศ. หรือ `DD/MM/YYYY`)
  - `impact`: `High` | `Medium` | `Low` | `doc_url`: URL เต็ม `https://docs.google.com/document/d/<FILE_ID>/edit` (ลำดับ: เอกสารแยก -> `YYYYQx_SYS_ROLLING` -> Living Weekly)
- **Update-in-Place & Anchor Rule:** มี `proj_id` เดิมแก้ในแถวเดิม (คงค่าที่ไม่เปลี่ยน ห้ามซ้ำ); โครงการใหม่ใช้ `docs_agent:call`: *"Locate the 11-column table under `3. PROJECT_BOARD`. The current last non-empty row has `proj_id` = `<LAST_PROJ_ID>`. Insert the new row directly INSIDE this exact 11-column table immediately after `<LAST_PROJ_ID>` (or update `<PROJ_ID>` in place). DO NOT create a separate standalone table, DO NOT insert blank rows, and DO NOT delete existing rows."*

## ขั้นที่ 5: เอกสารโครงการแยก (เฉพาะชิ้นสำคัญ)
สร้าง Google Doc แยก **เฉพาะสเปกโครงการใหญ่, CPG/Protocol หรือแบบฟอร์มสำคัญ** ตั้งชื่อ `YYYY-MM-DD_SYS_<PROJ_ID>_<Short-Title>` ใน `03_Project/<domain>/` แล้วผูก URL เต็มในทั้ง `3. PROJECT_BOARD.doc_url` และ `**Reference Documentation:**`

## ขั้นที่ 6: ตรวจทานหลังบันทึก (Mandatory Verification) & สรุปผล
1. เรียก `drive:download_file_content` (`export_mime_type: "text/plain"`) อ่าน `00_MASTER_LOG_DB` และ `YYYYQx_SYS_ROLLING` ตรวจ 4 ข้อ (พลาดให้แก้ซ้ำ):
   (1) Entry ใหม่อยู่ท้ายสุด Rolling Log และของเดิมไม่ถูกแก้ (2) `<PROJ_ID>` มี 1 แถวเดียวในตาราง `3. PROJECT_BOARD` เดิม ไม่แตกตาราง/ไม่เกิดแถวว่าง (3) `domain`, `phase` พิมพ์เล็ก, `blocker` ใช้ `-` เมื่อไม่มี, วันที่ ค.ศ. `YYYY-MM-DD`, `impact`, `doc_url` เต็ม (4) เอกสารแยก (ถ้ามี) อยู่ในโฟลเดอร์ `03_Project/<domain>/` ถูกต้อง
2. ตอบด้วยตาราง `PROJ_ID | Phase | Next Action (Due)` + ลิงก์เอกสาร

## Gotchas & Safety
- **PDPA:** ห้ามบันทึกชื่อ-สกุล หรือเลข HN ผู้ป่วยเด็ดขาด
- ไม่ใช้ Google Sheets (`PERMISSION_DENIED`) ห้ามลบแถวเก่าหรือแก้ตารางอื่นใน `00_MASTER_LOG_DB` (ลด >50% ถูก Regression Guardrail ใน `Code.gs` บล็อกซิงก์)
