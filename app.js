const $ = (id) => document.getElementById(id);
const PC = ['localhost', '127.0.0.1'].includes(location.hostname);
const HOUR = 3600e3;
const TITLES = { tasks: '課題', news: '更新', grades: '評価', times: '確認する時刻', hidden: '消した課題', setup: 'スマホの登録' };
const SUB = ['times', 'hidden', 'setup'];
const MAX_TIMES = 10;
const WEEK = '日月火水木金土';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const hm = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// LMSの「24:00」は翌日0時として届くので、表示は前日の24:00に戻す
function dueText(due) {
  const midnight = due.getHours() === 0 && due.getMinutes() === 0;
  const d = midnight ? new Date(due - 1) : due;
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${midnight ? '24:00' : hm(due)}`;
}

function remaining(due, now) {
  const ms = due - now;
  if (ms <= 0) return ['終了', ''];
  if (ms < HOUR) return [Math.ceil(ms / 60e3), '分'];
  if (ms < 48 * HOUR) return [Math.floor(ms / HOUR), '時間'];
  return [Math.floor(ms / (24 * HOUR)), '日'];
}

function groupOf(due, now) {
  if (!due) return '締切なし';
  if (due - now < 48 * HOUR) return '48時間以内';
  const days = (dayStart(new Date(due - 1)) - dayStart(now)) / (24 * HOUR);
  return days < 7 ? '1週間以内' : 'それ以降';
}

function icon(path) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(NS, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function describe(task) {
  const due = task.due && new Date(task.due);
  const what = el('div', 'what');
  what.append(
    el('div', 'course', [task.course, task.lesson].filter(Boolean).join(' ')),
    el('div', 'title', task.title),
    el('div', 'due', [task.kind, due && `${dueText(due)} まで`].filter(Boolean).join('・')),
  );
  return what;
}

let toastTimer;
function toast(text, action, onAction) {
  const [span, button] = $('toast').children;
  span.textContent = text;
  button.hidden = !action;
  button.textContent = action || '';
  button.onclick = () => { $('toast').hidden = true; onAction?.(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

// 完了(done)・非表示(hidden)・元に戻す('')を記録して、PCとも共有する
async function mark(id, state) {
  await changeSync((doc) => ({ ...doc, marks: { ...doc.marks, [id]: { s: state, at: Date.now() } } }));
  await Promise.all([renderTasks(), renderHidden()]);
}

function taskRow(task, now, marks) {
  const state = marks[task.id]?.s;
  const li = el('li', 'task' + (state === 'done' ? ' done' : '') + (task.submitted ? ' submitted' : ''));
  const due = task.due && new Date(task.due);
  const left = el('div', 'left');
  const [n, unit] = due ? remaining(due, now) : ['–', ''];
  if (unit) left.append(el('span', '', 'あと'));
  left.append(el('b', '', n), el('span', '', unit));
  let check;
  if (task.submitted) {
    check = el('span', 'badge', '提出済');
  } else {
    check = el('label', 'check');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = state === 'done';
    box.setAttribute('aria-label', `${task.title}を完了にする`);
    box.addEventListener('change', () => mark(task.id, box.checked ? 'done' : ''));
    check.append(box);
  }
  const remove = el('button', 'remove');
  remove.type = 'button';
  remove.setAttribute('aria-label', `${task.title}をアプリから消す`);
  remove.append(icon('M6 6l12 12M18 6L6 18'));
  remove.addEventListener('click', async () => {
    await mark(task.id, 'hidden');
    toast('課題を消しました', '元に戻す', () => mark(task.id, state || ''));
  });
  li.append(left, describe(task), check, remove);
  return li;
}

async function renderTasks() {
  const [latest, sync] = await Promise.all([Store.get('latest'), Store.get('sync')]);
  const marks = sync?.marks || {};
  const root = $('tasks');
  const now = new Date();
  root.replaceChildren();
  $('notice').hidden = true;
  if (!latest) {
    $('received').textContent = '';
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだデータが届いていません'), PC ? '次の確認が終わると、ここに表示されます。' : '右上のメニューの「スマホの登録」から登録すると、次の確認で届きます。');
    root.append(box);
    return;
  }
  const at = new Date(Math.max(new Date(latest.at), sync?.last || 0));
  $('received').textContent = `${at.getMonth() + 1}/${at.getDate()} ${hm(at)} に確認${Date.now() < checkingUntil ? '・いま確認しています…' : ''}`;
  if (now - at > 36 * HOUR) {
    $('notice').textContent = '1日以上データが届いていません。PCの電源とネット接続を確認してください。';
    $('notice').hidden = false;
  }
  const groups = new Map(['48時間以内', '1週間以内', 'それ以降', '締切なし', '完了にした課題'].map((k) => [k, []]));
  for (const t of latest.tasks) {
    const due = t.due && new Date(t.due);
    if ((due && due <= now) || marks[t.id]?.s === 'hidden') continue;
    groups.get(marks[t.id]?.s === 'done' && !t.submitted ? '完了にした課題' : groupOf(due, now)).push(t);
  }
  for (const [name, tasks] of groups) {
    if (!tasks.length) continue;
    const g = el('div', 'group' + (name === '48時間以内' ? ' urgent' : ''));
    const h = el('h2', '', name);
    const sent = tasks.filter((t) => t.submitted).length;
    h.append(el('span', '', sent ? `未提出 ${tasks.length - sent}件・提出済 ${sent}件` : `${tasks.length}件`));
    const ul = el('ul', 'list');
    ul.append(...tasks.map((t) => taskRow(t, now, marks)));
    g.append(h, ul);
    root.append(g);
  }
  if (!root.children.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', '残っている課題はありません'), '新しい課題が出たら通知します。');
    root.append(box);
  }
}

async function renderHidden() {
  const [latest, sync] = await Promise.all([Store.get('latest'), Store.get('sync')]);
  const root = $('hidden-list');
  const tasks = (latest?.tasks || []).filter((t) => sync?.marks[t.id]?.s === 'hidden');
  root.replaceChildren();
  if (!tasks.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', '消した課題はありません'), '課題の右の×を押すと、一覧から消えてここに移ります。');
    root.append(box);
    return;
  }
  const ul = el('ul', 'list');
  for (const t of tasks) {
    const li = el('li', 'hidden-row');
    const back = el('button', 'restore', '戻す');
    back.type = 'button';
    back.setAttribute('aria-label', `${t.title}を一覧に戻す`);
    back.addEventListener('click', () => mark(t.id, ''));
    li.append(describe(t), back);
    ul.append(li);
  }
  root.append(ul);
}

function gradeRow(g) {
  const li = el('li', 'grade');
  const day = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const waiting = !g.score && !g.pass && g.publish;
  const head = el('div', 'grade-head');
  head.append(el('span', 'title', g.title), el('b', waiting ? 'wait' : '', waiting ? '結果待ち' : g.score || g.pass || '評価済'));
  const publish = waiting && new Date(g.publish);
  li.append(el('div', 'meta', [g.lesson, g.kind].filter(Boolean).join('・')), head, el('div', 'meta', [
    publish && (publish > new Date() ? `${dueText(publish)} に公開` : '次の確認で結果を読みます'),
    g.rate && `得点率 ${g.rate}%`, g.score && g.pass, !waiting && g.at && `${day(g.at)} ${g.id.startsWith('REP') ? '評価' : '実施'}`,
  ].filter(Boolean).join('・')));
  if (g.comment) li.append(el('blockquote', '', g.comment));
  if (g.wrong?.length) li.append(el('div', 'miss', `正解でない問題：${g.wrong.map((w) => `${w.no}(${w.got || '-'}/${w.max}点)`).join('、')}`));
  (g.files || []).forEach((f, index) => {
    li.append(el('div', 'file', `添削ファイル：${f.name}${f.folder && !PC ? `（PCの「${f.folder}」に保存）` : ''}`));
    if (!PC || !f.folder) return;
    const open = el('button', '', 'フォルダを開く');
    open.type = 'button';
    open.addEventListener('click', async () => {
      const { error } = await post('api/open', { at: g.id, index });
      if (error) toast(error);
    });
    li.append(open);
  });
  return li;
}

async function renderGrades() {
  const grades = (await Store.get('grades')) || [];
  const root = $('grades');
  root.replaceChildren();
  if (!grades.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだ評価はありません'), 'レポートの評価やテストの点数が出ると、ここに並びます。');
    root.append(box);
    return;
  }
  const add = (name, list, newest) => {
    if (!list.length) return;
    const g = el('div', 'group');
    const h = el('h2', '', name);
    h.append(el('span', '', `${list.length}件`));
    const ul = el('ul', 'list');
    ul.append(...list.map((x) => {
      const row = gradeRow(x);
      if (newest) row.firstChild.textContent = [x.course, x.lesson].filter(Boolean).join(' ');
      return row;
    }));
    g.append(h, ul);
    root.append(g);
  };
  const week = Date.now() - 7 * 24 * HOUR;
  const known = (g) => g.score || g.pass || g.comment || g.files?.length || !g.publish;
  // テストの日付は受けた日なので、結果が公開された日で数える
  const recent = grades.filter((g) => known(g) && Math.max(new Date(g.at || 0), new Date(g.publish || 0)) > week);
  add('この1週間', recent, true);
  const courses = new Map();
  for (const g of grades) if (!recent.includes(g)) courses.set(g.course, [...(courses.get(g.course) || []), g]);
  for (const [name, list] of courses) add(name, list);
}

async function renderNews() {
  const news = (await Store.get('news')) || [];
  const root = $('news');
  root.replaceChildren();
  if (!news.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだ更新はありません'), '新しい課題や資料、締切の変更がここに残ります。');
    root.append(box);
  }
  for (const n of news) {
    const card = el('article', 'news');
    const d = new Date(n.at);
    card.append(el('time', '', `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${hm(d)}`));
    for (const line of n.lines) {
      const head = line.match(/^【(.+)】$/);
      card.append(head ? el('h3', '', head[1]) : el('p', '', line.replace(/^・/, '')));
    }
    const folders = new Set();
    (n.saved || []).forEach((s, index) => {
      if (folders.has(s.folder)) return;
      folders.add(s.folder);
      const open = el('button', '', `「${s.folder.split('\\').pop()}」フォルダを開く`);
      open.type = 'button';
      open.addEventListener('click', async () => {
        const { error } = await post('api/open', { at: n.at, index });
        if (error) toast(error);
      });
      card.append(open);
    });
    root.append(card);
  }
}

function show(view) {
  if (!TITLES[view]) view = 'tasks';
  for (const v of Object.keys(TITLES)) $('view-' + v).hidden = v !== view;
  document.querySelectorAll('nav button').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.querySelector('h1').textContent = TITLES[view];
  const sub = SUB.includes(view);
  $('back').hidden = !sub;
  $('received').hidden = view !== 'tasks';
  document.querySelector('nav').hidden = sub;
  closeMenu();
  if (view === 'times') openTimes();
  if (location.hash.slice(1) !== view) history[sub && !SUB.includes(location.hash.slice(1)) ? 'pushState' : 'replaceState'](null, '', '#' + view);
  scrollTo(0, 0);
}

function closeMenu() {
  $('menu').hidden = true;
  $('more').setAttribute('aria-expanded', 'false');
}

// --- PCとの設定の共有 ---
// PC版は同じPCの中のサーバーへ、スマホ版は自分のGitHubの非公開リポジトリへ書き込む
const canonical = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

async function post(path, body) {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { error: 'アプリの接続が切れています。ウィンドウを閉じて開き直してください。' };
  }
}

async function github(remote, options = {}) {
  return fetch(`https://api.github.com/repos/${remote.repo}/contents/settings.json`, {
    cache: 'no-store', ...options,
    headers: { Authorization: `Bearer ${remote.token}`, Accept: 'application/vnd.github+json' },
  });
}

async function exchange() {
  if (PC) {
    const res = await post('api/sync', await Store.get('sync'));
    if (res.sync) await Store.change('sync', (mine) => Store.merge(mine, res.sync));
    return res.error || '';
  }
  const remote = await Store.get('remote');
  if (!remote) return 'まだPCとつながっていません';
  for (let i = 0; i < 3; i++) {
    const res = await github(remote);
    if (res.status === 401) return 'GitHubのトークンが無効です。PCで登録し直してください';
    if (!res.ok && res.status !== 404) return `設定を読めませんでした(${res.status})`;
    const found = res.ok ? await res.json() : null;
    let theirs = {};
    try { if (found) theirs = JSON.parse(atob(found.content.replace(/\s/g, ''))); } catch { /* 壊れていたら書き直す */ }
    const merged = await Store.change('sync', (mine) => Store.merge(mine, theirs));
    if (canonical(merged) === canonical(theirs)) return '';
    const put = await github(remote, {
      method: 'PUT', body: JSON.stringify({ message: 'sync', content: btoa(JSON.stringify(merged)), sha: found?.sha }),
    });
    if (put.ok) return '';
    if (put.status !== 409 && put.status !== 422) return `設定を送れませんでした(${put.status})`;
  }
  return '設定を送れませんでした。もう一度試してください';
}

let sending = Promise.resolve('');
function syncNow() {
  sending = sending.then(exchange).catch(() => '通信できませんでした。次に開いたときに送ります');
  return sending;
}

async function changeSync(fn) {
  await Store.change('sync', (doc) => fn(Store.merge(doc, {})));
  syncNow();
}

// --- 確認する時刻 ---
let draft = [];
function renderTimes() {
  $('time-list').replaceChildren(...draft.map((value, i) => {
    const li = el('li');
    const input = el('input');
    input.type = 'time';
    input.value = value;
    input.setAttribute('aria-label', `${i + 1}つ目の時刻`);
    input.addEventListener('change', () => { draft[i] = input.value; });
    const remove = el('button', 'remove');
    remove.type = 'button';
    remove.disabled = draft.length === 1;
    remove.setAttribute('aria-label', `${value}を削除`);
    remove.append(icon('M6 6l12 12M18 6L6 18'));
    remove.addEventListener('click', () => { draft.splice(i, 1); renderTimes(); });
    li.append(input, remove);
    return li;
  }));
  $('time-add').disabled = draft.length >= MAX_TIMES;
}

async function timeState(error) {
  const sync = Store.merge(await Store.get('sync'), {});
  const list = sync.times.value.map((t) => t.replace(/^0/, '')).join('、');
  const same = canonical(sync.times.value) === canonical(sync.applied.value);
  if (error) $('time-state').textContent = error;
  else if (same) $('time-state').textContent = `PCに反映済みです(${list})。`;
  else $('time-state').textContent = 'PCに反映されるのを待っています。PCが起動していれば、2〜3分で反映されます。';
}

async function openTimes() {
  draft = [...Store.merge(await Store.get('sync'), {}).times.value];
  const linked = PC || await Store.get('remote');
  $('time-add').hidden = $('time-save').hidden = $('time-list').hidden = !linked;
  if (!linked) {
    $('time-state').textContent = 'スマホから変えるには、最初に1回だけPCとつなぐ設定が必要です。PC版のアプリからは、今すぐ変えられます。';
    return;
  }
  renderTimes();
  timeState();
}

$('time-add').addEventListener('click', () => {
  const last = draft[draft.length - 1] || '08:00';
  const hour = Array.from({ length: 24 }, (_, i) => (Number(last.slice(0, 2)) + 1 + i) % 24)
    .find((h) => !draft.includes(`${String(h).padStart(2, '0')}:00`));
  draft.push(`${String(hour).padStart(2, '0')}:00`);
  renderTimes();
  $('time-list').lastElementChild.querySelector('input').focus();
});
$('time-save').addEventListener('click', async () => {
  if (draft.some((t) => !/^\d\d:\d\d$/.test(t))) { timeState('時刻が入っていない欄があります。'); return; }
  draft = [...new Set(draft)].sort();
  renderTimes();
  $('time-save').disabled = true;
  $('time-state').textContent = '保存しています…';
  await Store.change('sync', (doc) => ({ ...Store.merge(doc, {}), times: { value: draft, at: Date.now() } }));
  await timeState(await syncNow());
  $('time-save').disabled = false;
});

$('check-now').addEventListener('click', async () => {
  closeMenu();
  if (!PC && !await Store.get('remote')) { show('times'); return; }
  toast(await askCheck(true) || (PC ? '確認を始めました。1分ほどかかります。' : 'PCに頼みました。PCが起動していれば、3分ほどで終わります。'));
});
$('more').addEventListener('click', () => {
  $('menu').hidden = !$('menu').hidden;
  $('more').setAttribute('aria-expanded', String(!$('menu').hidden));
});
document.addEventListener('click', (e) => { if (!e.target.closest('#menu, #more')) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('menu').hidden) { closeMenu(); $('more').focus(); } });
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => show(b.dataset.open)));
$('back').addEventListener('click', () => show('tasks'));
addEventListener('popstate', () => show(location.hash.slice(1)));

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function showCode(sub) {
  const data = { endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')), origin: location.origin };
  $('code').value = 'LMS1.' + b64(new TextEncoder().encode(JSON.stringify(data)));
  $('push-text').textContent = '許可済みです。';
  $('subscribe').hidden = true;
  $('code-text').textContent = 'このコードを自分宛てのメールなどでPCに送ります。通知の送り先なので、ほかの人には見せないでください。';
  $('code').hidden = $('copy').hidden = false;
  $('share').hidden = !navigator.share;
}

async function setupPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    $('push-text').textContent = 'このブラウザは通知に対応していません。AndroidのChromeで開いてください。';
    $('subscribe').disabled = true;
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const key = unb64(self.VAPID_PUBLIC_KEY || '');
  const current = await reg.pushManager.getSubscription();
  if (current && b64(current.options.applicationServerKey) === self.VAPID_PUBLIC_KEY) showCode(current);
  $('subscribe').addEventListener('click', async () => {
    try {
      if (await Notification.requestPermission() !== 'granted') {
        $('push-text').textContent = '通知が許可されていません。Androidの設定で、このアプリ(またはChrome)の通知をオンにしてください。';
        return;
      }
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      showCode(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    } catch (e) {
      $('push-text').textContent = `登録できませんでした(${e.name})。通信を確認して、もう一度押してください。`;
    }
  });
}

$('copy').addEventListener('click', async () => {
  $('code').select();
  try { await navigator.clipboard.writeText($('code').value); $('copy').textContent = 'コピーしました'; } catch { /* 選択済みなので手でコピーできる */ }
});
$('share').addEventListener('click', () => navigator.share({ text: $('code').value }).catch(() => {}));

let installPrompt;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('install').hidden = false; });
$('install').addEventListener('click', () => installPrompt.prompt());
addEventListener('appinstalled', () => { $('install').hidden = true; });
if (matchMedia('(display-mode: standalone)').matches) $('install-text').textContent = '追加済みです。';

document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
const render = () => Promise.all([renderTasks(), renderNews(), renderGrades(), renderHidden()]);

async function loadPc() {
  const res = await fetch('api/data').catch(() => null);
  if (!res?.ok) {
    $('notice').textContent = 'アプリの接続が切れています。ウィンドウを閉じて開き直してください。';
    $('notice').hidden = false;
    return;
  }
  const data = await res.json();
  await Promise.all([Store.set('latest', data.latest), Store.set('news', data.news), Store.set('grades', data.grades),
    Store.change('sync', (mine) => Store.merge(mine, data.sync))]);
  await render();
}

async function refresh() {
  if (PC) { await loadPc(); return; }
  await render();
  if (await Store.get('remote')) {
    const error = await syncNow();
    await render();
    if (!$('view-times').hidden) await timeState(error);
  }
}

// LMSからは「提出した」という知らせが来ない。アプリを開いたときと、LMSの画面から戻ったときに確認を頼む
const CHECK_GAP = 5 * 60e3;
let checkingUntil = 0;
let wentToLms = false;

async function askCheck(force) {
  if (!PC && !await Store.get('remote')) return '';
  const [sync, latest] = await Promise.all([Store.get('sync'), Store.get('latest')]);
  const last = Math.max(sync?.last || 0, sync?.request || 0, latest ? +new Date(latest.at) : 0);
  // 評価がまだ1件も届いていなければ、全部送ってもらう(届かなければ翌日もう一度頼む)
  const want = !PC && !(await Store.get('grades')) && Date.now() - (sync?.want || 0) > 24 * HOUR;
  if (!force && !want && Date.now() - last < CHECK_GAP) return '';
  if (want) await Store.change('sync', (doc) => ({ ...Store.merge(doc, {}), want: Date.now() }));
  const error = PC ? (await post('api/check', {})).error
    : (await Store.change('sync', (doc) => ({ ...Store.merge(doc, {}), request: Date.now() })), await syncNow());
  if (error) return error;
  checkingUntil = Date.now() + (PC ? 90e3 : 5 * 60e3);
  watchCheck((await Store.get('sync'))?.last || 0);
  return '';
}

// 終わるまで、こまめに様子を見る
let watching;
function watchCheck(before) {
  clearInterval(watching);
  renderTasks();
  watching = setInterval(async () => {
    if (document.hidden) return;
    if (PC) await loadPc(); else await syncNow();
    const done = ((await Store.get('sync'))?.last || 0) > before;
    if (done) checkingUntil = 0;
    if (done || Date.now() > checkingUntil) clearInterval(watching);
    await render();
  }, PC ? 5e3 : 20e3);
}

$('open-lms').addEventListener('click', () => { wentToLms = true; closeMenu(); });
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  await refresh();
  const force = wentToLms;
  wentToLms = false;
  askCheck(force);
});
setInterval(() => (PC ? loadPc() : renderTasks()), PC ? 30e3 : 60e3);

(async () => {
  // 前のバージョンで付けた「完了」を引き継ぐ
  const old = await Store.get('done');
  if (old) {
    const marks = Object.fromEntries(Object.entries(old).map(([id, at]) => [id, { s: 'done', at }]));
    await Store.change('sync', (doc) => Store.merge(doc, { marks }));
    await Store.set('done', null);
  }
  $('menu-setup').hidden = PC;
  show(location.hash.slice(1));
  await refresh();
  askCheck(false);
  if (PC) { // 画面はいつもこのPCから直接読むので、保存版は使わない
    for (const reg of await navigator.serviceWorker?.getRegistrations() || []) reg.unregister();
    return;
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data.startsWith('#')) show(e.data.slice(1));
      render();
    });
    try {
      await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    } catch {
      $('push-text').textContent = '通知の準備ができませんでした。通信を確認して、アプリを開き直してください。';
      $('subscribe').disabled = true;
      return;
    }
  }
  await setupPush();
})();
