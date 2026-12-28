const $ = (id) => document.getElementById(id);
const PC = ['localhost', '127.0.0.1'].includes(location.hostname);
const HOUR = 3600e3;
const TITLES = { tasks: '課題', news: 'お知らせ', grades: '評価', course: '科目', times: '確認する時刻', sent: '提出したもの', item: '課題の内容', pages: 'ファイル', hidden: '消した課題', setup: 'スマホの登録' };
const SUB = ['course', 'times', 'sent', 'item', 'pages', 'hidden', 'setup'];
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

// onOpen があれば、押すと中身を見られる行にする
function describe(task, onOpen, hint) {
  const due = task.due && new Date(task.due);
  const what = el(onOpen ? 'button' : 'div', 'what');
  if (onOpen) { what.type = 'button'; what.addEventListener('click', onOpen); }
  what.append(
    el('div', 'course', [task.course, task.lesson].filter(Boolean).join(' ')),
    el('div', 'title', task.title),
    el('div', 'due', [task.kind, due && `${dueText(due)} まで`].filter(Boolean).join('・')),
  );
  if (hint) what.append(el('div', 'more-link', hint));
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
  li.append(left, describe(task, () => openItem(task.id), task.submitted && '提出した内容を見る ›'), check, remove);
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
    // 先の課題は数が多いので、まだ出していないものを先に並べる
    if (name === 'それ以降') tasks.sort((a, b) => !!a.submitted - !!b.submitted);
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
  const open = el('button', 'row-open');
  open.type = 'button';
  open.addEventListener('click', () => openItem(g.id));
  li.append(open);
  open.append(el('div', 'meta', [g.lesson, g.kind].filter(Boolean).join('・')), head, el('div', 'meta', [
    publish && (publish > new Date() ? `${dueText(publish)} に公開` : '次の確認で結果を読みます'),
    g.rate && `得点率 ${g.rate}%`, g.score && g.pass, !waiting && g.at && `${day(g.at)} ${g.id.startsWith('REP') ? '評価' : '実施'}`,
  ].filter(Boolean).join('・')));
  if (g.comment) li.append(el('blockquote', '', g.comment));
  if (g.wrong?.length) li.append(el('div', 'miss', `正解でない問題：${g.wrong.map((w) => `${w.no}(${w.got || '-'}/${w.max}点)`).join('、')}`));
  for (const f of g.files || []) li.append(el('div', 'file', `添削ファイル：${f.name}`));
  const more = el('button', 'row-open more-link', g.sent || g.files?.length ? '提出した内容とファイルを見る ›' : '詳しく見る ›');
  more.type = 'button';
  more.style.marginTop = '4px';
  more.addEventListener('click', () => openItem(g.id));
  li.append(more);
  return li;
}

// --- 課題の内容(提出したもの・評価・ファイル) ---
let itemId = '';
function openItem(id) { show('item-' + id); }

function saveAs(url, name) {
  const a = el('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// PCが暗号化して置いたファイルを受け取り、通知で届いた鍵で開く
async function receivePart(got, { sha, iv }, label) {
  const remote = await Store.get('remote');
  const res = await fetch(`https://api.github.com/repos/${remote.repo}/git/blobs/${sha}`, {
    headers: { Authorization: `Bearer ${remote.token}`, Accept: 'application/vnd.github.raw+json' },
  });
  if (!res.ok) throw new Error(String(res.status));
  const secret = await crypto.subtle.importKey('raw', bytes(got.k), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: new TextEncoder().encode(label) }, secret, await res.arrayBuffer());
}

async function receiveFile(key) {
  const got = await Store.get('file:' + key);
  if (got.blob) return got;
  const plain = await receivePart(got, got, key);
  const type = /\.pdf$/i.test(got.name) ? 'application/pdf' : 'application/octet-stream';
  return Store.change('file:' + key, (now) => ({ ...now, blob: new Blob([plain], { type }) }));
}

// 線の多い手書きのPDFはスマホで白紙になることがあるので、PCで画像にしたものを見る
async function receivePages(key) {
  const got = await Store.get('file:' + key);
  if (got.pages) return got;
  const { pages, more } = JSON.parse(new TextDecoder().decode(await receivePart(got, got.view, key + ':view')));
  const blobs = pages.map((p) => new Blob([bytes(p)], { type: 'image/png' }));
  return Store.change('file:' + key, (now) => ({ ...now, pages: blobs, more }));
}

async function expired(key, err) {
  if (err.message === '404') { // 置いてから時間がたって消えた
    await Store.set('file:' + key, { error: '受け取り期限が切れました。もう一度取り寄せてください。' });
    return '受け取り期限が切れました。前の画面で、もう一度取り寄せてください。';
  }
  return '受け取れませんでした。通信を確認して、もう一度押してください。';
}

let pageUrls = [];
let pagesKey = '';
function clearPages() {
  pageUrls.forEach((u) => URL.revokeObjectURL(u));
  pageUrls = [];
  pagesKey = '';
  $('pages').replaceChildren();
}

async function renderPages(key) {
  clearPages();
  pagesKey = key;
  const root = $('pages');
  root.append(el('p', 'lead', '開いています…'));
  try {
    const { pages, more, name } = await receivePages(key);
    if (pagesKey !== key) return;
    root.replaceChildren(el('p', 'lead', `${name}（${pages.length}ページ${more ? '目まで。続きは保存して見てください' : ''}）`), ...pages.map((b, i) => {
      const img = el('img');
      img.alt = `${i + 1}ページ目`;
      img.src = URL.createObjectURL(b);
      pageUrls.push(img.src);
      return img;
    }));
  } catch (err) {
    const text = await expired(key, err);
    if (pagesKey === key) root.replaceChildren(el('p', 'lead', text));
  }
}

const waitingPc = new Set();
async function saveOnPc(key, name) {
  waitingPc.add(key);
  renderItem();
  let res = await post('api/file', { key, start: true });
  for (let i = 0; i < 50 && !res.ready && !res.error; i++) {
    await new Promise((ok) => setTimeout(ok, 4000));
    res = await post('api/file', { key });
  }
  waitingPc.delete(key);
  if (res.ready) saveAs('api/file?key=' + encodeURIComponent(key), name);
  else toast(res.error || '取り寄せられませんでした。少し待って、もう一度押してください。');
  renderItem();
}

async function askFile(key) {
  await Store.set('file:' + key, undefined);
  await Store.change('sync', (doc) => ({ ...Store.merge(doc, {}), files: { ...doc?.files, [key]: Date.now() } }));
  renderItem();
  const error = await syncNow();
  toast(error || 'PCに頼みました。PCが起動していれば3〜4分で届き、通知でお知らせします。');
}

async function fileRow(id, f, sync, onFolder) {
  const box = el('div', 'get');
  box.append(el('div', '', f.name));
  const button = (text, act, quiet) => {
    const b = el('button', quiet ? 'quiet' : '', text);
    b.type = 'button';
    b.addEventListener('click', act);
    box.append(b);
    return b;
  };
  if (onFolder) button('フォルダを開く', onFolder, true);
  if (!f.file) return box;
  const key = `${id}:${f.file}`;
  if (PC) {
    const busy = waitingPc.has(key);
    button(busy ? 'LMSから取り寄せています…（1分ほど）' : '保存する', () => saveOnPc(key, f.name)).disabled = busy;
    return box;
  }
  const got = await Store.get('file:' + key);
  if (got?.sha || got?.blob) {
    if (got.view || got.pages) button('見る', () => show('pages-' + key.replace(':', '-')));
    button('保存する', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        const { blob, name } = await receiveFile(key);
        const url = URL.createObjectURL(blob);
        saveAs(url, name);
        setTimeout(() => URL.revokeObjectURL(url), 60e3);
      } catch (err) {
        toast(await expired(key, err));
        renderItem();
      }
      b.disabled = false;
    }, !!(got.view || got.pages));
    // 前のバージョンで受け取ったPDFには画像がない
    if (!('view' in got) && /\.pdf$/i.test(got.name)) button('アプリで見られるように取り寄せ直す', () => askFile(key), true);
    return box;
  }
  const asked = !got && Date.now() - (sync?.files?.[key] || 0) < 12 * 60e3;
  if (got?.error) box.append(el('div', 'state', got.error));
  if (asked) button('PCから届くのを待っています…', () => {}).disabled = true;
  else if (await Store.get('remote')) button('取り寄せる', () => askFile(key));
  else box.append(el('div', 'state', 'スマホに取り寄せるには、PCとつなぐ設定が必要です。'));
  return box;
}

async function renderItem() {
  const id = itemId;
  if (!id) return;
  const [latest, grades, sync] = await Promise.all([Store.get('latest'), Store.get('grades'), Store.get('sync')]);
  const g = (grades || []).find((x) => x.id === id);
  const t = (latest?.tasks || []).find((x) => x.id === id);
  const about = t || g;
  const out = [];
  const card = (title) => {
    const c = el('div', 'item');
    if (title) c.append(el('h3', '', title));
    out.push(c);
    return c;
  };
  if (!about) {
    const box = el('div', 'empty');
    box.append(el('b', '', 'この課題の記録はありません'), '次の確認が終わると表示されます。');
    $('item').replaceChildren(box);
    return;
  }
  const top = card();
  top.append(el('div', 'meta', [about.course, about.lesson].filter(Boolean).join(' ')), el('h2', '', about.title),
    el('div', 'meta', [about.kind, t?.due && `${dueText(new Date(t.due))} まで`].filter(Boolean).join('・')));

  const row = (dl, name, value) => {
    const dd = el('dd');
    dd.append(...(Array.isArray(value) ? value : [value || el('span', 'none', 'なし')]));
    dl.append(el('dt', '', name), dd);
  };
  const when = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${hm(d)}`; };
  const sent = card('提出した内容');
  if (t && !t.submitted) {
    sent.append(el('p', '', `まだ提出していません（LMSの状況：${t.status}）。`));
  } else if (g?.sent) {
    const dl = el('dl');
    if (g.sent.at) row(dl, '提出日時', when(g.sent.at));
    const files = await Promise.all(g.sent.files.map((f) => fileRow(id, f, sync)));
    row(dl, 'ファイル', files.length ? files : null);
    if (g.sent.text) row(dl, '回答', g.sent.text);
    row(dl, 'コメント', g.sent.comment);
    sent.append(dl);
  } else if (id.startsWith('REP')) {
    sent.append(el('p', '', '提出済みです。中身は次の確認で読み取ります。'));
  } else {
    sent.append(el('p', '', `${id.startsWith('TES') ? '受験' : '回答'}済みです${g?.at ? `（${when(g.at)}）` : ''}。自分の回答はLMSで確認してください。`));
  }

  if (g && !g.open && (!t || t.submitted)) {
    const c = card('評価');
    const waiting = !g.score && !g.pass && g.publish;
    const publish = waiting && new Date(g.publish);
    c.append(el('div', 'score', waiting ? '結果待ち' : g.score || g.pass || '評価済'));
    c.append(el('div', 'meta', [publish && (publish > new Date() ? `${dueText(publish)} に公開` : '次の確認で結果を読みます'),
      g.rate && `得点率 ${g.rate}%`, g.score && g.pass, id.startsWith('REP') && g.at && `${when(g.at)} 評価`].filter(Boolean).join('・')));
    const dl = el('dl');
    dl.style.marginTop = '12px';
    if (id.startsWith('REP')) {
      row(dl, 'コメント', g.comment);
      const files = await Promise.all((g.files || []).map((f, index) => fileRow(id, f, sync, PC && f.folder && (async () => {
        const { error } = await post('api/open', { at: id, index });
        if (error) toast(error);
      }))));
      row(dl, '添削', files.length ? files : null);
    }
    if (g.wrong?.length) row(dl, '正解でない問題', g.wrong.map((w) => `${w.no}(${w.got || '-'}/${w.max}点)`).join('、'));
    if (dl.children.length) c.append(dl);
  }
  if (id === itemId) $('item').replaceChildren(...out);
}

function recordRow(g) {
  const time = g.sent?.at || g.at;
  const d = time && new Date(time);
  const files = g.sent?.files.length;
  const wait = !g.score && !g.pass && g.publish;
  const li = el('li', 'sent-row');
  li.append(describe({ course: '', lesson: g.lesson, title: g.title,
    kind: [d && `${d.getMonth() + 1}/${d.getDate()} ${g.sent ? '提出' : '実施'}`, files && `ファイル${files}件`,
      g.score || g.pass || (wait ? '結果待ち' : g.sent && (g.open ? '未評価' : '評価済'))].filter(Boolean).join('・') },
  () => openItem(g.id)));
  return li;
}

async function renderSent() {
  const all = await sentRecords();
  if (!all.some((g) => courseKey(g) === sentCourse)) sentCourse = '';
  const list = all.filter((g) => !sentCourse || courseKey(g) === sentCourse);
  const root = $('sent-list');
  root.replaceChildren();
  if (!list.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだ記録がありません'), '次の確認が終わると、提出したものが科目ごとに並びます。');
    root.append(box);
    return;
  }
  for (const [name, items] of byCourse(list, await currentCourses())) {
    const box = el('div', 'group');
    const h = el('h2', '', name);
    h.append(el('span', '', `${items.length}件`));
    const ul = el('ul', 'list');
    ul.append(...items.map(recordRow));
    box.append(h, ul);
    root.append(box);
  }
}

async function renderGrades() {
  const grades = ((await Store.get('grades')) || []).filter((g) => !g.open);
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
      if (newest) row.querySelector('.meta').textContent = [x.course, x.lesson].filter(Boolean).join(' ');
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
  for (const [name, list] of byCourse(grades.filter((g) => !recent.includes(g)), await currentCourses())) add(name, list);
}

const currentCourses = async () => (await Store.get('latest'))?.courses || [];

// 科目の番号でまとめる。同じ番号なら、名前が変わっても1つになる。いまない科目は後ろに置く
function byCourse(list, courses) {
  const groups = new Map();
  for (const g of list) {
    const key = courseKey(g);
    if (!groups.has(key)) groups.set(key, [g.course, []]);
    groups.get(key)[1].push(g);
  }
  const old = (key) => courses.length > 0 && !courses.some((c) => c.id === key);
  return [...groups].sort(([a], [b]) => old(a) - old(b)).map(([, group]) => group);
}

// --- 科目の選択 ---
let courseId = '';
let sentCourse = ''; // 「提出したもの」で選んでいる科目。空ならすべて
const courseKey = (g) => g.cid || g.course;
const sentTime = (g) => g.sent?.at || g.at || '';
// 新しい順
const sentRecords = async () => ((await Store.get('grades')) || []).filter((g) => g.sent || (g.id.startsWith('TES') && g.at))
  .sort((a, b) => (sentTime(a) < sentTime(b) ? 1 : -1));

async function renderCourses() {
  let courses = await currentCourses();
  const records = await sentRecords();
  const inSent = !$('view-sent').hidden;
  if (inSent) { // 提出したものがある科目だけを並べ、画面を移らずに絞り込む
    courses = byCourse(records, courses).map(([name, items]) => ({ id: courseKey(items[0]), name }));
    if (courses.length) courses.unshift({ id: '', name: 'すべて' });
  }
  const root = $('courses');
  const inCourse = !$('view-course').hidden;
  root.dataset.any = courses.length ? '1' : '';
  root.hidden = !courses.length || !(inCourse || inSent || ['tasks', 'grades', 'news'].some((v) => !$('view-' + v).hidden));
  const left = root.scrollLeft;
  root.replaceChildren(...courses.map((c) => {
    const b = el('button', '', c.name);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(inSent ? c.id === sentCourse : inCourse && c.id === courseId));
    b.addEventListener('click', () => {
      if (!inSent) return show('course-' + c.id);
      sentCourse = c.id;
      renderCourses();
      renderSent();
      scrollTo(0, 0);
    });
    return b;
  }));
  root.scrollLeft = left;
  // 選んでいる科目が横に隠れていたら、見える位置まで動かす
  const on = root.querySelector('[aria-pressed="true"]');
  if (on) {
    const [a, b] = [on.getBoundingClientRect(), root.getBoundingClientRect()];
    if (a.left < b.left || a.right > b.right) root.scrollLeft += a.left - b.left - 16;
  }
}

async function renderCourse() {
  if ($('view-course').hidden) return;
  const [latest, grades, sync] = await Promise.all([Store.get('latest'), Store.get('grades'), Store.get('sync')]);
  if ($('view-course').hidden) return; // 読んでいる間に別の画面へ移った
  const id = courseId;
  const root = $('course');
  const marks = sync?.marks || {};
  const now = new Date();
  const name = latest?.courses?.find((c) => c.id === id)?.name || (grades || []).find((g) => g.cid === id)?.course;
  document.querySelector('h1').textContent = name || '科目';
  root.replaceChildren();
  const add = (title, rows) => {
    if (!rows.length) return;
    const box = el('div', 'group');
    const h = el('h2', '', title);
    h.append(el('span', '', `${rows.length}件`));
    const ul = el('ul', 'list');
    ul.append(...rows);
    box.append(h, ul);
    root.append(box);
  };
  const tasks = (latest?.tasks || []).filter((t) => t.cid === id && !(t.due && new Date(t.due) <= now) && marks[t.id]?.s !== 'hidden');
  add('まだ出していない課題', tasks.filter((t) => !t.submitted).map((t) => taskRow(t, now, marks)));
  const time = (g) => g.sent?.at || g.at || '';
  add('提出したもの・評価', (grades || []).filter((g) => g.cid === id && (g.sent || g.at || g.score))
    .sort((a, b) => (time(a) < time(b) ? 1 : -1)).map(recordRow));
  if (!root.children.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', '課題も提出したものもありません'), '新しい課題が出ると、ここに並びます。');
    root.append(box);
  }
}

// 文中のURLを押せるようにする
function linked(text) {
  const out = [];
  let from = 0;
  for (const m of text.matchAll(/https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+/g)) {
    let url = m[0].replace(/[.,;:!?')\]]+$/, '');
    if ((url.match(/\(/g) || []).length > (url.match(/\)/g) || []).length && m[0][url.length] === ')') url += ')';
    const a = el('a', '', url);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    out.push(text.slice(from, m.index), a);
    from = m.index + url.length;
  }
  return [...out, text.slice(from)];
}

const openNotices = new Set(); // 開いている本文。描き直しても閉じないように覚えておく
function noticeBody(key, notice) {
  const box = el('div', 'info-body');
  const body = el('div', 'body');
  const fold = el('button', 'fold');
  fold.type = 'button';
  const files = el('div', 'files');
  if (notice.files.length) {
    const lms = el('a', '', 'LMSを開く');
    Object.assign(lms, { href: 'https://lms.ynu.ac.jp/', target: '_blank', rel: 'noopener noreferrer' });
    files.append(`添付ファイル：${notice.files.join('、')}　`, lms);
  }
  const long = notice.text.length > 90 || notice.text.split('\n').length > 3; // 短い本文は初めから全部見せる
  const draw = () => {
    const open = !long || openNotices.has(key);
    // 閉じているときは空行を詰めて、少しでも中身が見えるようにする
    body.replaceChildren(...linked((open ? notice.text : notice.text.replace(/\n+/g, '\n')) || '（本文はありません）'));
    body.classList.toggle('short', !open);
    files.hidden = !open || !notice.files.length;
    fold.textContent = open ? '閉じる' : `本文をすべて読む${notice.files.length ? '（添付ファイルあり）' : ''}`;
    fold.setAttribute('aria-expanded', String(open));
  };
  fold.hidden = !long;
  fold.addEventListener('click', () => {
    if (!openNotices.delete(key)) openNotices.add(key);
    draw();
    if (!openNotices.has(key) && box.getBoundingClientRect().top < 0) box.previousElementSibling.scrollIntoView();
  });
  draw();
  box.append(el('div', 'meta', [notice.course, notice.sender].filter((x, i, all) => x && all.indexOf(x) === i).join('・')), body, files, fold);
  return box;
}

async function renderNews() {
  const news = (await Store.get('news')) || [];
  const root = $('news');
  root.replaceChildren();
  if (!news.length) {
    const box = el('div', 'empty');
    box.append(el('b', '', 'まだお知らせはありません'), '新しい課題や資料、提出の反映、評価、テストの結果がここに残ります。');
    root.append(box);
  }
  for (const n of news) {
    const card = el('article', 'news');
    const d = new Date(n.at);
    card.append(el('time', '', `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${hm(d)}`));
    n.lines.forEach((line, i) => {
      const head = line.match(/^【(.+)】$/);
      card.append(head ? el('h3', '', head[1]) : el('p', '', line.replace(/^・/, '')));
      const notice = n.notices?.find((x) => x.n === i);
      if (notice) card.append(noticeBody(`${n.at}/${i}`, notice));
    });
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

function show(target) {
  const id = target.match(/^item-([A-Z]{3}\d+)$/)?.[1];
  const file = target.match(/^pages-(REP\d+)-(FIL\d+)$/);
  const course = target.match(/^course-(\w+)$/)?.[1];
  let view = id ? 'item' : file ? 'pages' : course ? 'course' : target;
  if (!TITLES[view] || (view === 'item' && !id) || (view === 'pages' && !file) || (view === 'course' && !course)) view = target = 'tasks';
  if (file) renderPages(`${file[1]}:${file[2]}`); else clearPages();
  if (id) {
    if (id !== itemId) $('item').replaceChildren();
    itemId = id;
    renderItem();
  }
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
  if (course) courseId = course;
  renderCourses();
  renderCourse();
  if (view === 'times') openTimes();
  if (location.hash.slice(1) !== target) {
    // 一覧から中身を開いたときは、戻るボタンで元の一覧に戻れるようにする
    const swap = !sub || (course && location.hash.startsWith('#course-')); // 科目から科目へ移っても、戻る先は元の一覧
    history[swap ? 'replaceState' : 'pushState'](sub && swap ? history.state : { inside: sub }, '', '#' + target);
  }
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
$('back').addEventListener('click', () => (history.state?.inside ? history.back() : show('tasks')));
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
const render = () => Promise.all([renderTasks(), renderNews(), renderGrades(), renderSent(), renderItem(), renderCourses(), renderCourse(), renderHidden()]);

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
    await pullData();
    await render();
    if (!$('view-times').hidden) await timeState(error);
  }
}

// 一覧はGitHubに暗号化して置いてあるものを読む。鍵は、このスマホの通知の登録に入っている秘密の値から作る
let pulling;
function pullData() {
  pulling ||= pullOnce().catch(() => {}).finally(() => { pulling = null; });
  return pulling;
}

async function pullOnce() {
  const [remote, sync, seen] = await Promise.all([Store.get('remote'), Store.get('sync'), Store.get('dataSeen')]);
  if (PC || !remote) return;
  if (!seen && Date.now() - (sync?.pull || 0) > 10 * 60e3) {
    await Store.change('sync', (doc) => ({ ...Store.merge(doc, {}), pull: Date.now() }));
    await syncNow();
    return;
  }
  if (!sync?.data || sync.data === seen) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  const auth = (await reg?.pushManager.getSubscription())?.getKey('auth');
  if (!auth) return;
  const res = await fetch(`https://api.github.com/repos/${remote.repo}/contents/data.bin?ref=app-data`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${remote.token}`, Accept: 'application/vnd.github.raw+json' },
  });
  if (!res.ok) return;
  const body = new Uint8Array(await res.arrayBuffer());
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', auth, 'HKDF', false, ['deriveKey']);
  const secret = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('lms-checker data') },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.slice(0, 12), additionalData: enc.encode('data') }, secret, body.slice(12));
  const data = JSON.parse(new TextDecoder().decode(plain));
  if (data.stamp !== seen) await Store.saveData(data);
}

// LMSからは「提出した」という知らせが来ない。アプリを開いたときと、LMSの画面から戻ったときに確認を頼む
const CHECK_GAP = 5 * 60e3;
let checkingUntil = 0;
let wentToLms = false;

async function askCheck(force) {
  if (!PC && !await Store.get('remote')) return '';
  const [sync, latest] = await Promise.all([Store.get('sync'), Store.get('latest')]);
  const last = Math.max(sync?.last || 0, sync?.request || 0, latest ? +new Date(latest.at) : 0);
  if (!force && Date.now() - last < CHECK_GAP) return '';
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
    if (PC) await loadPc(); else { await syncNow(); await pullData(); }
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
      refresh();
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
  await pullData(); // 初回は、通知の準備ができてから読めるようになる
  await render();
})();
