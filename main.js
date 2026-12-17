import './style.css';
import { createClient } from '@supabase/supabase-js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#app');
const SB_URL = import.meta.env.VITE_SUPABASE_URL, SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (!SB_URL || !SB_KEY) {
  root.innerHTML = '<div class="auth"><div class="card"><h2>Missing configuration</h2><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. See README.md.</p></div></div>';
  throw new Error('Missing Supabase environment variables');
}
// The anon key is public by design. Security comes from Row Level Security in the database.
const sb = createClient(SB_URL, SB_KEY);

const today = () => new Date().toLocaleDateString('en-CA');
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const MARK = s => `<svg width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="13" fill="#263B50"/><circle cx="24" cy="24" r="17" fill="none" stroke="#D6FF45" stroke-width="2.4" stroke-dasharray="84 22.8" stroke-linecap="round" transform="rotate(-20 24 24)"/><path d="M16 25v11M24 19v15M32 9v22" stroke="#D6FF45" stroke-width="1.6" stroke-linecap="round"/><rect x="14" y="28" width="4" height="6" rx="1" fill="#263B50" stroke="#D6FF45" stroke-width="1.6"/><rect x="22" y="22" width="4" height="9" rx="1" fill="#D6FF45"/><rect x="30" y="13" width="4" height="13" rx="1" fill="#D6FF45"/></svg>`;
const toast = (m, bad) => { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 3500); };
// Awaits a Supabase call; shows the error and returns null on failure.
const run = async q => { const r = await q; if (r.error) { toast(r.error.message, 1); return null; } return r.data ?? true; };

let me = null, recovering = location.hash.includes('type=recovery');

/* ---------------- authentication ---------------- */
function authView(mode = 'login', msg = '') {
  const titles = { login: 'Log in', register: 'Create your account', forgot: 'Reset your password', reset: 'Choose a new password' };
  const btn = { login: 'Log in', register: 'Create account', forgot: 'Send reset link', reset: 'Save new password' };
  root.innerHTML = `<div class="auth"><div class="card"><div class="brand">${MARK(40)}<b>TRADE <i>MINDSET</i></b></div><h2>${titles[mode]}</h2>${msg ? `<p class="ok">${esc(msg)}</p>` : ''}
  <form id="af" class="f">
  ${mode == 'register' ? '<label>Full name<input id="n" required maxlength="80" autocomplete="name"></label>' : ''}
  ${mode != 'reset' ? '<label>Email<input id="e" type="email" required autocomplete="email"></label>' : ''}
  ${mode != 'forgot' ? `<label>${mode == 'reset' ? 'New password' : 'Password'} (minimum 8 characters)<input id="p" type="password" minlength="8" required autocomplete="${mode == 'login' ? 'current-password' : 'new-password'}"></label>` : ''}
  <button class="btn">${btn[mode]}</button></form>
  <p class="links">${mode == 'login' ? '<a href="#" data-m="register">Create account</a><a href="#" data-m="forgot">Forgot password?</a>' : '<a href="#" data-m="login">Back to log in</a>'}</p></div></div>`;
  root.querySelectorAll('[data-m]').forEach(a => a.onclick = e => { e.preventDefault(); authView(a.dataset.m); });
  $('#af').onsubmit = async e => {
    e.preventDefault();
    const v = id => ($('#' + id)?.value || '').trim(), p = $('#p')?.value, b = e.target.querySelector('button');
    b.disabled = true;
    try {
      if (mode == 'login') { const r = await sb.auth.signInWithPassword({ email: v('e'), password: p }); if (r.error) toast(r.error.message, 1); }
      else if (mode == 'register') {
        const r = await sb.auth.signUp({ email: v('e'), password: p, options: { data: { full_name: v('n') }, emailRedirectTo: location.origin } });
        if (r.error) toast(r.error.message, 1); else authView('login', 'Account created. Open the verification link we emailed you, then log in.');
      } else if (mode == 'forgot') {
        const r = await sb.auth.resetPasswordForEmail(v('e'), { redirectTo: location.origin });
        if (r.error) toast(r.error.message, 1); else authView('login', 'If that email has an account, a reset link is on its way.');
      } else {
        const r = await sb.auth.updateUser({ password: p });
        if (r.error) toast(r.error.message, 1);
        else { recovering = false; history.replaceState(null, '', location.pathname); await sb.auth.signOut(); authView('login', 'Password updated. Log in with your new password.'); }
      }
    } finally { b.disabled = false; }
  };
}

sb.auth.onAuthStateChange((ev, s) => {
  // Do not await Supabase calls inside this callback; defer with setTimeout.
  if (ev === 'PASSWORD_RECOVERY') { recovering = true; setTimeout(() => authView('reset'), 0); return; }
  if (ev === 'SIGNED_OUT') { me = null; setTimeout(() => authView(), 0); return; }
  if (s && !recovering && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) setTimeout(start, 0);
  else if (!s && ev === 'INITIAL_SESSION') authView();
});
root.innerHTML = '<p class="sub pad">Loading...</p>';

async function start() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return authView();
  if (me && me.id === user.id) return;
  const r = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (r.error || !r.data) { toast('Could not load your profile', 1); return authView(); }
  me = r.data;
  if (!me.is_active) {
    root.innerHTML = '<div class="auth"><div class="card"><h2>Account deactivated</h2><p class="sub">Your account has been deactivated. Contact the platform owner for help.</p><button class="btn" id="lo">Log out</button></div></div>';
    $('#lo').onclick = () => sb.auth.signOut(); return;
  }
  shell();
}

/* ---------------- shell and routing ---------------- */
const NAV = [['dashboard', 'Dashboard'], ['journal', 'Journal'], ['trades', 'Trades'], ['diary', 'Diary'], ['meditation', 'Meditation'], ['program', '30-Day Program'], ['learn', 'Learn'], ['settings', 'Settings']];
function shell() {
  const items = [...NAV, ...(me.role === 'admin' ? [['admin', 'Admin']] : [])];
  root.innerHTML = `<div class="app"><aside><div class="brand">${MARK(34)}<b>TRADE <i>MINDSET</i></b></div><nav>${items.map(([k, t]) => `<a href="#${k}" data-k="${k}">${t}</a>`).join('')}</nav><div class="foot"><span>${esc(me.full_name || me.email)}</span><button class="btn ghost sm" id="lo">Log out</button></div></aside><main id="view"></main></div>`;
  $('#lo').onclick = () => sb.auth.signOut();
  window.onhashchange = go; go();
}
const VIEWS = {
  dashboard: () => dashboard(), program: () => program(), learn: () => learn(), settings: () => settings(), admin: () => admin(),
  journal: () => crud('journal'), trades: () => crud('trades'), diary: () => crud('diary'), meditation: () => crud('meditation')
};
function go() {
  const k = location.hash.slice(1), page = VIEWS[k] ? k : 'dashboard';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.k == page));
  $('#view').innerHTML = '<p class="sub">Loading...</p>';
  VIEWS[page]().catch(e => { console.error(e); $('#view').innerHTML = '<div class="empty">Something went wrong. Refresh and try again.</div>'; });
}

/* ---------------- dashboard ---------------- */
async function dashboard() {
  const d14 = new Date(Date.now() - 13 * 864e5).toLocaleDateString('en-CA');
  const [j, jc, tr, m, pg] = await Promise.all([
    sb.from('journal_entries').select('discipline,control,confidence').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(14),
    sb.from('journal_entries').select('*', { count: 'exact', head: true }),
    sb.from('trades').select('result,followed_rules').order('trade_date', { ascending: false }).limit(100),
    sb.from('meditation_sessions').select('session_date').gte('session_date', d14),
    sb.from('program_progress').select('*', { count: 'exact', head: true })]);
  const sc = k => { const v = avg((j.data || []).map(x => x[k]).filter(x => x != null)); return v == null ? null : Math.round(v * 10); };
  const t = tr.data || [], wr = t.length ? Math.round(t.filter(x => x.result > 0).length / t.length * 100) : null, rf = t.length ? Math.round(t.filter(x => x.followed_rules).length / t.length * 100) : null;
  const md = new Set((m.data || []).map(x => x.session_date)).size, pr = pg.count || 0;
  const kp = (l, v, b, n) => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="bar"><i style="width:${b || 0}%"></i></div><small>${n}</small></div>`;
  $('#view').innerHTML = `<h1>Welcome${me.full_name ? ', ' + esc(me.full_name.split(' ')[0]) : ''}</h1><p class="sub">Your private mindset overview. Only you can see this data.</p><div class="grid kpis">
  ${kp('30-day program', pr + '/30', pr / 30 * 100, 'days completed')}${kp('Journal entries', jc.count || 0, Math.min(100, (jc.count || 0) * 2), 'total')}
  ${kp('Discipline score', sc('discipline') ?? '-', sc('discipline'), 'last 14 entries')}${kp('Emotional control', sc('control') ?? '-', sc('control'), 'last 14 entries')}
  ${kp('Confidence', sc('confidence') ?? '-', sc('confidence'), 'last 14 entries')}${kp('Meditation consistency', Math.round(md / 14 * 100) + '%', md / 14 * 100, md + ' of 14 days')}
  ${kp('Win rate', wr == null ? '-' : wr + '%', wr, 'last ' + t.length + ' trades')}${kp('Rules followed', rf == null ? '-' : rf + '%', rf, 'last ' + t.length + ' trades')}</div>`;
}

/* ---------------- generic private records (journal, trades, diary, meditation) ---------------- */
const EMO = ['Calm', 'Confident', 'Anxious', 'Fearful', 'Greedy', 'Frustrated', 'Overexcited', 'Bored'];
const MIS = ['None', 'Broke my rules', 'Overtraded', 'Revenge trade', 'Moved my stop', 'Chased entry', 'Oversized', 'Exited too early'];
const T = {
  journal: { t: 'Trade journal', tb: 'journal_entries', date: 'entry_date', f: [['emotion', 'Emotion', 'sel', EMO], ['mistake', 'Main mistake', 'sel', MIS], ['discipline', 'Discipline (1-10)', 'num'], ['control', 'Emotional control (1-10)', 'num'], ['confidence', 'Confidence (1-10)', 'num'], ['note', 'Note', 'txt']] },
  trades: { t: 'Trade history', tb: 'trades', date: 'trade_date', f: [['symbol', 'Symbol', 'text'], ['direction', 'Direction', 'sel', ['Buy', 'Sell']], ['result', 'Profit or loss', 'num'], ['entry_price', 'Entry price', 'num'], ['exit_price', 'Exit price', 'num'], ['emotion', 'Emotion', 'sel', EMO], ['followed_rules', 'I followed my rules', 'chk'], ['notes', 'Notes', 'txt']] },
  diary: { t: 'Daily diary', tb: 'diary_entries', date: 'entry_date', f: [['mood', 'Mood', 'sel', ['Great', 'Good', 'Okay', 'Low', 'Stressed']], ['mindset', 'How was my mindset today?', 'txt'], ['did_well', 'What I did well', 'txt'], ['tomorrow', 'What I will do better tomorrow', 'txt']] },
  meditation: { t: 'Meditation log', tb: 'meditation_sessions', date: 'session_date', f: [['minutes', 'Minutes', 'num'], ['notes', 'Notes', 'txt']] }
};
const field = ([n, l, t, o]) => t == 'sel' ? `<label>${l}<select name="${n}">${o.map(x => `<option>${x}</option>`).join('')}</select></label>`
  : t == 'txt' ? `<label>${l}<textarea name="${n}"></textarea></label>`
  : t == 'chk' ? `<label class="ck"><input type="checkbox" name="${n}" checked>${l}</label>`
  : `<label>${l}<input name="${n}" type="${t == 'num' ? 'number' : 'text'}"${t == 'num' ? ' step="any"' : ''}${t == 'text' || ['minutes', 'result'].includes(n) ? ' required' : ''}></label>`;

async function crud(k) {
  const c = T[k];
  $('#view').innerHTML = `<h1>${c.t}</h1><p class="sub">Saved to your private cloud account. Available on any device.</p><div class="grid two"><div class="card"><h2>New entry</h2><form id="cf" class="f"><label>Date<input type="date" name="${c.date}" value="${today()}" required></label>${c.f.map(field).join('')}<button class="btn">Save entry</button></form></div><div class="card"><h2>History</h2><div id="ls">Loading...</div></div></div>`;
  const load = async () => {
    const rows = await run(sb.from(c.tb).select('*').order(c.date, { ascending: false }).order('created_at', { ascending: false }).limit(50));
    $('#ls').innerHTML = rows && rows.length ? rows.map(r => `<div class="entry"><div class="m"><b>${r[c.date]}</b><button class="del" data-id="${r.id}">Delete</button></div><p>${c.f.map(([n, l]) => r[n] !== null && r[n] !== '' ? `<span class="pill">${esc(l.replace(/ \(.*/, ''))}: ${esc(r[n] === true ? 'Yes' : r[n] === false ? 'No' : r[n])}</span>` : '').join('')}</p></div>`).join('') : '<div class="empty">No entries yet. Save your first one.</div>';
    document.querySelectorAll('.del').forEach(b => b.onclick = async () => { if (await run(sb.from(c.tb).delete().eq('id', b.dataset.id))) load(); });
  };
  $('#cf').onsubmit = async e => {
    e.preventDefault();
    const o = {}; new FormData(e.target).forEach((v, n) => o[n] = v);
    c.f.forEach(([n, , t]) => { if (t == 'num') o[n] = o[n] === '' ? null : +o[n]; if (t == 'chk') o[n] = e.target[n].checked; });
    // user_id is never sent: the database sets it from the login session and RLS verifies it.
    if (await run(sb.from(c.tb).insert(o))) { e.target.reset(); toast('Saved'); load(); }
  };
  load();
}

/* ---------------- 30-day program and learn (admin-managed lessons) ---------------- */
async function program() {
  const [l, p] = await Promise.all([run(sb.from('lessons').select('*').eq('kind', 'day').eq('published', true).order('day_no')), run(sb.from('program_progress').select('day'))]);
  const done = new Set((p || []).filter?.(x => x) ? (p === true ? [] : p).map(x => x.day) : []), ls = l === true ? [] : (l || []);
  $('#view').innerHTML = `<h1>30-day program</h1><p class="sub">${done.size} of 30 days complete.</p><div class="bar big"><i style="width:${done.size / 30 * 100}%"></i></div><div class="list">${ls.map(x => `<div class="card row ${done.has(x.day_no) ? 'done' : ''}"><div><b>Day ${x.day_no}: ${esc(x.title)}</b><p>${esc(x.body)}</p></div><button class="btn ${done.has(x.day_no) ? 'ghost' : ''}" data-d="${x.day_no}">${done.has(x.day_no) ? 'Undo' : 'Mark done'}</button></div>`).join('') || '<div class="empty">No lessons are published yet.</div>'}</div>`;
  document.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
    const d = +b.dataset.d;
    if (await run(done.has(d) ? sb.from('program_progress').delete().eq('day', d) : sb.from('program_progress').insert({ day: d }))) program();
  });
}
async function learn() {
  const l = await run(sb.from('lessons').select('*').eq('kind', 'guide').eq('published', true).order('day_no'));
  $('#view').innerHTML = `<h1>Learn</h1><p class="sub">Practical guides for your trading mindset.</p><div class="list">${(l === true ? [] : l || []).map(x => `<div class="card guide"><h2>${esc(x.title)}</h2><p>${esc(x.body)}</p></div>`).join('') || '<div class="empty">No guides are published yet.</div>'}</div>`;
}

/* ---------------- settings: profile, backup, account deletion ---------------- */
async function settings() {
  $('#view').innerHTML = `<h1>Settings</h1><p class="sub">${esc(me.email)}</p><div class="grid two"><div class="card"><h2>Profile</h2><form id="pf" class="f"><label>Full name<input id="nm" value="${esc(me.full_name)}" maxlength="80"></label><button class="btn">Save name</button></form><h2 style="margin-top:24px">Password</h2><form id="pw" class="f"><label>New password<input id="np" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn ghost">Change password</button></form></div>
  <div class="card"><h2>Backup</h2><p class="sub">Download every record in your account as a JSON file.</p><button class="btn" id="bk">Download my data</button><h2 class="danger">Delete account</h2><p class="sub">Permanently deletes your account and all records. This cannot be undone.</p><form id="dl" class="f"><label>Type DELETE to confirm<input id="dc" autocomplete="off"></label><button class="btn danger-b">Delete my account</button></form></div></div>`;
  $('#pf').onsubmit = async e => { e.preventDefault(); const n = $('#nm').value.trim(); if (await run(sb.rpc('update_my_name', { n }))) { me.full_name = n; toast('Saved'); } };
  $('#pw').onsubmit = async e => { e.preventDefault(); const r = await sb.auth.updateUser({ password: $('#np').value }); if (r.error) toast(r.error.message, 1); else { toast('Password changed'); e.target.reset(); } };
  $('#bk').onclick = async () => {
    const all = async t => { let a = [], i = 0; for (;;) { const r = await sb.from(t).select('*').range(i, i + 999); if (r.error) throw r.error; a = a.concat(r.data); if (r.data.length < 1000) return a; i += 1000; } };
    try {
      const out = { exported_at: new Date().toISOString(), account: { email: me.email, name: me.full_name } };
      for (const t of ['journal_entries', 'trades', 'diary_entries', 'meditation_sessions', 'program_progress']) out[t] = await all(t);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
      a.download = `trade-mindset-backup-${today()}.json`; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toast('Backup failed: ' + e.message, 1); }
  };
  $('#dl').onsubmit = async e => {
    e.preventDefault();
    if ($('#dc').value !== 'DELETE') return toast('Type DELETE to confirm', 1);
    if (await run(sb.rpc('delete_my_account'))) { await sb.auth.signOut(); }
  };
}

/* ---------------- admin (server enforces access; this screen is only a convenience) ---------------- */
async function admin() {
  if (me.role !== 'admin') { $('#view').innerHTML = '<div class="empty">This area is for admins only.</div>'; return; }
  const [st, us, ls] = await Promise.all([run(sb.rpc('admin_stats')), run(sb.from('profiles').select('id,email,full_name,role,is_active,created_at').order('created_at', { ascending: false })), run(sb.from('lessons').select('*').order('kind').order('day_no'))]);
  const S = st && st !== true ? st : {}, U = us === true ? [] : us || [], L = ls === true ? [] : ls || [];
  const kp = (l, v) => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v ?? 0}</div></div>`;
  $('#view').innerHTML = `<h1>Admin</h1><p class="sub">Accounts and content. Private journals and psychology records are never shown here.</p>
  <div class="grid kpis">${kp('Users', S.total_users)}${kp('Active users', S.active_users)}${kp('New (7 days)', S.new_users_7d)}${kp('Journal entries', S.journal_entries)}${kp('Trades', S.trades)}${kp('Diary entries', S.diary_entries)}${kp('Meditation sessions', S.meditation_sessions)}</div>
  <div class="card"><h2>Users</h2><div class="tw"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th></th></tr></thead><tbody>${U.map(u => `<tr><td>${esc(u.full_name)}</td><td>${esc(u.email)}</td><td>${u.role}</td><td><span class="pill ${u.is_active ? 'lime' : ''}">${u.is_active ? 'Active' : 'Deactivated'}</span></td><td>${u.created_at.slice(0, 10)}</td><td>${u.id === me.id ? '' : `<button class="btn ghost sm" data-u="${u.id}" data-a="${!u.is_active}">${u.is_active ? 'Deactivate' : 'Activate'}</button>`}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card" style="margin-top:16px"><h2>Lessons and guides</h2><form id="lf" class="f"><input type="hidden" id="li"><div class="row2"><label>Type<select id="lk"><option value="day">30-day lesson</option><option value="guide">Learn guide</option></select></label><label>Day number or order<input id="ld" type="number" min="1" max="99" value="1" required></label></div><label>Title<input id="lt" required maxlength="140"></label><label>Content<textarea id="lb" rows="5" required></textarea></label><label class="ck"><input type="checkbox" id="lp" checked>Published</label><button class="btn">Save lesson</button></form>
  <div class="tw" style="margin-top:16px"><table><tbody>${L.map(x => `<tr><td>${x.kind == 'day' ? 'Day' : 'Guide'} ${x.day_no}</td><td>${esc(x.title)}</td><td>${x.published ? 'Published' : 'Draft'}</td><td><button class="btn ghost sm" data-e="${x.id}">Edit</button> <button class="btn ghost sm" data-x="${x.id}">Delete</button></td></tr>`).join('')}</tbody></table></div></div>`;
  document.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => { if (await run(sb.rpc('admin_set_active', { target: b.dataset.u, active: b.dataset.a === 'true' }))) admin(); });
  document.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { if (await run(sb.from('lessons').delete().eq('id', b.dataset.x))) admin(); });
  document.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
    const x = L.find(y => y.id === b.dataset.e); $('#li').value = x.id; $('#lk').value = x.kind; $('#ld').value = x.day_no; $('#lt').value = x.title; $('#lb').value = x.body; $('#lp').checked = x.published; $('#lt').focus();
  });
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const o = { kind: $('#lk').value, day_no: +$('#ld').value, title: $('#lt').value.trim(), body: $('#lb').value.trim(), published: $('#lp').checked }, id = $('#li').value;
    if (await run(id ? sb.from('lessons').update(o).eq('id', id) : sb.from('lessons').insert(o))) { toast('Lesson saved'); admin(); }
  };
}
