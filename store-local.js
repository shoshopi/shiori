// PC内のサーバー（server.mjs）とのやりとり。

async function call(method, path, body, type = 'application/json') {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method, body, headers: method === 'GET' ? {} : { 'X-Shiori': '1', 'Content-Type': type },
    });
  } catch {
    throw new Error('保存先につながりません。アプリが起動しているか確認してください。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '処理できませんでした'), { status: res.status, current: data.current });
  return data;
}

export const store = {
  list: () => call('GET', 'trips'),
  get: (id) => call('GET', 'trips/' + encodeURIComponent(id)),
  create: (trip) => call('POST', 'trips', JSON.stringify(trip)),
  update: (trip) => call('PUT', 'trips/' + encodeURIComponent(trip.id), JSON.stringify(trip)),
  remove: (id) => call('DELETE', 'trips/' + encodeURIComponent(id)),
  addPhoto: async (blob) => (await call('POST', 'photos', blob, 'image/jpeg')).name,
  photoSrc: (name) => 'photos/' + name,
};
