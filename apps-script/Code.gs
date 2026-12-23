/**
 * ระบบวันลาบุคลากร — Google Apps Script (ฝั่งเซิร์ฟเวอร์)
 * ผู้ใช้งาน = ชื่อ-นามสกุล, รหัสผ่านเริ่มต้น = เลขบัตรประชาชน 13 หลัก
 * เลขบัตรและรหัสผ่านเก็บแบบเข้ารหัสทางเดียว (salted SHA-256) ไม่เก็บตัวเลขจริง
 */

var SH = {
  STAFF: 'บุคลากร',
  LEAVES: 'การลา',
  PENDING: 'รอพิจารณา', // ใบลาที่ยังรอพิจารณา (ยังไม่หักวันลา) — พิจารณาแล้วย้ายไป การลา
  CARRY: 'ยอดยกมา',
  TYPES: 'สิทธิ์การลา',
  HOLIDAYS: 'วันหยุด',
  ATTEND: 'เช็ควันทำงาน',
  DUTY: 'ไปราชการ', // HR/อำนวยการ บันทึกการไปราชการ (นับเป็นวันทำงาน ไม่หักวันลา)
  DUTY_EXT: 'ไปราชการ-ผู้ร่วมคณะ', // ผู้ร่วมคณะที่ไม่อยู่ในระบบ (ไม่นับวันทำงาน)
  SREQ: 'คำขอบุคลากร', // อำนวยการขอเพิ่ม/ลบบุคลากร → HR อนุมัติ — สร้างเองเมื่อใช้ครั้งแรก // ติ๊กมาทำงานรายวัน (HR / อำนวยการ) — สร้างเองเมื่อใช้ครั้งแรก
  SETTINGS: 'ตั้งค่า'
};
var STAFF_HEAD = ['id', 'ชื่อ-สกุล', 'ตำแหน่ง', 'ระดับ', 'กลุ่มงาน', 'งาน', 'ประเภทบุคลากร', 'บทบาท',
  'เลขบัตรประชาชน (กรอกชั่วคราว)', 'salt', 'hash', 'ควรเปลี่ยนรหัสผ่าน', 'เข้าใช้ล่าสุด', 'หัวหน้ากลุ่มงาน'];
var STAFF_HEAD_COL = 14; // TRUE = หัวหน้ากลุ่มงาน (เห็นสรุปผู้ที่ยังไม่มีข้อมูลการมาทำงาน/การลาของกลุ่มงานตนเอง)
var LEAVE_HEAD = ['id', 'staffId', 'ชื่อ-สกุล', 'ประเภทการลา', 'ฉุกเฉิน', 'ตั้งแต่', 'ถึง', 'ช่วงเวลา',
  'วันทำการ', 'ปีงบประมาณ', 'หมายเหตุ', 'เลขที่ใบลา', 'บันทึกโดย', 'เวลาบันทึก',
  'สถานะ', 'เหตุผลการยกเลิก', 'ยกเลิกโดย', 'เวลายกเลิก', // คอลัมน์ 15–18: การยกเลิกวันลา (ว่าง = ปกติ)
  'การพิจารณา', 'พิจารณาโดย', 'เวลาพิจารณา', 'เหตุผลไม่อนุมัติ', // คอลัมน์ 19–22: พิจารณาใบลา (ว่าง = อนุมัติ สำหรับรายการเดิม)
  'พิจารณาการยกเลิกโดย', 'เวลาพิจารณาการยกเลิก', 'เหตุผลไม่อนุมัติการยกเลิก', 'ขอยกเลิกตั้งแต่', 'ขอยกเลิกถึง']; // คอลัมน์ 23–27
// คอลัมน์ สถานะ (15): ยกเลิก = ยกเลิกแล้ว ไม่นับเป็นวันลา · ขอยกเลิก = รอพิจารณา · ไม่อนุมัติการยกเลิก = ยังนับเป็นวันลา
var CANCELLED = 'ยกเลิก', CX_PENDING = 'ขอยกเลิก', CX_REJECTED = 'ไม่อนุมัติการยกเลิก';
// คอลัมน์ การพิจารณา (19)
var ST_PENDING = 'รอพิจารณา', ST_APPROVED = 'อนุมัติ', ST_REJECTED = 'ไม่อนุมัติ';
var LEAVE_COLS = 27;
var LEAVE_TEXT_COLS = [6, 7, 11, 12, 16, 22, 25, 26, 27];
var CARRY_HEAD = ['staffId', 'ชื่อ-สกุล', 'ปีงบประมาณ', 'ลาป่วยยกมา', 'ลากิจยกมา', 'ลาพักผ่อนยกมา'];
var TYPES_HEAD = ['รหัส', 'ประเภทบุคลากร', 'ลาป่วย/ปี', 'ลากิจ/ปี', 'ลาพักผ่อน/ปี', 'ลาพักผ่อนสะสมรวมไม่เกิน'];
var HOL_HEAD = ['วันที่ (ปปปป-ดด-วว ค.ศ.)', 'ชื่อวันหยุด'];

var DEFAULT_TYPES = [
  ['gov', 'ข้าราชการ', 60, 45, 10, 20],
  ['emp', 'พนักงานราชการ', 30, 10, 10, 15],
  ['moph', 'พนักงานกระทรวงสาธารณสุข', 30, 10, 10, 15],
  ['temp', 'ลูกจ้างชั่วคราว', 30, 10, 10, 15]
];
var DEFAULT_HOLIDAYS = []; // HR เพิ่มวันหยุดราชการเองในหน้าตั้งค่า หรือในชีต วันหยุด
var KIND_CODES = { sick: 1, personal: 1, vacation: 1 };
var KIND_ALIASES = { 'ลาป่วย': 'sick', 'ลากิจ': 'personal', 'ลากิจส่วนตัว': 'personal', 'ลาพักผ่อน': 'vacation' };
var SESSION_SECONDS = 6 * 60 * 60;
var MAX_FAILS = 5;

// ---------------------------------------------------------------- เมนูในชีต
function onOpen() {
  SpreadsheetApp.getUi().createMenu('ระบบวันลา')
    .addItem('1) ตั้งค่าเริ่มต้นระบบ (ทำครั้งแรกครั้งเดียว)', 'setupSystem')
    .addItem('2) เข้ารหัสเลขบัตรที่กรอกในชีตบุคลากร', 'menuHashPending')
    .addItem('3) นำเข้าเลขบัตรจากไฟล์รายชื่อบุคลากร', 'menuImportCids')
    .addSeparator()
    .addItem('ดูลิงก์เข้าใช้งานระบบ', 'menuShowUrl')
    .addSeparator()
    .addItem('ตั้งค่าอัปเดตอัตโนมัติจาก GitHub', 'menuSetupAutoUpdate')
    .addItem('อัปเดตจาก GitHub ตอนนี้', 'menuUpdateNow')
    .addItem('ตรวจสถานะอัปเดตอัตโนมัติ', 'menuUpdateStatus')
    .addToUi();
}

// ---------------------------------------------------------------- อัปเดตโค้ดอัตโนมัติจาก GitHub
// ทุก 10 นาที ตรวจ commit ล่าสุดของ branch main ถ้าเปลี่ยน → ดึง Code.gs / Index.html / appsscript.json
// มาแทนโค้ดในโปรเจกต์นี้ สร้างเวอร์ชันใหม่ และชี้เว็บแอป (ลิงก์ /exec เดิม) ไปที่เวอร์ชันนั้น
// ต้องเปิด Google Apps Script API ที่ https://script.google.com/home/usersettings และใส่ GitHub token (อ่านอย่างเดียว)
var GH_REPO = 'healthregion1CHRO/leave-system';
var GH_BRANCH = 'main';
var GH_FILES = [
  { path: 'apps-script/Code.gs', name: 'Code', type: 'SERVER_JS' },
  { path: 'apps-script/Index.html', name: 'Index', type: 'HTML' },
  { path: 'apps-script/appsscript.json', name: 'appsscript', type: 'JSON' }
];

function menuSetupAutoUpdate() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('ตั้งค่าอัปเดตอัตโนมัติจาก GitHub',
    'GitHub token (ไม่บังคับ — repo เป็น public ใช้ได้โดยไม่ต้องมี token)\n' +
    'ถ้ามี: Fine-grained token, repo leave-system, สิทธิ์ Contents: Read-only\nเว้นว่างแล้วกด OK = ไม่ใช้ token / ใช้ token เดิม', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var t = String(r.getResponseText() || '').trim();
  var p = PropertiesService.getScriptProperties();
  if (t) p.setProperty('GH_TOKEN', t);
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'autoUpdateTick') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('autoUpdateTick').timeBased().everyMinutes(10).create();
  p.deleteProperty('GH_SHA'); // บังคับอัปเดตรอบแรกทันที
  ui.alert('เปิดอัปเดตอัตโนมัติแล้ว (ตรวจทุก 10 นาที)\n\n' + updateMessage_(autoUpdate_(true)));
}

// ฟังก์ชันเมนูเรียก getUi() ก่อนทำงานเสมอ: ถ้ามีคนเรียกผ่าน google.script.run จากหน้าเว็บ /exec
// getUi() จะ error ทันที จึงสั่งอัปเดต/สร้างเวอร์ชันใหม่จากภายนอกไม่ได้
function menuUpdateNow() {
  var ui = SpreadsheetApp.getUi();
  PropertiesService.getScriptProperties().deleteProperty('GH_SHA');
  ui.alert(updateMessage_(autoUpdate_(true)));
}

// เรียกจากตัวตั้งเวลา (time-driven trigger)
function autoUpdateTick() { autoUpdate_(false); }

// สถานะตัวอัปเดต (อ่านอย่างเดียว ไม่มี token/ข้อมูลบุคลากร) — เรียกจากภายนอกได้ เพื่อตรวจว่าทำไมไม่อัปเดต
function updateStatus() {
  var p = PropertiesService.getScriptProperties();
  var last = null; try { last = JSON.parse(p.getProperty('GH_LAST') || 'null'); } catch (e) {}
  var trig = false; try { trig = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'autoUpdateTick'; }); } catch (e) {}
  return {
    code: 'approval+status', // ป้ายบอกรุ่นโค้ด: เปลี่ยนเมื่ออยากรู้ว่าโค้ดใหม่ขึ้นแล้วหรือยัง
    trigger: trig,
    sha: String(p.getProperty('GH_SHA') || '').slice(0, 11),
    last: last,
    pending: !!p.getProperty('GH_PENDING'),
    error: String(p.getProperty('GH_ERROR') || '').slice(0, 400),
    token: !!p.getProperty('GH_TOKEN')
  };
}

// เมนู: ตรวจทีละข้อว่าตัวอัปเดตอัตโนมัติพร้อมหรือยัง พร้อมบอกวิธีแก้
function menuUpdateStatus() {
  var ui = SpreadsheetApp.getUi();
  var s = updateStatus(), lines = [];
  lines.push((s.trigger ? '✔' : '✘') + ' ตัวตั้งเวลาทุก 10 นาที' + (s.trigger ? '' : ' — ยังไม่มี: กดเมนู "ตั้งค่าอัปเดตอัตโนมัติจาก GitHub"'));
  var api = '';
  try { scriptApi_('get', ScriptApp.getScriptId() + '/deployments'); } catch (e) { api = String(e.message || e); }
  lines.push((api ? '✘' : '✔') + ' Google Apps Script API / สิทธิ์ script.projects' +
    (api ? ' — ' + api + '\n   วิธีแก้: เปิด https://script.google.com/home/usersettings → Google Apps Script API = เปิด และวาง appsscript.json จาก GitHub (การตั้งค่าโปรเจกต์ → แสดงไฟล์ Manifest)' : ''));
  var gh = ghFetch_('https://api.github.com/repos/' + GH_REPO + '/commits/' + GH_BRANCH, PropertiesService.getScriptProperties().getProperty('GH_TOKEN') || '', 'application/vnd.github.sha');
  lines.push((gh.code === 200 || gh.code === 403 ? '✔' : '✘') + ' อ่าน GitHub ' + GH_REPO + ' (HTTP ' + gh.code + ')' + (gh.code === 200 ? ' ล่าสุด ' + gh.text.trim().slice(0, 7) : ''));
  lines.push('อัปเดตล่าสุด: ' + (s.last ? s.last.at + ' (' + String(s.last.sha).slice(0, 7) + ', เวอร์ชัน ' + s.last.version + ', ' + s.last.deployments + ' ลิงก์)' : 'ยังไม่เคย'));
  if (s.error) lines.push('ข้อผิดพลาดล่าสุด: ' + s.error);
  ui.alert('สถานะอัปเดตอัตโนมัติจาก GitHub', lines.join('\n\n'), ui.ButtonSet.OK);
}

function updateMessage_(r) {
  if (r.error) return 'อัปเดตไม่สำเร็จ: ' + r.error;
  if (r.pending) return 'พบโค้ดใหม่ จะอัปเดตในรอบถัดไป (ประมาณ 10 นาที)';
  if (!r.updated) return 'โค้ดเป็นเวอร์ชันล่าสุดแล้ว (' + r.label + ')';
  return 'อัปเดตแล้ว: ' + r.label + ' → เวอร์ชัน ' + r.version + ', เว็บแอปที่อัปเดต ' + r.deployments + ' ลิงก์';
}

function autoUpdate_(manual) {
  var p = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { error: 'ระบบกำลังทำงานอื่นอยู่ ลองใหม่อีกครั้ง' };
  try {
    var token = p.getProperty('GH_TOKEN') || '';
    var gh = ghLatest_(token, p.getProperty('GH_SHA'));
    var label = gh.sha ? 'commit ' + gh.sha.slice(0, 7) : 'โค้ดล่าสุดบน ' + GH_BRANCH;
    if (gh.key === p.getProperty('GH_SHA')) return { updated: false, label: label };
    // อ่านไฟล์แบบไม่ระบุ commit (GitHub จำกัดจำนวนครั้ง) แคชของ GitHub อาจยังเป็นไฟล์ต่างรุ่นกันได้ราว 5 นาที
    // → รอให้เห็นชุดเดิมซ้ำอีกรอบก่อนอัปเดต (ยกเว้นกดอัปเดตเองจากเมนู)
    if (!gh.sha && !manual && p.getProperty('GH_PENDING') !== gh.key) { p.setProperty('GH_PENDING', gh.key); return { pending: true, label: label }; }
    var sha = gh.key;
    var fresh = gh.files;
    // กันโค้ดเสียจนอัปเดตครั้งต่อไปไม่ได้: ต้องยังมีตัวอัปเดตและสิทธิ์ที่จำเป็น
    if (fresh[0].source.indexOf('function autoUpdateTick') < 0) throw new Error('Code.gs บน GitHub ไม่มีตัวอัปเดตอัตโนมัติ จึงไม่อัปเดต');
    if (fresh[2].source.indexOf('auth/script.projects') < 0 || fresh[2].source.indexOf('auth/script.deployments') < 0) throw new Error('appsscript.json บน GitHub ไม่มีสิทธิ์ script.projects/script.deployments จึงไม่อัปเดต');
    JSON.parse(fresh[2].source);

    var id = ScriptApp.getScriptId();
    var cur = scriptApi_('get', id + '/content').files || [];
    var keep = cur.filter(function (f) { return !GH_FILES.some(function (g) { return g.name === f.name; }); }); // ไฟล์อื่นในโปรเจกต์เก็บไว้
    scriptApi_('put', id + '/content', { files: fresh.concat(keep) });
    var desc = 'GitHub ' + GH_BRANCH + ' ' + (gh.sha ? gh.sha.slice(0, 7) : sha.slice(4, 11));
    var ver = scriptApi_('post', id + '/versions', { description: desc }).versionNumber;
    var n = 0;
    (scriptApi_('get', id + '/deployments').deployments || []).forEach(function (d) {
      var c = d.deploymentConfig || {};
      var web = (d.entryPoints || []).some(function (e) { return e.entryPointType === 'WEB_APP'; });
      if (!web || !c.versionNumber) return; // ข้าม HEAD (ลิงก์ทดสอบ /dev)
      scriptApi_('put', id + '/deployments/' + d.deploymentId,
        { deploymentConfig: { scriptId: id, versionNumber: ver, manifestFileName: 'appsscript', description: desc } });
      n++;
    });
    p.setProperty('GH_SHA', sha);
    p.setProperty('GH_LAST', JSON.stringify({ at: new Date().toISOString(), sha: sha, version: ver, deployments: n }));
    p.deleteProperty('GH_ERROR');
    p.deleteProperty('GH_PENDING');
    return { updated: true, label: label, version: ver, deployments: n };
  } catch (e) {
    var msg = String((e && e.message) || e);
    p.setProperty('GH_ERROR', new Date().toISOString() + ' ' + msg);
    if (!manual) console.error('autoUpdate: ' + msg);
    return { error: msg };
  } finally { lock.releaseLock(); }
}

// คืน { key, sha, files } — key ใช้เทียบว่าเคยอัปเดตชุดนี้แล้วหรือยัง
function ghLatest_(token, knownKey) {
  var c = ghFetch_('https://api.github.com/repos/' + GH_REPO + '/commits/' + GH_BRANCH, token, 'application/vnd.github.sha');
  var sha = c.code === 200 ? c.text.trim() : '';
  if (c.code === 401) throw new Error('GitHub token ใช้ไม่ได้หรือหมดอายุ (HTTP 401) — ตั้งค่าใหม่ที่เมนู ตั้งค่าอัปเดตอัตโนมัติจาก GitHub');
  if (!/^[0-9a-f]{40}$/.test(sha)) sha = ''; // เช่น 403/429 เกินโควตา GitHub แบบไม่มี token → อ่านไฟล์จาก branch แทน
  if (sha && sha === knownKey) return { key: sha, sha: sha, files: null }; // commit เดิม ไม่ต้องโหลดไฟล์
  var files = GH_FILES.map(function (f) {
    var url = 'https://raw.githubusercontent.com/' + GH_REPO + '/' + (sha || GH_BRANCH) + '/' + f.path;
    var r = ghFetch_(url, token, '*/*');
    if (r.code !== 200) throw new Error('ดึง ' + f.path + ' จาก GitHub ไม่ได้ (HTTP ' + r.code + ')' + (r.code === 404 && !token ? ' — ถ้า repo เป็น private ต้องใส่ GitHub token' : ''));
    return { name: f.name, type: f.type, source: r.text };
  });
  if (sha) return { key: sha, sha: sha, files: files };
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, files.map(function (f) { return f.source; }).join('\u0000'), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  return { key: 'raw:' + d, sha: '', files: files };
}

function ghFetch_(url, token, accept) {
  var h = { Accept: accept };
  if (token) h.Authorization = 'Bearer ' + token;
  if (url.indexOf('https://api.github.com/') === 0) h['X-GitHub-Api-Version'] = '2022-11-28';
  var r = UrlFetchApp.fetch(url, { headers: h, muteHttpExceptions: true });
  return { code: r.getResponseCode(), text: r.getContentText('UTF-8') };
}

function scriptApi_(method, path, body) {
  var o = { method: method, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + path, o);
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code !== 200) {
    var m = txt; try { m = JSON.parse(txt).error.message; } catch (e) {}
    if (code === 403) m = 'ยังไม่ได้เปิด Google Apps Script API ที่ https://script.google.com/home/usersettings หรือยังไม่ได้อนุญาตสิทธิ์ (' + m + ')';
    else if (/versions$/.test(path)) m += ' — ถ้าเวอร์ชันครบ 200 แล้ว ให้ลบเวอร์ชันเก่าใน Apps Script → ประวัติโปรเจกต์';
    throw new Error('Apps Script API ' + method.toUpperCase() + ' ' + path.replace(/^[^/]+/, '') + ' (HTTP ' + code + '): ' + m);
  }
  return txt ? JSON.parse(txt) : {};
}

function setupSystem() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SH.STAFF, STAFF_HEAD, [6, 7, 9]);
  ensureHead_(ensureSheet_(ss, SH.LEAVES, LEAVE_HEAD, LEAVE_TEXT_COLS), LEAVE_HEAD);
  pendingSh_();
  ensureSheet_(ss, SH.CARRY, CARRY_HEAD, []);
  var t = ensureSheet_(ss, SH.TYPES, TYPES_HEAD, []);
  if (t.getLastRow() < 2) t.getRange(2, 1, DEFAULT_TYPES.length, 6).setValues(DEFAULT_TYPES);
  var h = ensureSheet_(ss, SH.HOLIDAYS, HOL_HEAD, [1]);
  if (h.getLastRow() < 2 && DEFAULT_HOLIDAYS.length) h.getRange(2, 1, DEFAULT_HOLIDAYS.length, 2).setValues(DEFAULT_HOLIDAYS);
  var s = ensureSheet_(ss, SH.SETTINGS, ['ค่า', 'ข้อมูล'], []);
  if (s.getLastRow() < 2) s.getRange(2, 1, 1, 2).setValues([['startFY', 2570]]);
  pepper_();
  var sheet1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (sheet1 && ss.getSheets().length > 1 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);

  if (staffRows_().filter(function (r) { return r.role === 'HR'; }).length === 0) {
    var n = ui.prompt('สร้างบัญชีผู้ดูแล (HR) คนแรก', 'กรอกชื่อ-นามสกุลของคุณ (เช่น นางสาวสุดา ใจงาม)', ui.ButtonSet.OK_CANCEL);
    if (n.getSelectedButton() !== ui.Button.OK) return;
    var c = ui.prompt('สร้างบัญชีผู้ดูแล (HR) คนแรก', 'กรอกเลขบัตรประชาชน 13 หลัก (ใช้เป็นรหัสผ่านเริ่มต้น)', ui.ButtonSet.OK_CANCEL);
    if (c.getSelectedButton() !== ui.Button.OK) return;
    var cid = digits_(c.getResponseText());
    if (!validCid_(cid)) { ui.alert('เลขบัตรประชาชนไม่ถูกต้อง กรุณาเรียกเมนูนี้ใหม่อีกครั้ง'); return; }
    var salt = Utilities.getUuid();
    appendStaff_({ name: n.getResponseText().trim(), position: '', level: '', group: 'กลุ่มงานบริหารทรัพยากรบุคคล', section: '', ptype: 'gov', role: 'HR' }, salt, hash_(salt, cid));
  }
  ui.alert('ตั้งค่าเสร็จแล้ว\n\nขั้นต่อไป: เมนู ส่วนขยาย → Apps Script → ปุ่ม "ทำให้ใช้งานได้" (Deploy) → การทำให้ใช้งานได้รายการใหม่ → เว็บแอป\n• เรียกใช้ในฐานะ: ฉัน\n• ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน');
}

function menuHashPending() {
  var ui = SpreadsheetApp.getUi();
  var n = withLock_(hashPending_);
  ui.alert(n ? ('เข้ารหัสเลขบัตรแล้ว ' + n + ' คน และลบเลขบัตรออกจากชีตแล้ว') : 'ไม่มีเลขบัตรที่รอเข้ารหัส');
}

// ไฟล์ "รายชื่อบุคลากร 39 คน (สำหรับนำเข้าระบบวันลา)" — เลขบัตรอ่านตรงจากไฟล์ ไม่ผ่านคนกลาง และไม่เก็บตัวเลขจริง
var CID_SOURCE_ID = '1exDRZW-j2zEnAFpQY2NRwFrKAdTjFh4T_Bm3OELkzd4';

function menuImportCids() {
  var ui = SpreadsheetApp.getUi();
  var p = ui.prompt('นำเข้าเลขบัตรประชาชน',
    'วางลิงก์ Google Sheet ที่มีชื่อ-สกุลและเลขบัตรประชาชน\n(เว้นว่าง = ไฟล์ "รายชื่อบุคลากร 39 คน")\n\n' +
    'รหัสผ่านเริ่มต้นจะเป็นเลขบัตรประชาชนตามไฟล์ ยกเว้นคนที่ตั้งรหัสผ่านเองแล้วจะไม่ถูกเปลี่ยน', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  var t = String(p.getResponseText() || '').trim();
  var m = t.match(/\/d\/([A-Za-z0-9_-]+)/);
  var src = SpreadsheetApp.openById(m ? m[1] : (t || CID_SOURCE_ID));
  var r = withLock_(function () { return importCids_(src.getSheets().map(function (s) { return s.getDataRange().getValues(); })); });
  if (!r.rows) {
    ui.alert('ไม่พบเลขบัตรประชาชน (ตัวเลข 13 หลัก) ในไฟล์ "' + src.getName() + '"\n\n' +
      'ตรวจสอบว่าเลือกไฟล์ถูก และมีคอลัมน์เลขบัตรประชาชนครบ 13 หลัก\nยังไม่มีการเปลี่ยนแปลงรหัสผ่านใด ๆ');
    return;
  }
  var msg = 'ไฟล์: ' + src.getName() + ' (พบเลข 13 หลัก ' + r.rows + ' แถว)\n\n' +
    'ตั้งรหัสผ่านเริ่มต้น (เลขบัตร) แล้ว ' + r.done + ' คน\n' +
    'ตั้งรหัสผ่านเองแล้ว (ไม่เปลี่ยน) ' + r.hasPw + ' คน';
  if (r.bad.length) msg += '\n\nเลขบัตรไม่ถูกต้อง ' + r.bad.length + ' คน:\n• ' + r.bad.join('\n• ');
  if (r.dup.length) msg += '\n\nพบชื่อซ้ำหลายแถวในไฟล์ (ไม่ได้ตั้ง) ' + r.dup.length + ' คน:\n• ' + r.dup.join('\n• ');
  if (r.noCid.length) msg += '\n\nไม่พบชื่อ/เลขบัตรในไฟล์ ' + r.noCid.length + ' คน:\n• ' + r.noCid.join('\n• ');
  if (r.unknown.length) msg += '\n\nชื่อในไฟล์ที่ไม่มีในระบบ ' + r.unknown.length + ' คน:\n• ' + r.unknown.join('\n• ');
  ui.alert(msg);
}

// tables = ค่าของแต่ละแท็บในไฟล์ต้นทาง
// 1) ถ้ามีหัวตาราง (ชื่อ / เลขบัตร) จับคู่ชื่อแบบตรงตัว
// 2) ไม่ว่าหัวตารางจะเขียนอย่างไร: หาแถวที่มีตัวเลข 13 หลัก แล้วจับคู่ชื่อบุคลากรที่ปรากฏในข้อความแถวนั้น
function importCids_(tables) {
  var found = {}, rows = [];
  tables.forEach(function (v) {
    var h = -1, c = null;
    for (var i = 0; i < Math.min(v.length, 10) && h < 0; i++) { c = cidCols_(v[i]); if (c) h = i; }
    for (var j = 0; j < v.length; j++) {
      var row = v[j], ci = -1;
      if (c && j > h) ci = c.cid;
      if (ci < 0 || digits_(row[ci]).length !== 13) {
        ci = -1;
        for (var k = 0; k < row.length && ci < 0; k++) if (digits_(row[k]).length === 13) ci = k;
      }
      if (ci < 0) continue;
      var cid = digits_(row[ci]);
      var text = row.filter(function (_, k) { return k !== ci; }).map(String).join(' ');
      var label = text.replace(/\s+/g, ' ').trim();
      if (c && j > h) {
        var col = function (k) { return k >= 0 ? String(row[k]).trim() : ''; };
        label = c.full >= 0 ? col(c.full) : (col(c.pre) + col(c.first) + ' ' + col(c.last));
        var key = normName_(label);
        if (key) found[key] = cid;
      }
      rows.push({ cid: cid, text: squash_(text), label: label.slice(0, 60), used: false });
    }
  });
  var sh = sheet_(SH.STAFF), staff = staffRows_();
  var r = { done: 0, hasPw: 0, bad: [], noCid: [], dup: [], unknown: [], rows: rows.length };
  staff.forEach(function (s) {
    var key = normName_(s.name), cid = found[key];
    var hits = rows.filter(function (x) { return x.cid === cid || (key.length >= 4 && x.text.indexOf(key) >= 0); });
    hits.forEach(function (x) { x.used = true; });
    if (s.hash && !s.mustChange) { r.hasPw++; return; } // ตั้งรหัสผ่านเองแล้ว ไม่เปลี่ยน
    if (!cid) {
      var ids = hits.map(function (x) { return x.cid; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      if (ids.length > 1) { r.dup.push(s.name); return; }
      cid = ids[0];
    }
    if (!cid) { r.noCid.push(s.name); return; }
    if (!validCid_(cid)) { r.bad.push(s.name); return; }
    var salt = Utilities.getUuid();
    sh.getRange(s.row, 9, 1, 4).setValues([['', salt, hash_(salt, cid), true]]);
    r.done++;
  });
  rows.forEach(function (x) { if (!x.used) r.unknown.push(x.label || '(ไม่มีชื่อ)'); });
  return r;
}
function squash_(s) {
  return String(s || '').normalize('NFKC').replace(/[​-‍﻿]/g, '').replace(/\s+/g, '').toLowerCase();
}
function cidCols_(row) {
  var c = { full: -1, pre: -1, first: -1, last: -1, cid: -1 };
  row.forEach(function (x, i) {
    var t = String(x).replace(/\s+/g, '');
    if (!t) return;
    if (/บัตร|ประชาชน|^cid$|^pid$/i.test(t)) { if (c.cid < 0) c.cid = i; }
    else if (/^(ชื่อ-?(นาม)?สกุล|ชื่อและ(นาม)?สกุล|ชื่อ\/สกุล)$/.test(t)) { if (c.full < 0) c.full = i; }
    else if (/^คำนำหน้า/.test(t)) c.pre = i;
    else if (/^(นาม)?สกุล$/.test(t)) c.last = i;
    else if (/^ชื่อ$/.test(t)) c.first = i;
  });
  if (c.cid < 0) return null;
  if (c.full < 0 && c.first < 0) return null;
  return c;
}

function menuShowUrl() {
  var url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert(url ? ('ลิงก์ระบบ:\n' + url) : 'ยังไม่ได้ Deploy เป็นเว็บแอป (ดูคู่มือขั้นตอนที่ 4)');
}

// ---------------------------------------------------------------- เว็บแอป
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('ระบบวันลาบุคลากร')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------------------------------------------------------------- API: เข้าสู่ระบบ
function login(username, password) {
  var key = 'f_' + normName_(username).slice(0, 200);
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get(key) || 0);
  if (fails >= MAX_FAILS) throw new Error('ใส่รหัสผิดเกิน ' + MAX_FAILS + ' ครั้ง กรุณารอ 15 นาทีแล้วลองใหม่');
  if (staffRows_().some(function (r) { return r.pendingCid || !r.id; })) withLock_(hashPending_);
  repairLeaveIds_();
  var want = normName_(username);
  var pw = String(password || '');
  var cands = staffRows_().filter(function (r) { return normName_(r.name) === want && r.hash; });
  var hit = null;
  cands.forEach(function (r) { if (!hit && pwMatches_(r, pw)) hit = r; });
  if (!hit) {
    cache.put(key, String(fails + 1), 900);
    throw new Error('ชื่อ-นามสกุลหรือรหัสผ่านไม่ถูกต้อง');
  }
  cache.remove(key);
  var token = Utilities.getUuid() + Utilities.getUuid();
  var sess = { id: hit.id, role: hit.role, v: hit.salt };
  cache.put('s_' + token, JSON.stringify(sess), SESSION_SECONDS);
  withLock_(function () { setStaffCell_(findStaff_(hit.id).row, 13, new Date()); });
  return { token: token, mustChange: hit.mustChange, data: buildData_(sess) };
}

// รหัสเริ่มต้น (เลขบัตร) พิมพ์มีขีด/เว้นวรรคได้ แต่หลังเปลี่ยนรหัสแล้วต้องตรงทุกตัวอักษร
function pwMatches_(r, pw) {
  pw = String(pw || '');
  return hash_(r.salt, pw) === r.hash || (r.mustChange && hash_(r.salt, digits_(pw)) === r.hash);
}

function logout(token) { CacheService.getScriptCache().remove('s_' + token); return true; }

function bootstrap(token) { return { data: buildData_(session_(token)) }; }

function changePassword(token, oldPw, newPw) {
  var s = session_(token);
  newPw = String(newPw || '');
  if (newPw.length < 8) throw new Error('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (/^\d{13}$/.test(newPw)) throw new Error('รหัสผ่านใหม่ห้ามเป็นตัวเลข 13 หลัก (เลขบัตรประชาชน)');
  var salt = Utilities.getUuid();
  withLock_(function () {
    var r = findStaff_(s.id); // หาแถวภายใน lock เพราะแถวอาจเลื่อนเมื่อมีการลบบุคลากร
    if (r.salt !== s.v) throw new Error('SESSION: รหัสผ่านถูกเปลี่ยนแล้ว กรุณาเข้าสู่ระบบใหม่');
    if (!pwMatches_(r, oldPw)) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
    sheet_(SH.STAFF).getRange(r.row, 10, 1, 3).setValues([[salt, hash_(salt, newPw), false]]);
  });
  rebind_(token, s, salt);
  return { data: buildData_(s) };
}

// session ปัจจุบันใช้ต่อได้หลังเปลี่ยนรหัสของตัวเอง ส่วน session อื่นของบัญชีนี้หมดอายุ
function rebind_(token, s, salt) {
  s.v = salt;
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(s), SESSION_SECONDS);
}

// ---------------------------------------------------------------- API: HR
function saveStaff(token, st) {
  var s = requireHR_(token);
  st = st || {};
  var name = String(st.name || '').trim();
  if (!name) throw new Error('กรอกชื่อ-สกุล');
  var ptype = typeCode_(st.ptype);
  var role = roleOf_(st.role);
  var cid = digits_(st.cid);
  if (cid && !validCid_(cid)) throw new Error('เลขบัตรประชาชนไม่ถูกต้อง ตรวจสอบอีกครั้ง');
  withLock_(function () {
    var rows = staffRows_();
    var dup = rows.filter(function (r) { return normName_(r.name) === normName_(name) && r.id !== st.id; });
    if (dup.length) throw new Error('มีชื่อ "' + name + '" อยู่ในระบบแล้ว ชื่อผู้ใช้ต้องไม่ซ้ำกัน');
    if (st.id) {
      var r = findStaff_(st.id, rows);
      if (r.id === s.id && role !== 'HR') throw new Error('เปลี่ยนบทบาทของตัวเองออกจาก HR ไม่ได้');
      var sh = sheet_(SH.STAFF);
      sh.getRange(r.row, 2, 1, 7).setValues([[name, st.position || '', st.level || '', st.group || '', st.section || '', ptype, role]]);
      if (st.head !== undefined) { staffHeadCol_(sh); sh.getRange(r.row, STAFF_HEAD_COL).setValue(!!st.head); }
      if (cid) {
        var salt = Utilities.getUuid();
        sh.getRange(r.row, 10, 1, 3).setValues([[salt, hash_(salt, cid), true]]);
        if (r.id === s.id) rebind_(token, s, salt);
      }
      if (r.name !== name) renameInSheet_(SH.LEAVES, 2, 3, r.id, name), renameInSheet_(SH.PENDING, 2, 3, r.id, name), renameInSheet_(SH.CARRY, 1, 2, r.id, name);
    } else {
      if (!cid) throw new Error('กรอกเลขบัตรประชาชนเพื่อใช้เป็นรหัสผ่านเริ่มต้น');
      addStaffRow_({ name: name, position: st.position, level: st.level, group: st.group, section: st.section, ptype: ptype, role: role, head: !!st.head }, cid);
    }
  });
  return { data: buildData_(s) };
}
// เพิ่มแถวบุคลากร (cid ว่าง = ยังไม่มีรหัสผ่าน · HR ตั้งให้ภายหลังที่เมนูบัญชีผู้ใช้)
function addStaffRow_(st, cid) {
  var salt = cid ? Utilities.getUuid() : '';
  var nid = appendStaff_(st, salt, cid ? hash_(salt, cid) : '');
  // บุคลากรใหม่ไม่มีวันลาพักผ่อนสะสมจากปีก่อน: บันทึกยอดยกมา 0 ไม่ให้ระบบคำนวณย้อนไปถึงปีเริ่มต้น
  var fyNow = fyOf_(Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'));
  if (fyNow > (Number(getSetting_('startFY')) || 2570)) sheet_(SH.CARRY).appendRow([nid, st.name, fyNow, '', '', 0]);
  return nid;
}
function deleteStaffRows_(id) {
  deleteWhere_(SH.LEAVES, 2, id);
  deleteWhere_(SH.PENDING, 2, id);
  deleteWhere_(SH.CARRY, 1, id);
  deleteWhere_(SH.STAFF, 1, id);
}

function deleteStaff(token, id) {
  var s = requireHR_(token);
  if (id === s.id) throw new Error('ลบบัญชีของตัวเองไม่ได้');
  withLock_(function () { deleteStaffRows_(id); });
  return { data: buildData_(s) };
}

// ---------------------------------------------------------------- คำขอเพิ่ม/ลบบุคลากร (อำนวยการขอ → HR อนุมัติ)
// อำนวยการเพิ่มหรือลบบุคลากรเองไม่ได้: ส่งคำขอ แล้ว HR อนุมัติ จึงเพิ่ม/ลบจริง
var SREQ_HEAD = ['id', 'คำขอ', 'id บุคลากร', 'ชื่อ-สกุล', 'ประเภทบุคลากร', 'เหตุผล', 'ผู้ขอ', 'วันที่ขอ',
  'สถานะ', 'ผู้พิจารณา', 'วันที่พิจารณา', 'เหตุผลที่ไม่อนุมัติ', 'id ผู้ขอ'];
var SREQ_KIND = { add: 'ขอเพิ่ม', del: 'ขอลบ' };
var SREQ_ST = { pending: 'รอ HR อนุมัติ', approved: 'อนุมัติ', rejected: 'ไม่อนุมัติ' };
function sreqSh_() { return ensureHead_(ensureSheet_(SpreadsheetApp.getActive(), SH.SREQ, SREQ_HEAD, [1, 3, 6, 12, 13]), SREQ_HEAD); }
function codeOf_(map, v) { v = String(v == null ? '' : v).trim(); for (var k in map) if (map[k] === v || k === v) return k; return ''; }
function sreqList_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SH.SREQ);
  if (!sh) return [];
  return sh.getDataRange().getValues().slice(1).filter(function (x) { return String(x[0]).trim(); }).map(function (x, i) {
    return { id: String(x[0]), kind: codeOf_(SREQ_KIND, x[1]), staffId: String(x[2] || ''), name: String(x[3] || ''), ptype: typeCode_(x[4]),
      reason: String(x[5] || ''), by: String(x[6] || ''), at: dayOf_(x[7]), status: codeOf_(SREQ_ST, x[8]) || 'pending',
      reviewedBy: String(x[9] || ''), reviewedAt: dayOf_(x[10]), rejectReason: String(x[11] || ''), byId: String(x[12] || ''), row: i + 2 };
  });
}
function requestStaffChange(token, q) {
  var u = requireUser_(token);
  if (u.me.role !== ROLE_OFFICER) throw new Error('ส่งคำขอได้เฉพาะเจ้าหน้าที่อำนวยการ (HR เพิ่ม/ลบได้เองที่เมนูรายชื่อบุคลากร)');
  q = q || {};
  var kind = q.kind === 'del' ? 'del' : q.kind === 'add' ? 'add' : '';
  if (!kind) throw new Error('ประเภทคำขอไม่ถูกต้อง');
  var reason = String(q.reason || '').trim().slice(0, 500);
  withLock_(function () {
    var pend = sreqList_().filter(function (r) { return r.status === 'pending'; });
    var row;
    if (kind === 'add') {
      var name = String(q.name || '').trim();
      if (!name) throw new Error('กรอกชื่อ-สกุล');
      if (staffRows_().some(function (r) { return normName_(r.name) === normName_(name); })) throw new Error('มีชื่อ "' + name + '" อยู่ในระบบแล้ว');
      if (pend.some(function (r) { return r.kind === 'add' && normName_(r.name) === normName_(name); })) throw new Error('มีคำขอเพิ่ม "' + name + '" รอ HR อนุมัติอยู่แล้ว');
      row = [Utilities.getUuid(), SREQ_KIND.add, '', name, typeCode_(q.ptype), reason];
    } else {
      var r = findStaff_(String(q.staffId || ''));
      if (r.id === u.me.id) throw new Error('ขอลบบัญชีของตัวเองไม่ได้');
      if (r.role !== 'บุคลากร') throw new Error('บัญชี HR หรืออำนวยการ ให้ติดต่อ HR โดยตรง');
      if (pend.some(function (x) { return x.kind === 'del' && x.staffId === r.id; })) throw new Error('มีคำขอลบ "' + r.name + '" รอ HR อนุมัติอยู่แล้ว');
      row = [Utilities.getUuid(), SREQ_KIND.del, r.id, r.name, r.ptype, reason];
    }
    var sh = sreqSh_();
    sh.getRange(sh.getLastRow() + 1, 1, 1, SREQ_HEAD.length).setValues([row.concat([u.me.name, new Date(), SREQ_ST.pending, '', '', '', u.me.id])]);
  });
  return { data: buildData_(u.s) };
}
function withdrawStaffRequest(token, id) {
  var u = requireUser_(token);
  withLock_(function () {
    var r = sreqList_().filter(function (x) { return x.id === id; })[0];
    if (!r) throw new Error('ไม่พบคำขอ');
    if (r.byId !== u.me.id) throw new Error('ถอนได้เฉพาะคำขอของตัวเอง');
    if (r.status !== 'pending') throw new Error('คำขอนี้ HR พิจารณาแล้ว ถอนไม่ได้');
    sreqSh_().deleteRow(r.row);
  });
  return { data: buildData_(u.s) };
}
function reviewStaffRequest(token, id, status, reason) {
  var s = requireHR_(token), me = findStaff_(s.id);
  if (status !== 'approved' && status !== 'rejected') throw new Error('สถานะไม่ถูกต้อง');
  reason = String(reason || '').trim().slice(0, 500);
  withLock_(function () {
    var r = sreqList_().filter(function (x) { return x.id === id; })[0];
    if (!r) throw new Error('ไม่พบคำขอ (อาจถูกถอนไปแล้ว)');
    if (r.status !== 'pending') throw new Error('คำขอนี้พิจารณาไปแล้ว');
    var staffId = r.staffId;
    if (status === 'approved') {
      if (r.kind === 'add') {
        if (staffRows_().some(function (x) { return normName_(x.name) === normName_(r.name); })) throw new Error('มีชื่อ "' + r.name + '" อยู่ในระบบแล้ว ไม่อนุมัติคำขอนี้ได้');
        staffId = addStaffRow_({ name: r.name, ptype: r.ptype, role: 'บุคลากร' }, '');
      } else {
        var t = staffRows_().filter(function (x) { return x.id === r.staffId; })[0];
        if (t && t.id === s.id) throw new Error('ลบบัญชีของตัวเองไม่ได้');
        if (t) deleteStaffRows_(t.id);
      }
    }
    sreqSh_().getRange(r.row, 3).setValue(staffId);
    sreqSh_().getRange(r.row, 9, 1, 4).setValues([[SREQ_ST[status], me.name, new Date(), status === 'rejected' ? reason : '']]);
  });
  return { data: buildData_(s) };
}

function resetPassword(token, id, cid) {
  var s = requireHR_(token);
  cid = digits_(cid);
  if (!validCid_(cid)) throw new Error('เลขบัตรประชาชนไม่ถูกต้อง');
  withLock_(function () {
    var r = findStaff_(id);
    var salt = Utilities.getUuid();
    sheet_(SH.STAFF).getRange(r.row, 10, 1, 3).setValues([[salt, hash_(salt, cid), true]]);
    if (r.id === s.id) rebind_(token, s, salt);
  });
  return { data: buildData_(s) };
}

function addLeave(token, l) {
  var s = requireHR_(token);
  if (!KIND_CODES[l.kind]) throw new Error('ประเภทการลาไม่ถูกต้อง');
  if (!isIso_(l.start) || !isIso_(l.end) || l.end < l.start) throw new Error('วันที่ลาไม่ถูกต้อง');
  var days = Number(l.days);
  if (!(days > 0) || days > 366) throw new Error('จำนวนวันทำการไม่ถูกต้อง');
  // HR เลือกผลการพิจารณาตอนบันทึก: รอพิจารณา / อนุญาต / ไม่อนุญาต (ไม่ระบุ = รอพิจารณา ยังไม่หักวันลา)
  var status = l.status || 'pending';
  if (!REVIEW[status]) throw new Error('สถานะการพิจารณาไม่ถูกต้อง');
  var reason = String(l.rejectReason || '').trim();
  if (status === 'rejected' && !reason) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุญาต');
  withLock_(function () {
    var r = findStaff_(l.staffId);
    var me = findStaff_(s.id), now = new Date();
    appendLeave_(sheet_(status === 'pending' ? SH.PENDING : SH.LEAVES), [Utilities.getUuid(), r.id, r.name, l.kind, !!l.emergency, l.start, l.end,
      l.start === l.end ? (l.half || 'full') : 'full', days, fyOf_(l.start), String(l.note || ''), String(l.docNo || ''), me.name, now],
      status === 'pending' ? [ST_PENDING, '', '', ''] : [REVIEW[status], me.name, now, status === 'rejected' ? reason.slice(0, 500) : '']);
  });
  return { data: buildData_(s) };
}

// แถวใหม่ในชีตการลา: คอลัมน์ 1–14 + ผลการพิจารณา (คอลัมน์ 19–22)
function appendLeave_(sh, vals, review) {
  ensureHead_(sh, LEAVE_HEAD);
  var row = sh.getLastRow() + 1;
  if (row > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
  // วันที่ เลขที่ใบลา หมายเหตุ และเหตุผล เก็บเป็นข้อความ (กัน 12/2569 กลายเป็นวันที่ หรือ = กลายเป็นสูตร)
  LEAVE_TEXT_COLS.forEach(function (c) { sh.getRange(row, c).setNumberFormat('@'); });
  sh.getRange(row, 1, 1, 14).setValues([vals]);
  sh.getRange(row, 19, 1, 4).setValues([review]);
  return row;
}

// บุคลากรยื่นใบลาของตัวเอง → รอพิจารณา (จำนวนวันคำนวณที่เซิร์ฟเวอร์จากวันทำการ)
// ล็อกปุ่มของบุคลากร (ยื่นใบลา · ถอนใบลา · ขอยกเลิกวันลา · ถอนคำขอยกเลิก) — ค่าเริ่มต้น = ล็อก ให้ HR บันทึกแทน
// เปิดใช้: ชีตตั้งค่า แถว staffRequests ใส่ค่า "เปิด"
function staffLocked_() { return String(getSetting_('staffRequests') || '').trim() !== 'เปิด'; }
function requireStaffOpen_() { if (staffLocked_()) throw new Error('ระบบปิดการยื่นใบลา/ยกเลิกวันลาด้วยตนเอง กรุณาติดต่อเจ้าหน้าที่ HR'); }

function requestLeave(token, l) {
  var u = requireUser_(token);
  requireStaffOpen_();
  l = l || {};
  if (!KIND_CODES[l.kind]) throw new Error('ประเภทการลาไม่ถูกต้อง');
  if (!isIso_(l.start) || !isIso_(l.end) || l.end < l.start) throw new Error('วันที่ลาไม่ถูกต้อง');
  if (fyOf_(l.start) !== fyOf_(l.end)) throw new Error('ช่วงลาคร่อมสองปีงบประมาณ กรุณาแยกยื่นเป็นสองใบ');
  var half = l.start === l.end && (l.half === 'am' || l.half === 'pm') ? l.half : 'full';
  var days = workDays_(l.start, l.end, holidayMap_());
  if (half !== 'full') days = days ? 0.5 : 0;
  if (!(days > 0)) throw new Error('ช่วงวันที่เลือกไม่มีวันทำการ (ตรงกับเสาร์-อาทิตย์หรือวันหยุดราชการ)');
  if (days > 366) throw new Error('จำนวนวันลาไม่ถูกต้อง');
  withLock_(function () {
    var me = findStaff_(u.s.id), now = new Date();
    leaveRows_().forEach(function (x) {
      if (String(x[1]) !== me.id || isCancelled_(x[14]) || statusOf_(x[18]) === 'rejected') return;
      var a = isoCell_(x[5]), b = isoCell_(x[6]);
      if (a && b && !(l.end < a || l.start > b)) throw new Error('ช่วงวันที่ซ้อนกับใบลาเดิม (' + a + (a !== b ? ' ถึง ' + b : '') + ')');
    });
    appendLeave_(sheet_(SH.PENDING), [Utilities.getUuid(), me.id, me.name, l.kind, l.kind === 'personal' && !!l.emergency, l.start, l.end,
      half, days, fyOf_(l.start), String(l.note || '').slice(0, 500), String(l.docNo || '').slice(0, 100), me.name, now],
      [ST_PENDING, '', '', '']);
  });
  return { data: buildData_(u.s) };
}

// ถอนใบลาที่ยังรอพิจารณา (เจ้าของใบลา หรือ HR) → ลบแถวออก
function withdrawLeave(token, leaveId) {
  var u = requireUser_(token);
  requireStaffOpen_();
  withLock_(function () {
    var x = leaveAnyCtx_(leaveId);
    if (!u.isHR && String(x.cur[1]) !== u.me.id) throw new Error('ถอนได้เฉพาะใบลาของตัวเอง');
    if (statusOf_(x.cur[18]) !== 'pending') throw new Error('ถอนได้เฉพาะใบลาที่ยังรอพิจารณา');
    x.sh.deleteRow(x.row);
  });
  return { data: buildData_(u.s) };
}

var REVIEW = { pending: ST_PENDING, approved: ST_APPROVED, rejected: ST_REJECTED };

// HR พิจารณาใบลา: pending / approved / rejected (ไม่อนุมัติต้องมีเหตุผล)
function reviewLeave(token, leaveId, status, reason) {
  var s = requireHR_(token);
  if (!REVIEW[status]) throw new Error('สถานะการพิจารณาไม่ถูกต้อง');
  reason = String(reason || '').trim();
  if (status === 'rejected' && !reason) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
  withLock_(function () {
    var me = findStaff_(s.id), x = leaveAnyCtx_(leaveId), cur = x.cur.slice();
    var cx = cxOf_(cur[14]);
    if (status !== 'approved' && (cx === 'pending' || cx === 'approved'))
      throw new Error('รายการนี้มีการยกเลิกวันลาอยู่ กรุณาพิจารณาที่หน้า ยกเลิกวันลา ก่อน');
    if (status !== 'approved' && cx === 'rejected') { // ใบลาไม่ได้อนุมัติแล้ว คำขอยกเลิกเดิมไม่มีความหมาย
      for (var i = 14; i <= 17; i++) cur[i] = '';
      for (var j = 22; j <= 26; j++) cur[j] = '';
    }
    var rv = status === 'pending' ? [ST_PENDING, '', '', '']
      : [REVIEW[status], me.name, new Date(), status === 'rejected' ? reason.slice(0, 500) : ''];
    for (var k = 0; k < 4; k++) cur[18 + k] = rv[k];
    // รอพิจารณา → แท็บ รอพิจารณา · อนุมัติ/ไม่อนุมัติ → แท็บ การลา (ย้ายแถวเมื่อสถานะเปลี่ยนฝั่ง)
    var target = sheet_(status === 'pending' ? SH.PENDING : SH.LEAVES);
    if (target.getName() === x.sh.getName()) {
      x.sh.getRange(x.row, 22).setNumberFormat('@');
      x.sh.getRange(x.row, 1, 1, LEAVE_COLS).setValues([cur]);
    } else moveLeave_(x, target, cur);
  });
  return { data: buildData_(s) };
}

// HR แก้ไขประเภทการลา (ลาป่วย / ลากิจส่วนตัว / ลาพักผ่อน) ของใบลาเดิม · ฉุกเฉินใช้ได้เฉพาะลากิจส่วนตัว
// วันที่ จำนวนวัน และสถานะการพิจารณาคงเดิม
function changeLeaveKind(token, leaveId, kind, emergency) {
  var s = requireHR_(token);
  if (!KIND_CODES[kind]) throw new Error('ประเภทการลาไม่ถูกต้อง');
  withLock_(function () {
    var x = leaveAnyCtx_(leaveId);
    x.sh.getRange(x.row, 4, 1, 2).setValues([[kind, kind === 'personal' && !!emergency]]);
  });
  return { data: buildData_(s) };
}

// HR แก้ไขใบลา: ประเภท · ฉุกเฉิน (เฉพาะลากิจส่วนตัว) · ตั้งแต่/ถึง · ช่วงเวลา (ครึ่งวันเฉพาะลาวันเดียว) · วันทำการ
// วันทำการไม่ระบุ = คำนวณจากวันทำการ (ตัดเสาร์-อาทิตย์และวันหยุดราชการ) · ปีงบประมาณคำนวณใหม่จากวันที่
// สถานะการพิจารณาคงเดิม · รายการที่ยกเลิกแล้ว/มีคำขอยกเลิก แก้ได้เฉพาะประเภท (ต้องคืนสถานะก่อนจึงแก้วันที่ได้)
function updateLeave(token, leaveId, e) {
  var s = requireHR_(token);
  e = e || {};
  if (!KIND_CODES[e.kind]) throw new Error('ประเภทการลาไม่ถูกต้อง');
  if (!isIso_(e.start) || !isIso_(e.end) || e.end < e.start) throw new Error('วันที่ลาไม่ถูกต้อง');
  if (fyOf_(e.start) !== fyOf_(e.end)) throw new Error('ช่วงลาคร่อมสองปีงบประมาณ กรุณาแยกเป็นสองรายการ');
  var half = e.start === e.end && (e.half === 'am' || e.half === 'pm') ? e.half : 'full';
  var days = Number(e.days);
  if (e.days === '' || e.days == null) {
    days = workDays_(e.start, e.end, holidayMap_());
    if (half !== 'full') days = days ? 0.5 : 0;
  }
  if (!(days > 0) || days > 366) throw new Error('จำนวนวันทำการไม่ถูกต้อง (ช่วงวันที่ต้องมีวันทำการ)');
  withLock_(function () {
    var x = leaveAnyCtx_(leaveId), cur = x.cur;
    var oldStart = isoCell_(cur[5]), oldEnd = isoCell_(cur[6]);
    var cx = cxOf_(cur[14]);
    var datesChanged = oldStart !== e.start || oldEnd !== e.end || String(cur[7] || 'full') !== half || Number(cur[8]) !== days;
    if (datesChanged && (cx === 'pending' || cx === 'approved'))
      throw new Error('รายการนี้มีการยกเลิกวันลาอยู่ แก้ไขได้เฉพาะประเภท ถ้าต้องการแก้วันที่ ให้คืนสถานะก่อน');
    if (datesChanged) {
      leaveRows_().forEach(function (y) {
        if (String(y[0]) === String(leaveId) || String(y[1]) !== String(cur[1]) || isCancelled_(y[14]) || statusOf_(y[18]) === 'rejected') return;
        var a = isoCell_(y[5]), b = isoCell_(y[6]);
        if (a && b && !(e.end < a || e.start > b)) throw new Error('ช่วงวันที่ซ้อนกับใบลาอื่นของบุคคลนี้ (' + a + (a !== b ? ' ถึง ' + b : '') + ')');
      });
    }
    x.sh.getRange(x.row, 6, 1, 2).setNumberFormat('@');
    x.sh.getRange(x.row, 4, 1, 7).setValues([[e.kind, e.kind === 'personal' && !!e.emergency, e.start, e.end, half, days, fyOf_(e.start)]]);
  });
  return { data: buildData_(s) };
}

function deleteLeave(token, leaveId) {
  var s = requireHR_(token);
  withLock_(function () { deleteWhere_(SH.LEAVES, 1, leaveId); deleteWhere_(SH.PENDING, 1, leaveId); });
  return { data: buildData_(s) };
}

// ขอยกเลิกวันลา: รายการยังอยู่ในประวัติ แต่ไม่นับเป็นวันลาที่ใช้ไป
// from/to (ไม่บังคับ) = ยกเลิกเฉพาะบางวัน: แยกรายการเดิมเป็น ช่วงก่อน / ช่วงที่ยกเลิก / ช่วงหลัง
// ช่วงที่ไม่ได้ยกเลิกยังนับเป็นวันลาตามวันทำการ (ตัดเสาร์-อาทิตย์และวันหยุดราชการ)
// HR ยกเลิกเอง = อนุมัติการยกเลิกทันที (ใช้แทนคำขอที่ค้างอยู่ได้)
function cancelLeave(token, leaveId, reason, from, to) {
  var s = requireHR_(token);
  reason = String(reason || '').trim();
  if (!reason) throw new Error('กรุณาระบุเหตุผลการยกเลิก');
  withLock_(function () {
    var me = findStaff_(s.id), x = leaveAnyCtx_(leaveId), sh = x.sh;
    if (isCancelled_(x.cur[14])) throw new Error('รายการนี้ยกเลิกไปแล้ว');
    if (statusOf_(x.cur[18]) !== 'approved') throw new Error('ยกเลิกได้เฉพาะวันลาที่อนุมัติแล้ว (ใบลาที่ยังไม่อนุมัติ ให้เปลี่ยนการพิจารณาแทน)');
    var p = cancelPlan_(x.cur, from, to, holidayMap_()), now = new Date();
    applyCancel_(sh, x.row, x.cur, p, [CANCELLED, reason.slice(0, 500), me.name, now], [me.name, now, '']);
  });
  return { data: buildData_(s) };
}

// บุคลากรขอยกเลิกวันลาของตัวเองที่อนุมัติแล้ว (ทั้งรายการ หรือบางช่วง) → รอ HR พิจารณา
function requestCancel(token, leaveId, reason, from, to) {
  var u = requireUser_(token);
  requireStaffOpen_();
  reason = String(reason || '').trim();
  if (!reason) throw new Error('กรุณาระบุเหตุผลการยกเลิก');
  withLock_(function () {
    var x = leaveAnyCtx_(leaveId), sh = x.sh;
    if (String(x.cur[1]) !== u.me.id) throw new Error('ขอยกเลิกได้เฉพาะวันลาของตัวเอง');
    if (statusOf_(x.cur[18]) !== 'approved') throw new Error('ขอยกเลิกได้เฉพาะวันลาที่อนุมัติแล้ว (ใบลาที่รอพิจารณา ให้กด ถอนใบลา)');
    var cx = cxOf_(x.cur[14]);
    if (cx === 'approved') throw new Error('รายการนี้ยกเลิกไปแล้ว');
    if (cx === 'pending') throw new Error('ส่งคำขอยกเลิกรายการนี้แล้ว รอ HR พิจารณา');
    var p = cancelPlan_(x.cur, from, to, holidayMap_()); // ตรวจช่วงวันที่ตั้งแต่ตอนขอ
    ['P', 'Y', 'Z', 'AA'].forEach(function (c) { sh.getRange(c + x.row).setNumberFormat('@'); });
    sh.getRange(x.row, 15, 1, 4).setValues([[CX_PENDING, reason.slice(0, 500), u.me.name, new Date()]]);
    sh.getRange(x.row, 23, 1, 5).setValues([['', '', '', p.whole ? '' : p.from, p.whole ? '' : p.to]]);
  });
  return { data: buildData_(u.s) };
}

// ถอนคำขอยกเลิกที่ยังรอพิจารณา (เจ้าของ หรือ HR)
function withdrawCancel(token, leaveId) {
  var u = requireUser_(token);
  if (!u.isHR) requireStaffOpen_();
  withLock_(function () {
    var sh = sheet_(SH.LEAVES), x = leaveCtx_(sh, leaveId);
    if (!u.isHR && String(x.cur[1]) !== u.me.id) throw new Error('ถอนได้เฉพาะคำขอของตัวเอง');
    if (cxOf_(x.cur[14]) !== 'pending') throw new Error('ไม่มีคำขอยกเลิกที่รอพิจารณา');
    sh.getRange(x.row, 15, 1, 4).setValues([['', '', '', '']]);
    sh.getRange(x.row, 23, 1, 5).setValues([['', '', '', '', '']]);
  });
  return { data: buildData_(u.s) };
}

// HR พิจารณาคำขอยกเลิก: approved = ยกเลิกตามช่วงที่ขอ (ไม่นับเป็นวันลา) · rejected = ยังนับเป็นวันลา · pending = กลับไปรอพิจารณา
function reviewCancel(token, leaveId, status, reason) {
  var s = requireHR_(token);
  if (!REVIEW[status]) throw new Error('สถานะการพิจารณาไม่ถูกต้อง');
  reason = String(reason || '').trim();
  if (status === 'rejected' && !reason) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
  withLock_(function () {
    var me = findStaff_(s.id), sh = sheet_(SH.LEAVES), x = leaveCtx_(sh, leaveId), cur = x.cur;
    var cx = cxOf_(cur[14]), now = new Date();
    if (!cx) throw new Error('รายการนี้ไม่มีคำขอยกเลิก');
    if (status === 'approved') {
      if (cx === 'approved') return;
      var p = cancelPlan_(cur, isoCell_(cur[25]), isoCell_(cur[26]), holidayMap_());
      applyCancel_(sh, x.row, cur, p, [CANCELLED, cur[15], cur[16], cur[17]], [me.name, now, '']);
      return;
    }
    sh.getRange(x.row, 15).setValue(status === 'pending' ? CX_PENDING : CX_REJECTED);
    sh.getRange(x.row, 25).setNumberFormat('@');
    sh.getRange(x.row, 23, 1, 3).setValues([status === 'pending' ? ['', '', ''] : [me.name, now, reason.slice(0, 500)]]);
  });
  return { data: buildData_(s) };
}

// ตรวจช่วงวันที่ยกเลิก from–to (ว่าง = ทั้งรายการ) แล้วคืนแผน: ทั้งรายการ หรือแยกเป็น ช่วงก่อน / ช่วงที่ยกเลิก / ช่วงหลัง
// ช่วงที่ไม่ได้ยกเลิกยังนับเป็นวันลาตามวันทำการ (ตัดเสาร์-อาทิตย์และวันหยุดราชการ)
function cancelPlan_(cur, from, to, hol) {
  var start = isoCell_(cur[5]), end = isoCell_(cur[6]);
  from = from ? String(from) : start; to = to ? String(to) : end;
  if (!isIso_(from) || !isIso_(to) || to < from) throw new Error('วันที่ยกเลิกไม่ถูกต้อง');
  if (from < start || to > end) throw new Error('วันที่ยกเลิกต้องอยู่ในช่วงวันลา ' + start + ' ถึง ' + end);
  if (from === start && to === end) return { whole: true, from: start, to: end };
  var before = from > start ? { a: start, b: addDays_(from, -1) } : null;
  var after = to < end ? { a: addDays_(to, 1), b: end } : null;
  [before, after].forEach(function (p) { if (p) p.days = workDays_(p.a, p.b, hol); });
  var keep = [before, after].filter(function (p) { return p && p.days > 0; });
  var total = Number(cur[8]) || 0;
  var cancelDays = Math.round((total - keep.reduce(function (n, p) { return n + p.days; }, 0)) * 2) / 2;
  if (!(cancelDays > 0)) throw new Error('ช่วงวันที่เลือกไม่มีวันทำการให้ยกเลิก');
  return { whole: false, from: from, to: to, keep: keep, cancelDays: cancelDays };
}

// เขียนผลการยกเลิก: cxVals = คอลัมน์ 15–18, review = คอลัมน์ 23–25
function applyCancel_(sh, row, cur, p, cxVals, review) {
  ['P', 'Y'].forEach(function (c) { sh.getRange(c + row).setNumberFormat('@'); }); // เหตุผลเก็บเป็นข้อความ (กัน = กลายเป็นสูตร)
  if (!p.whole) {
    // แถวเดิม = ช่วงที่ยกเลิก
    sh.getRange(row, 6, 1, 5).setValues([[p.from, p.to, 'full', p.cancelDays, fyOf_(p.from)]]);
    // ช่วงที่ยังลาอยู่ = รายการใหม่ (คัดลอกประเภท หมายเหตุ เลขที่ใบลา ผู้บันทึก และผลพิจารณาใบลาเดิม)
    p.keep.forEach(function (k) {
      appendLeave_(sh, [Utilities.getUuid(), cur[1], cur[2], cur[3], cur[4], k.a, k.b, 'full', k.days,
        fyOf_(k.a), cur[10], cur[11], cur[12], cur[13]], [cur[18], cur[19], cur[20], cur[21]]);
    });
  }
  sh.getRange(row, 15, 1, 4).setValues([cxVals]);
  sh.getRange(row, 23, 1, 5).setValues([review.concat(['', ''])]);
}
function holidayMap_() {
  var hol = {};
  rowsOf_(SH.HOLIDAYS).forEach(function (x) { var d = isoCell_(x[0]); if (d) hol[d] = 1; });
  return hol;
}
function addDays_(iso, n) {
  var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function workDays_(a, b, hol) {
  var n = 0;
  for (var d = a; d <= b; d = addDays_(d, 1)) {
    var wd = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay();
    if (wd !== 0 && wd !== 6 && !hol[d]) n++;
  }
  return n;
}

// คืนสถานะรายการที่ยกเลิกผิด กลับมานับเป็นวันลาตามเดิม
function restoreLeave(token, leaveId) {
  var s = requireHR_(token);
  withLock_(function () {
    var sh = sheet_(SH.LEAVES), x = leaveCtx_(sh, leaveId);
    if (!isCancelled_(x.cur[14])) throw new Error('รายการนี้ไม่ได้ถูกยกเลิก');
    sh.getRange(x.row, 15, 1, 4).setValues([['', '', '', '']]);
    sh.getRange(x.row, 23, 1, 5).setValues([['', '', '', '', '']]);
  });
  return { data: buildData_(s) };
}

function saveCarry(token, staffId, fy, vals) {
  var s = requireHR_(token);
  fy = Number(fy);
  withLock_(function () {
    var r = findStaff_(staffId);
    var sh = sheet_(SH.CARRY);
    var data = sh.getDataRange().getValues();
    var row = -1;
    for (var i = 1; i < data.length; i++) if (String(data[i][0]) === staffId && Number(data[i][2]) === fy) { row = i + 1; break; }
    var v = function (x) { return (x === '' || x == null) ? '' : Number(x); };
    var out = [staffId, r.name, fy, v(vals.sick), v(vals.personal), v(vals.vacation)];
    var empty = out[3] === '' && out[4] === '' && out[5] === '';
    if (row > 0) { if (empty) sh.deleteRow(row); else sh.getRange(row, 1, 1, 6).setValues([out]); }
    else if (!empty) sh.appendRow(out);
  });
  return { data: buildData_(s) };
}

function saveTypes(token, types, startFY) {
  var s = requireHR_(token);
  withLock_(function () {
    var sh = sheet_(SH.TYPES);
    var data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var t = types[String(data[i][0])];
      if (!t) continue;
      sh.getRange(i + 1, 3, 1, 4).setValues([[Number(t.sick) || 0, Number(t.personal) || 0, Number(t.vacation) || 0, Number(t.carryCap) || 0]]);
    }
    if (startFY) setSetting_('startFY', Number(startFY));
  });
  return { data: buildData_(s) };
}

function addHoliday(token, d, n) {
  var s = requireHR_(token);
  if (!isIso_(d) || !String(n || '').trim()) throw new Error('ระบุวันที่และชื่อวันหยุด');
  withLock_(function () { deleteWhere_(SH.HOLIDAYS, 1, d); sheet_(SH.HOLIDAYS).appendRow([d, String(n).trim()]); });
  return { data: buildData_(s) };
}

function deleteHoliday(token, d) {
  var s = requireHR_(token);
  withLock_(function () { deleteWhere_(SH.HOLIDAYS, 1, d); });
  return { data: buildData_(s) };
}

// ---------------------------------------------------------------- เช็ควันทำงาน: ติ๊ก/ยกเลิกติ๊ก มาทำงาน
// on = true → ติ๊ก, false → เอาติ๊กออก · ติ๊กได้เฉพาะวันทำการที่ถึงแล้ว (ไม่เกินวันนี้)
var ATT_HEAD = ['id', 'ชื่อ-สกุล', 'วันที่', 'ผู้เช็ค', 'เวลาที่เช็ค'];
function setAttendance(token, date, staffIds, on) {
  var u = requireUser_(token);
  if (!u.isHR && u.me.role !== ROLE_OFFICER) throw new Error('เฉพาะเจ้าหน้าที่ HR หรืออำนวยการเท่านั้น');
  date = String(date || '');
  if (!isIso_(date)) throw new Error('วันที่ไม่ถูกต้อง');
  if (date > Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd')) throw new Error('ยังไม่ถึงวันที่ ' + date + ' ติ๊กล่วงหน้าไม่ได้');
  var wd = new Date(date + 'T00:00:00Z').getUTCDay();
  var hol = rowsOf_(SH.HOLIDAYS).some(function (x) { return isoCell_(x[0]) === date; });
  if (wd === 0 || wd === 6 || hol) throw new Error('วันที่ ' + date + ' เป็นวันหยุด');
  var ids = (Array.isArray(staffIds) ? staffIds : [staffIds]).map(String);
  if (!ids.length || ids.length > 500) throw new Error('ไม่ได้เลือกบุคลากร');
  var staff = {}; staffRows_().forEach(function (r) { staff[r.id] = r; });
  ids.forEach(function (id) { if (!staff[id]) throw new Error('ไม่พบบุคลากรในระบบ'); });
  var changed = 0;
  withLock_(function () {
    var sh = attSh_(), v = sh.getDataRange().getValues(), have = {};
    for (var i = 1; i < v.length; i++) if (isoCell_(v[i][2]) === date) have[String(v[i][0])] = i + 1;
    if (on) {
      var now = new Date(), add = ids.filter(function (id, k) { return !have[id] && ids.indexOf(id) === k; })
        .map(function (id) { return [id, staff[id].name, date, u.me.name, now]; });
      if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, ATT_HEAD.length).setValues(add);
      changed = add.length;
    } else {
      ids.map(function (id) { return have[id]; }).filter(Boolean).sort(function (a, b) { return b - a; })
        .forEach(function (row) { sh.deleteRow(row); changed++; });
    }
  });
  return { ok: true, date: date, staffIds: ids, on: !!on, changed: changed };
}
// ---------------------------------------------------------------- ไปราชการ: HR และอำนวยการ บันทึก/แก้/ลบ (เป็นคณะ)
// 1 แถว = 1 คน × 1 ครั้ง · คนที่ไปด้วยกันมี 'คณะ' (groupId) เดียวกัน · ผู้ร่วมคณะภายนอกอยู่ชีต ไปราชการ-ผู้ร่วมคณะ
// แถวเดิมที่ไม่มี groupId: วันที่ สถานที่ เรื่อง เลขที่ ตรงกันทุกช่อง = คณะเดียวกัน (gid ขึ้นต้น L:)
var DUTY_HEAD = ['id', 'staffId', 'ชื่อ-สกุล', 'ตั้งแต่', 'ถึง', 'สถานที่', 'เรื่อง', 'เลขที่หนังสือ', 'บันทึกโดย', 'เวลาบันทึก', 'คณะ', 'หัวหน้าคณะ'];
var DUTY_EXT_HEAD = ['คณะ', 'ชื่อ-สกุล', 'ตำแหน่ง', 'ระดับ', 'หัวหน้าคณะ', 'บันทึกโดย', 'เวลาบันทึก'];
var DUTY_HEAD_MARK = 'หัวหน้าคณะ';
function dutyHead_(sh, head) { // เติมหัวคอลัมน์ใหม่ให้ชีตเดิม
  var h = sh.getRange(1, 1, 1, head.length).getValues()[0];
  if (h.some(function (x, i) { return String(x) !== head[i]; })) sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#d3f2e8');
  return sh;
}
function dutySh_() { return dutyHead_(ensureSheet_(SpreadsheetApp.getActive(), SH.DUTY, DUTY_HEAD, [4, 5]), DUTY_HEAD); }
function dutyExtSh_() { return dutyHead_(ensureSheet_(SpreadsheetApp.getActive(), SH.DUTY_EXT, DUTY_EXT_HEAD), DUTY_EXT_HEAD); }
function dutyGid_(x) { return String(x[10] || '') || 'L:' + [isoCell_(x[3]), isoCell_(x[4]), String(x[5] || ''), String(x[6] || ''), String(x[7] || '')].join('|'); }
function requireDutyEditor_(token) {
  var u = requireUser_(token);
  if (!u.isHR && u.me.role !== ROLE_OFFICER) throw new Error('เฉพาะเจ้าหน้าที่ HR หรืออำนวยการเท่านั้น');
  return u;
}
// d = {gid?, staffIds, head?: 's:<staffId>' | 'x:<ลำดับใน ext>', ext?: [{name, position, level}], start, end, place, subject, docNo?}
// มี gid = แก้ทั้งคณะ (แทนที่สมาชิกเดิมทั้งหมด) · d.id (แบบเดิม) = แก้แถวนั้นแถวเดียว
function saveDuty(token, d) {
  var u = requireDutyEditor_(token);
  d = d || {};
  var start = String(d.start || ''), end = String(d.end || '');
  if (!isIso_(start) || !isIso_(end)) throw new Error('วันที่ไม่ถูกต้อง');
  if (end < start) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
  var place = String(d.place || '').trim().slice(0, 300), subject = String(d.subject || '').trim().slice(0, 300), docNo = String(d.docNo || '').trim().slice(0, 100);
  if (!place) throw new Error('กรุณาระบุสถานที่');
  var ids = (Array.isArray(d.staffIds) ? d.staffIds : []).map(String).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  if (!ids.length) throw new Error('กรุณาเลือกบุคลากร');
  if (ids.length > 500) throw new Error('เลือกบุคลากรมากเกินไป');
  var ext = (Array.isArray(d.ext) ? d.ext : []).map(function (x) {
    x = x || {};
    return { name: String(x.name || '').trim().slice(0, 150), position: String(x.position || '').trim().slice(0, 150), level: String(x.level || '').trim().slice(0, 60) };
  });
  if (ext.some(function (x) { return !x.name; })) throw new Error('กรุณาระบุชื่อผู้ร่วมคณะ');
  if (ext.length > 200) throw new Error('ผู้ร่วมคณะมากเกินไป');
  var head = String(d.head || '');
  var staff = {}; staffRows_().forEach(function (r) { staff[r.id] = r; });
  ids.forEach(function (id) { if (!staff[id]) throw new Error('ไม่พบบุคลากรในระบบ'); });
  var out = [];
  withLock_(function () {
    var sh = dutySh_(), xsh = dutyExtSh_(), now = new Date(), v = sh.getDataRange().getValues(), gid = String(d.gid || ''), i;
    var keep = {}, gone = [], ng = '';
    if (!gid && d.id) { // แบบเดิม: แก้แถวเดียว (คนเดียว) คงอยู่ในคณะเดิม
      for (i = 1; i < v.length; i++) if (String(v[i][0]) === String(d.id)) { gone.push(i + 1); keep[ids[0]] = String(d.id); ng = String(v[i][10] || ''); break; }
      if (!gone.length) throw new Error('ไม่พบรายการไปราชการนี้ (อาจถูกลบไปแล้ว)');
      ids = ids.slice(0, 1);
    } else if (gid) {
      for (i = 1; i < v.length; i++) if (dutyGid_(v[i]) === gid) { keep[String(v[i][1])] = String(v[i][0]); gone.push(i + 1); }
      if (!gone.length) throw new Error('ไม่พบรายการไปราชการนี้ (อาจถูกลบไปแล้ว)');
    }
    ng = ng || (gid && gid.indexOf('L:') !== 0 ? gid : Utilities.getUuid());
    for (i = gone.length - 1; i >= 0; i--) sh.deleteRow(gone[i]);
    if (gid) dutyExtDel_(xsh, gid);
    var rows = ids.map(function (id) {
      var x = keep[id] || Utilities.getUuid(); out.push(x);
      return [x, id, staff[id].name, start, end, place, subject, docNo, u.me.name, now, ng, head === 's:' + id ? DUTY_HEAD_MARK : ''];
    });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, DUTY_HEAD.length).setValues(rows);
    if (ext.length) xsh.getRange(xsh.getLastRow() + 1, 1, ext.length, DUTY_EXT_HEAD.length).setValues(ext.map(function (x, k) {
      return [ng, x.name, x.position, x.level, head === 'x:' + k ? DUTY_HEAD_MARK : '', u.me.name, now];
    }));
  });
  return { ok: true, ids: out, data: buildData_(u.s) };
}
function dutyExtDel_(xsh, gid) {
  var x = xsh.getDataRange().getValues(), n = 0;
  for (var i = x.length - 1; i >= 1; i--) if (String(x[i][0]) === gid) { xsh.deleteRow(i + 1); n++; }
  return n;
}
// id = gid ของคณะ (ลบทั้งคณะ) หรือ id ของแถว (แบบเดิม: ลบคนเดียว)
function deleteDuty(token, id) {
  var u = requireDutyEditor_(token);
  id = String(id || '');
  withLock_(function () {
    var sh = dutySh_(), v = sh.getDataRange().getValues(), n = 0;
    for (var i = v.length - 1; i >= 1; i--) if (id && (String(v[i][0]) === id || dutyGid_(v[i]) === id)) { sh.deleteRow(i + 1); n++; }
    if (id) n += dutyExtDel_(dutyExtSh_(), id);
    if (!n) throw new Error('ไม่พบรายการไปราชการนี้ (อาจถูกลบไปแล้ว)');
  });
  return { ok: true, data: buildData_(u.s) };
}
// [{id, staffId, name, start, end, place, subject, docNo, recordedBy, gid, head}]
function dutyList_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SH.DUTY);
  if (!sh) return [];
  return sh.getDataRange().getValues().slice(1).map(function (x) {
    return { id: String(x[0]), staffId: String(x[1]), name: String(x[2] || ''), start: isoCell_(x[3]), end: isoCell_(x[4]), place: String(x[5] || ''), subject: String(x[6] || ''), docNo: String(x[7] || ''),
      recordedBy: String(x[8] || ''), gid: dutyGid_(x), head: String(x[11] || '') === DUTY_HEAD_MARK };
  }).filter(function (r) { return r.id && r.staffId && r.start && r.end; });
}
// ผู้ร่วมคณะภายนอกที่เคยบันทึก (สำหรับค้นหา) · ชื่อซ้ำใช้ตำแหน่ง/ระดับล่าสุด · c = จำนวนครั้ง
function dutyPeople_() {
  var xsh = SpreadsheetApp.getActive().getSheetByName(SH.DUTY_EXT);
  if (!xsh) return [];
  var by = {};
  xsh.getDataRange().getValues().slice(1).forEach(function (x) {
    var n = String(x[1] || '').replace(/\s+/g, ' ').trim(); if (!n) return;
    var k = n.toLowerCase(), o = by[k] || (by[k] = { n: n, c: 0, g: {} });
    o.n = n; o.p = String(x[2] || ''); o.l = String(x[3] || '');
    var g = String(x[0] || ''); if (!o.g[g]) { o.g[g] = 1; o.c++; }
  });
  return Object.keys(by).map(function (k) { var o = by[k]; return { n: o.n, p: o.p, l: o.l, c: o.c }; })
    .sort(function (a, b) { return b.c - a.c || a.n.localeCompare(b.n, 'th'); });
}
// รายการไปราชการที่ผู้ใช้เห็น + party = สมาชิกทั้งคณะ (หัวหน้าก่อน · บุคลากร · ผู้ร่วมคณะภายนอก)
// party: [{n: ชื่อ, sid?: staffId, x?: true, p?: ตำแหน่ง, l?: ระดับ, h?: true}]
function dutyFor_(me, all, staffById) {
  var rows = dutyList_(), party = {};
  rows.forEach(function (r) {
    var s = staffById[r.staffId];
    (party[r.gid] = party[r.gid] || []).push({ n: s ? s.name : r.name, sid: r.staffId, h: r.head || undefined });
  });
  var xsh = SpreadsheetApp.getActive().getSheetByName(SH.DUTY_EXT);
  if (xsh) xsh.getDataRange().getValues().slice(1).forEach(function (x) {
    var g = String(x[0] || ''); if (!g || !party[g] || !String(x[1] || '')) return;
    party[g].push({ n: String(x[1]), x: true, p: String(x[2] || ''), l: String(x[3] || ''), h: String(x[4] || '') === DUTY_HEAD_MARK || undefined });
  });
  Object.keys(party).forEach(function (g) { party[g].sort(function (a, b) { return (b.h ? 1 : 0) - (a.h ? 1 : 0); }); });
  return rows.filter(function (r) { return all || r.staffId === me.id; }).map(function (r) {
    r.party = party[r.gid]; delete r.name; return r;
  });
}

// แจ้งเตือนประจำวัน: ทุกวันทำการ ตั้งแต่ 10:00 น. (เวลาไทย) ตรวจวันทำการก่อนหน้า
// ผู้ที่ไม่ถูกติ๊กมาทำงาน ไม่มีใบลา (อนุมัติ/รอพิจารณา ที่ไม่ถูกยกเลิก) และไม่ได้ไปราชการ
// เจ้าตัวเห็นเฉพาะของตนเอง (self) · หัวหน้ากลุ่มงานเห็นรายชื่อในกลุ่มงานตนเอง · HR/อำนวยการเห็นทุกกลุ่มงาน
// รายชื่อส่งเฉพาะ ชื่อ ตำแหน่ง ระดับ กลุ่มงาน (ไม่ส่งรายละเอียดอื่น)
var NOTICE_HOUR = 10;
function absentNotice_(me, staff, leaves, all, now) {
  var today = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM-dd');
  var hour = Number(Utilities.formatDate(now, 'Asia/Bangkok', 'H'));
  var hol = holidayMap_();
  var isWork = function (d) { var wd = new Date(d + 'T00:00:00Z').getUTCDay(); return wd !== 0 && wd !== 6 && !hol[d]; };
  if (hour < NOTICE_HOUR || !isWork(today)) return null;
  var day = addDays_(today, -1), guard = 0;
  while (!isWork(day) && guard++ < 60) day = addDays_(day, -1);
  if (!isWork(day)) return null;
  var ok = {};
  attList_().forEach(function (a) { if (a.d === day) ok[a.s] = 1; });
  leaves.forEach(function (l) { if (!l.cancelled && l.status !== 'rejected' && l.start <= day && day <= l.end) ok[l.staffId] = 1; });
  dutyList_().forEach(function (r) { if (r.start <= day && day <= r.end) ok[r.staffId] = 1; });
  var grp = String(me.group || '').trim();
  var scope = all ? 'all' : me.head && grp ? 'group' : '';
  var pool = staff.filter(function (r) { return scope === 'all' || (scope === 'group' && String(r.group || '').trim() === grp); });
  var missing = pool.filter(function (r) { return !ok[r.id]; })
    .map(function (r) { return { id: r.id, name: r.name, position: r.position, level: r.level, group: String(r.group || '').trim() }; })
    .sort(function (a, b) { return a.group.localeCompare(b.group, 'th') || a.name.localeCompare(b.name, 'th'); });
  return { date: day, today: today, self: !ok[me.id], scope: scope, group: scope === 'group' ? grp : '', total: pool.length, missing: missing };
}

function attSh_() { return ensureSheet_(SpreadsheetApp.getActive(), SH.ATTEND, ATT_HEAD, [1, 3]); }
// [{s: staffId, d: 'yyyy-MM-dd'}] — ส่งให้ HR และอำนวยการเท่านั้น
function attList_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SH.ATTEND);
  if (!sh) return [];
  return sh.getDataRange().getValues().slice(1).map(function (x) { return { s: String(x[0]), d: isoCell_(x[2]) }; })
    .filter(function (a) { return a.s && a.d; });
}

function exportSheet(token, title, rows) {
  var s = requireHR_(token);
  var name = String(title || 'สรุปวันลา').replace(/[\[\]\*\?\/\\:]/g, ' ').slice(0, 90);
  if (Object.keys(SH).some(function (k) { return SH[k] === name.trim(); })) throw new Error('ชื่อชีตซ้ำกับชีตของระบบ');
  if (!rows || !rows.length) throw new Error('ไม่มีข้อมูลให้ส่งออก');
  var width = rows[0].length;
  rows = rows.map(function (r) { var x = r.slice(0, width); while (x.length < width) x.push(''); return x; });
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns()); // ชีตใหม่มีแค่ A–Z (26 คอลัมน์)
  sh.getRange(1, 1, rows.length, width).setValues(rows);
  sh.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#d3f2e8');
  sh.setFrozenRows(1);
  return { sheet: name, url: ss.getUrl() + '#gid=' + sh.getSheetId(), data: buildData_(s) };
}

// ดาวน์โหลดชีตที่ส่งออกเป็น PDF (A4 แนวนอน พอดีความกว้าง) — อ่านจากชีตขณะนั้น จึงรวมสิ่งที่ HR แก้ไขในชีตแล้ว
// ชีตของระบบ (เช่น บุคลากร ที่มีรหัสผ่าน) ดาวน์โหลดเป็น PDF ไม่ได้
function exportPdf(token, sheetName) {
  requireHR_(token);
  var name = String(sheetName || '').trim();
  if (!name || Object.keys(SH).some(function (k) { return SH[k] === name; })) throw new Error('ดาวน์โหลด PDF ได้เฉพาะชีตที่ส่งออกจากระบบ');
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต "' + name + '" (อาจถูกลบหรือเปลี่ยนชื่อ) กรุณากดส่งออกเป็นชีตใหม่');
  return { file: name + '.pdf', b64: pdfB64_(ss, sh, false) };
}

// แปลงชีตเป็น PDF (A4 พอดีความกว้าง) คืนค่า base64 — portrait: แนวตั้ง (บัญชีรายบุคคล, ไม่มีเส้นตาราง ใช้เส้นขอบแทน)
function pdfB64_(ss, sh, portrait) {
  SpreadsheetApp.flush();
  var url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=pdf&gid=' + sh.getSheetId() +
    '&size=A4&portrait=' + !!portrait + '&fitw=true&gridlines=' + !portrait + '&printtitle=false&sheetnames=false&pagenum=CENTER&fzr=' + !portrait +
    '&top_margin=0.5&bottom_margin=0.5&left_margin=' + (portrait ? 0.6 : 0.4) + '&right_margin=' + (portrait ? 0.6 : 0.4);
  var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('สร้าง PDF ไม่สำเร็จ (HTTP ' + r.getResponseCode() + ') ลองใหม่อีกครั้ง');
  return Utilities.base64Encode(r.getBlob().getBytes());
}

// บัญชีสรุปวันลาของบุคคล (PDF รายคน): หน้าเว็บส่งแถวข้อมูล + ตำแหน่งแถวที่ต้องจัดรูปแบบ (เลขแถวเริ่มที่ 1)
// เขียนลงชีตชั่วคราว บัญชีสรุปวันลารายบุคคล (สร้างใหม่ทุกครั้ง) แล้วแปลงเป็น PDF แนวตั้ง
// ฟอนต์ Sarabun (TH Sarabun New ฉบับ Google Fonts — Google Sheets ไม่มี TH Sarabun New) ขนาด 16
// ความกว้างคอลัมน์รวม ≈ 679 px = ความกว้างพิมพ์ได้ของ A4 แนวตั้ง (ขอบ 0.6 นิ้ว) จึงพิมพ์ออกมาเป็น 16 pt จริง ไม่ถูกย่อ
var PERSON_PDF_SHEET = 'บัญชีสรุปวันลารายบุคคล';
function exportPersonPdf(token, file, rows, fmt) {
  var u = requireUser_(token);
  if (!rows || !rows.length || rows.length > 500) throw new Error('ไม่มีข้อมูลให้ส่งออก');
  // บุคลากรทั่วไป/อำนวยการ: สร้างได้เฉพาะบัญชีของตนเอง (ทุกแถว ชื่อ-สกุล ต้องเป็นชื่อตนเอง)
  if (!u.isHR) {
    var names = rows.filter(function (r) { return r && String(r[0]) === 'ชื่อ-สกุล'; });
    if (!names.length || names.some(function (r) { return String(r[1]) !== String(u.me.name); })) throw new Error('สร้างบัญชีสรุปวันลาได้เฉพาะของตนเองเท่านั้น');
  }
  var W = 7, n = rows.length;
  file = String(file || 'บัญชีสรุปวันลา').replace(/[\\\/:*?"<>|]/g, ' ').trim().slice(0, 120);
  rows = rows.map(function (r) {
    var x = (r || []).slice(0, W).map(function (v) { return typeof v === 'number' && isFinite(v) ? v : /^[=+\-@]/.test(String(v == null ? '' : v)) ? "'" + v : String(v == null ? '' : v); });
    while (x.length < W) x.push('');
    return x;
  });
  fmt = fmt || {};
  var at = function (k) { return (fmt[k] || []).filter(function (r) { return r === Math.floor(r) && r >= 1 && r <= n; }); };
  return withLock_(function () {
    var ss = SpreadsheetApp.getActive(), old = ss.getSheetByName(PERSON_PDF_SHEET);
    if (old) ss.deleteSheet(old);
    var sh = ss.insertSheet(PERSON_PDF_SHEET);
    sh.getRange(1, 1, n, W).setValues(rows).setVerticalAlignment('middle').setFontFamily('Sarabun').setFontSize(16);
    [115, 105, 120, 100, 70, 100, 69].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    at('titles').forEach(function (r, i) { sh.getRange(r, 1, 1, W).merge().setHorizontalAlignment('center').setFontWeight('bold').setFontSize(i ? 16 : 20); });
    at('labels').forEach(function (r) { sh.getRange(r, 1).setFontWeight('bold'); sh.getRange(r, 2, 1, W - 1).merge(); });
    at('sections').forEach(function (r) { sh.getRange(r, 1, 1, W).merge().setFontWeight('bold'); });
    at('notes').forEach(function (r) { sh.getRange(r, 1, 1, W).merge(); });
    // ช่องลงชื่อ: ซ้าย A–C · ขวา D–G (หน้าเว็บใส่ผู้จัดทำไว้ฝั่งขวา คอลัมน์ D)
    at('signs').forEach(function (r) { sh.getRange(r, 1, 1, 3).merge().setHorizontalAlignment('center'); sh.getRange(r, 4, 1, W - 3).merge().setHorizontalAlignment('center'); });
    // wideLast: แถวที่รวมเซลล์ F–G (ตารางที่มี 6 คอลัมน์ เช่น รายการลา) — ทำก่อนตีเส้นกรอบ
    at('wideLast').forEach(function (r) { sh.getRange(r, W - 1, 1, 2).merge(); });
    (fmt.boxes || []).forEach(function (b) {
      var a = Number(b && b[0]), z = Number(b && b[1]);
      if (!(a >= 1 && z >= a && z <= n)) return;
      sh.getRange(a, 1, z - a + 1, W).setBorder(true, true, true, true, true, true).setHorizontalAlignment('center').setWrap(true);
      sh.getRange(a, 1, 1, W).setFontWeight('bold').setBackground('#d3f2e8');
    });
    at('totals').forEach(function (r) { sh.getRange(r, 1, 1, W).setFontWeight('bold'); });
    return { file: file + '.pdf', b64: pdfB64_(ss, sh, true) };
  });
}

// ---------------------------------------------------------------- สร้างข้อมูลส่งให้หน้าเว็บ
function buildData_(s) {
  var staff = staffRows_();
  var me = null;
  staff.forEach(function (r) { if (r.id === s.id) me = r; });
  var staffById = {}; staff.forEach(function (r) { staffById[r.id] = r; });
  if (!me) throw new Error('SESSION: ไม่พบบัญชีของคุณ กรุณาเข้าสู่ระบบใหม่');
  if (me.salt !== s.v) throw new Error('SESSION: รหัสผ่านถูกเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
  var isHR = me.role === 'HR';
  var pub = function (r) {
    var o = { id: r.id, name: r.name, position: r.position, level: r.level, group: r.group, section: r.section, ptype: r.ptype, role: r.role, head: !!r.head };
    if (r.leaveCount !== undefined) o.leaveCount = r.leaveCount;
    if (isHR) { o.hasPassword = !!r.hash; o.mustChange = r.mustChange; o.lastLogin = r.lastLogin; }
    return o;
  };
  var leaves = leaveRows_().map(function (x) {
    var k = String(x[3]).trim();
    return { id: String(x[0]), staffId: String(x[1]), kind: KIND_ALIASES[k] || k, emergency: x[4] === true || String(x[4]).toUpperCase() === 'TRUE',
      start: isoCell_(x[5]), end: isoCell_(x[6]), half: String(x[7] || 'full'), days: Number(x[8]) || 0, fy: Number(x[9]) || fyOf_(isoCell_(x[5])),
      note: String(x[10] || ''), docNo: String(x[11] || ''), recordedBy: String(x[12] || ''),
      cancelled: isCancelled_(x[14]), cancelReason: String(x[15] || ''), cancelledBy: String(x[16] || ''), cancelledAt: dayOf_(x[17]),
      // การพิจารณาใบลา (ว่าง = อนุมัติ: รายการที่บันทึกก่อนมีระบบพิจารณา)
      status: statusOf_(x[18]), reviewedBy: String(x[19] || ''), reviewedAt: dayOf_(x[20]), rejectReason: String(x[21] || ''),
      // คำขอยกเลิก: '' / pending / approved (= cancelled) / rejected — cxBy/cxAt = ผู้ขอ, cxReviewedBy = ผู้พิจารณา
      cx: cxOf_(x[14]), cxReviewedBy: String(x[22] || ''), cxReviewedAt: dayOf_(x[23]), cxRejectReason: String(x[24] || ''),
      cxFrom: isoCell_(x[25]), cxTo: isoCell_(x[26]) };
  });
  var carry = rowsOf_(SH.CARRY).map(function (x) {
    return { staffId: String(x[0]), fy: Number(x[2]), sick: x[3] === '' ? null : Number(x[3]), personal: x[4] === '' ? null : Number(x[4]), vacation: x[5] === '' ? null : Number(x[5]) };
  });
  var types = {};
  rowsOf_(SH.TYPES).forEach(function (x) {
    types[String(x[0])] = { label: String(x[1]), sick: Number(x[2]) || 0, personal: Number(x[3]) || 0, vacation: Number(x[4]) || 0, carryCap: Number(x[5]) || 0 };
  });
  var holidays = rowsOf_(SH.HOLIDAYS).map(function (x) { return { d: isoCell_(x[0]), n: String(x[1] || '') }; })
    .filter(function (h) { return h.d; });
  var isOfficer = !isHR && me.role === ROLE_OFFICER;
  var notice = absentNotice_(me, staff, leaves, isHR || isOfficer, new Date());
  if (isOfficer) {
    var lc = {}; leaves.forEach(function (l) { lc[l.staffId] = (lc[l.staffId] || 0) + 1; });
    staff.forEach(function (r) { r.leaveCount = lc[r.id] || 0; });
    // เช็ควันทำงาน: เห็นวันลาของทุกคน แต่ไม่ส่งเหตุผล เลขที่ใบลา และผู้บันทึกของคนอื่น
    // และไม่ส่งใบลาที่ไม่อนุมัติหรือยกเลิกแล้ว (วันนั้นถือว่ามาทำงาน)
    leaves = leaves.filter(function (l) { return l.staffId === me.id || (!l.cancelled && l.status !== 'rejected'); })
      .map(function (l) {
        if (l.staffId === me.id) return l;
        return { id: l.id, staffId: l.staffId, kind: l.kind, emergency: l.emergency, start: l.start, end: l.end, half: l.half,
          days: l.days, fy: l.fy, status: l.status, cancelled: false, cx: '', note: '', docNo: '' };
      });
    carry = carry.filter(function (c) { return c.staffId === me.id; });
  } else if (!isHR) {
    staff = [me];
    leaves = leaves.filter(function (l) { return l.staffId === me.id; });
    carry = carry.filter(function (c) { return c.staffId === me.id; });
  }
  return { me: pub(me), isHR: isHR, isOfficer: isOfficer, staff: staff.map(pub), leaves: leaves, carry: carry,
    att: isHR || isOfficer ? attList_() : [],
    duty: dutyFor_(me, isHR || isOfficer, staffById),
    dutyPeople: isHR || isOfficer ? dutyPeople_() : [],
    staffReqs: isHR || isOfficer ? sreqList_().map(function (r) { delete r.row; return r; }) : [],
    notice: notice,
    config: { types: types, holidays: holidays, startFY: Number(getSetting_('startFY')) || 2570, staffLocked: staffLocked_() } };
}

// ---------------------------------------------------------------- ตัวช่วย
function session_(token) {
  var raw = token && CacheService.getScriptCache().get('s_' + token);
  if (!raw) throw new Error('SESSION: หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่');
  CacheService.getScriptCache().put('s_' + token, raw, SESSION_SECONDS);
  return JSON.parse(raw);
}
function requireUser_(token) {
  var s = session_(token);
  var me = findStaff_(s.id);
  if (me.salt !== s.v) throw new Error('SESSION: รหัสผ่านถูกเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
  return { s: s, me: me, isHR: me.role === 'HR' };
}
function requireHR_(token) {
  var s = session_(token);
  var r = findStaff_(s.id);
  if (r.salt !== s.v) throw new Error('SESSION: รหัสผ่านถูกเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
  if (r.role !== 'HR') throw new Error('เฉพาะเจ้าหน้าที่ HR เท่านั้น');
  return s;
}
function sheet_(name) {
  if (name === SH.PENDING) return pendingSh_();
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('ยังไม่ได้ตั้งค่าระบบ: เปิดชีตแล้วเลือกเมนู ระบบวันลา → ตั้งค่าเริ่มต้นระบบ');
  return sh;
}
function rowsOf_(name) {
  var v = sheet_(name).getDataRange().getValues();
  return v.slice(1).filter(function (r) { return String(r[0]).trim() !== ''; });
}
function staffRows_() {
  var v = sheet_(SH.STAFF).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var x = v[i];
    if (!String(x[1]).trim()) continue;
    out.push({ row: i + 1, id: String(x[0]), name: String(x[1]).trim(), position: String(x[2] || ''), level: String(x[3] || ''),
      group: String(x[4] || ''), section: String(x[5] || ''), ptype: typeCode_(x[6]), role: roleOf_(x[7]),
      pendingCid: digits_(x[8]), salt: String(x[9] || ''), hash: String(x[10] || ''),
      mustChange: x[11] === true || String(x[11]).toUpperCase() === 'TRUE', lastLogin: x[12] instanceof Date ? x[12].toISOString() : String(x[12] || ''),
      head: x[13] === true || String(x[13] || '').toUpperCase() === 'TRUE' });
  }
  return out;
}
function findStaff_(id, rows) {
  rows = rows || staffRows_();
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
  throw new Error('ไม่พบบุคลากรในระบบ');
}
function appendStaff_(st, salt, hash) {
  var sh = sheet_(SH.STAFF), id = 's' + Utilities.getUuid().slice(0, 8);
  sh.appendRow([id, st.name, st.position || '', st.level || '', st.group || '', st.section || '',
    typeCode_(st.ptype), roleOf_(st.role), '', salt, hash, true, '']);
  if (st.head) { staffHeadCol_(sh); sh.getRange(sh.getLastRow(), STAFF_HEAD_COL).setValue(true); }
  return id;
}
// ชีตเดิมที่ยังไม่มีคอลัมน์ หัวหน้ากลุ่มงาน: เพิ่มคอลัมน์และหัวตาราง
function staffHeadCol_(sh) {
  if (sh.getMaxColumns() < STAFF_HEAD_COL) sh.insertColumnsAfter(sh.getMaxColumns(), STAFF_HEAD_COL - sh.getMaxColumns());
  if (!String(sh.getRange(1, STAFF_HEAD_COL).getValue() || '').trim()) sh.getRange(1, STAFF_HEAD_COL).setValue(STAFF_HEAD[STAFF_HEAD_COL - 1]).setFontWeight('bold');
}
// บทบาท: HR = จัดการทั้งระบบ · อำนวยการ = เช็ควันทำงานของบุคลากรทุกคน (ดูอย่างเดียว) · บุคลากร = เฉพาะของตนเอง
var ROLE_OFFICER = 'อำนวยการ';
function roleOf_(v) {
  var t = String(v == null ? '' : v).trim();
  if (t.toUpperCase() === 'HR') return 'HR';
  if (t === ROLE_OFFICER || t === 'เฉพาะอำนวยการ') return ROLE_OFFICER;
  return 'บุคลากร';
}
function setStaffCell_(row, col, val) { sheet_(SH.STAFF).getRange(row, col).setValue(val); }
function hashPending_() {
  var sh = sheet_(SH.STAFF);
  var v = sh.getDataRange().getValues();
  var n = 0;
  for (var i = 1; i < v.length; i++) {
    if (!String(v[i][1]).trim()) continue;
    if (!String(v[i][0]).trim()) { sh.getRange(i + 1, 1).setValue('s' + Utilities.getUuid().slice(0, 8)); }
    if (!String(v[i][7]).trim()) sh.getRange(i + 1, 8).setValue('บุคลากร');
    var cid = digits_(v[i][8]);
    if (!cid) continue;
    if (!validCid_(cid)) { sh.getRange(i + 1, 9).setNote('เลขบัตรไม่ถูกต้อง ตรวจสอบอีกครั้ง'); continue; }
    var salt = Utilities.getUuid();
    sh.getRange(i + 1, 9, 1, 4).setValues([['', salt, hash_(salt, cid), true]]);
    sh.getRange(i + 1, 9).clearNote();
    n++;
  }
  return n;
}
// ซ่อมรายการลา/ยอดยกมาที่ staffId เสีย (เช่น ถูกวางข้อความทับในชีต): ผูกกลับด้วยชื่อ-สกุล
// เฉพาะกรณีชื่อตรงกับบุคลากรคนเดียว (ชื่อซ้ำหรือไม่พบ = ไม่แตะ)
function repairLeaveIds_() {
  var staff = staffRows_(), ids = {}, byName = {};
  staff.forEach(function (r) {
    if (!r.id) return;
    ids[r.id] = 1;
    var k = normName_(r.name);
    byName[k] = byName[k] === undefined ? r.id : null;
  });
  var fix = function (name, idCol, nameCol) {
    var sh = sheet_(name), v = sh.getDataRange().getValues(), n = 0;
    for (var i = 1; i < v.length; i++) {
      var id = String(v[i][idCol - 1]).trim();
      if (ids[id] || !String(v[i][nameCol - 1]).trim()) continue;
      var nid = byName[normName_(v[i][nameCol - 1])];
      if (nid) { sh.getRange(i + 1, idCol).setValue(nid); n++; }
    }
    return n;
  };
  var bad = function (name, idCol, nameCol) {
    return sheet_(name).getDataRange().getValues().slice(1).some(function (x) {
      return String(x[nameCol - 1]).trim() && !ids[String(x[idCol - 1]).trim()] && byName[normName_(x[nameCol - 1])];
    });
  };
  if (!bad(SH.LEAVES, 2, 3) && !bad(SH.PENDING, 2, 3) && !bad(SH.CARRY, 1, 2)) return 0;
  return withLock_(function () { return fix(SH.LEAVES, 2, 3) + fix(SH.PENDING, 2, 3) + fix(SH.CARRY, 1, 2); });
}
function deleteWhere_(name, col, val) {
  var sh = sheet_(name);
  var v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (String(isoCellOrRaw_(v[i][col - 1])) === String(val)) sh.deleteRow(i + 1);
}
function findRow_(sh, leaveId) {
  var ids = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues();
  for (var i = 1; i < ids.length; i++) if (String(ids[i][0]) === String(leaveId)) return i + 1;
  return 0;
}
function leaveRow_(sh, leaveId) {
  var row = findRow_(sh, leaveId);
  if (!row) throw new Error('ไม่พบรายการลา (อาจถูกลบไปแล้ว) กรุณาโหลดหน้าใหม่');
  return row;
}
// แท็บ รอพิจารณา: สร้างเองเมื่อยังไม่มี (โครงคอลัมน์เดียวกับ การลา)
function pendingSh_() {
  return ensureHead_(ensureSheet_(SpreadsheetApp.getActive(), SH.PENDING, LEAVE_HEAD, LEAVE_TEXT_COLS), LEAVE_HEAD);
}
// ทุกแถวใบลา: การลา (อนุมัติ/ไม่อนุมัติ/ยกเลิก + รายการรอพิจารณาเดิมที่ค้างในแท็บนี้) + รอพิจารณา
function leaveRows_() { return rowsOf_(SH.LEAVES).concat(rowsOf_(SH.PENDING)); }
// หาใบลาในทั้งสองแท็บ
function leaveAnyCtx_(leaveId) {
  var shs = [sheet_(SH.LEAVES), sheet_(SH.PENDING)];
  for (var i = 0; i < shs.length; i++) {
    ensureHead_(shs[i], LEAVE_HEAD);
    var row = findRow_(shs[i], leaveId);
    if (row) return { sh: shs[i], row: row, cur: shs[i].getRange(row, 1, 1, LEAVE_COLS).getValues()[0] };
  }
  throw new Error('ไม่พบรายการลา (อาจถูกลบไปแล้ว) กรุณาโหลดหน้าใหม่');
}
// ย้ายแถวไปอีกแท็บ (เขียนปลายทางก่อน แล้วค่อยลบต้นทาง)
function moveLeave_(x, toSh, cur) {
  ensureHead_(toSh, LEAVE_HEAD);
  var row = toSh.getLastRow() + 1;
  if (row > toSh.getMaxRows()) toSh.insertRowAfter(toSh.getMaxRows());
  LEAVE_TEXT_COLS.forEach(function (c) { toSh.getRange(row, c).setNumberFormat('@'); });
  toSh.getRange(row, 1, 1, LEAVE_COLS).setValues([cur]);
  x.sh.deleteRow(x.row);
  return row;
}
function isCancelled_(v) { return String(v == null ? '' : v).trim() === CANCELLED; }
function statusOf_(v) { var t = String(v == null ? '' : v).trim(); return t === ST_PENDING ? 'pending' : t === ST_REJECTED ? 'rejected' : 'approved'; }
function cxOf_(v) { var t = String(v == null ? '' : v).trim(); return t === CANCELLED ? 'approved' : t === CX_PENDING ? 'pending' : t === CX_REJECTED ? 'rejected' : ''; }
function dayOf_(v) { return v instanceof Date ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : isoCell_(v); }
// แถวรายการลา + ค่าทุกคอลัมน์ (เติมหัวคอลัมน์/ขยายชีตก่อน เพื่อเขียนคอลัมน์ใหม่ได้)
function leaveCtx_(sh, leaveId) {
  ensureHead_(sh, LEAVE_HEAD);
  var row = leaveRow_(sh, leaveId);
  return { row: row, cur: sh.getRange(row, 1, 1, LEAVE_COLS).getValues()[0] };
}
// เติมหัวคอลัมน์ที่ยังไม่มี (ชีตที่สร้างก่อนเพิ่มคอลัมน์ใหม่) โดยไม่แตะข้อมูลเดิม
function ensureHead_(sh, head) {
  var max = sh.getMaxColumns();
  if (max < head.length) sh.insertColumnsAfter(max, head.length - max); // ชีตใหม่มีแค่ A–Z

  var cur = sh.getRange(1, 1, 1, head.length).getValues()[0];
  for (var c = 0; c < head.length; c++) if (String(cur[c] || '').trim() === '') sh.getRange(1, c + 1).setValue(head[c]);
  return sh;
}
function renameInSheet_(name, idCol, nameCol, id, newName) {
  var sh = sheet_(name);
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][idCol - 1]) === id) sh.getRange(i + 1, nameCol).setValue(newName);
}
function ensureSheet_(ss, name, head, textCols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#d3f2e8');
    sh.setFrozenRows(1);
  }
  (textCols || []).forEach(function (c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
  return sh;
}
function getSetting_(k) {
  var v = rowsOf_(SH.SETTINGS);
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === k) return v[i][1];
  return null;
}
function setSetting_(k, val) {
  var sh = sheet_(SH.SETTINGS);
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === k) { sh.getRange(i + 1, 2).setValue(val); return; }
  sh.appendRow([k, val]);
}
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่');
  try { return fn(); } finally { lock.releaseLock(); }
}
function pepper_() {
  var p = PropertiesService.getScriptProperties();
  var v = p.getProperty('PEPPER');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('PEPPER', v); }
  return v;
}
function hash_(salt, secret) {
  var h = salt + '|' + String(secret) + '|' + pepper_();
  for (var i = 0; i < 200; i++) {
    h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8)
      .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  }
  return h;
}
function digits_(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
function validCid_(id) {
  if (!/^\d{13}$/.test(id)) return false;
  var sum = 0;
  for (var i = 0; i < 12; i++) sum += Number(id.charAt(i)) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(id.charAt(12));
}
function normName_(n) {
  // NFKC ให้ "ำ" กับ "ํา" ตรงกัน และตัดอักขระล่องหน (zero-width) ที่ติดมากับการคัดลอก
  return String(n || '').normalize('NFKC').replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|ดร\.|ว่าที่\s?ร\.?ต\.?(หญิง)?)\s*/, '')
    .replace(/\s+/g, '').toLowerCase();
}
function typeCode_(v) {
  var s = String(v || '').replace(/ํา/g, 'ำ').trim(); // "ํา" สองตัว → "ำ"
  var map = { 'ข้าราชการ': 'gov', 'พนักงานราชการ': 'emp', 'พนักงานกระทรวงสาธารณสุข': 'moph', 'พกส.': 'moph', 'ลูกจ้างชั่วคราว': 'temp' };
  if (map[s]) return map[s];
  if (['gov', 'emp', 'moph', 'temp'].indexOf(s) >= 0) return s;
  if (/^พนักงานกระทรวง|^พกส/.test(s)) return 'moph';
  if (/^พนักงานราชการ|^พนง\.?\s?ราชการ/.test(s)) return 'emp';
  if (/^ลูกจ้างประจำ/.test(s)) return 'gov'; // สิทธิ์ลาตามระเบียบกระทรวงการคลังใกล้เคียงข้าราชการ
  if (/^ลูกจ้าง/.test(s)) return 'temp';
  return 'gov';
}
function isIso_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
function isoCell_(v) {
  var s = v instanceof Date ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : String(v || '').trim();
  // รับ วว/ดด/ปปปป ที่พิมพ์เองในชีตด้วย (ค.ศ. หรือ พ.ศ.)
  var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) s = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  if (!isIso_(s)) return '';
  var y = Number(s.slice(0, 4));
  return y > 2400 ? (y - 543) + s.slice(4) : s;
}
var TZ_;
function tz_() { return TZ_ || (TZ_ = SpreadsheetApp.getActive().getSpreadsheetTimeZone()); }
function isoCellOrRaw_(v) { return isoCell_(v) || v; }
function fyOf_(iso) { var y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return (m >= 10 ? y + 1 : y) + 543; }


// ---------------------------------------------------------------- API สำหรับหน้าเว็บบน GitHub Pages
// หน้าเว็บภายนอกส่ง POST (Content-Type: text/plain) มาที่ลิงก์ /exec เดิม เช่น {"fn":"login","args":["ชื่อ","รหัส"]}
// ตอบกลับเป็น JSON {ok:true,result:...} หรือ {ok:false,error:"ข้อความ"}
// ลิงก์ /exec เมื่อเปิดในเบราว์เซอร์ยังเข้า doGet แสดงหน้าเว็บเดิมเหมือนเดิม
function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fn = apiFn_(String(req.fn || ''));
    if (!fn) throw new Error('ไม่รู้จักคำสั่ง: ' + req.fn);
    out = { ok: true, result: fn.apply(null, Array.isArray(req.args) ? req.args : []) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
// เปิดให้เรียกจากภายนอกได้เฉพาะฟังก์ชันที่หน้าเว็บใช้ (ฟังก์ชันที่ลงท้ายด้วย _ เรียกไม่ได้)
function apiFn_(name) {
  var api = {
    login: login, logout: logout, bootstrap: bootstrap, changePassword: changePassword,
    saveStaff: saveStaff, deleteStaff: deleteStaff, resetPassword: resetPassword,
    addLeave: addLeave, deleteLeave: deleteLeave, changeLeaveKind: changeLeaveKind, updateLeave: updateLeave, cancelLeave: cancelLeave, restoreLeave: restoreLeave, saveCarry: saveCarry, saveTypes: saveTypes,
    requestLeave: requestLeave, withdrawLeave: withdrawLeave, reviewLeave: reviewLeave,
    requestCancel: requestCancel, withdrawCancel: withdrawCancel, reviewCancel: reviewCancel,
    addHoliday: addHoliday, deleteHoliday: deleteHoliday, setAttendance: setAttendance,
    requestStaffChange: requestStaffChange, withdrawStaffRequest: withdrawStaffRequest, reviewStaffRequest: reviewStaffRequest, exportSheet: exportSheet, exportPdf: exportPdf, exportPersonPdf: exportPersonPdf, saveDuty: saveDuty, deleteDuty: deleteDuty, updateStatus: updateStatus
  };
  return Object.prototype.hasOwnProperty.call(api, name) ? api[name] : null;
}
