// Drives Index.html through the DOM, with google.script.run backed by Code.gs in GasMock.
(function () {
  const log = [];
  window.__errors = [];
  window.addEventListener('error', e => window.__errors.push(e.message));
  window.addEventListener('unhandledrejection', e => window.__errors.push('unhandled: ' + (e.reason && e.reason.message || e.reason)));
  const m = GasMock.loadServer(window.CODE_GS); const A = m.api; const { cid } = GasMock;
  const HR_CID = cid('110170012345'), ST_CID = cid('320050011111');
  m.prompts.push('นายทดสอบ ผู้ดูแล', HR_CID); A.setupSystem();
  const T0 = A.login('ทดสอบ ผู้ดูแล', HR_CID).token;
  A.addHoliday(T0, '2026-10-23', 'วันปิยมหาราช'); // no default holidays any more — seed one for the holiday test
  A.saveStaff(T0, { name: 'นางสาวบานเย็น แสงแก้ว', level: 'ชำนาญการ', group: 'กลุ่มงานยุทธศาสตร์และสารสนเทศ+สุขภาพดิจิทัล', section: 'งานสุขภาพดิจิทัล', ptype: 'ข้าราชการ', cid: ST_CID });
  A.saveStaff(T0, { name: 'นายกิตติ ก้อนแก้ว', group: 'กลุ่มงานอำนวยการ', section: 'งานที่ไม่อยู่ในรายการ', ptype: 'พนักงานกระทรวง', cid: cid('320050044444') });
  m.cache.clear();
  const hasDate = o => { let b = false; (function w(x) { if (x instanceof Date) b = true; else if (x && typeof x === 'object') for (const k in x) w(x[k]); })(o); return b; };
  window.google = { script: { run: (function mk(ok, fail) {
    return new Proxy({}, { get: (_, fn) => {
      if (fn === 'withSuccessHandler') return h => mk(h, fail);
      if (fn === 'withFailureHandler') return h => mk(ok, h);
      return (...args) => setTimeout(() => {
        try { const r = A[fn](...args); if (hasDate(r)) { log.push('FAIL Date returned by ' + fn); ok && ok(null); } else ok && ok(JSON.parse(JSON.stringify(r === undefined ? null : r))); }
        catch (e) { fail && fail(new Error(e.message)); }
      }, 5);
    } });
  })(null, null) } };

  const $ = s => document.querySelector(s);
  const wait = ms => new Promise(r => setTimeout(r, ms || 60));
  const ok = (n, c, info) => log.push((c ? 'PASS ' : 'FAIL ') + n + (c || info === undefined ? '' : ' :: ' + info));
  const setv = async (sel, v, ev = 'change') => { const el = $(sel); if (!el) throw new Error('no ' + sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); if (ev === 'change') el.dispatchEvent(new Event('change', { bubbles: true })); await wait(); };
  const click = async sel => { const el = typeof sel === 'string' ? $(sel) : sel; if (!el) throw new Error('no ' + sel); el.click(); await wait(120); };
  const text = () => document.body.innerText;
  // ใบลาอยู่ 2 แท็บ: การลา (อนุมัติ/ไม่อนุมัติ/ยกเลิก) + รอพิจารณา
  const leaves = () => m.ss.getSheetByName('การลา')._s.rows.slice(1).concat((m.ss.getSheetByName('รอพิจารณา') ? m.ss.getSheetByName('รอพิจารณา')._s.rows.slice(1) : []));
  const staffRow = name => m.ss.getSheetByName('บุคลากร')._s.rows.find(r => r[1] === name);
  const login = async (u, p) => { await setv('#lg_user', u); await setv('#lg_pw', p, 'input'); $('#loginForm').requestSubmit(); await wait(200); };

  window.runClientTests = async function () {
    try {
      await wait(200);
      ok('login page shows', !!$('#loginForm'));
      await login('สมมติ ไม่มีชื่อ', '123');
      ok('wrong login shows error', /ไม่ถูกต้อง/.test(text()));
      await login('นายทดสอบ ผู้ดูแล', HR_CID);
      ok('HR login → first-login password modal', !!$('#pwForm'));
      await click('[data-act="pw-close"]');
      ok('summary visible', /สรุป/.test(text()) && /บานเย็น/.test(text()));
      const fyList = [...$('#fySel').options].map(o => +o.value), fyStart = 2570;
      ok('FY list: no year before system start', fyList.length > 0 && fyList.every(f => f >= fyStart) && !fyList.includes(fyStart - 1), JSON.stringify(fyList));

      // record leave, change dates after manual days override
      await click('[data-act="tab"][data-v="record"]');
      // ค้นหาบุคลากร: พิมพ์บางส่วนของชื่อ → เลือกด้วยแป้นลูกศร/Enter
      $('#f_staff_q').focus(); await wait();
      ok('staff search opens full list on focus', !$('#f_staff_list').hidden && document.querySelectorAll('#f_staff_list li[data-sp]').length === 3, document.querySelectorAll('#f_staff_list li[data-sp]').length);
      await setv('#f_staff_q', 'ไม่มีชื่อนี้', 'input');
      ok('staff search: no match message', /ไม่พบบุคลากร/.test($('#f_staff_list').innerText));
      await setv('#f_staff_q', 'สุขภาพดิจิทัล', 'input');
      ok('staff search by section', [...document.querySelectorAll('#f_staff_list li[data-sp]')].map(li => li.innerText).join('|').includes('บานเย็น') && document.querySelectorAll('#f_staff_list li[data-sp]').length === 1);
      await setv('#f_staff_q', 'แก้ว', 'input');
      ok('staff search by partial name', document.querySelectorAll('#f_staff_list li[data-sp]').length === 2 && !!$('#f_staff_list mark'));
      const kd = k => $('#f_staff_q').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      const target = [...document.querySelectorAll('#f_staff_list li[data-sp]')].findIndex(li => /บานเย็น/.test(li.innerText));
      for (let i = 0; i < target; i++) { kd('ArrowDown'); await wait(20); }
      kd('Enter'); await wait();
      const bid = $('#f_staff').value;
      ok('staff picked with keyboard', /บานเย็น/.test($('#f_staff_q').value) && bid && $('#f_staff_list').hidden && /สุขภาพดิจิทัล/.test($('.sp-sel').innerText), $('.sp-sel') && $('.sp-sel').innerText);
      await setv('#f_start_txt', '02/11/2569'); await setv('#f_end_txt', '02/11/2569');
      await setv('#f_days', '1.', 'input');
      ok('typing "1." keeps field', $('#f_days').value === '' || $('#f_days').value === '1.' , JSON.stringify($('#f_days').value));
      await setv('#f_days', '2', 'input');
      await setv('#f_end_txt', '04/11/2569');
      ok('date change clears manual days', $('#f_days').value === '', $('#f_days').value);
      ok('half-day select disabled for multi-day', $('#f_half').disabled === true);
      await setv('#f_note', 'ไข้หวัด', 'input'); $('#f_note').dispatchEvent(new Event('change', { bubbles: true })); await wait();
      ok('save button still in DOM after note change', !!document.querySelector('#leaveForm button[type=submit]'));
      await click('input[name="f_status"][value="approved"]');
      await click('#leaveForm button[type=submit]'); await wait(200);
      let L = leaves();
      ok('leave saved with auto days 3', L.length === 1 && Number(L[0][8]) === 3 && L[0][10] === 'ไข้หวัด', JSON.stringify(L));

      // half day + holiday handling
      await setv('#f_start_txt', '23/10/2569'); await setv('#f_end_txt', '23/10/2569');
      ok('holiday 23 Oct counts 0 days', /\(คำนวณอัตโนมัติ 0 วัน\)/.test(text()), (text().match(/คำนวณอัตโนมัติ[^)]*\)/) || [])[0]);
      await setv('#f_start_txt', '05/11/2569'); await setv('#f_end_txt', '05/11/2569');
      ok('half-day enabled for single day', $('#f_half').disabled === false);
      await setv('#f_half', 'am');
      await click('input[name="f_status"][value="approved"]');
      await click('#leaveForm button[type=submit]'); await wait(200);
      L = leaves();
      ok('half-day saved 0.5', L.length === 2 && Number(L[1][8]) === 0.5 && L[1][7] === 'am', JSON.stringify(L[1]));

      // calendar open then click save → should submit on first click
      await setv('#f_start_txt', '06/11/2569'); await setv('#f_end_txt', '06/11/2569');
      await click('[data-act="tdp-open"]');
      ok('calendar opened', !!$('.cal'));
      await click('input[name="f_status"][value="approved"]');
      await click('#leaveForm button[type=submit]'); await wait(200);
      ok('save works while calendar open', leaves().length === 3, leaves().length);

      // ปฏิทินการลา: เลื่อนไป พ.ย. 2569 (2–4 พ.ย. 3 วัน + 5 พ.ย. ครึ่งเช้า + 6 พ.ย.)
      await click('[data-act="tab"][data-v="calendar"]');
      ok('calendar tab shows month grid', !!$('.lc-grid') && document.querySelectorAll('.lc-wd').length === 7);
      const now = new Date(), diff = (2026 * 12 + 10) - (now.getFullYear() * 12 + now.getMonth());
      for (let i = 0; i < Math.abs(diff); i++) await click(`[data-act="cal-nav"][data-d="${diff > 0 ? 1 : -1}"]`);
      ok('calendar shows พฤศจิกายน 2569', /พฤศจิกายน 2569/.test($('.lc-title').innerText), $('.lc-title').innerText);
      const cell = d => $(`[data-act="cal-day"][data-d="${d}"]`);
      ok('leave days marked on grid', /\b1\b/.test(cell('2026-11-03').querySelector('.lc-count')?.innerText || '') && !!cell('2026-11-05').querySelector('.lc-k'), cell('2026-11-03').innerText);
      ok('day cell shows type + count, no names', /ลาป่วย\s*1/.test(cell('2026-11-03').querySelector('.lc-kinds')?.innerText || '') && !cell('2026-11-03').querySelector('.lc-chip') && !/บานเย็น/.test(cell('2026-11-03').innerText) && !cell('2026-11-07').querySelector('.lc-kinds'), cell('2026-11-03').innerText.replace(/\s+/g, ' '));
      ok('weekend not marked', !cell('2026-11-07').querySelector('.lc-count'));
      await click(cell('2026-11-05'));
      ok('day detail lists person with half-day', /ผู้ลาวันที่ 5 พ.ย. 2569/.test(text()) && /ครึ่งเช้า/.test(text()));
      ok('month list has 3 leaves', document.querySelectorAll('.tbl-wrap')[1]?.querySelectorAll('tbody tr').length === 3);
      const tileDays = k => Number((($(`.cx-tile[data-act="cal-kind"][data-k="${k}"] .val`) || {}).innerText || '').replace(/[^\d.]/g, ''));
      const sickDays = tileDays('sick');
      ok('summary tiles per type', !!$('.lc-stats') && sickDays > 0 && tileDays('all') === sickDays + tileDays('personal') + tileDays('vacation') && /คน · \d+ ครั้ง/.test($('.cx-tile[data-k="sick"]').innerText), [tileDays('all'), sickDays, tileDays('personal'), tileDays('vacation')].join(','));
      await click('.lc-per summary');
      const perRows = [...document.querySelectorAll('.lc-per-tbl tbody tr')];
      ok('per-person summary table', perRows.length >= 2 && /บานเย็น/.test(perRows[0].innerText) && /รวม/.test(perRows[perRows.length - 1].innerText) && perRows[perRows.length - 1].innerText.includes(String(sickDays)), perRows.map(r => r.innerText.replace(/\s+/g, ' ')).join(' | '));
      await click('.lc-per summary');
      ok('per-person summary collapses', !$('.lc-per-tbl'));
      await click('.cx-tile[data-act="cal-kind"][data-k="vacation"]');
      ok('tile click filters calendar', $('#cal_kind').value === 'vacation' && !cell('2026-11-03').querySelector('.lc-count') && tileDays('sick') === sickDays);
      await click('.cx-tile[data-act="cal-kind"][data-k="all"]');
      await setv('#cal_kind', 'vacation');
      ok('kind filter hides sick leave', !cell('2026-11-03').querySelector('.lc-count'));
      await setv('#cal_kind', 'all');

      // edit staff with section not in ORG → unchanged
      await click('[data-act="tab"][data-v="staff"]');
      const kid = staffRow('นายกิตติ ก้อนแก้ว')[0];
      await click(`[data-act="edit-staff"][data-id="${kid}"]`);
      ok('staff form open', !!$('#staffForm'));
      ok('legacy section shown', /งานที่ไม่อยู่ในรายการ/.test($('#s_section').innerHTML));
      $('#staffForm').requestSubmit(); await wait(250);
      ok('section preserved after edit', staffRow('นายกิตติ ก้อนแก้ว')[5] === 'งานที่ไม่อยู่ในรายการ', staffRow('นายกิตติ ก้อนแก้ว')[5]);
      const bRow = staffRow('นางสาวบานเย็น แสงแก้ว');
      await click(`[data-act="edit-staff"][data-id="${bRow[0]}"]`);
      ok('ORG group/section preselected', $('#s_group').value === 'กลุ่มงานยุทธศาสตร์และสารสนเทศ+สุขภาพดิจิทัล' && $('#s_section').value === 'งานสุขภาพดิจิทัล', $('#s_group').value + '|' + $('#s_section').value);
      await click('[data-act="cancel-staff"]');

      // person view + delete a leave
      await click('[data-act="tab"][data-v="summary"]');
      // ส่งออกเป็นชีต → กล่อง เปิดชีตเพื่อแก้ไข / ดาวน์โหลด PDF
      m.fetchHook.fn = () => ({ code: 200, body: '%PDF-1.4' });
      let dl = null; const oc = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) dl = this.download; else oc.call(this); };
      await click('[data-act="csv"]'); await wait(150);
      ok('export → dialog with sheet link + PDF button', !!$('#xTitle') && /#gid=\d+$/.test(($('#modal a.btn') || {}).href || '') && !!$('[data-act="export-pdf"]'), document.getElementById('toast').textContent);
      await click('[data-act="export-pdf"]'); await wait(150);
      HTMLAnchorElement.prototype.click = oc;
      ok('PDF downloads as file', dl === `บัญชีสรุปวันลาของบุคคล ปีงบ ${$('#fySel').value}.pdf`, dl);
      await click('[data-act="close-export"]');
      ok('export dialog closes', !$('#xTitle'));
      // แสดง .pdf: เปิดแท็บใหม่ แสดง PDF + ลิงก์ดาวน์โหลดชื่อไฟล์ถูกต้อง
      const ow = window.open; let pw = null;
      window.open = () => (pw = { closed: false, h: '', document: { open() {}, write(x) { pw.h += x; }, close() {} }, close() { pw.closed = true; } });
      const shown = () => pw && !pw.closed && /<iframe src="blob:/.test(pw.h) ? (pw.h.match(/download="([^"]+)"/) || [])[1] : null;
      ok('summary toolbar says แสดง .pdf', $('[data-act="pdf"]').textContent === 'แสดง .pdf');
      ok('แสดง .pdf button is orange', getComputedStyle($('[data-act="pdf"]')).backgroundImage.includes('rgb(226, 112, 15)'), getComputedStyle($('[data-act="pdf"]')).backgroundImage);
      await click('[data-act="pdf"]'); await wait(300);
      ok('แสดง .pdf: opens tab with PDF + download name, no dialog', shown() === `บัญชีสรุปวันลาของบุคคล ปีงบ ${$('#fySel').value}.pdf` && !$('#xTitle'), pw && pw.h.slice(0, 200));
      // .pdf รายบุคคล (แถวในหน้าสรุป)
      pw = null;
      const pdfRow = document.querySelector(`[data-act="person-pdf"][data-id="${staffRow('นางสาวบานเย็น แสงแก้ว')[0]}"]`);
      ok('summary rows have per-person .pdf button', document.querySelectorAll('[data-act="person-pdf"]').length === document.querySelectorAll('[data-act="person"]').length && !!pdfRow);
      await click(pdfRow); await wait(300);
      const pName = 'นางสาวบานเย็น แสงแก้ว';
      ok('per-person PDF shown in tab with name', shown() === `บัญชีสรุปวันลา ${pName} ปีงบ ${$('#fySel').value}.pdf`, pw && pw.h.slice(0, 200));
      m.fetchHook.fn = () => ({ code: 500, body: '' });
      await click(document.querySelector(`[data-act="person-pdf"][data-id="${pdfRow.dataset.id}"]`)); await wait(300);
      ok('PDF error stays open and shows the reason', pw.closed === false && /สร้าง PDF ไม่สำเร็จ/.test(pw.h) && /HTTP 500/.test(pw.h), pw.h.slice(-300));
      m.fetchHook.fn = () => ({ code: 200, body: '%PDF-1.4' });
      window.open = () => null; dl = null; HTMLAnchorElement.prototype.click = function () { if (this.download) dl = this.download; else oc.call(this); };
      await click(document.querySelector(`[data-act="person-pdf"][data-id="${pdfRow.dataset.id}"]`)); await wait(300);
      HTMLAnchorElement.prototype.click = oc; window.open = ow;
      ok('popup blocked → falls back to download', dl === `บัญชีสรุปวันลา ${pName} ปีงบ ${$('#fySel').value}.pdf`, dl);
      const ppr = m.ss.getSheetByName('บัญชีสรุปวันลารายบุคคล')._s.rows;
      ok('per-person sheet: title, name, balance + leave tables', ppr[0][0] === 'บัญชีสรุปวันลาของบุคคล' && ppr[3][1] === pName && ppr.some(r => r[0] === 'ลาพักผ่อน') && ppr.some(r => r[0] === 'ลำดับ') && ppr.some(r => /ลงชื่อ.*ผู้จัดทำ/.test(r[3])) && !ppr.some(r => r.some(c => /ผู้รายงาน/.test(c))) && !ppr.some(r => r.includes('เลขที่')));
      ok('pdf export sheet created with new name', !!m.ss.getSheetByName(`บัญชีสรุปวันลาของบุคคล ปีงบ ${$('#fySel').value}`));
      await click(`[data-act="person"][data-id="${bRow[0]}"]`);
      ok('person view shows balances', /คงเหลือ/.test(text()));
      const kBtn = document.querySelector('[data-act="edit-leave"]');
      ok('edit-leave button shown', !!kBtn);
      const kId = kBtn.dataset.id;
      await click(kBtn);
      ok('edit-leave modal opens', !!$('#editLeaveForm'));
      await setv('#el_kind', 'personal', 'change');
      ok('emergency option shown for personal', !$('.el-em').hidden);
      $('#el_emerg').checked = true; $('#el_emerg').dispatchEvent(new Event('change', { bubbles: true })); await wait();
      $('#editLeaveForm').requestSubmit(); await wait(250);
      ok('edit-leave modal closes after save', !$('#editLeaveForm'));
      const kRow = m.ss.getSheetByName('การลา')._s.rows.concat(m.ss.getSheetByName('รอพิจารณา') ? m.ss.getSheetByName('รอพิจารณา')._s.rows : []).find(r => r[0] === kId);
      ok('leave kind changed', kRow && kRow[3] === 'personal' && kRow[4] === true, kRow);
      await click(`[data-act="edit-leave"][data-id="${kId}"]`);
      await setv('#el_start_txt', '09/11/2569'); await setv('#el_end_txt', '10/11/2569');
      ok('edit-leave recomputes days', $('#el_days').value === '2', $('#el_days').value);
      $('#editLeaveForm').requestSubmit(); await wait(250);
      const kRow2 = m.ss.getSheetByName('การลา')._s.rows.concat(m.ss.getSheetByName('รอพิจารณา') ? m.ss.getSheetByName('รอพิจารณา')._s.rows : []).find(r => r[0] === kId);
      ok('leave dates changed', kRow2 && kRow2[5] === '2026-11-09' && kRow2[6] === '2026-11-10' && kRow2[8] === 2, kRow2);
      const askBtn = document.querySelector('[data-act="ask"][data-k^="del:"]');
      await click(askBtn); await click('[data-act="del-leave"]'); await wait(200);
      ok('delete leave', leaves().length === 2, leaves().length);
      // vacation card: 10/yr, no carry yet → quota 10; enter carry 5 → quota 15
      const card = re => [...document.querySelectorAll('.bal')].find(b => re.test(b.innerText) && /รวมสิทธิ์ปีนี้/.test(b.innerText));
      const vacCard = () => card(/ลาพักผ่อน/);
      const quotaOf = card => { const m = card.innerText.match(/รวมสิทธิ์ปีนี้\s*([\d.]+)/); return m && Number(m[1]); };
      ok('vacation quota 10 without carry', quotaOf(vacCard()) === 10, vacCard() && vacCard().innerText.slice(0, 200));
      await setv('#carry_vacation', '5', 'input'); await click('[data-act="save-carry"]'); await wait(200);
      const cr = m.ss.getSheetByName('ยอดยกมา')._s.rows.find(r => r[0] === bRow[0]);
      ok('carry saved to sheet', cr && Number(cr[5]) === 5 && cr[3] === '' && cr[4] === '', JSON.stringify(cr));
      ok('vacation quota 15 with carry 5', quotaOf(vacCard()) === 15, quotaOf(vacCard()));
      const sickCard = card(/ลาป่วย/);
      // remaining sick leaves after the delete: 2–4 Nov (3) + half day 5 Nov (0.5) → used 3.5, left 56.5
      ok('sick: quota 60, used 3.5, left 56.5', quotaOf(sickCard) === 60 && /56\.5/.test(sickCard.innerText) && /3\.5 วัน/.test(sickCard.innerText), sickCard && sickCard.innerText.replace(/\s+/g, ' ').slice(0, 300));

      // ขอยกเลิกวันลา: ครึ่งวัน 5 พ.ย. (แถวแรก เรียงล่าสุดก่อน) → ใช้ไป 3, คงเหลือ 57
      const usedSick = () => { const c = card(/ลาป่วย/); const mm = c && c.innerText.match(/ประจำปี \(ปีงบ \d+\)\s*([\d.]+) วัน/); return mm && Number(mm[1]); };
      await click('[data-act="ask"][data-k^="cxl:"]');
      ok('cancel form opens with reason box', !!$('#cxl_reason') && document.activeElement === $('#cxl_reason'));
      $('#cxlForm').requestSubmit(); await wait(200);
      ok('cancel without reason blocked', !!$('#cxl_reason') && !leaves().some(r => r[14] === 'ยกเลิก'));
      await setv('#cxl_reason', 'กลับมาปฏิบัติงาน', 'input'); $('#cxlForm').requestSubmit(); await wait(250);
      const cRow = leaves().find(r => r[14] === 'ยกเลิก');
      ok('cancel saved to sheet', cRow && Number(cRow[8]) === 0.5 && cRow[15] === 'กลับมาปฏิบัติงาน' && leaves().length === 2, JSON.stringify(cRow));
      ok('cancelled leave not counted (used 3)', usedSick() === 3 && /57/.test(card(/ลาป่วย/).innerText), usedSick());
      ok('cancelled row shown with reason', !!$('tr.cancelled') && /ยกเลิกแล้ว/.test($('tr.cancelled').innerText) && /กลับมาปฏิบัติงาน/.test($('tr.cancelled').innerText));
      await click('[data-act="ask"][data-k^="rst:"]'); await click('[data-act="restore-leave"]'); await wait(200);
      ok('restore counts again (used 3.5)', usedSick() === 3.5 && !$('tr.cancelled') && !leaves().some(r => r[14] === 'ยกเลิก'), usedSick());
      // ยกเลิกไว้อีกครั้งเพื่อตรวจมุมมองของบุคลากรตอนท้าย
      await click('[data-act="ask"][data-k^="cxl:"]'); await setv('#cxl_reason', 'ทดสอบ', 'input'); $('#cxlForm').requestSubmit(); await wait(250);

      // เมนูยกเลิกวันลา: กรองตามประเภท ยกเลิก/คืนสถานะ จากเมนูนี้ได้
      await click('[data-act="tab"][data-v="cancel"]');
      const tbls = () => [...document.querySelectorAll('#app table')].map(t => t.tBodies[0].rows.length);
      const tileVal = k => ($('.cx-tile[data-k="' + k + '"] .val') || {}).innerText || '';
      ok('cancel menu opens', /ยกเลิกวันลา ปีงบประมาณ/.test($('#app').innerText) && /^1/.test(tileVal('sick')) && /^1/.test(tileVal('all')) && /^0/.test(tileVal('vacation')), tileVal('all') + ' | ' + tileVal('sick'));
      // ยังไม่ค้นหาบุคลากร: ไม่แสดงรายการลาที่ยกเลิกได้ (แสดงข้อความให้ค้นหา) · ประวัติยังแสดง
      const cxPrompt = () => /ค้นหาบุคลากรเพื่อแสดงรายการลาที่ยกเลิกได้/.test($('#app').innerText);
      ok('cancel menu: list hidden until search, history shown', JSON.stringify(tbls()) === '[1]' && cxPrompt() && !$('#app tbody tr:not(.cancelled)') && /ทดสอบ/.test($('tr.cancelled').innerText), JSON.stringify(tbls()));
      await click('.cx-tile[data-act="cx-kind"][data-k="vacation"]');
      ok('filter by type (vacation → none)', tbls().length === 0 && cxPrompt(), JSON.stringify(tbls()));
      await click('.cx-tile[data-act="cx-kind"][data-k="sick"]');
      // ค้นหาชื่อบุคคล: พิมพ์บางส่วนของชื่อ → เลือกจากรายการ
      const cxPick = async q => { $('#cx_staff_q').focus(); await wait(); await setv('#cx_staff_q', q, 'input');
        const li = $('#cx_staff_list li[data-sp]'); if (!li) throw new Error('no match for ' + q);
        li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); await wait(150); };
      $('#cx_staff_q').focus(); await wait();
      ok('cancel menu: name search opens list', !$('#cx_staff_list').hidden && document.querySelectorAll('#cx_staff_list li[data-sp]').length === 3);
      await setv('#cx_staff_q', 'กิตติ', 'input');
      ok('cancel menu: name search filters', document.querySelectorAll('#cx_staff_list li[data-sp]').length === 1 && !!$('#cx_staff_list mark'));
      await cxPick('กิตติ');
      ok('cancel menu: pick person filters table', $('#cx_staff_q').value.includes('กิตติ') && $('#cxstaff').value !== 'all' && tbls().length === 0 && !cxPrompt() && /ไม่มีรายการลาที่ตรงเงื่อนไข/.test($('#app').innerText));
      await click('[data-act="sp-clear"][data-for="cx_staff_q"]');
      ok('cancel menu: clear person = list hidden again', $('#cxstaff').value === 'all' && $('#cx_staff_q').value === '' && JSON.stringify(tbls()) === '[1]' && cxPrompt(), JSON.stringify(tbls()));
      await cxPick('บานเย็น');
      ok('filter by type + staff (sick)', JSON.stringify(tbls()) === '[1,1]', JSON.stringify(tbls()));
      await click('#app tbody tr:not(.cancelled) [data-act="ask"][data-k^="cxl:"]');
      await setv('#cxl_reason', 'ยกเลิกจากเมนู', 'input'); $('#cxlForm').requestSubmit(); await wait(250);
      ok('cancel from menu saved', leaves().filter(r => r[14] === 'ยกเลิก').length === 2 && leaves().some(r => r[15] === 'ยกเลิกจากเมนู') && /^2/.test(tileVal('sick')) && JSON.stringify(tbls()) === '[2]', JSON.stringify(tbls()));
      const rr = [...document.querySelectorAll('#app tr.cancelled')].find(r => /ยกเลิกจากเมนู/.test(r.innerText));
      await click(rr.querySelector('[data-k^="rst:"]')); await click('[data-act="restore-leave"]'); await wait(200);
      ok('restore from menu', leaves().filter(r => r[14] === 'ยกเลิก').length === 1 && !leaves().some(r => r[15] === 'ยกเลิกจากเมนู') && JSON.stringify(tbls()) === '[1,1]', JSON.stringify(tbls()));
      // ยกเลิกเฉพาะบางวัน: ลาป่วย 2–4 พ.ย. (3 วัน) ยกเลิกเฉพาะ 3 พ.ย.
      await click('#app tbody tr:not(.cancelled) [data-act="ask"][data-k^="cxl:"]');
      ok('cancel form has date range (default = whole leave)', !!$('#cxl_from') && !!$('#cxl_to') && $('#cxl_from').value === '2026-11-02' && $('#cxl_to').value === '2026-11-04' && /3 วันทำการ \(ทั้งรายการ\)/.test($('#cxl_days').innerText), $('#cxl_days') && $('#cxl_days').innerText);
      await setv('#cxl_reason', 'มาปฏิบัติงาน 3 พ.ย.', 'input');
      await setv('#cxl_from', '2026-11-03'); await setv('#cxl_to', '2026-11-02');
      ok('range check: to before from warned', /ไม่ก่อน/.test($('#cxl_days').innerText) && $('#cxl_reason').value === 'มาปฏิบัติงาน 3 พ.ย.');
      $('#cxlForm').requestSubmit(); await wait(250);
      ok('to before from not saved', leaves().filter(r => r[14] === 'ยกเลิก').length === 1 && !!$('#cxlForm'));
      await setv('#cxl_to', '2026-11-03');
      ok('preview shows 1 day cancelled, 2 kept', /ยกเลิก 1 วันทำการ/.test($('#cxl_days').innerText) && /คงเหลือเป็นวันลา 2 วัน/.test($('#cxl_days').innerText), $('#cxl_days').innerText);
      $('#cxlForm').requestSubmit(); await wait(250);
      const part = leaves().filter(r => r[1] === leaves().find(x => x[15] === 'มาปฏิบัติงาน 3 พ.ย.')[1] && r[3] === 'sick' && r[5] >= '2026-11-02' && r[6] <= '2026-11-04').map(r => [r[5], r[6], r[8], r[14] || '-'].join('|')).sort();
      ok('partial cancel splits leave in sheet', JSON.stringify(part) === JSON.stringify(['2026-11-02|2026-11-02|1|-', '2026-11-03|2026-11-03|1|ยกเลิก', '2026-11-04|2026-11-04|1|-']), JSON.stringify(part));
      ok('partial cancel shown in menu', JSON.stringify(tbls()) === '[2,2]' && /^2/.test(tileVal('sick')), JSON.stringify(tbls()));
      const pr = [...document.querySelectorAll('#app tr.cancelled')].find(r => /มาปฏิบัติงาน 3 พ\.ย\./.test(r.innerText));
      await click(pr.querySelector('[data-k^="rst:"]')); await click('[data-act="restore-leave"]'); await wait(200);
      ok('restore partial cancel', leaves().filter(r => r[14] === 'ยกเลิก').length === 1 && JSON.stringify(tbls()) === '[3,1]', JSON.stringify(tbls()));
      await click('[data-act="ask"][data-k^="cxl:"]');
      const oneRow = $('#cxlForm') && $('#cxlForm').closest('tr');
      ok('single-day leave: no date range', oneRow && !/ – /.test(oneRow.cells[2].innerText) && !$('#cxl_from'), oneRow && oneRow.cells[2].innerText);
      await click('[data-act="cancel"]');

      // settings: add holiday via UI
      await click('[data-act="tab"][data-v="settings"]');
      if ($('#h_d_txt')) { await setv('#h_d_txt', '05/12/2569'); await setv('#h_n', 'ทดสอบ', 'input'); $('#holForm').requestSubmit(); await wait(200); }
      ok('add holiday via UI', m.ss.getSheetByName('วันหยุด')._s.rows.some(r => r[0] === '2026-12-05'));

      // settings: leave entitlement rows are read-only until แก้ไข
      const typeRow = code => m.ss.getSheetByName('สิทธิ์การลา')._s.rows.find(r => r[0] === code);
      ok('types read-only by default', !$('[data-cfg]') && document.querySelectorAll('[data-act="edit-type"]').length === 4);
      await click('[data-act="edit-type"][data-id="emp"]');
      ok('edit shows inputs for one row only', document.querySelectorAll('[data-cfg]').length === 4 && !!$('[data-cfg="emp.sick"]') && !!$('[data-act="save-type"]'));
      ok('other edit buttons disabled while editing', $('[data-act="edit-type"][data-id="gov"]').disabled === true);
      await setv('[data-cfg="emp.personal"]', '12', 'input');
      await click('[data-act="cancel-type"]');
      ok('cancel discards', !$('[data-cfg]') && Number(typeRow('emp')[3]) === 10, JSON.stringify(typeRow('emp')));
      await click('[data-act="edit-type"][data-id="emp"]');
      await setv('[data-cfg="emp.personal"]', '-1', 'input');
      await click('[data-act="save-type"]');
      ok('negative rejected, still editing', !!$('[data-cfg]') && Number(typeRow('emp')[3]) === 10);
      await setv('[data-cfg="emp.personal"]', '12', 'input');
      await click('[data-act="save-type"]'); await wait(200);
      ok('save-type writes sheet and closes edit', !$('[data-cfg]') && Number(typeRow('emp')[3]) === 12 && Number(typeRow('gov')[3]) === 45, JSON.stringify(typeRow('emp')));

      // ไปราชการ (HR): เมนูลำดับ 2 · เพิ่ม 2 คน · แก้ · ลบ
      const dutyRows = () => (m.ss.getSheetByName('ไปราชการ') ? m.ss.getSheetByName('ไปราชการ')._s.rows.slice(1) : []);
      const tab2 = document.querySelectorAll('#tabs [data-act="tab"]')[1];
      ok('HR menu #2 = ไปราชการ', tab2 && tab2.dataset.v === 'duty' && tab2.textContent.trim() === 'ไปราชการ', tab2 && tab2.outerHTML);
      await click('[data-act="tab"][data-v="duty"]');
      ok('duty view shows form + empty list', !!$('#dutyForm') && /ไม่มีรายการไปราชการ/.test(text()));
      const duPick = async name => { $('#du_staff_q').focus(); await setv('#du_staff_q', name, 'input'); await wait();
        $('#du_staff_q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(); };
      await duPick('บานเย็น'); await duPick('กิตติ');
      ok('duty: two people picked as chips', document.querySelectorAll('[data-act="du-unpick"]').length === 2, $('#dutyForm').innerText);
      await setv('#du_start_txt', '22/12/2569'); await setv('#du_end_txt', '24/12/2569');
      await setv('#du_place', 'สสจ.ลำปาง', 'input'); await setv('#du_subject', 'ประชุมระบบข้อมูล', 'input'); await setv('#du_doc', 'สธ 0201/1', 'input');
      ok('duty: summary shows 3 working days × 2 people', /3 วันทำการ/.test($('#dutyForm').innerText) && /2 คน/.test($('#dutyForm').innerText), $('#dutyForm').innerText);
      $('#dutyForm').requestSubmit(); await wait(250);
      ok('duty: saved 2 rows + table shows one party row', dutyRows().length === 2 && document.querySelectorAll('#app [data-act="duty-edit"]').length === 1 && /สสจ.ลำปาง/.test(text()) && /คณะ 2 คน/.test(text()), JSON.stringify(dutyRows()));
      ok('duty: form cleared after save', document.querySelectorAll('[data-act="du-unpick"]').length === 0 && $('#du_place').value === '');
      await click('[data-act="duty-edit"]');
      ok('duty: edit fills form with the whole party', document.querySelectorAll('[data-act="du-unpick"]').length === 2 && $('#du_place').value === 'สสจ.ลำปาง');
      await setv('#du_place', 'ศาลากลางจังหวัด', 'input'); $('#dutyForm').requestSubmit(); await wait(250);
      ok('duty: edit saved for whole party', dutyRows().length === 2 && dutyRows().filter(r => r[5] === 'ศาลากลางจังหวัด').length === 2, JSON.stringify(dutyRows()));
      await setv('#du_q', 'ศาลากลาง', 'input');
      ok('duty: search filters table', document.querySelectorAll('#app [data-act="duty-edit"]').length === 1);
      await setv('#du_q', '', 'input');
      await click('[data-act="duty-del"]');
      await click('[data-act="duty-del-ok"]'); await wait(200);
      m.ss.getSheetByName('ไปราชการ').appendRow(['orphan1', 's-deleted', 'คนที่ถูกลบแล้ว', '2026-12-22', '2026-12-22', 'ที่ไหน', '', '', 'x', '']); // บุคลากรถูกลบไปแล้ว
      ok('duty: delete party after confirm', dutyRows().length === 1 && document.querySelectorAll('#app [data-act="duty-edit"]').length === 0);
      await duPick('บานเย็น'); await setv('#du_start_txt', '05/01/2570'); await setv('#du_end_txt', '05/01/2570'); $('#dutyForm').requestSubmit(); await wait(200);
      ok('duty: no place → message, nothing saved', dutyRows().length === 1 && /สถานที่/.test($('#toast').textContent), $('#toast').textContent);
      await click('[data-act="du-unpick"]');
      // ไปราชการในเช็ควันทำงาน: กิตติ 4–7 ธ.ค. 2569 (ศ.–จ. คร่อมเสาร์-อาทิตย์) · บานเย็น 3 พ.ย. 2569 (ชนวันลาป่วยที่อนุมัติ)
      const duAdd = async (name, a, b, place) => { await duPick(name); await setv('#du_start_txt', a); await setv('#du_end_txt', b); await setv('#du_place', place, 'input'); $('#dutyForm').requestSubmit(); await wait(250); };
      await duAdd('กิตติ', '04/12/2569', '07/12/2569', 'ทดสอบคร่อมเสาร์');
      ok('duty over weekend counts 2 working days', /ทดสอบคร่อมเสาร์/.test(text()) && [...document.querySelectorAll('#app tbody tr')].some(tr => /ทดสอบคร่อมเสาร์/.test(tr.innerText) && /\(2 วัน\)/.test(tr.innerText)));
      await duAdd('บานเย็น', '03/11/2569', '03/11/2569', 'ชนวันลา');
      await duAdd('กิตติ', '28/12/2569', '29/12/2569', 'ทดสอบวันอนาคต');
      // chip ✕ ต้องลบคนที่แสดงบนชิป แม้มี id ของคนที่ถูกลบไปแล้วค้างในฟอร์ม
      const TT = A.login('ทดสอบ ผู้ดูแล', HR_CID).token;
      A.saveStaff(TT, { name: 'นายชั่วคราว ลบทิ้ง', group: 'กลุ่มงานอำนวยการ', ptype: 'gov', cid: cid('320050077777') });
      const tmpId = A.login('ทดสอบ ผู้ดูแล', HR_CID) && m.ss.getSheetByName('บุคลากร')._s.rows.find(r => r.includes('นายชั่วคราว ลบทิ้ง'))[0];
      await duAdd('บานเย็น', '06/01/2570', '06/01/2570', 'แถวทิ้ง'); // โหลดข้อมูลใหม่ → เห็นคนชั่วคราว
      await duPick('ชั่วคราว'); await duPick('บานเย็น'); await duPick('กิตติ');
      A.deleteStaff(TT, tmpId);
      const throwRow = [...document.querySelectorAll('#app tbody tr')].find(tr => /แถวทิ้ง/.test(tr.innerText));
      await click(throwRow.querySelector('[data-act="duty-del"]')); await click('[data-act="duty-del-ok"]'); await wait(200); // โหลดข้อมูลใหม่ → คนชั่วคราวหายไป
      const chipBtn = [...document.querySelectorAll('[data-act="du-unpick"]')].find(b => /บานเย็น/.test(b.parentNode.textContent));
      await click(chipBtn);
      const chipNames = [...document.querySelectorAll('.du-chip')].map(c => c.textContent);
      ok('duty: chip ✕ removes the person shown', !chipNames.some(t => /บานเย็น/.test(t)) && chipNames.some(t => /กิตติ/.test(t)), chipNames.join('|'));
      await click('[data-act="du-reset"]');
      // คณะ: บานเย็น + ผู้ร่วมคณะภายนอก (หัวหน้าคณะ)
      await duPick('บานเย็น');
      await setv('#du_xname', 'นายภายนอก ทดสอบ', 'input'); await setv('#du_xpos', 'นักวิชาการสาธารณสุข', 'input'); await setv('#du_xlvl', 'ชำนาญการ');
      await click('[data-act="du-xadd"]');
      ok('party: external chip added + inputs cleared', !!$('.du-chip.ext') && /นายภายนอก ทดสอบ/.test($('.du-chip.ext').textContent) && /นักวิชาการสาธารณสุขชำนาญการ/.test($('.du-chip.ext').textContent) && $('#du_xname').value === '', $('#dutyForm').innerText);
      await click('[data-act="du-head"][data-id="x:0"]');
      ok('party: star sets head', $('[data-act="du-head"][data-id="x:0"]').getAttribute('aria-pressed') === 'true');
      await setv('#du_start_txt', '10/02/2570'); await setv('#du_end_txt', '10/02/2570'); await setv('#du_place', 'ประชุมคณะ', 'input');
      ok('party: summary counts staff + external', /คณะ 2 คน \(บุคลากร 1 · หน่วยงานอื่น 1\)/.test($('#dutyForm').innerText), $('#dutyForm').innerText);
      $('#dutyForm').requestSubmit(); await wait(250);
      const pxRows = m.ss.getSheetByName('ไปราชการ-ผู้ร่วมคณะ')._s.rows.slice(1);
      const pRow = () => ([...document.querySelectorAll('#app tbody tr')].find(tr => /ประชุมคณะ/.test(tr.innerText)) || {});
      ok('party: saved + shown as one row, head first', pxRows.length === 1 && pxRows[0][4] === 'หัวหน้าคณะ' && /คณะ 2 คน/.test(pRow().innerText || '') && /★\s*นายภายนอก ทดสอบ/.test(pRow().innerText || ''), JSON.stringify(pxRows) + (pRow().innerText || ''));
      await click(pRow().querySelector('[data-act="duty-edit"]'));
      // ช่องผู้ร่วมคณะ: ค้นบุคลากรในหน่วยงานก่อน · เลือก/พิมพ์ชื่อตรง = เข้าเป็นบุคลากร (นับวันทำงาน) ไม่ใช่คนนอก
      await click('[data-act="du-reset"]');
      const nStaff = () => document.querySelectorAll('[data-act="du-unpick"]').length, nExt = () => document.querySelectorAll('#dutyForm .du-chip.ext').length;
      $('#du_xname').focus(); await setv('#du_xname', 'ทดสอบ', 'input');
      const xLi = [...document.querySelectorAll('#du_xlist li[data-xp]')].map(l => l.textContent);
      ok('companion: staff listed before past externals', xLi.length === 2 && /นายทดสอบ ผู้ดูแล/.test(xLi[0]) && /นายภายนอก ทดสอบ/.test(xLi[1]), xLi.join('|'));
      await setv('#du_xname', 'ก้อนแก้ว  กิตติ', 'input');
      $('#du_xname').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await wait();
      $('#du_xname').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait();
      ok('companion: picking staff adds a staff chip, not external', nStaff() === 1 && nExt() === 0 && $('#du_xname').value === '', $('#dutyForm').innerText);
      await setv('#du_xname', 'กิตติ', 'input');
      ok('companion: staff already in party not suggested', ![...document.querySelectorAll('#du_xlist li[data-xp]')].some(l => /กิตติ/.test(l.textContent)));
      await setv('#du_xname', 'บานเย็น  แสงแก้ว', 'input'); await click('[data-act="du-xadd"]');
      ok('companion: typed staff name (no title) → staff', nStaff() === 2 && nExt() === 0, $('#dutyForm').innerText);
      await setv('#du_xname', 'นางสาวบานเย็น แสงแก้ว', 'input'); await click('[data-act="du-xadd"]');
      ok('companion: same staff not added twice', nStaff() === 2 && nExt() === 0 && /อยู่ในคณะแล้ว/.test($('#toast').textContent), $('#toast').textContent);
      await setv('#du_xname', 'นางคนใหม่ จากที่อื่น', 'input'); await click('[data-act="du-xadd"]');
      ok('companion: unknown typed name → external', nStaff() === 2 && nExt() === 1, $('#dutyForm').innerText);
      // ค้นหาในตาราง: แยกทีละคำ (เว้นวรรคเกิน · นามสกุลก่อนชื่อ · สองคนในคณะเดียวกัน) + ไฮไลต์ชื่อที่ตรง
      await click('[data-act="du-reset"]');
      for (const q of ['นายภายนอก  ทดสอบ', 'ทดสอบ ภายนอก', 'แสงแก้ว  บานเย็น', 'บานเย็น ภายนอก', ' ภายนอก ']) {
        await setv('#du_q', q, 'input');
        ok('duty search by words: [' + q + ']', !!pRow().innerText, $('#app').innerText.slice(-300));
      }
      await setv('#du_q', 'บานเย็น ภายนอก', 'input');
      ok('duty search: both matched names highlighted', [...pRow().querySelectorAll('.du-party mark')].map(x => x.textContent).sort().join('|') === ['บานเย็น', 'ภายนอก'].sort().join('|'), pRow().innerHTML);
      await setv('#du_q', 'ภายนอก ไม่มีคำนี้', 'input');
      ok('duty search: every word must match', !pRow().innerText && /ไม่พบรายการที่ค้นหา/.test(text()));
      await setv('#du_q', '', 'input');
      ok('duty search: cleared → no highlight', !!pRow().innerText && !pRow().querySelector('mark'));
      // ค้นหาผู้ร่วมคณะที่เคยบันทึก → เติมตำแหน่ง/ระดับ
      await click('[data-act="du-reset"]');
      $('#du_xname').focus(); await setv('#du_xname', 'ภายนอก', 'input');
      ok('xsearch: past external listed', !$('#du_xlist').hidden && /นายภายนอก ทดสอบ/.test($('#du_xlist').textContent) && /เคยร่วมคณะ 1 ครั้ง/.test($('#du_xlist').textContent), $('#du_xlist').outerHTML);
      $('#du_xname').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await wait();
      $('#du_xname').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait();
      ok('xsearch: pick fills position + level', $('#du_xname').value === 'นายภายนอก ทดสอบ' && $('#du_xpos').value === 'นักวิชาการสาธารณสุข' && $('#du_xlvl').value === 'ชำนาญการ' && $('#du_xlist').hidden);
      await click('[data-act="du-xadd"]');
      ok('xsearch: added as chip', document.querySelectorAll('#dutyForm .du-chip.ext').length === 1);
      $('#du_xname').focus(); await setv('#du_xname', 'ภายนอก', 'input');
      ok('xsearch: already-added person not suggested', !/นายภายนอก ทดสอบ/.test(($('#du_xlist').querySelector('[data-xp]') || {}).textContent || ''), $('#du_xlist').outerHTML);
      await setv('#du_xname', '', 'input');
      await click('[data-act="du-reset"]');
      await click(pRow().querySelector('[data-act="duty-edit"]'));
      ok('party: edit restores external + head', document.querySelectorAll('#dutyForm .du-chip.ext').length === 1 && $('[data-act="du-head"][data-id="x:0"]').getAttribute('aria-pressed') === 'true' && document.querySelectorAll('[data-act="du-unpick"]').length === 1);
      await click('[data-act="du-reset"]');
      await click('[data-act="tab"][data-v="workcheck"]');
      await click('[data-act="wc-mode"][data-m="day"]');
      const wcRow = n => ([...document.querySelectorAll('#app tbody tr')].find(tr => tr.innerText.includes(n)) || {}).innerText || '';
      await setv('#wc_d_txt', '04/12/2569'); await wait(120);
      ok('day view: duty person shows ไปราชการ, no tick button', /ไปราชการ/.test(wcRow('กิตติ')) && /ทดสอบคร่อมเสาร์/.test(wcRow('กิตติ')) && !/ยังไม่เช็ค|ยังไม่ติ๊ก/.test(wcRow('กิตติ')), wcRow('กิตติ'));
      ok('day view: duty tile counts 1', /ไปราชการ\s*1/.test(($('.lc-stats') || {}).innerText || ''), ($('.lc-stats') || {}).innerText);
      await setv('#wc_d_txt', '07/12/2569'); await wait(120);
      ok('day view: Monday after weekend still ไปราชการ', /ไปราชการ/.test(wcRow('กิตติ')), wcRow('กิตติ'));
      await setv('#wc_d_txt', '03/11/2569'); await wait(120);
      ok('day view: approved leave wins over duty', /ลาป่วย/.test(wcRow('บานเย็น')) && !/ไปราชการ/.test(wcRow('บานเย็น')), wcRow('บานเย็น'));
      await setv('#wc_d_txt', '07/12/2569'); await wait(120);
      await click('[data-act="wc-mode"][data-m="grid"]');
      const gRow = [...document.querySelectorAll('.wc-grid tbody tr')].find(tr => tr.innerText.includes('กิตติ'));
      const gCells = gRow ? [...gRow.querySelectorAll('td.wc-d')] : [];
      ok('grid: ร on 4 and 7 Dec only (not Sat/Sun)', gCells.length === 31 && /ร/.test(gCells[3].innerText) && /ร/.test(gCells[6].innerText) && !gCells[4].innerText.trim() && !gCells[5].innerText.trim(), gCells.map(c => c.innerText.trim()).join('|'));
      const gT2 = gRow ? gRow.querySelector('td.wc-tot.t2').innerText.trim() : '';
      await click('[data-act="wc-mode"][data-m="month"]');
      const mHead = [...document.querySelectorAll('#app thead th')].map(th => th.innerText.trim());
      const mCells = ([...document.querySelectorAll('#app tbody tr')].find(tr => tr.innerText.includes('กิตติ')) || { children: [] }).children;
      const wi = mHead.findIndex(h => /มาทำงาน/.test(h)), di = mHead.findIndex(h => /ไปราชการ/.test(h));
      ok('month: ไปราชการ column ≥ 2 (4 + 7 Dec) and counted in มาทำงาน', di > 0 && mCells[di] && Number(mCells[di].innerText.trim()) >= 2 && Number(mCells[wi].innerText.trim()) >= 2, mHead.join('|') + ' :: ' + [...mCells].map(c => c.innerText.trim()).join('|'));
      ok('grid มาทำงาน total = month มาทำงาน (future duty days not counted yet)', gT2 === mCells[wi].innerText.trim(), gT2 + ' vs ' + (mCells[wi] || {}).innerText);
      await click('[data-act="wc-mode"][data-m="day"]');
      if (new Date().toISOString().slice(0, 10) < '2026-12-28') {
        await setv('#wc_d_txt', '28/12/2569'); await wait(120);
        ok('day view (future): duty shown but not counted as มาทำงาน yet', /ไปราชการ/.test(wcRow('กิตติ')) && /มาทำงาน[^\d]*0/.test(($('.lc-stats') || {}).innerText || ''), ($('.lc-stats') || {}).innerText);
      }

      // change own password via modal
      await click('[data-act="pw-open"]');
      await setv('#p_old', HR_CID, 'input'); await setv('#p_new', 'hrpass123', 'input'); await setv('#p_new2', 'hrpass123', 'input');
      $('#pwForm').requestSubmit(); await wait(250);
      ok('HR change password stays logged in', !$('#pwForm') && !$('#loginForm') && /เปลี่ยนรหัสผ่านแล้ว/.test(text()));

      // logout, staff login, self view
      await click('[data-act="logout"]'); await wait(150);
      ok('logout → login page', !!$('#loginForm'));
      await login('บานเย็น แสงแก้ว', ST_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('staff sees own leave only', /บานเย็น/.test(text()) && !/กิตติ/.test(text()) && /ลาป่วย/.test(text()));
      {
        const ow2 = window.open; let pw2 = null;
        window.open = () => (pw2 = { closed: false, h: '', document: { open() {}, write(x) { pw2.h += x; }, close() {} }, close() { pw2.closed = true; } });
        const myPdf = $('#app .pdf-btn[data-act="person-pdf"]');
        ok('staff: แสดง .pdf button on การลาของฉัน', !!myPdf && myPdf.textContent.trim() === 'แสดง .pdf' && !myPdf.disabled);
        if (myPdf) { await click(myPdf); await wait(300); }
        window.open = ow2;
        const sp = m.ss.getSheetByName('บัญชีสรุปวันลารายบุคคล')._s.rows;
        ok('staff: own PDF shown', pw2 && /<iframe src="blob:/.test(pw2.h) && /บานเย็น/.test((pw2.h.match(/download="([^"]+)"/) || [])[1] || '') && /บานเย็น/.test(sp[3][1]), pw2 && pw2.h.slice(0, 200));
      }
      ok('staff sees party members of own ไปราชการ', /ร่วมคณะกับ/.test(text()) && /นายภายนอก ทดสอบ/.test(text()));
      ok('staff sees own ไปราชการ (view only)', /ไปราชการของฉัน/.test(text()) && /ชนวันลา/.test(text()) && !/ทดสอบคร่อมเสาร์/.test(text()) && !$('[data-act="duty-edit"]'));
      ok('staff sees cancelled leave, no HR buttons', !!$('tr.cancelled') && !$('[data-k^="rst:"]') && !$('[data-act="rv"]') && !$('[data-k^="del:"]'));
      ok('staff has no cancel menu', $('#tabs').hidden && !/ยกเลิกวันลา ปีงบประมาณ/.test($('#app').innerText));
      // ค่าเริ่มต้น: ล็อกปุ่มของบุคลากร → ปุ่มสีเทา กดไม่ได้
      const lockedLabels = [...document.querySelectorAll('#app button.locked')].map(b => b.disabled && b.textContent.trim());
      ok('locked: request button grey + disabled', !$('[data-act="req-open"]') && lockedLabels.includes('+ ยื่นใบลา') && /ติดต่อเจ้าหน้าที่ HR/.test(text()), JSON.stringify(lockedLabels));
      ok('locked: cancel request button disabled', lockedLabels.includes('ขอยกเลิกวันลา') && !$('[data-k^="cxl:"]') && !$('[data-k^="wd:"]'), JSON.stringify(lockedLabels));
      m.api.setSetting_('staffRequests', 'เปิด'); m.cache.clear();
      await click('[data-act="logout"]'); await wait(150);
      await login('บานเย็น แสงแก้ว', ST_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('unlocked: buttons active again', !!$('[data-act="req-open"]') && !$('#app button.locked'));

      // ยื่นใบลา → HR อนุมัติ → ขอยกเลิก → HR ไม่อนุมัติ (มีเหตุผล)
      const row = id => leaves().find(r => r[0] === id);
      await click('[data-act="req-open"]');
      ok('request form opens', !!$('#leaveForm') && !$('#f_staff_q') && !$('[data-act="req-open"]'));
      $('input[name="f_kind"][value="vacation"]').click(); await wait();
      await setv('#f_start_txt', '15/03/2570'); await setv('#f_end_txt', '16/03/2570');
      ok('request form shows days + balance', /ลา\s*2\s*วันทำการ/.test($('#calcBox').innerText), $('#calcBox').innerText);
      await setv('#f_note', 'พักผ่อนกับครอบครัว', 'input');
      $('#leaveForm').requestSubmit(); await wait(250);
      const req = leaves().find(r => r[5] === '2027-03-15');
      ok('requestLeave saved as pending', req && req[18] === 'รอพิจารณา' && req[8] === 2 && req[3] === 'vacation' && !$('#leaveForm'), JSON.stringify(req));
      ok('staff sees pending status + withdraw', /รอพิจารณา/.test($('#app').innerText) && !!$(`[data-k="wd:${req[0]}"]`) && /รอพิจารณาอีก 2 วัน/.test($('#app').innerText));
      await click('[data-act="logout"]'); await wait(150);
      await login('นายทดสอบ ผู้ดูแล', 'hrpass123');
      ok('HR pending badge', ($('#tabs .tab-badge') || {}).textContent === '1');
      await click('[data-act="tab"][data-v="pending"]');
      ok('pending tab lists request', /บานเย็น/.test($('#app').innerText) && !!$(`[data-act="rv"][data-id="${req[0]}"][data-s="approved"]`));
      await click(`[data-act="rv"][data-t="leave"][data-id="${req[0]}"][data-s="approved"]`); await wait(150);
      ok('HR approve writes sheet', row(req[0])[18] === 'อนุมัติ' && row(req[0])[19] === 'นายทดสอบ ผู้ดูแล' && !$('#tabs .tab-badge'), JSON.stringify(row(req[0])));
      await click('[data-act="logout"]'); await wait(150);
      await login('บานเย็น แสงแก้ว', ST_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      await click(`[data-k="cxl:${req[0]}"]`);
      ok('staff cancel form says request', /ส่งคำขอยกเลิก/.test($('#cxlForm').innerText));
      await setv('#cxl_reason', 'งานด่วน', 'input');
      $('#cxlForm').requestSubmit(); await wait(250);
      ok('requestCancel → pending, still counted', row(req[0])[14] === 'ขอยกเลิก' && row(req[0])[15] === 'งานด่วน' && !!$(`[data-act="withdraw-cancel"][data-id="${req[0]}"]`), JSON.stringify(row(req[0])));
      // ล็อกแล้ว: ซ่อนปุ่มถอนคำขอยกเลิก
      m.api.setSetting_('staffRequests', ''); m.cache.clear();
      await click('[data-act="logout"]'); await wait(150);
      await login('บานเย็น แสงแก้ว', ST_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('locked: withdraw-cancel button hidden', !$('[data-act="withdraw-cancel"]') && !/ถอนคำขอยกเลิก/.test($('#app').innerText) && /ขอยกเลิก · รอพิจารณา/.test($('#app').innerText));
      await click('[data-act="logout"]'); await wait(150);
      await login('นายทดสอบ ผู้ดูแล', 'hrpass123');
      ok('cancel request badge on cancel tab', ($('#tabs [data-v="cancel"] .tab-badge') || {}).textContent === '1' && !$('#tabs [data-v="pending"] .tab-badge'));
      await click('[data-act="tab"][data-v="pending"]');
      ok('pending tab has no cancel requests', !$(`[data-act="rv"][data-t="cx"]`) && !/คำขอยกเลิก/.test($('#app').innerText));
      await click('[data-act="tab"][data-v="cancel"]');
      ok('opening cancel menu clears filters', ($('[data-act="cx-kind"][aria-pressed="true"]') || {}).dataset?.k === 'all' && $('#cxstaff').value === 'all' && (!$('#cxq') || $('#cxq').value === ''));
      await click(`[data-act="rv"][data-t="cx"][data-id="${req[0]}"][data-s="rejected"]`);
      ok('reject opens reason form', !!$('#rjForm'));
      $('#rjForm').requestSubmit(); await wait(150);
      ok('reject without reason blocked', row(req[0])[14] === 'ขอยกเลิก' && /เหตุผล/.test(text()));
      await setv('#rj_reason', 'ช่วงนั้นคนพอ', 'input');
      $('#rjForm').requestSubmit(); await wait(250);
      ok('HR reject cancel writes sheet', row(req[0])[14] === 'ไม่อนุมัติการยกเลิก' && row(req[0])[24] === 'ช่วงนั้นคนพอ' && !$('#tabs .tab-badge'), JSON.stringify(row(req[0])));

      // เมนูเช็ควันทำงาน + บทบาทเฉพาะอำนวยการ
      const HT = A.login('นายทดสอบ ผู้ดูแล', 'hrpass123').token, OF_CID = cid('320050099999');
      const wcBid = staffRow('นางสาวบานเย็น แสงแก้ว')[0];
      A.addLeave(HT, { staffId: wcBid, kind: 'sick', start: '2027-02-02', end: '2027-02-02', days: 1, note: 'ความลับ', status: 'approved' });
      A.saveStaff(HT, { name: 'นางอำนวย ตรวจงาน', group: 'กลุ่มงานอำนวยการ', ptype: 'gov', role: 'อำนวยการ', cid: OF_CID });
      m.cache.clear();
      await click('[data-act="tab"][data-v="workcheck"]');
      ok('HR has workcheck tab', /เช็ควันทำงานของบุคลากร/.test($('#app').innerText));
      await click('[data-act="tab"][data-v="staff"]');
      ok('role option เฉพาะอำนวยการ in staff form', (await (async () => { await click('[data-act="new-staff"]'); const o = [...($('#s_role') || { options: [] }).options].map(x => x.value); await click('[data-act="cancel-staff"]'); return o; })()).includes('อำนวยการ'));
      await click('[data-act="logout"]'); await wait(150);
      await login('นางอำนวย ตรวจงาน', OF_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      const tabs = [...document.querySelectorAll('#tabs [data-act="tab"]')].map(b => b.dataset.v);
      ok('officer tabs = workcheck + duty + staff + mine', JSON.stringify(tabs) === '["workcheck","duty","staff","mine"]', JSON.stringify(tabs));
      await click('[data-act="tab"][data-v="duty"]');
      ok('officer opens ไปราชการ: existing row shown, row of deleted person skipped', !!$('#dutyForm') && document.querySelectorAll('#app [data-act="duty-edit"]').length === 4 && !/คนที่ถูกลบแล้ว/.test(text()), document.querySelectorAll('#app [data-act="duty-edit"]').length);
      await click('[data-act="tab"][data-v="workcheck"]');
      ok('officer header label', /เจ้าหน้าที่อำนวยการ/.test($('#userbox').innerText));
      await setv('#wc_d_txt', '02/02/2570'); await wait(120);
      const rowOf = n => [...document.querySelectorAll('#app tbody tr')].find(tr => tr.innerText.includes(n));
      ok('officer sees บานเย็น on sick leave', /ลาป่วย/.test((rowOf('บานเย็น') || {}).innerText || ''), (rowOf('บานเย็น') || {}).innerText);
      const nowIso = new Date().toISOString().slice(0, 10), fut = nowIso < '2027-02-02';
      ok('officer sees others: unchecked (past) / not yet (future)', (fut ? /ยังไม่ถึงวัน/ : /ยังไม่เช็ค/).test((rowOf('กิตติ') || {}).innerText || ''), (rowOf('กิตติ') || {}).innerText);
      ok('officer: no note of others, no edit buttons', !/ความลับ/.test(text()) && !$('#app [data-act="person"]') && !$('#app [data-act="rv"]'));
      await setv('#wc_d_txt', '06/02/2570'); await wait(120);
      ok('weekend shows holiday notice', /วันหยุด/.test($('#app').innerText) && !rowOf('บานเย็น'));
      await click('[data-act="wc-nav"][data-d="1"]');
      ok('next workday skips to Monday', $('#wc_d_txt').value === '08/02/2570', $('#wc_d_txt').value);
      await click('[data-act="wc-mode"][data-m="month"]');
      ok('month summary lists days', /วันทำการ/.test($('#app').innerText) && /มาทำงาน \(ติ๊ก \+ ไปราชการ\)/.test($('#app').innerText));
      await setv('#wc_q', 'บานเย็น', 'input');
      ok('search filters month table', document.querySelectorAll('#app tbody tr').length === 1);
      await setv('#wc_q', '', 'input');
      await click('[data-act="wc-mode"][data-m="grid"]');
      const gr = [...document.querySelectorAll('.wc-grid tbody tr')].find(tr => tr.innerText.includes('บานเย็น'));
      const cells = gr ? [...gr.querySelectorAll('td.wc-d')] : [];
      ok('grid: one cell per day of month', cells.length === 28, cells.length);
      ok('grid: sick code on 2 Feb, weekend shaded', cells[1] && cells[1].innerText.trim() === 'ป' && cells[5].classList.contains('wc-h') && !cells[5].innerText.trim(), cells[1] && cells[1].innerText);
      ok('grid: name only (no group line)', gr && gr.querySelector('.wc-name').innerText.trim() === 'นางสาวบานเย็น แสงแก้ว', gr && gr.querySelector('.wc-name').innerText);
      ok('grid: no automatic ✓ (blank until ticked)', cells[2] && cells[2].innerText.trim() === '' && !!cells[2].querySelector('[data-act="wc-tick"]') === (nowIso >= '2027-02-03'), cells[2] && cells[2].outerHTML);
      await click('[data-act="wc-goday"][data-d="2027-02-03"]');
      ok('grid: click day opens daily view', $('#wc_d_txt').value === '03/02/2570', $('#wc_d_txt').value);
      // ติ๊กมาทำงาน: ธ.ค. 2569 (ผ่านไปแล้ว)
      const att = () => (m.ss.getSheetByName('เช็ควันทำงาน') ? m.ss.getSheetByName('เช็ควันทำงาน')._s.rows.slice(1) : []);
      const wcKid = staffRow('นายกิตติ ก้อนแก้ว')[0];
      await click('[data-act="wc-mode"][data-m="grid"]');
      await click('[data-act="wc-mnav"][data-d="-1"]'); await click('[data-act="wc-mnav"][data-d="-1"]');
      const tk = () => $(`.wc-grid [data-act="wc-tick"][data-s="${wcKid}"][data-d="2026-12-01"]`);
      ok('grid: past workday cell is tickable', !!tk());
      await click(tk()); await wait(150);
      ok('grid: tick writes sheet + shows ✓', att().some(r => r[0] === wcKid && r[2] === '2026-12-01' && r[3] === 'นางอำนวย ตรวจงาน') && tk().innerText.trim() === '✓', JSON.stringify(att()));
      await click(tk()); await wait(150);
      ok('grid: tick again removes', !att().some(r => r[0] === wcKid && r[2] === '2026-12-01') && tk().innerText.trim() === '');
      ok('grid: weekend cell not tickable', !$(`.wc-grid [data-act="wc-tick"][data-d="2026-12-05"]`));
      await click('[data-act="wc-goday"][data-d="2026-12-01"]');
      await click('[data-act="wc-tick-all"]'); await wait(150);
      ok('day: tick all writes every unchecked person', att().filter(r => r[2] === '2026-12-01').length >= 3 && /มาทำงาน \(ติ๊ก \+ ไปราชการ\)/.test(text()), att().length);
      await click('[data-act="wc-untick-all"]'); await wait(150);
      ok('day: untick all clears the day', !att().some(r => r[2] === '2026-12-01'));
      // อำนวยการ: ขอเพิ่ม/ขอลบ → HR อนุมัติ
      const sreqRows = () => (m.ss.getSheetByName('คำขอบุคลากร') ? m.ss.getSheetByName('คำขอบุคลากร')._s.rows.slice(1) : []);
      await click('[data-act="tab"][data-v="staff"]');
      ok('officer staff tab: request buttons only', /ขอเพิ่มบุคลากร/.test($('#app').innerText) && /จัดการโดย HR/.test($('#app').innerText) && !$('#app [data-act="edit-staff"]') && !!$('#app [data-act="ask-del-staff"]'));
      await click('[data-act="new-staff"]');
      const fields = [...document.querySelectorAll('#staffForm input, #staffForm select')].map(x => x.id);
      ok('officer request form: name + type + reason', JSON.stringify(fields) === '["s_name","s_type","s_reason"]', JSON.stringify(fields));
      await setv('#s_name', 'นายทดลอง ขอเพิ่ม', 'input'); await setv('#s_type', 'temp'); await setv('#s_reason', 'บรรจุใหม่', 'input');
      $('#staffForm').requestSubmit(); await wait(250);
      ok('officer add → request only', !staffRow('นายทดลอง ขอเพิ่ม') && sreqRows().some(r => r[1] === 'ขอเพิ่ม' && r[3] === 'นายทดลอง ขอเพิ่ม' && r[8] === 'รอ HR อนุมัติ') && /คำขอของฉัน/.test($('#app').innerText), JSON.stringify(sreqRows()));
      const gid = staffRow('นายกิตติ ก้อนแก้ว')[0];
      await click(`[data-act="ask-del-staff"][data-id="${gid}"]`);
      await setv('#del_reason', 'ย้ายหน่วยงาน', 'input');
      await click('#confirmDel'); await wait(250);
      ok('officer delete → request only', !!staffRow('นายกิตติ ก้อนแก้ว') && sreqRows().some(r => r[1] === 'ขอลบ' && r[2] === gid) && /ขอลบแล้ว/.test($('#app').innerText));
      ok('officer staff tab badge = 2', ($('#tabs [data-v="staff"] .tab-badge') || {}).textContent === '2');
      await click('[data-act="logout"]'); await wait(150);
      await login('นายทดสอบ ผู้ดูแล', 'hrpass123');
      ok('HR staff tab badge = 2', ($('#tabs [data-v="staff"] .tab-badge') || {}).textContent === '2');
      await click('[data-act="tab"][data-v="staff"]');
      ok('HR sees request panel', /คำขอจากอำนวยการ/.test($('#app').innerText) && document.querySelectorAll('[data-act="sreq-ok"]').length === 2);
      const addId = sreqRows().find(r => r[1] === 'ขอเพิ่ม')[0], delId = sreqRows().find(r => r[1] === 'ขอลบ')[0];
      await click(`[data-act="sreq-ok"][data-id="${addId}"]`); await wait(200);
      ok('HR approve add → staff created', staffRow('นายทดลอง ขอเพิ่ม') && staffRow('นายทดลอง ขอเพิ่ม')[6] === 'temp' && sreqRows().find(r => r[0] === addId)[8] === 'อนุมัติ');
      await click(`[data-act="sreq-rj"][data-id="${delId}"]`);
      await setv('#sreq_rj', 'ยังปฏิบัติงาน', 'input');
      $('#sreqRjForm').requestSubmit(); await wait(200);
      ok('HR reject del → staff kept', !!staffRow('นายกิตติ ก้อนแก้ว') && sreqRows().find(r => r[0] === delId)[8] === 'ไม่อนุมัติ' && sreqRows().find(r => r[0] === delId)[11] === 'ยังปฏิบัติงาน' && !$('#tabs [data-v="staff"] .tab-badge'));
      await click('[data-act="logout"]'); await wait(150);
      await login('นางอำนวย ตรวจงาน', OF_CID);
      if ($('#pwForm')) await click('[data-act="pw-close"]');
      await click('[data-act="tab"][data-v="staff"]');
      ok('officer sees results', /อนุมัติแล้ว/.test($('#app').innerText) && /ไม่อนุมัติ/.test($('#app').innerText) && /ยังปฏิบัติงาน/.test($('#app').innerText));
      await click('[data-act="tab"][data-v="mine"]');
      ok('officer can open own leave page', /การลาของฉัน/.test($('#app').innerText));
      // แจ้งเตือนประจำวัน: ฉีดข้อมูล notice ผ่าน login เพื่อไม่ขึ้นกับเวลาจริง
      const realLogin = A.login;
      const inject = nt => { A.login = (...x) => { const r = realLogin(...x); if (r && r.data) r.data.notice = nt; return r; }; };
      try { Object.keys(localStorage).filter(k => k.startsWith('leave.notice.')).forEach(k => localStorage.removeItem(k)); } catch (e) {}
      const NOW = { date: '2026-12-01', today: '2026-12-02' };
      await click('[data-act="logout"]'); await wait(150);
      inject(Object.assign({ self: true, scope: '', group: '', total: 0, missing: [] }, NOW));
      await login('นางอำนวย ตรวจงาน', OF_CID); if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('notice: self window shown', /ยังไม่มีข้อมูลการมาทำงานหรือการลาของคุณ/.test($('#modal').innerText) && /อังคาร 1/.test($('#modal').innerText), $('#modal').innerText.slice(0, 200));
      await click('[data-act="notice-ok"]');
      ok('notice: รับทราบ closes', !$('#ntTitle'));
      await click('[data-act="logout"]'); await wait(150);
      await login('นางอำนวย ตรวจงาน', OF_CID); if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('notice: not shown again same day', !$('#ntTitle'));
      await click('[data-act="logout"]'); await wait(150);
      inject({ self: false, scope: 'all', group: '', total: 5, missing: [{ id: 'x1', name: 'นายสมมติ ทดลอง', position: 'นักวิชาการ', level: '', group: 'กลุ่มงานทดลอง' }], date: '2026-12-01', today: '2026-12-03' });
      await login('นางอำนวย ตรวจงาน', OF_CID); if ($('#pwForm')) await click('[data-act="pw-close"]');
      ok('notice: summary list shown', /สรุปผู้ที่ยังไม่มีข้อมูล/.test($('#modal').innerText) && /นายสมมติ ทดลอง/.test($('#modal').innerText) && /กลุ่มงานทดลอง/.test($('#modal').innerText));
      await click('[data-act="notice-wc"]');
      ok('notice: go to workcheck on that day', !$('#ntTitle') && document.querySelector('[data-act="tab"][data-v="workcheck"]').classList.contains('active') || /เช็ควันทำงาน/.test($('#app').innerText));
      A.login = realLogin;
      try { Object.keys(localStorage).filter(k => k.startsWith('leave.notice.')).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    } catch (e) { log.push('CRASH ' + e.stack); }
    ok('no JS errors', window.__errors.length === 0, JSON.stringify(window.__errors));
    return log;
  };
})();
