const db = supabase.createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true } });
const $ = id => document.getElementById(id);
const VIEWS = ['v-login', 'v-mfa', 'v-enroll', 'v-dash'];
const IDLE_MS = 10 * 60 * 1000;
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
  data = []; $('rows').replaceChildren();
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
  const yes = data.filter(r => r.attending);
  $('s-yes').textContent = yes.length;
  $('s-people').textContent = yes.reduce((n, r) => n + r.guests, 0);
  $('s-no').textContent = data.length - yes.length;
  $('s-all').textContent = data.length;
  render();
}

function visible() {
  const q = $('q').value.trim().toLowerCase();
  return data.filter(r => (filter === 'all' || (filter === 'yes') === r.attending) &&
    (!q || r.name.toLowerCase().includes(q) || r.phone.includes(q)));
}

function render() {
  const list = visible();
  $('rows').replaceChildren(...list.map(row));
  say('m-dash', list.length ? '' : (data.length ? 'لا نتائج مطابقة' : 'لا توجد ردود بعد'));
  $('m-dash').style.color = 'var(--ink2)';
}

function row(r) {
  const tr = document.createElement('tr');
  const mk = (text, ltr) => { const td = document.createElement('td'); td.textContent = text; if (ltr) td.dir = 'ltr'; return td; };
  tr.append(mk(r.name), mk(r.phone, true));
  const st = document.createElement('td'), tag = document.createElement('span');
  tag.className = 'tag ' + (r.attending ? 'y' : 'n'); tag.textContent = r.attending ? 'سيحضر' : 'معتذر';
  st.append(tag); tr.append(st);
  tr.append(mk(r.attending ? r.guests : '-'), mk(new Date(r.created_at).toLocaleDateString('en-GB')));
  const del = document.createElement('button');
  del.className = 'danger'; del.textContent = 'حذف';
  del.onclick = async () => {
    if (!await confirmBox('حذف الرد', 'هل تريد حذف رد "' + r.name + '"؟ لا يمكن التراجع.')) return;
    const { error } = await db.from('rsvp').delete().eq('id', r.id);
    if (error) say('m-dash', 'تعذّر الحذف'); else load();
  };
  const td = document.createElement('td'); td.append(del); tr.append(td);
  return tr;
}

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
  const lines = [['name', 'phone', 'attending', 'guests', 'date'], ...visible().map(r => [r.name, r.phone, r.attending ? 'yes' : 'no', r.guests, r.created_at])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map(l => l.map(safe).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = 'rsvp.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

db.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { view('v-login'); } });
db.auth.getSession().then(({ data }) => route(data.session));
