// しおりの形の決まり。保存と読み込みの両方で、決まった項目だけを通す。
export const ID = /^[a-z0-9-]{1,64}$/;
export const PHOTO = /^[a-f0-9]{32}\.(jpg|png|webp|gif)$/;

export function cleanTrip(t) {
  const bad = (msg = 'しおりの形式が正しくありません') => { throw Object.assign(new Error(msg), { status: 400 }); };
  const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : bad());
  const arr = (v) => (Array.isArray(v) && v.length <= 500 ? v : bad());
  if (!t || typeof t !== 'object') bad();
  return {
    title: str(t.title, 300), theme: ['pink', 'yellow', 'blue'].includes(t.theme) ? t.theme : 'pink',
    summaries: arr(t.summaries).map((s) => ({ title: str(s?.title, 300), body: str(s?.body, 10000) })),
    days: arr(t.days).map((d) => ({ date: str(d?.date, 10), items: arr(d?.items).map((i) => ({
      time: str(i?.time, 5), title: str(i?.title, 300), body: str(i?.body, 10000),
      photos: arr(i?.photos).map((p) => (PHOTO.test(p) ? p : bad('写真の名前が正しくありません'))),
    })) })),
  };
}
