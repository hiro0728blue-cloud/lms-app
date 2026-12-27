// 画面(app.js)と通知の受信(sw.js)の両方から使う保存処理。データはこの端末の中だけに置く。
const Store = (() => {
  let opening;
  const open = () => opening ||= new Promise((ok, ng) => {
    const r = indexedDB.open('lms-checker', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opening = null; ng(r.error); };
  });
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((ok, ng) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => ng(tx.error);
    });
  };
  const get = (key) => run('readonly', (s) => s.get(key));
  const set = (key, value) => run('readwrite', (s) => s.put(value, key));

  // 読んで書き戻すまでを1つの処理にする(通知が続けて届いても、内容が失われない)
  const change = async (key, fn) => {
    const db = await open();
    return new Promise((ok, ng) => {
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      let result;
      const req = store.get(key);
      req.onsuccess = () => { result = fn(req.result); store.put(result, key); };
      tx.oncomplete = () => ok(result);
      tx.onerror = tx.onabort = () => ng(tx.error);
    });
  };

  // スマホとPCで共有する設定。項目ごとに新しい方を採用する(PC側の sync.py と同じ規則)
  const DEFAULT_TIMES = { value: ['08:00', '18:00'], at: 0 };
  function merge(a, b) {
    const out = { v: 1, marks: { ...a?.marks } };
    for (const k of ['times', 'applied']) {
      const [x, y] = [a?.[k] || DEFAULT_TIMES, b?.[k] || DEFAULT_TIMES];
      out[k] = y.at > x.at ? y : x;
    }
    for (const k of ['request', 'checked', 'last', 'want', 'subs', 'pull', 'data']) out[k] = Math.max(a?.[k] || 0, b?.[k] || 0);
    out.files = { ...a?.files };
    for (const [k, at] of Object.entries(b?.files || {})) out.files[k] = Math.max(out.files[k] || 0, at);
    for (const [id, m] of Object.entries(b?.marks || {})) {
      if (!out.marks[id] || m.at > out.marks[id].at) out.marks[id] = m;
    }
    return out;
  }

  // PCから届いたデータを読み取る。普段はJSONのまま、入りきらないときだけ圧縮されて届く
  async function decode(bytes) {
    if (new Uint8Array(bytes)[0] === 0x7b) return JSON.parse(new TextDecoder().decode(bytes));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return JSON.parse(await new Response(stream).text());
  }

  async function save(msg) {
    if (msg.remote) await set('remote', msg.remote);
    if (msg.file) { // 頼んだファイルの受け取り方。更新の履歴には残さない
      await set('file:' + msg.file.key, { ...msg.file, at: Date.now() });
      return;
    }
    if (msg.grades) {
      await change('grades', (old = []) => {
        const all = new Map(old.map((g) => [g.id, g]));
        for (const g of msg.grades) all.set(g.id, g);
        return [...all.values()].sort((a, b) => ((a.at || '') < (b.at || '') ? 1 : -1));
      });
    }
    // 確認に失敗したという知らせでは、前回の課題一覧を消さない
    if (!msg.problem) {
      let tasks = msg.tasks;
      if (msg.parts > 1) { // 長い一覧は数通に分かれて届く。そろってから入れ替える
        const box = await change('parts', (old) => {
          const got = old?.at === msg.at ? old.got : {};
          return { at: msg.at, got: { ...got, [msg.part]: msg.tasks } };
        });
        const got = Object.values(box.got);
        tasks = got.length === msg.parts ? Array.from({ length: msg.parts }, (_, i) => box.got[i]).flat() : null;
      }
      if (tasks) await change('latest', (old) => (old && old.at > msg.at ? old : { at: msg.at, tasks }));
    }
    if (msg.lines.length) {
      await change('news', (news = []) => (news.some((n) => n.at === msg.at) ? news
        : [...news, { at: msg.at, lines: msg.lines }].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 50)));
    }
  }
  // GitHubから受け取った、課題・評価・お知らせの一覧
  async function saveData(data) {
    await set('latest', { at: data.at, tasks: data.tasks, courses: data.courses });
    await set('grades', data.grades);
    await change('news', (mine = []) => {
      const all = new Map([...mine, ...data.news].map((n) => [n.at, n]));
      return [...all.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 80);
    });
    await set('dataSeen', data.stamp);
  }
  return { saveData, get, set, change, merge, decode, save };
})();
