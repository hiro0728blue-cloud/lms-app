const $ = (id) => document.getElementById(id);
const PREVIEW = ['localhost', '127.0.0.1'].includes(location.hostname);
const HOUR = 3600e3;
const TITLES = { tasks: '課題', news: '更新', setup: '設定' };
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

function taskRow(task, now, done) {
  const li = el('li', 'task' + (done[task.id] ? ' done' : ''));
  const due = task.due && new Date(task.due);
  const left = el('div', 'left');
  const [n, unit] = due ? remaining(due, now) : ['–', ''];
  if (unit) left.append(el('span', '', 'あと'));
  left.append(el('b', '', n), el('span', '', unit));
  const what = el('div', 'what');
  what.append(
    el('div', 'course', [task.course, task.lesson].filter(Boolean).join(' ')),
    el('div', 'title', task.title),
    el('div', 'due', [task.kind, due && `${dueText(due)} まで`].filter(Boolean).join('・')),
  );
  const label = el('label', 'check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = !!done[task.id];
  box.setAttribute('aria-label', `${task.title}を完了にする`);
  box.addEventListener('change', async () => {
    const current = (await Store.get('done')) || {};
    if (box.checked) current[task.id] = Date.now(); else delete current[task.id];
    await Store.set('done', current);
    renderTasks();
  });
  label.append(box);
  li.append(left, what, label);
  return li;
}

async function renderTasks() {
  const [latest, done = {}] = await Promise.all([Store.get('latest'), Store.get('done')]);
  const root = $('tasks');
  const now = new Date();
  root.replaceChildren();
  $('notice').hidden = true;
  if (!latest) {
    $('received').textContent = '';
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだデータが届いていません'), '「設定」からこのスマホを登録すると、次のチェックで届きます。');
    root.append(box);
    return;
  }
  const at = new Date(latest.at);
  $('received').textContent = `${at.getMonth() + 1}/${at.getDate()} ${hm(at)} に受信`;
  if (now - at > 36 * HOUR) {
    $('notice').textContent = '1日以上データが届いていません。PCの電源とネット接続を確認してください。';
    $('notice').hidden = false;
  }
  const groups = new Map(['48時間以内', '1週間以内', 'それ以降', '締切なし', '完了にした課題'].map((k) => [k, []]));
  for (const t of latest.tasks) {
    const due = t.due && new Date(t.due);
    if (due && due <= now) continue;
    groups.get(done[t.id] ? '完了にした課題' : groupOf(due, now)).push(t);
  }
  for (const [name, tasks] of groups) {
    if (!tasks.length) continue;
    const g = el('div', 'group' + (name === '48時間以内' ? ' urgent' : ''));
    const h = el('h2', '', name);
    h.append(el('span', '', `${tasks.length}件`));
    const ul = el('ul', 'list');
    ul.append(...tasks.map((t) => taskRow(t, now, done)));
    g.append(h, ul);
    root.append(g);
  }
  if (!root.children.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', '残っている課題はありません'), '新しい課題が出たら通知します。');
    root.append(box);
  }
  if (latest.omitted) root.append(el('p', 'empty', `ほかに${latest.omitted}件あります。LMSで確認してください。`));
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
  history.replaceState(null, '', '#' + view);
  scrollTo(0, 0);
}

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
const render = () => Promise.all([renderTasks(), renderNews()]);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
setInterval(renderTasks, 60e3);

(async () => {
  show(location.hash.slice(1));
  if (PREVIEW) {
    const res = await fetch('preview-data').catch(() => null);
    if (res?.ok) await Store.save(await Store.decode(await res.arrayBuffer()));
  }
  await render();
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
