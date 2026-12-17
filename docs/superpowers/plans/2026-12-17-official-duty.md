# เมนู ไปราชการ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HR และอำนวยการบันทึกการไปราชการของบุคลากร (เมนูลำดับ 2) และให้เช็ควันทำงานนับวันไปราชการเป็นวันทำงาน

**Architecture:** ชีตใหม่ `ไปราชการ` + API `saveDuty` / `deleteDuty` ใน Code.gs; `buildData_` ส่ง `duty` (ทั้งหมดให้ HR/อำนวยการ, ของตัวเองให้บุคลากร). หน้าเว็บ: เมนู `duty` (ฟอร์ม + ตาราง), helper `dutyOn(p, iso)` ที่เช็ควันทำงานทั้ง 3 มุมมองใช้, รายการของตัวเองในหน้า การลาของฉัน

**Tech Stack:** Google Apps Script (V8) `apps-script/Code.gs`, หน้าเว็บไฟล์เดียว `apps-script/Index.html`, ทดสอบ `tests/server-tests.js` + `tests/client-tests.js` บน `tests/gasmock.js` รันด้วย `powershell -ExecutionPolicy Bypass -File tests\run-tests.ps1`

**Spec:** `docs/superpowers/specs/2026-12-17-official-duty-design.md`

## Global Constraints
- ชื่อเมนู / ชีต: `ไปราชการ` · เมนูลำดับที่ 2 ถัดจาก `เช็ควันทำงาน` ทั้งเมนู HR และเมนูอำนวยการ
- หัวชีต: `['id','staffId','ชื่อ-สกุล','ตั้งแต่','ถึง','สถานที่','เรื่อง','เลขที่หนังสือ','บันทึกโดย','เวลาบันทึก']` คอลัมน์ 4–5 เป็นข้อความ (yyyy-MM-dd)
- 1 แถว = 1 คน × 1 ครั้ง
- สิทธิ์บันทึก/แก้/ลบ: HR หรือ role `อำนวยการ` (`ROLE_OFFICER`); อื่น ๆ → `เฉพาะเจ้าหน้าที่ HR หรืออำนวยการเท่านั้น`
- ไปราชการไม่หักวันลา ไม่อยู่ใน PDF
- ป้าย/สี: "ไปราชการ" สีม่วง (`--duty:#7b4fd6; --duty-soft:#ece4fb`, dark: `#b89cf5` / `#2c2346`), รหัสในตารางเดือน `ร`
- ไฟล์ CRLF; แก้ด้วย Edit tool หรือ node script ที่รักษา CRLF; commit ด้วย `git -c user.name=healthregion1CHRO -c user.email=…` (ดู memory) และ `git fetch` ก่อน

## Review Focus
1. ถึง < ตั้งแต่, วันที่ผิดรูปแบบ, สถานที่ว่าง → ข้อความไทยชัดเจน ไม่บันทึกครึ่ง ๆ — test ใน Task 1
2. บุคลากรถูกลบแล้วยังมีแถวไปราชการค้าง → หน้าเว็บข้ามแถวที่ไม่มีคน ไม่ crash — test ใน Task 2
3. วันไปราชการชนวันลาอนุมัติ → เช็ควันทำงานแสดงการลา (ไม่นับซ้ำ) — test ใน Task 3
4. ไปราชการคร่อมวันหยุด/เสาร์-อาทิตย์ → นับเฉพาะวันทำการ — test ใน Task 3
5. บุคลากรทั่วไปไม่เห็นไปราชการของคนอื่น — test ใน Task 1

---

### Task 1: Server — ชีต ไปราชการ + saveDuty / deleteDuty + ส่งข้อมูล

**Files:** Modify `apps-script/Code.gs`, `tests/server-tests.js`

**Interfaces:**
- Produces: `saveDuty(token, d) -> {ok:true, ids:string[], data}` — `d = {id?, staffIds:string[], start, end, place, subject, docNo?}`; มี `id` = แก้แถวนั้น (ใช้ `staffIds[0]`), ไม่มี = เพิ่ม 1 แถวต่อคน
- Produces: `deleteDuty(token, id) -> {ok:true, data}`
- Produces: `buildData_().duty: [{id, staffId, start, end, place, subject, docNo, recordedBy}]`
- `SH.DUTY = 'ไปราชการ'`, `DUTY_HEAD`, `dutySh_()` ผ่าน `ensureSheet_(…, [4,5])`, เพิ่มทั้งสองใน `apiFn_`

- [ ] **Step 1: เขียน test ใน server-tests (บล็อกเดียวกับ officer, ใช้ HT/OT/B)**
  - `saveDuty` โดย HR สองคน → 2 แถว, คืน `ids.length === 2`, `data.duty` มีทั้งสอง
  - officer `saveDuty` ได้, officer แก้ (`id`) แถวของ HR ได้ (place เปลี่ยน)
  - บุคลากรทั่วไป → throws `/HR หรืออำนวยการ/`
  - `end < start` → throws `/วันที่/`; `start` = `'2569-01-01x'` → throws `/วันที่/`; place `''` → throws `/สถานที่/`; staffIds ที่ไม่มีในระบบ → throws `/ไม่พบบุคลากร/`
  - บุคลากรทั่วไป `bootstrap(...).data.duty` มีเฉพาะ `staffId === ตัวเอง`
  - `deleteDuty` → แถวหาย; id ไม่มี → throws `/ไม่พบรายการ/`
- [ ] **Step 2:** รัน tests → FAIL (`saveDuty is not a function`)
- [ ] **Step 3:** implement ใน Code.gs ตาม interfaces; เขียนใน `withLock_`; สถานที่/เรื่อง ตัดเหลือ 300 ตัว; `recordedBy = u.me.name`, เวลา `new Date()`; `buildData_` ใส่ `duty` (กรองตาม role)
- [ ] **Step 4:** รัน tests → PASS ทั้งหมด
- [ ] **Step 5:** commit `ไปราชการ: ชีต + saveDuty/deleteDuty (HR/อำนวยการ)`

### Task 2: Client — เมนู ไปราชการ (ฟอร์ม + ตาราง)

**Files:** Modify `apps-script/Index.html`, `tests/client-tests.js`

**Interfaces:**
- Consumes: Task 1 API, `d.duty`
- Produces: `S.duty` (array จาก applyData), view key `"duty"`, ฟอร์ม id `dutyForm`, ช่อง `du_start`/`du_end` (ใช้ `dateField`), `du_place`, `du_subject`, `du_doc`, รายการคนที่เลือก `S.dutyPick:Set<staffId>` (ช่องค้นหาด้วย `staffPicker` เพิ่มทีละคนเป็นชิป), ปุ่ม `data-act="duty-edit|duty-del|duty-del-ok"`

- [ ] **Step 1: เขียน client test**: HR เห็นเมนูลำดับ 2 = `ไปราชการ` (`#tabs button:nth-child(2)`); เพิ่ม 2 คน → ตารางมี 2 แถว และชีตมี 2 แถว; แก้สถานที่ของแถวแรก → ชีตเปลี่ยน; ลบ (ยืนยัน) → เหลือ 1; ลบบุคลากรที่มีไปราชการ → หน้า ไปราชการ ยังเปิดได้ ไม่มี JS error; officer เห็นเมนูลำดับ 2 = `ไปราชการ`
- [ ] **Step 2:** รัน → FAIL
- [ ] **Step 3:** implement: เพิ่ม `["duty","ไปราชการ"]` เป็นสมาชิกที่ 2 ใน `tabsHtml()` และเมนูอำนวยการ (บรรทัด `["workcheck","เช็ควันทำงานบุคลากร"],...`), เส้นทาง view ทั้ง HR/officer, `viewDuty()`: ฟอร์มด้านบน (โหมดแก้เมื่อ `S.dutyEdit`), ตารางกรองตามปีงบ `S.fy` (ช่วงวันที่ทับปีงบ) + ค้นหาชื่อ เรียงวันเริ่มล่าสุดก่อน คอลัมน์: ชื่อ-สกุล, ตั้งแต่–ถึง (จำนวนวันทำการ), สถานที่, เรื่อง/เลขที่, บันทึกโดย, ปุ่มแก้/ลบ
- [ ] **Step 4:** รัน → PASS
- [ ] **Step 5:** commit `ไปราชการ: เมนูลำดับ 2 บันทึก/แก้/ลบ`

### Task 3: Client — เช็ควันทำงาน + การลาของฉัน

**Files:** Modify `apps-script/Index.html`, `tests/client-tests.js`

**Interfaces:**
- Consumes: `S.duty`
- Produces: `dutyOn(p, iso) -> duty|null` (เฉพาะวันทำการ: `isWorkDay(iso)` และอยู่ในช่วง)

- [ ] **Step 1: เขียน client test**: บันทึกไปราชการคร่อมเสาร์-อาทิตย์ → รายวัน (วันทำการในช่วง) แสดง `ไปราชการ` และนับในช่อง "มาทำงาน"; ตารางเดือนมีรหัส `ร` เฉพาะวันทำการ ไม่มีในวันเสาร์; สรุปเดือน คอลัมน์มาทำงานรวมวันไปราชการ; วันที่ชนวันลาอนุมัติ → แสดงการลา ไม่ใช่ไปราชการ; บุคลากรทั่วไปเห็นตาราง "ไปราชการของฉัน" ในหน้า การลาของฉัน
- [ ] **Step 2:** รัน → FAIL
- [ ] **Step 3:** implement: ลำดับความสำคัญ `leaveOn` (อนุมัติ) > `dutyOn` > ติ๊ก; วันไปราชการ `canTick` = false, นับมาทำงาน 1; pill `<span class="pill k-duty">ไปราชการ</span>`; `WC` legend เพิ่ม `ร ไปราชการ`; `mineHtml` เพิ่มตาราง (ตั้งแต่–ถึง, สถานที่, เรื่อง) เมื่อมีรายการในปีงบ
- [ ] **Step 4:** รัน → PASS ทั้งชุด
- [ ] **Step 5:** commit `ไปราชการ: นับเป็นวันทำงานในเช็ควันทำงาน + การลาของฉัน`

### Task 4: Preview + deploy
- [ ] **Step 1:** ภาพหน้าจอ client-run.html (1366px) ของเมนู ไปราชการ และเช็ควันทำงาน ให้ผู้ใช้ดู รอ OK (memory: preview before push)
- [ ] **Step 2:** `git fetch`; ถ้ามี commit ใหม่ rebase บนนั้น; `powershell -ExecutionPolicy Bypass -File tools\deploy.ps1` → "ขึ้นระบบจริงแล้ว"
- [ ] **Step 3:** ตรวจ Pages มี `ไปราชการ` และ Actions `conclusion: success`
