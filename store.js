// 保存先の窓口。公開した画面ではGitHub、PC内のサーバーではPC内のデータを使う。
import { config } from './config.js';
import { store as local } from './store-local.js';
import { githubStore, deviceCache } from './store-github.js';

export const store = config.github ? githubStore({ ...config, cache: deviceCache(), keys: localStorage }) : local;
