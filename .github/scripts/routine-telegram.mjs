// Telegram reminders for the routine app (routine/index.html).
//
// The app has no server. When the user links a Telegram bot in the app, the app keeps
// one pinned message in the bot chat listing every routine with its alarm on, and
// rewrites it whenever the routines change. This script runs every 5 minutes from
// .github/workflows/routine-telegram.yml, reads that pinned message and sends a
// message for each routine whose time has come.
//
// Runs are often started late by GitHub, so each run also covers the next AHEAD
// minutes, sleeping until each reminder is due. The window of a run starts where the
// previous run's window ended: (previous start + AHEAD, this start + AHEAD].

const env = process.env;
const TOKEN = env.TELEGRAM_BOT_TOKEN, CHAT = env.TELEGRAM_CHAT_ID;
const TG = `${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${TOKEN}/`;
const GH = env.GITHUB_API_URL || 'https://api.github.com';
const MIN = 60e3, AHEAD = +(env.LOOKAHEAD_MIN || 10) * MIN, BACK = 30 * MIN;
const DAY = '일월화수목금토', NAMED = { '매일': [0,1,2,3,4,5,6], '평일': [1,2,3,4,5], '주말': [0,6] };
const PENDING = '🔌 알림 서버: 연결 확인 중', LINKED = '🔌 알림 서버: 연결됨';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const warn = msg => console.log(`::warning::${msg}`);

class TgError extends Error {}
async function tg(method, params) {
  for (let i = 0; ; i++) {
    let res, j;
    try {
      res = await fetch(TG + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params) });
      j = await res.json();
    } catch (e) { if (i < 3) { await sleep(2000 * (i + 1)); continue; } throw new TgError(`${method}: ${e.message}`); }
    if (j.ok) return j.result;
    const retry = j.parameters?.retry_after;
    if (i < 3 && (res.status >= 500 || retry)) { await sleep((retry || 2 * (i + 1)) * 1000); continue; }
    throw new TgError(`${method}: ${j.error_code} ${j.description}`);
  }
}

async function gh(path) {
  const res = await fetch(GH + path, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub ${path}: ${res.status}`);
  return res.json();
}

// The pinned message, as the app writes it (tgText in routine/index.html):
//   06:50 매일 · 물 한 잔            routine with its alarm on
//   ✅ 07:10 월 수 금 · 스트레칭      done today; ⏭ = skipped today
//   ⚙ Asia/Seoul · 하루 시작 04:00 · 2026-12-09    time zone, day start, the day ✅/⏭ refer to
export function parse(text) {
  const cfg = text.match(/^⚙️? (\S+) · 하루 시작 (\d\d):(\d\d) · (\d{4}-\d\d-\d\d)$/mu);
  if (!cfg) return null;
  const routines = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^(?:(✅|⏭)️? )?([01]\d|2[0-3]):([0-5]\d) (매일|평일|주말|[일월화수목금토](?: [일월화수목금토])*) · (.+)$/u);
    if (!m) continue;
    routines.push({ marked: !!m[1], time: `${m[2]}:${m[3]}`, title: m[5], days: NAMED[m[4]] || m[4].split(' ').map(c => DAY.indexOf(c)) });
  }
  return { tz: cfg[1], dayStart: +cfg[2] * 60 + +cfg[3], date: cfg[4], routines, pending: text.includes(PENDING) };
}

function local(ms, timeZone) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms)) p[x.type] = +x.value;
  return p;
}

// Reminders due in (from, to], checked minute by minute in the user's time zone.
// Like the app, a routine before the day start belongs to the previous day.
export function dueIn(cfg, from, to) {
  const out = [];
  let t = Math.floor(from / MIN) * MIN; if (t <= from) t += MIN;
  for (; t <= to; t += MIN) {
    const L = local(t, cfg.tz), hhmm = `${pad(L.hour)}:${pad(L.minute)}`;
    let day = Date.UTC(L.year, L.month - 1, L.day);
    if (L.hour * 60 + L.minute < cfg.dayStart) day -= 864e5;
    const key = new Date(day).toISOString().slice(0, 10), wd = new Date(day).getUTCDay();
    for (const r of cfg.routines)
      if (r.time === hhmm && r.days.includes(wd) && !(r.marked && key === cfg.date)) out.push({ at: t, r });
  }
  return out;
}

async function pinned() {
  const p = (await tg('getChat', { chat_id: CHAT })).pinned_message;
  return { msg: p, cfg: p?.text ? parse(p.text) : null };
}

// Where the previous run's window ended.
async function getWindow() {
  const now = Date.now();
  try {
    const run = await gh(`/repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`);
    const me = Date.parse(run.run_started_at);
    const { workflow_runs } = await gh(`/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${run.workflow_id}/runs?per_page=30`);
    let prev = null;
    for (const w of workflow_runs) {
      const s = Date.parse(w.run_started_at);
      if (w.id !== run.id && s < me && !['queued', 'pending', 'waiting', 'requested'].includes(w.status) && (prev === null || s > prev)) prev = s;
    }
    return { from: Math.max(prev === null ? me - 5 * MIN : prev + AHEAD, me - BACK), to: me + AHEAD };
  } catch (e) {
    warn(`Could not read earlier runs (${e.message}); covering the last 5 minutes.`);
    return { from: now - 5 * MIN, to: now + AHEAD };
  }
}

async function main() {
  if (!TOKEN || !CHAT) { console.log('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID secrets are not set yet. Nothing to do.'); return; }
  let { msg, cfg } = await pinned();
  if (!cfg) { console.log('No routine list is pinned in the chat (Telegram is off in the app). Nothing to do.'); return; }

  if (cfg.pending) {
    await tg('sendMessage', { chat_id: CHAT, text: '🔔 알림 서버가 연결됐어요.\n이제 앱을 닫아 둬도 루틴 시간마다 여기로 알려드릴게요.' });
    await tg('editMessageText', { chat_id: CHAT, message_id: msg.message_id, text: msg.text.replace(PENDING, LINKED) });
  }

  const { from, to } = await getWindow();
  const due = dueIn(cfg, from, to).sort((a, b) => a.at - b.at);
  console.log(`Window ${new Date(from).toISOString()} – ${new Date(to).toISOString()}: ${due.length} reminder(s).`);

  for (const d of due) {
    const wait = d.at - Date.now();
    if (wait > 0) {
      await sleep(wait);
      ({ cfg } = await pinned());   // the routine may have been done, skipped or changed meanwhile
      if (!cfg) break;
    }
    if (!dueIn(cfg, d.at - 1, d.at).some(x => x.r.time === d.r.time && x.r.title === d.r.title)) continue;
    const late = Math.round((Date.now() - d.at) / MIN);
    await tg('sendMessage', { chat_id: CHAT, text: `⏰ ${d.r.time} ${d.r.title}${late >= 2 ? `\n(${late}분 늦게 보냈어요)` : ''}` });
    console.log(`Sent ${d.r.time}${late >= 2 ? `, ${late} min late` : ''}.`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => {
    // A wrong token or chat id would fail every 5 minutes; warn instead of mailing a failure each time.
    if (e instanceof TgError && !/^sendMessage/.test(e.message)) { warn(e.message); return; }
    console.error(e); process.exitCode = 1;
  });
}
