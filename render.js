// しおりの表示部品。アプリ（ブラウザ）と保存版HTMLの作成（Node）の両方で使う。

export const THEMES = ['pink', 'yellow', 'blue'];
export const THEME_NAMES = { pink: 'ピンク', yellow: '黄', blue: '青' };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const URL_RE = /https?:\/\/[^\s<>"'　、。「」（）]+/g;

// 文章を安全なHTMLにし、URLだけをリンクにする
export function richText(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  let out = '';
  let pos = 0;
  for (const m of src.matchAll(URL_RE)) {
    const url = m[0];
    const label = url.length > 42 ? url.slice(0, 42) + '…' : url;
    out += esc(src.slice(pos, m.index));
    out += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    pos = m.index + url.length;
  }
  return (out + esc(src.slice(pos))).replace(/\n/g, '<br>');
}

// 日付は "YYYY-MM-DD" の文字列で扱い、計算はUTCで行う（時差によるずれを防ぐ）
const toUtc = (d) => new Date(d + 'T00:00:00Z');
export const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(toUtc(d));
export function addDays(d, n) {
  const t = toUtc(d);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
export const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000);
export function dateParts(d) {
  const t = toUtc(d);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), w: '日月火水木金土'[t.getUTCDay()] };
}

const bag = `<svg class="bag" viewBox="0 0 64 56" aria-hidden="true"><path d="M23 14V8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6" fill="none" stroke="currentColor" stroke-width="4"/><rect x="5" y="14" width="54" height="38" rx="7" fill="currentColor"/><path d="M18 14v38M46 14v38" stroke="var(--head)" stroke-width="3"/></svg>`;

export function headerArt(theme) {
  const edge = theme === 'yellow'
    ? `<svg class="edge" viewBox="0 0 640 16" preserveAspectRatio="none" aria-hidden="true">${Array.from({ length: 32 }, (_, i) =>
        `<path d="M${i * 20} 16l10-14 10 14z" fill="${['#e8658f', '#5bb8d8', '#c9d64a', '#f0a545', '#9a78c2'][i % 5]}"/>`).join('')}</svg>`
    : `<svg class="edge" viewBox="0 0 640 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 9C70 0 130 15 210 8S350 3 430 9s140 4 210-2v9H0z" fill="#fff"/></svg>`;
  return bag + edge;
}

const pin = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.500a2.500 2.500 0 0 1 0 5z" fill="currentColor"/></svg>`;
const clock = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.200"/><path d="M12 7v5.500l3.500 2" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/></svg>`;

// しおり本体のHTML。photoSrc は写真の名前を画像の場所に変える関数
export function renderTrip(trip, photoSrc) {
  const theme = THEMES.includes(trip.theme) ? trip.theme : 'pink';
  const summaries = trip.summaries.filter((s) => s.title || s.body).map((s) => `
    <section class="sum"><h3>${esc(s.title)}</h3><div class="sum-body">${richText(s.body)}</div></section>`).join('');
  const days = trip.days.map((day, i) => {
    const p = isDate(day.date) ? dateParts(day.date) : null;
    const items = day.items.map((it) => `
      <li class="stop"><div class="card">
        <div class="stop-title">${it.time ? `<span>${clock}${esc(it.time)}</span>` : ''}<span>${pin}${esc(it.title)}</span></div>
        ${it.body ? `<div class="stop-body">${richText(it.body)}</div>` : ''}
        ${it.photos?.length ? `<div class="photos">${it.photos.map((ph) =>
          `<button type="button" class="photo" aria-label="${esc(it.title)}の写真を拡大"><img src="${esc(photoSrc(ph))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      </div></li>`).join('');
    return `
    <section class="day"><h3 class="day-bar"><span>${p ? `${p.m} / ${p.d} <b class="wd">${p.w}</b>` : '日付未定'}</span><span class="nth">${i + 1}日目</span></h3>
      <ol class="stops">${items}</ol></section>`;
  }).join('');
  return `<article class="sheet theme-${theme}">
    <header class="cover">${headerArt(theme)}<h1>${esc(trip.title || '（無題）')}</h1></header>
    <h2>概要</h2><div class="block">${summaries || '<p class="none">概要はまだありません</p>'}</div>
    <h2>スケジュール</h2><div class="block">${days || '<p class="none">予定はまだありません</p>'}</div>
  </article>`;
}

// 写真を押すと拡大、もう一度押すかEscで戻る（保存版HTMLにも文字列として埋め込む）
export function enableZoom() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.photo');
    const open = document.querySelector('.photo.zoom');
    if (open) open.classList.remove('zoom');
    if (b && b !== open) b.classList.add('zoom');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelector('.photo.zoom')?.classList.remove('zoom');
  });
}
