// GitHubの非公開リポジトリとのやりとり。
// trips/<id>.json がしおり、photos/<内容から決まる名前>.jpg が写真。一度読んだものは端末にも残し、圏外で使う。
import { cleanTrip, ID, PHOTO } from './model.js';

const KEY = 'shiori-key';
const fail = (message, status, extra) => Object.assign(new Error(message), { status, ...extra });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const content = (t) => JSON.stringify(cleanTrip(t));

// 端末内の控え（IndexedDB）。使えない端末でも、控えなしで動くようにする
export function deviceCache() {
  let db;
  const open = () => (db ??= new Promise((ok, ng) => {
    const r = indexedDB.open('shiori', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  }));
  const run = async (mode, fn) => {
    try {
      const tx = (await open()).transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      return await new Promise((ok, ng) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => ng(tx.error); });
    } catch (e) { console.warn('端末内の控えを使えません', e); return undefined; }
  };
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)),
    del: (k) => run('readwrite', (s) => s.delete(k)),
    keys: async () => (await run('readonly', (s) => s.getAllKeys())) ?? [],
    clear: () => run('readwrite', (s) => s.clear()),
  };
}

export function githubStore({ owner, repo, branch, api, cache, keys, grace = 10000, fetch: send = (...a) => fetch(...a) }) {
  const base = `${api}/repos/${owner}/${repo}`;
  const recent = new Map(); // 直前に保存・削除したもの。GitHubの一覧への反映が遅れたときに補う
  const newIds = new WeakMap(); // 新規保存をやり直しても、同じしおりが2件できないようにする
  const urls = new Map(); // 写真の名前 → 画面で使うURL
  let photoShas = new Map();
  let offline = false;

  async function request(path, { method = 'GET', body, raw = false, key = keys.getItem(KEY), timeout = 12000 } = {}) {
    let res;
    try {
      res = await send(base + path, {
        method, cache: 'no-store', signal: AbortSignal.timeout(timeout), body: body && JSON.stringify(body),
        headers: { Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28',
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
      });
      if (res.ok) return raw ? await res.arrayBuffer() : await res.json();
    } catch { throw fail('通信できませんでした。電波の良い場所でもう一度お試しください。', 0); }
    if (res.status === 401) throw fail('キーが無効か、期限が切れています。新しいキーを登録してください。', 401);
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw fail('短時間に使いすぎたため、GitHubが一時的に止めています。しばらく待ってからお試しください。', 429);
    if (res.status === 403) throw fail('このキーでは操作できません。Contents の権限が Read and write か確認してください。', 403);
    if (res.status >= 500) throw fail('GitHub側で問題が起きています。しばらく待ってからお試しください。', res.status);
    throw fail(res.status === 404 ? '見つかりませんでした' : '保存できませんでした', res.status);
  }

  const parse = (id, text) => {
    const t = JSON.parse(text);
    return { ...cleanTrip(t), id, source: t.source, createdAt: t.createdAt, updatedAt: t.updatedAt, rev: t.rev };
  };

  // 保存場所にあるファイルの一覧。圏外なら前回の一覧を使う
  async function files() {
    let list;
    try {
      const tree = await request(`/git/trees/${branch}?recursive=1`);
      if (tree.truncated) throw fail('ファイルが多すぎて一覧を読めません', 500);
      list = tree.tree.filter((f) => f.type === 'blob').map((f) => ({ path: f.path, sha: f.sha }));
      offline = false;
      await cache.set('files', list);
      const live = new Set(list.map((f) => 'trip:' + f.sha)); // 古い版の控えは片付ける
      for (const k of await cache.keys()) if (k.startsWith('trip:') && !live.has(k)) await cache.del(k);
    } catch (e) {
      if (e.status !== 0 && !(e.status >= 500)) throw e;
      list = await cache.get('files');
      if (!list) throw e;
      offline = true;
    }
    photoShas = new Map(list.filter((f) => f.path.startsWith('photos/')).map((f) => [f.path.slice(7), f.sha]));
    return list.flatMap((f) => {
      const id = /^trips\/(.+)\.json$/.exec(f.path)?.[1];
      return id && ID.test(id) ? [{ id, sha: f.sha }] : [];
    });
  }

  async function readTrip({ id, sha }) {
    let text = await cache.get('trip:' + sha);
    if (text === undefined) {
      text = new TextDecoder().decode(await request('/git/blobs/' + sha, { raw: true }));
      await cache.set('trip:' + sha, text);
    }
    return parse(id, text);
  }

  const justNow = (id) => { const r = recent.get(id); return r && Date.now() - r.at < grace ? r : null; };
  const newer = (id, trip) => { // GitHubから読んだ内容より、直前に保存した内容が新しければそちらを使う
    const r = justNow(id);
    if (!r) return trip;
    return r.trip && trip && trip.rev >= r.trip.rev ? trip : r.trip;
  };

  async function current(id) {
    const f = await request(`/contents/trips/${id}.json?ref=${branch}`);
    return { sha: f.sha, trip: parse(id, fromBase64(f.content)) };
  }

  // 1件保存する。ほかのファイルの保存と重なっただけなら、少し待ってやり直す
  async function put(path, message, base64, sha) {
    for (let n = 0; ; n++) {
      try {
        return await request('/contents/' + path, { method: 'PUT', timeout: 60000, body: { message, branch, content: base64, ...(sha && { sha }) } });
      } catch (e) {
        if (e.status !== 409 || n >= 3) throw e;
        if (sha && (await current(path.slice(6, -5))).sha !== sha) throw e;
        await wait(300 * (n + 1) + Math.random() * 300);
      }
    }
  }

  async function writeTrip(trip, message, sha) {
    const text = JSON.stringify(trip, null, 2);
    const r = await put(`trips/${trip.id}.json`, message, toBase64(new TextEncoder().encode(text)), sha);
    await cache.set('trip:' + r.content.sha, text);
    recent.set(trip.id, { trip, at: Date.now() });
    return structuredClone(trip);
  }

  async function photoUrl(name) {
    if (urls.has(name)) return urls.get(name);
    if (!PHOTO.test(name)) throw fail('写真の名前が正しくありません', 400);
    let data = await cache.get('photo:' + name);
    if (data === undefined) {
      if (!photoShas.has(name)) await files();
      const sha = photoShas.get(name);
      if (!sha) throw fail('写真が見つかりません', 404);
      data = await request('/git/blobs/' + sha, { raw: true, timeout: 60000 });
      await cache.set('photo:' + name, data);
    }
    const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[name.split('.')[1]];
    urls.set(name, URL.createObjectURL(new Blob([data], { type })));
    return urls.get(name);
  }

  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

  return {
    remote: true,
    isOffline: () => offline,
    hasKey: () => Boolean(keys.getItem(KEY)),
    async setKey(value) {
      const key = value.trim();
      if (!/^github_pat_\w+$/.test(key)) throw fail('「github_pat_」で始まるキーを貼り付けてください', 400);
      let info;
      try { info = await request('', { key }); }
      catch (e) { throw e.status === 404 ? fail(`このキーでは保存場所（${repo}）を開けません。対象のリポジトリを確認してください。`, 404) : e; }
      if (!info.private) throw fail('保存場所が非公開になっていないため、登録を中止しました', 400);
      await request(`/git/trees/${branch}`, { key });
      keys.setItem(KEY, key);
    },
    async forget() {
      keys.removeItem(KEY);
      recent.clear();
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
      await cache.clear();
    },

    async list() {
      const found = await files();
      const trips = (await Promise.all(found.map(async (f) => newer(f.id, await readTrip(f).catch((e) => {
        if (offline) return null; // 圏外で、まだ読んだことのないしおり
        throw e;
      }))))).filter(Boolean);
      for (const [id, r] of recent) if (justNow(id) && r.trip && !trips.some((t) => t.id === id)) trips.push(r.trip);
      return structuredClone(trips);
    },
    async get(id) {
      const f = (await files()).find((x) => x.id === id);
      const trip = newer(id, f ? await readTrip(f) : null);
      if (!trip) throw fail('しおりが見つかりません', 404);
      return structuredClone(trip);
    },
    async create(input) {
      const now = new Date().toISOString();
      const id = newIds.get(input) ?? `${now.slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
      newIds.set(input, id);
      const trip = { id, ...cleanTrip(input), createdAt: now, updatedAt: now, rev: 1 };
      try { return await writeTrip(trip, 'しおりを作成'); }
      catch (e) {
        if (e.status !== 422) throw e; // 422: 前回の保存が実は届いていた
        return writeTrip(trip, 'しおりを作成', (await current(id)).sha);
      }
    },
    async update(input) {
      const conflict = (cur) => fail('ほかの画面で先に更新されています', 409, { current: cur });
      const cur = await current(input.id);
      if (cur.trip.rev !== input.rev) {
        // 前回の保存が届いていて、返事だけ受け取れなかった場合は成功とみなす
        if (cur.trip.rev === input.rev + 1 && content(cur.trip) === content(input)) return cur.trip;
        throw conflict(cur.trip);
      }
      const trip = { ...cur.trip, ...cleanTrip(input), updatedAt: new Date().toISOString(), rev: cur.trip.rev + 1 };
      try { return await writeTrip(trip, 'しおりを更新', cur.sha); }
      catch (e) { throw e.status === 409 ? conflict((await current(input.id)).trip) : e; }
    },
    // 消した後も、GitHubの履歴から戻せる
    async remove(id) {
      for (let n = 0; ; n++) {
        try {
          const { sha } = await current(id);
          await request(`/contents/trips/${id}.json`, { method: 'DELETE', body: { message: 'しおりを削除', branch, sha } });
          break;
        } catch (e) {
          if (e.status !== 409 || n >= 3) throw e;
          await wait(300 * (n + 1));
        }
      }
      recent.set(id, { trip: null, at: Date.now() });
    },

    async addPhoto(blob) {
      const data = await blob.arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      const name = [...hash.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('') + '.jpg';
      try { await put('photos/' + name, '写真を追加', toBase64(new Uint8Array(data))); }
      catch (e) { if (e.status !== 422) throw e; } // 422: 同じ写真がすでにある
      await cache.set('photo:' + name, data);
      return name;
    },
    // 写真は鍵を使って読むため、先に枠だけ出し、読めたものから差し替える
    photoSrc: (name) => urls.get(name) ?? `${BLANK}#${name}`,
    async showPhotos(root) {
      await Promise.all([...root.querySelectorAll(`img[src^="${BLANK}#"]`)].map(async (img) => {
        try { img.src = await photoUrl(img.getAttribute('src').split('#')[1]); }
        catch (e) { console.warn(e); img.alt = '写真を読み込めませんでした'; img.removeAttribute('src'); }
      }));
    },
  };
}
