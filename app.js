import { store } from './store.js';
import { config } from './config.js';
import { renderTrip, headerArt, enableZoom, esc, addDays, diffDays, dateParts, isDate, THEMES, THEME_NAMES } from './render.js';

const app = document.getElementById('app');
const dlg = document.getElementById('dlg');
let draft = null; // 編集中のしおり
let dirty = false; // 未保存の変更があるか
let currentHash = location.hash;

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOf = (t) => t.days.map((d) => d.date).filter(isDate).sort()[0] || '';
const endOf = (t) => t.days.map((d) => d.date).filter(isDate).sort().at(-1) || '';
const newItem = (time = '10:00') => ({ time, title: '', body: '', photos: [] });
const go = (hash) => { location.hash = hash; };

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 3500);
}

// 確認画面。押されたボタンの値と入力内容を返す（閉じたら value は空）
function ask(html, buttons) {
  dlg.innerHTML = `<form method="dialog">${html}<div class="dlg-btns">${buttons.map(([v, label, cls = '']) =>
    `<button value="${v}" class="btn ${cls}" ${v ? '' : 'formnovalidate'}>${label}</button>`).join('')}</div></form>`;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((done) => dlg.addEventListener('close', () =>
    done({ value: dlg.returnValue, data: new FormData(dlg.querySelector('form')) }), { once: true }));
}

function rangeText(t) {
  const a = startOf(t), b = endOf(t);
  if (!a) return '日付未定';
  const p = dateParts(a), q = dateParts(b);
  return `${p.y}年${p.m}/${p.d}(${p.w})` + (a === b ? '' : `〜${q.m}/${q.d}(${q.w})`);
}

/* ---------- この端末の設定（GitHub保存のときだけ） ---------- */
function showSetup(message = '') {
  const { owner, repo } = config;
  const link = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'shiori', description: '旅のしおり', target_name: owner, expires_in: '365', contents: 'write' });
  document.title = '最初の設定 - 旅のしおり';
  app.innerHTML = `<div class="page setup"><h1>最初の設定</h1>
    ${message ? `<p class="notice">${esc(message)}</p>` : ''}
    <p>しおりは非公開の場所に保存しています。開くためのキーを、この端末に登録してください。</p>
    <form><label>キー<input name="key" type="password" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></label>
      <button class="btn main wide">登録する</button></form>
    <h2>キーの作り方</h2>
    <ol><li><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">GitHubのキー作成画面</a>を開く（${esc(owner)} でログイン）</li>
      <li>Token name を、端末が分かる名前にする（例: shiori-iphone）</li>
      <li>Repository access で「Only select repositories」を選び、<b>${esc(repo)}</b> だけを選ぶ</li>
      <li>Permissions の Contents が「Read and write」になっているか確かめる</li>
      <li>「Generate token」を押し、出てきたキーをコピーして上の欄に貼る</li></ol>
    <p class="hint2">キーは端末ごとに分けてください。なくした端末のキーだけを、GitHubで無効にできます。</p></div>`;
  app.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const button = app.querySelector('form button');
    button.disabled = true;
    guard(async () => { await store.setKey(e.target.elements.key.value); toast('登録しました'); await route(); }).finally(() => { button.disabled = false; });
  };
}

async function forgetKey() {
  const { value } = await ask('<h2>この端末からキーを消しますか？</h2><p>端末に残したしおりと写真も消えます。GitHubに保存したしおりは消えません。</p>', [['', 'やめる'], ['ok', '消す', 'danger']]);
  if (value !== 'ok') return;
  await store.forget();
  await route();
}

const offlineNote = () => (store.isOffline?.() ? '<p class="notice">通信できないため、前回読み込んだ内容を表示しています。</p>' : '');

/* ---------- 一覧 ---------- */
async function showList() {
  const trips = (await store.list()).sort((a, b) => startOf(b).localeCompare(startOf(a)));
  document.title = '旅のしおり';
  app.innerHTML = `<div class="page">
    <header class="top"><h1>旅のしおり</h1><a class="btn main" href="#/new">新しく作る</a></header>
    <input id="q" type="search" placeholder="しおりを探す（場所、宿、予定など）" aria-label="しおりを探す">
    ${offlineNote()}<div id="lists"></div>
    ${store.remote ? '<p class="device"><button type="button" class="linkbtn" id="forget">この端末からキーを消す</button></p>' : ''}</div>`;
  if (store.remote) app.querySelector('#forget').onclick = () => guard(forgetKey);
  const q = app.querySelector('#q');
  const draw = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = trips.filter((t) => {
      const all = [t.title, ...t.summaries.flatMap((s) => [s.title, s.body]), ...t.days.flatMap((d) => d.items.flatMap((i) => [i.title, i.body]))].join('\n').toLowerCase();
      return words.every((w) => all.includes(w));
    });
    const isPast = (t) => endOf(t) && endOf(t) < today();
    const group = (name, list) => list.length ? `<h2>${name}</h2><ul class="trips">${list.map((t) => `
      <li class="theme-${t.theme}"><a href="#/trip/${t.id}"><b>${esc(t.title || '（無題）')}</b><span>${rangeText(t)}　${t.days.length}日間</span></a>
      <button class="btn small" data-copy="${t.id}">複製</button></li>`).join('')}</ul>` : '';
    app.querySelector('#lists').innerHTML = group('これからの旅行', hit.filter((t) => !isPast(t)).reverse()) + group('過去の旅行', hit.filter(isPast))
      || `<p class="empty">${trips.length ? '見つかりませんでした' : 'まだしおりがありません。「新しく作る」から始めてください。'}</p>`;
  };
  q.oninput = draw;
  draw();
  app.querySelector('#lists').onclick = (e) => {
    const id = e.target.dataset.copy;
    if (id) guard(() => duplicate(trips.find((t) => t.id === id)));
  };
}

/* ---------- 表示 ---------- */
async function showTrip(id) {
  const trip = await store.get(id);
  document.title = trip.title || '旅のしおり';
  app.innerHTML = `<nav class="bar"><a href="#/">一覧</a><span></span>
      <button class="btn small" id="copy">複製</button><a class="btn small main" href="#/edit/${trip.id}">編集</a></nav>
    ${offlineNote()}${renderTrip(trip, store.photoSrc)}`;
  store.showPhotos?.(app);
  app.querySelector('#copy').onclick = () => guard(() => duplicate(trip));
}

async function duplicate(trip) {
  const start = startOf(trip);
  const { value, data } = await ask(`<h2>しおりを複製</h2>
    <label>新しいしおり名<input name="title" required maxlength="300" value="${esc(trip.title)}（コピー）"></label>
    <label>新しい出発日<input name="start" type="date" required value="${today()}"></label>
    <p class="hint">2日目以降の日付も自動で合わせます。</p>
    <label class="check"><input name="photos" type="checkbox" checked>写真も引き継ぐ</label>`, [['', 'やめる'], ['ok', '複製する', 'main']]);
  if (value !== 'ok') return;
  const shift = start ? diffDays(start, data.get('start')) : 0;
  const copy = await store.create({
    ...trip, title: data.get('title'),
    days: trip.days.map((d, i) => ({
      date: isDate(d.date) ? addDays(d.date, shift) : addDays(data.get('start'), i),
      items: d.items.map((it) => ({ ...it, photos: data.get('photos') ? it.photos : [] })),
    })),
  });
  toast('複製しました');
  go('#/edit/' + copy.id);
}

/* ---------- 編集 ---------- */
async function showEdit(id) {
  draft = id ? await store.get(id) : {
    title: '', theme: 'pink', summaries: [{ title: '', body: '' }], days: [{ date: today(), items: [newItem()] }],
  };
  dirty = false;
  document.title = id ? '編集：' + draft.title : '新しいしおり';
  drawEdit();
}

function drawEdit() {
  const t = draft;
  const between = (i, j) => `<div class="between"><button type="button" data-act="swap" data-path="${i}.${j}" aria-label="上下の予定を入れ替える" title="上下の予定を入れ替える">↑↓</button>
    <button type="button" data-act="add-item" data-i="${i}" data-j="${j}" aria-label="ここに予定を追加" title="ここに予定を追加">＋追加</button></div>`;
  app.innerHTML = `<nav class="bar"><a href="${t.id ? '#/trip/' + t.id : '#/'}">戻る</a><span id="state">${dirty ? '未保存の変更があります' : ''}</span>
      <button class="btn small main" data-act="save">保存</button></nav>
  <form class="sheet edit theme-${t.theme}" autocomplete="off">
    <header class="cover">
      <button type="button" class="turn" data-act="theme" data-n="-1" aria-label="前の色">‹</button>
      <button type="button" class="turn next" data-act="theme" data-n="1" aria-label="次の色">›</button>
      ${headerArt(t.theme)}
      <input data-path="title" maxlength="300" placeholder="しおり名" aria-label="しおり名" value="${esc(t.title)}">
      <small>色：${THEME_NAMES[t.theme]}</small>
    </header>
    <h2>概要</h2><div class="block">
      ${t.summaries.map((s, i) => `<fieldset><button type="button" class="del" data-act="del-sum" data-i="${i}" aria-label="この概要を削除">削除</button>
        <label>タイトル<input data-path="summaries.${i}.title" maxlength="300" placeholder="タイトル（集合場所）" value="${esc(s.title)}"></label>
        <label>内容<textarea data-path="summaries.${i}.body" maxlength="10000" rows="4" placeholder="内容（東京駅の新幹線改札口で。）">${esc(s.body)}</textarea></label></fieldset>`).join('')}
      <button type="button" class="btn dark wide" data-act="add-sum">概要を追加</button></div>
    <h2>スケジュール</h2><div class="block">
      ${t.days.map((d, i) => `<fieldset class="eday" data-day="${i}">
        <div class="eday-head"><b>${i + 1}日目</b><input type="date" data-path="days.${i}.date" aria-label="${i + 1}日目の日付" value="${esc(d.date)}">
          <button type="button" class="del" data-act="del-day" data-i="${i}" aria-label="${i + 1}日目を削除">削除</button></div>
        ${d.items.map((it, j) => `${j ? between(i, j) : ''}
          <div class="eitem"><div class="eitem-head"><input type="time" data-path="days.${i}.items.${j}.time" aria-label="時刻" value="${esc(it.time)}">
              <button type="button" class="del" data-act="del-item" data-i="${i}" data-j="${j}" aria-label="この予定を削除">削除</button></div>
            <input data-path="days.${i}.items.${j}.title" maxlength="300" placeholder="タイトル" aria-label="予定のタイトル" value="${esc(it.title)}">
            <textarea data-path="days.${i}.items.${j}.body" maxlength="10000" rows="3" placeholder="説明" aria-label="予定の説明">${esc(it.body)}</textarea>
            <div class="ephotos">${it.photos.map((p, k) => `<span><img src="${store.photoSrc(p)}" alt=""><button type="button" data-act="del-photo" data-i="${i}" data-j="${j}" data-k="${k}" aria-label="写真を外す">×</button></span>`).join('')}
              <label class="addphoto">写真を追加<input type="file" accept="image/*" multiple data-photo="${i}.${j}"></label></div>
          </div>`).join('')}
        <button type="button" class="btn dark wide" data-act="add-item" data-i="${i}">予定を追加</button></fieldset>`).join('')}
      <button type="button" class="btn blue wide" data-act="add-day">日付を追加</button></div>
    <div class="block end"><button type="button" class="btn main wide" data-act="save">保存</button>
      ${t.id ? '<button type="button" class="linkbtn" data-act="remove">このしおりを削除</button>' : ''}</div>
  </form>`;
  app.querySelector('form').onsubmit = (e) => e.preventDefault();
  store.showPhotos?.(app);
}

function markDirty() {
  dirty = true;
  const s = document.getElementById('state');
  if (s) s.textContent = '未保存の変更があります';
}

// 画面の位置を保ったまま描き直す
function redraw(focus) {
  markDirty();
  const y = scrollY;
  drawEdit();
  scrollTo(0, y);
  if (focus) app.querySelector(focus)?.focus();
}

app.addEventListener('input', (e) => {
  const path = e.target.dataset.path;
  if (!path || !draft) return;
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], draft)[last] = e.target.value;
  markDirty();
});

app.addEventListener('change', (e) => {
  const at = e.target.dataset.photo;
  if (!at || !e.target.files.length) return;
  const [i, j] = at.split('.').map(Number);
  const item = draft.days[i].items[j]; // 追加中に並べ替えても、同じ予定に入る
  const owner = draft;
  const files = [...e.target.files];
  guard(async () => {
    toast('写真を追加しています…');
    for (const f of files) item.photos.push(await store.addPhoto(await shrink(f)));
    if (draft === owner) redraw();
    toast('写真を追加しました');
  });
});

// 長辺1600pxのJPEGに縮小する。撮影場所などの情報もここで消える
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`「${file.name}」は画像として読めませんでした`); }
  const r = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * r));
  c.height = Math.max(1, Math.round(bmp.height * r));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error('写真を縮小できませんでした'))), 'image/jpeg', 0.82));
}

const hasText = (it) => it.title || it.body || it.photos.length;
async function confirmDelete(what) {
  return (await ask(`<h2>${what}を削除しますか？</h2>`, [['', 'やめる'], ['ok', '削除する', 'danger']])).value === 'ok';
}

const actions = {
  theme: ({ n }) => { draft.theme = THEMES[(THEMES.indexOf(draft.theme) + Number(n) + 3) % 3]; redraw(`[data-act=theme][data-n="${n}"]`); },
  'add-sum': () => { draft.summaries.push({ title: '', body: '' }); redraw(`[data-path="summaries.${draft.summaries.length - 1}.title"]`); },
  'del-sum': async ({ i }) => {
    const s = draft.summaries[i];
    if ((s.title || s.body) && !(await confirmDelete('この概要'))) return;
    draft.summaries.splice(i, 1); redraw();
  },
  'add-day': () => {
    const last = draft.days.at(-1)?.date;
    draft.days.push({ date: isDate(last) ? addDays(last, 1) : today(), items: [newItem()] });
    redraw(`[data-path="days.${draft.days.length - 1}.items.0.title"]`);
  },
  'del-day': async ({ i }) => {
    if (draft.days[i].items.some(hasText) && !(await confirmDelete(`${Number(i) + 1}日目`))) return;
    draft.days.splice(i, 1); redraw();
  },
  // j があればその位置に、なければ最後に追加する。時刻は直前の予定に合わせる
  'add-item': ({ i, j }) => {
    const items = draft.days[i].items;
    const at = j === undefined ? items.length : Number(j);
    items.splice(at, 0, newItem(items[at - 1]?.time || '10:00'));
    redraw(`[data-path="days.${i}.items.${at}.title"]`);
  },
  'del-item': async ({ i, j }) => {
    if (hasText(draft.days[i].items[j]) && !(await confirmDelete('この予定'))) return;
    draft.days[i].items.splice(j, 1); redraw();
  },
  swap: ({ path }) => {
    const [i, j] = path.split('.').map(Number);
    const a = draft.days[i].items;
    [a[j - 1], a[j]] = [a[j], a[j - 1]];
    redraw(`[data-act=swap][data-path="${path}"]`);
  },
  'del-photo': ({ i, j, k }) => { draft.days[i].items[j].photos.splice(k, 1); redraw(); },
  save,
  remove: async () => {
    if (!(await confirmDelete('このしおり'))) return;
    await store.remove(draft.id);
    dirty = false;
    toast('削除しました');
    go('#/');
  },
};

async function save() {
  if (!draft.title.trim()) {
    toast('しおり名を入力してください');
    app.querySelector('[data-path=title]').focus();
    return;
  }
  const buttons = app.querySelectorAll('[data-act=save]');
  buttons.forEach((b) => { b.disabled = true; });
  try {
    let saved;
    try {
      saved = draft.id ? await store.update(draft) : await store.create(draft);
    } catch (e) {
      if (e.status !== 409) throw e;
      const { value } = await ask(`<h2>ほかの画面で先に更新されています</h2><p>上書きを防ぐため、まだ保存していません。</p>`,
        [['', '編集に戻る'], ['latest', '自分の変更を捨てて最新を開く'], ['copy', '別のしおりとして保存', 'main']]);
      if (value === 'copy') saved = await store.create({ ...draft, title: draft.title + '（別の編集）' });
      else if (value === 'latest') saved = e.current;
      else return;
    }
    dirty = false;
    toast('保存しました');
    go('#/trip/' + saved.id);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && draft) guard(() => actions[b.dataset.act](b.dataset));
});

/* ---------- 画面の切り替え ---------- */
async function guard(fn) {
  try { await fn(); } catch (e) { console.error(e); toast(e.message); }
}

async function route() {
  if (dirty && location.hash !== currentHash) {
    const next = location.hash;
    history.replaceState(null, '', currentHash || '#/');
    const { value } = await ask('<h2>保存していない変更があります</h2><p>このまま移動すると、変更は失われます。</p>',
      [['', '編集を続ける', 'main'], ['leave', '保存せずに移動', 'danger']]);
    if (value !== 'leave') return;
    dirty = false;
    history.replaceState(null, '', next);
  }
  currentHash = location.hash;
  draft = null;
  if (store.remote && !store.hasKey()) return showSetup();
  const [, page, id] = location.hash.split('/');
  try {
    if (page === 'trip') await showTrip(id);
    else if (page === 'edit') await showEdit(id);
    else if (page === 'new') await showEdit();
    else await showList();
    scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    if (store.remote && e.status === 401) return showSetup(e.message);
    app.innerHTML = `<div class="page"><p class="empty">${esc(e.message)}</p><p class="empty"><button type="button" class="btn" id="retry">もう一度読み込む</button>　<a href="#/">一覧へ</a></p></div>`;
    app.querySelector('#retry').onclick = route;
  }
}

addEventListener('hashchange', route);
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
enableZoom();
route();
if (store.remote && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
