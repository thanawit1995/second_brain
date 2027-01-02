# คู่มือตั้งค่า Auto-Deploy `Code.gs` จาก GitHub (ทำครั้งแรกครั้งเดียว)

เมื่อตั้งค่าเสร็จแล้ว ทุกครั้งที่ push `Code.gs` หรือ `appsscript.json` ขึ้น branch `main` (หรือกด **Run workflow** จากแอป GitHub บนมือถือ) ระบบจะอัปเดตและ deploy เวอร์ชันใหม่ของ Google Apps Script Web App ให้อัตโนมัติ โดย **URL เดิมไม่เปลี่ยน**

---

## ขั้นที่ 1: เปิด Apps Script API (1 คลิก)
1. เปิด https://script.google.com/home/usersettings
2. เปลี่ยน **Google Apps Script API** เป็น **On**

---

## ขั้นที่ 2: เก็บ Script ID และ Deployment ID
1. เปิดโปรเจกต์ Second Brain ใน https://script.google.com
2. **Script ID:** ไปที่ **Project Settings (⚙️)** → คัดลอก **Script ID**
3. **Deployment ID:** ไปที่ **Deploy → Manage deployments** → คัดลอก **Deployment ID** ของ Web App ตัวที่ใช้อยู่จริง *(ตัวที่ลงท้ายใน URL เดิม — จะช่วยให้ deploy ทับตัวเดิมโดย URL ไม่เปลี่ยน)*

---

## ขั้นที่ 3: ล็อกอิน `clasp` บนคอมพิวเตอร์ (ครั้งเดียว)
เปิด Terminal / PowerShell บนคอมพิวเตอร์ที่มี Node.js แล้วรัน:

```bash
npx @google/clasp@2.4.2 login
```

1. เบราว์เซอร์จะเปิดให้ล็อกอินด้วยบัญชี Google เจ้าของโปรเจกต์ Apps Script
2. เปิดดูไฟล์ token ที่ได้:
   - **macOS / Linux:** `cat ~/.clasprc.json`
   - **Windows (PowerShell):** `Get-Content $HOME\.clasprc.json`
3. คัดลอกข้อความ JSON ทั้งก้อนไว้ (**ห้าม commit ไฟล์นี้ขึ้น GitHub**)

---

## ขั้นที่ 4: เพิ่ม 3 GitHub Secrets
ไปที่ Repo `thanawit1995/second_brain` → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
| :--- | :--- |
| `CLASPRC_JSON` | JSON ทั้งก้อนจากไฟล์ `~/.clasprc.json` |
| `GAS_SCRIPT_ID` | Script ID จากขั้นที่ 2 |
| `GAS_DEPLOYMENT_ID` | Deployment ID จากขั้นที่ 2 *(สำคัญ: เพื่อให้ Web App URL เดิมไม่เปลี่ยน)* |

---

## ขั้นที่ 5: ทดสอบรันจากมือถือหรือคอม
1. เปิด GitHub → แท็บ **Actions** → เลือก **Deploy Apps Script (Code.gs)**
2. กด **Run workflow** (branch `main`)
3. รอ ~30 วินาที เมื่อขึ้นสีเขียว ✅ คือ `Code.gs` เวอร์ชันล่าสุดถูก deploy ขึ้น Apps Script เรียบร้อยแล้ว!

> **หมายเหตุความปลอดภัย:**
> - Workflow ใช้ `.claspignore` อัปโหลดเฉพาะ `Code.gs` และ `appsscript.json` เท่านั้น (ไม่แตะไฟล์หน้าเว็บ/prompts/tests)
> - ตรวจ syntax ด้วย Node.js ก่อนอัปโหลดทุกครั้ง และลบไฟล์ credential ออกจาก runner ทันทีในขั้นสุดท้าย (`if: always()`)
> - หาก token หมดอายุหรือถูก revoke ให้รัน `npx @google/clasp@2.4.2 login` ใหม่แล้วอัปเดต secret `CLASPRC_JSON`
