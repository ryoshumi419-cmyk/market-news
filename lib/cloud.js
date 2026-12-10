// PC版の設定（銘柄・通知価格など）を、GitHub版へ自動で反映する
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const store = require('./store');

const EXE = path.join(process.env.ProgramFiles || 'C:/Program Files', 'GitHub CLI', 'gh.exe'), GH = fs.existsSync(EXE) ? EXE : 'gh';

const info = () => store.read('cloud', null); // { repo: '名前/リポジトリ', url, key }
const payload = (c) => { const { watch, alerts, mute, moveRatio, eventNotice, ntfy } = store.settings; return JSON.stringify({ key: c.key, watch, alerts, mute, moveRatio, eventNotice, ntfy }); };
const gh = (args, input) => new Promise((ok) => {
  const p = spawn(GH, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  p.on('error', () => ok(false)); p.on('exit', (c) => ok(c === 0));
  p.stdin.on('error', () => {}); p.stdin.end(input || '');
});
let timer = null, sent = null, status = null; // status: 最後に反映できたか
async function push(run = true) {
  const c = info();
  if (!c) return null;
  const body = payload(c);
  if (body === sent) return status;
  const ok = await gh(['secret', 'set', 'SETTINGS', '--repo', c.repo], body) && (!run || await gh(['workflow', 'run', 'update.yml', '--repo', c.repo]));
  if (ok) sent = body;
  return (status = ok);
}
// 続けて変更しても1回にまとめる
function later() { if (!info() || process.env.NO_CLOUD) return; clearTimeout(timer); timer = setTimeout(() => push(), 8000); }
const start = () => { const c = info(); if (c) sent = payload(c); }; // 起動しただけでは送らない
const link = () => { const c = info(); return c ? { url: `${c.url}#/key/${c.key}`, failed: status === false } : null; };
module.exports = { push, later, start, link, info };
