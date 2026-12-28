// しおりのデータを置く、GitHubの非公開リポジトリ
export const config = {
  owner: 'shoshopi',
  repo: 'shiori-data',
  branch: 'main',
  api: 'https://api.github.com',
  // このPC内のサーバーで開いたときは、PC内のデータを使う
  github: !['localhost', '127.0.0.1'].includes(globalThis.location?.hostname),
};
