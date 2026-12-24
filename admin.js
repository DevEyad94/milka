const db = supabase.createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true } });
const $ = id => document.getElementById(id);
const VIEWS = ['v-login', 'v-mfa', 'v-enroll', 'v-dash'];
const IDLE_MS = 10 * 60 * 1000;
let guests = [];
let data = [], filter = 'all', idleTimer = null, enrollFactor = null;

function view(id) { VIEWS.forEach(v => { $(v).hidden = v !== id; }); }
function say(id, text, ok) { const m = $(id); m.textContent = text || ''; m.classList.toggle('ok', !!ok); }

// ---- Sign-in throttle (UI only; the server also rate-limits) ----
const THROTTLE = 'adm_fail';
function lockLeft() { const s = JSON.parse(localStorage.getItem(THROTTLE) || '{"n":0,"until":0}'); return Math.max(0, s.until - Date.now()); }
function noteFail() {
  const s = JSON.parse(localStorage.getItem(THROTTLE) || '{"n":0,"until":0}');
  s.n += 1;
  if (s.n >= 5) { s.until = Date.now() + Math.min(15 * 60000, 30000 * 2 ** (s.n - 5)); }
  localStorage.setItem(THROTTLE, JSON.stringify(s));
}
const clearFails = () => localStorage.removeItem(THROTTLE);

// ---- Idle sign-out ----
function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => signOut('انتهت الجلسة بسبب عدم النشاط'), IDLE_MS);
}
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { if (!$('v-dash').hidden) armIdle(); }, { passive: true }));

async function signOut(note) {
  clearTimeout(idleTimer);
  await db.auth.signOut();
  data = []; guests = []; $('rows').replaceChildren(); $('g-text').value = ''; $('g-file').value = '';
  view('v-login'); say('m-login', note || '');
}
document.querySelectorAll('[data-out]').forEach(b => { b.onclick = () => signOut(); });

// ---- Auth flow: password -> admin check -> TOTP (enroll or verify) -> dashboard ----
async function route(session) {
  if (!session) { view('v-login'); return; }
  const { data: adm, error } = await db.from('admins').select('user_id').maybeSingle();
  if (error || !adm) { await signOut('هذا الحساب لا يملك صلاحية الدخول'); return; }
  const { data: lvl } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (lvl.currentLevel === 'aal2') { openDash(session); return; }
  if (lvl.nextLevel === 'aal2') { view('v-mfa'); say('m-mfa', ''); $('mfa-code').value = ''; $('mfa-code').focus(); return; }
  await startEnroll();
}

async function startEnroll() {
  // Drop any abandoned, unverified factor first
  const { data: fs } = await db.auth.mfa.listFactors();
  for (const f of (fs?.all || [])) if (f.factor_type === 'totp' && f.status === 'unverified') await db.auth.mfa.unenroll({ factorId: f.id });
  const { data: e, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Admin ' + new Date().toISOString().slice(0, 10) });
  if (error) { await signOut('تعذّر تفعيل التحقق بخطوتين: ' + error.message); return; }
  enrollFactor = e.id;
  $('qr').src = e.totp.qr_code;
  $('secret').textContent = e.totp.secret;
  $('enroll-code').value = '';
  say('m-enroll', '');
  view('v-enroll');
}

$('toggle').onclick = () => {
  const show = $('password').type === 'password';
  $('password').type = show ? 'text' : 'password';
  $('toggle').textContent = show ? 'إخفاء' : 'إظهار';
};

$('f-login').onsubmit = async e => {
  e.preventDefault();
  const wait = lockLeft();
  if (wait) { say('m-login', 'محاولات كثيرة. حاول بعد ' + Math.ceil(wait / 1000) + ' ثانية'); return; }
  $('b-login').disabled = true; say('m-login', '');
  const { data: d, error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  $('b-login').disabled = false;
  $('password').value = '';
  if (error) { noteFail(); say('m-login', 'بيانات الدخول غير صحيحة'); return; }
  clearFails();
  route(d.session);
};

$('f-mfa').onsubmit = async e => {
  e.preventDefault();
  const { data: fs } = await db.auth.mfa.listFactors();
  const f = fs?.totp?.[0];
  if (!f) { say('m-mfa', 'لا يوجد تحقق مفعّل'); return; }
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: f.id, code: $('mfa-code').value.trim() });
  if (error) { say('m-mfa', 'الرمز غير صحيح'); $('mfa-code').value = ''; return; }
  const { data: s } = await db.auth.getSession();
  openDash(s.session);
};

$('f-enroll').onsubmit = async e => {
  e.preventDefault();
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: enrollFactor, code: $('enroll-code').value.trim() });
  if (error) { say('m-enroll', 'الرمز غير صحيح'); $('enroll-code').value = ''; return; }
  const { data: s } = await db.auth.getSession();
  openDash(s.session);
};

function openDash(session) {
  $('who').textContent = session.user.email;
  view('v-dash'); armIdle(); load();
}

// ---- Dashboard ----
async function load() {
  const res = await db.from('rsvp').select('*').order('created_at', { ascending: false });
  if (res.error) { say('m-dash', 'تعذّر تحميل البيانات'); return; }
  data = res.data;
  const g = await db.from('guests').select('*').order('name');
  guests = g.error ? [] : g.data;
  say('m-guests', g.error ? 'قائمة المدعوين غير مفعّلة بعد (شغّل supabase/guests.sql)' : '');
  const yes = data.filter(r => r.attending);
  $('s-yes').textContent = yes.length;
  $('s-people').textContent = yes.reduce((n, r) => n + r.guests, 0);
  $('s-no').textContent = data.length - yes.length;
  $('s-all').textContent = data.length;
  $('s-pend').textContent = pending().length;
  $('g-sum').textContent = guests.length ? '· ' + guests.length + ' مدعو · ' + pending().length + ' لم يردّوا' : '';
  render();
}

function pending() {
  const replied = new Set(data.map(r => r.phone));
  return guests.filter(g => !replied.has(g.phone)).map(g => ({ ...g, pending: true }));
}

function visible() {
  const q = $('q').value.trim().toLowerCase();
  const base = filter === 'pending' ? pending() : filter === 'all' ? [...data, ...pending()] : data.filter(r => (filter === 'yes') === r.attending);
  return base.filter(r => (!q || r.name.toLowerCase().includes(q) || r.phone.includes(q)));
}

function render() {
  const list = visible();
  $('rows').replaceChildren(...list.map(row));
  say('m-dash', list.length ? '' : (data.length || guests.length ? 'لا نتائج مطابقة' : 'لا توجد ردود بعد'));
  $('m-dash').style.color = 'var(--ink2)';
}

// ---- WhatsApp: opens a ready-written message; nothing is sent until the admin presses send ----
const EVENT = 'الجمعة ٥ فبراير ٢٠٢٧م، الساعة ٨:٣٠ مساءً\nمجمع أهل البيت (ع) - القرم';
const MESSAGES = {
  invite: name => 'السلام عليكم ' + name + '\n\nيتشرف عبدالله بن قاسم بن حمزة الحمزة بدعوتكم لحضور عقد قران ابنه إياد\n' + EVENT + '\n\nتفاصيل الدعوة وتأكيد الحضور:\n',
  remind: name => 'السلام عليكم ' + name + '\n\nنذكّركم بدعوة عقد قران إياد\n' + EVENT + '\n\nنرجو تأكيد الحضور من الرابط:\n'
};
function whatsapp(guest, kind, label) {
  const a = document.createElement('a');
  const site = new URL('./', location.href).href;
  // Without a code (invite-links.sql not run yet) the message carries the general link
  let link = guest.code ? site + '?g=' + encodeURIComponent(guest.code) : site;
  // A reminder opens the confirmation-only view
  if (kind === 'remind') link += (guest.code ? '&' : '?') + 'rsvp';
  // Not wa.me, which can fail to connect: phones open the app, computers open WhatsApp Web
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  a.href = (mobile ? 'whatsapp://send' : 'https://web.whatsapp.com/send') + '?phone=' + guest.phone.replace(/\D/g, '') + '&text=' + encodeURIComponent(MESSAGES[kind](guest.name) + link);
  if (!mobile) a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = 'wa'; a.textContent = label;
  return a;
}

function row(r) {
  const tr = document.createElement('tr');
  const mk = (text, ltr) => { const td = document.createElement('td'); td.textContent = text; if (ltr) td.dir = 'ltr'; return td; };
  tr.className = r.pending ? 'p' : r.attending ? 'y' : 'n';
  tr.append(mk(r.name));
  const st = document.createElement('td'), tag = document.createElement('span');
  tag.className = 'tag ' + (r.pending ? 'p' : r.attending ? 'y' : 'n'); tag.textContent = r.pending ? 'لم يردّ' : r.attending ? 'سيحضر' : 'معتذر';
  st.append(tag); tr.append(st, mk(r.phone, true));
  const change = document.createElement('button');
  change.className = 'line'; change.textContent = 'تعديل';
  change.onclick = () => openEdit(r);
  if (r.pending) { const td = document.createElement('td'); td.append(whatsapp(r, 'invite', 'دعوة'), whatsapp(r, 'remind', 'تذكير'), change); tr.append(mk('-'), mk('-'), td); return tr; }
  tr.append(mk(r.attending ? r.guests : '-'), mk(new Date(r.created_at).toLocaleDateString('en-GB')));
  const del = document.createElement('button');
  del.className = 'danger'; del.textContent = 'حذف';
  del.onclick = async () => {
    if (!await confirmBox('حذف الرد', 'هل تريد حذف رد "' + r.name + '"؟ لا يمكن التراجع.')) return;
    const { error } = await db.from('rsvp').delete().eq('id', r.id);
    if (error) say('m-dash', 'تعذّر الحذف'); else load();
  };
  const td = document.createElement('td'), listed = guests.find(g => g.phone === r.phone);
  if (listed) td.append(whatsapp(listed, 'invite', 'دعوة'));
  td.append(change, del); tr.append(td);
  return tr;
}

// ---- Change a reply (also records one for a guest who has not replied) ----
let editing = null;
const syncEdit = () => { const yes = $('edit-att').value === 'yes'; $('edit-n-wrap').hidden = !yes; $('edit-n').disabled = !yes; };

function openEdit(r) {
  editing = r;
  $('edit-t').textContent = r.name;
  $('edit-att').value = r.pending || r.attending ? 'yes' : 'no';
  $('edit-n').value = r.guests || 1;
  say('m-edit', '');
  syncEdit();
  $('edit').showModal();
}

$('edit-att').onchange = syncEdit;
$('edit-no').onclick = () => $('edit').close();
$('f-edit').onsubmit = async e => {
  e.preventDefault();
  const attending = $('edit-att').value === 'yes';
  const change = { attending, guests: attending ? Number($('edit-n').value) : 0 };
  // .select() makes a change blocked by the database visible as an empty result
  const { data: saved, error } = editing.pending
    ? await db.from('rsvp').insert({ name: editing.name, phone: editing.phone, ...change }).select()
    : await db.from('rsvp').update(change).eq('id', editing.id).select();
  if (error || !saved.length) { say('m-edit', 'تعذّر الحفظ. هل شغّلت supabase/edit-replies.sql؟'); return; }
  $('edit').close();
  load();
};

function confirmBox(title, text) {
  return new Promise(res => {
    $('dlg-t').textContent = title; $('dlg-p').textContent = text;
    const done = v => { $('dlg').close(); res(v); };
    $('dlg-yes').onclick = () => done(true);
    $('dlg-no').onclick = () => done(false);
    $('dlg').oncancel = () => res(false);
    $('dlg').showModal();
  });
}

// ---- Guest list upload ----
function normPhone(v) {
  let x = v.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-()\u200e\u200f]/g, '').replace(/^00/, '+');
  if (/^[79]\d{7}$/.test(x)) x = '+968' + x;
  else if (/^968\d{8}$/.test(x)) x = '+' + x;
  return /^\+\d{8,15}$/.test(x) ? x : null;
}

function parseGuests(text) {
  const rows = new Map(), bad = [];
  text.replace(/^\ufeff/, '').split(/\r?\n/).forEach((line, i) => {
    const parts = line.split(/[,;\t،]/).map(p => p.trim().replace(/^"|"$/g, '')).filter(Boolean);
    if (!parts.length) return;
    const at = parts.findIndex(p => normPhone(p));
    const name = parts.find((p, j) => j !== at && !normPhone(p));
    if (at < 0 || !name || name.length < 2 || name.length > 80) { bad.push(i + 1); return; }
    rows.set(normPhone(parts[at]), name);
  });
  return { rows: [...rows].map(([phone, name]) => ({ phone, name })), bad };
}

$('g-file').onchange = async () => {
  const f = $('g-file').files[0];
  if (f) $('g-text').value = await f.text();
};

$('g-up').onclick = async () => {
  const { rows, bad } = parseGuests($('g-text').value);
  if (!rows.length) { say('m-guests', 'لا توجد أسطر صالحة'); return; }
  $('g-up').disabled = true;
  const { error } = await db.from('guests').upsert(rows, { onConflict: 'phone' });
  $('g-up').disabled = false;
  if (error) { say('m-guests', 'تعذّر الرفع: ' + error.message); return; }
  $('g-text').value = ''; $('g-file').value = '';
  await load();
  // A header line is expected to be skipped; report every skipped line number anyway
  say('m-guests', 'تم رفع ' + rows.length + (bad.length ? ' · أسطر متجاهلة: ' + bad.slice(0, 10).join(', ') : ''), true);
};

$('g-clear').onclick = async () => {
  if (!await confirmBox('حذف قائمة المدعوين', 'سيتم حذف جميع المدعوين (' + guests.length + '). الردود تبقى، لكن روابط الدعوة المرسلة تتوقف عن العمل. لا يمكن التراجع.')) return;
  const { error } = await db.from('guests').delete().neq('phone', '');
  if (error) say('m-guests', 'تعذّر الحذف'); else load();
};

$('q').oninput = render;
document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
  filter = b.dataset.f;
  document.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  render();
});
$('refresh').onclick = load;
$('csv').onclick = () => {
  // Prefix formula characters so a spreadsheet treats guest input as text
  const safe = v => '"' + String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""') + '"';
  const lines = [['name', 'phone', 'attending', 'guests', 'date'], ...visible().map(r => [r.name, r.phone, r.pending ? 'no reply' : r.attending ? 'yes' : 'no', r.pending ? '' : r.guests, r.pending ? '' : r.created_at])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map(l => l.map(safe).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = 'rsvp.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

db.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { view('v-login'); } });
db.auth.getSession().then(({ data }) => route(data.session));
