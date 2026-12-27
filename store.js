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

  // PCから届いた圧縮データを読み取って保存し、内容を返す
  async function receive(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const msg = JSON.parse(await new Response(stream).text());
    const latest = await get('latest');
    // 確認に失敗したという知らせでは、前回の課題一覧を消さない
    if (!msg.problem && (!latest || latest.at <= msg.at)) {
      await set('latest', { at: msg.at, tasks: msg.tasks, omitted: msg.omitted || 0 });
    }
    if (msg.lines.length) {
      const news = (await get('news')) || [];
      if (!news.some((n) => n.at === msg.at)) {
        news.push({ at: msg.at, lines: msg.lines });
        news.sort((a, b) => (a.at < b.at ? 1 : -1));
        await set('news', news.slice(0, 50));
      }
    }
    return msg;
  }
  return { get, set, receive };
})();
