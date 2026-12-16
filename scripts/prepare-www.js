#!/usr/bin/env node
/* 把 ../web 整理成 App 的 www 目录：
 *  - 复制网页文件并加入 native-shell.js
 *  - 下载 Tailwind / SheetJS 本地副本（离线可用；下载失败时 App 运行时改用 CDN）
 *  - 生成 config.js（可通过环境变量预置服务器：SERVER_URL、SYNC_TOKEN）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.resolve(ROOT, '..', 'web');
const WWW = path.join(ROOT, 'www');
const CACHE = path.join(ROOT, '.vendor-cache');
const VENDOR = {
  'tailwindcss.js': 'https://cdn.tailwindcss.com/3.4.17',
  'xlsx.full.min.js': 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
};

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 50000) throw new Error('下载内容异常(' + buf.length + ' 字节)');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
}

function endpointFromEnv() {
  const raw = (process.env.SERVER_URL || '').trim();
  if (!raw) return null;
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'http://' + raw);
  return { host: u.protocol + '//' + u.hostname, port: u.port || '', token: (process.env.SYNC_TOKEN || '').trim() || 'MarketGuard-Sync-2026' };
}

(async () => {
  if (!fs.existsSync(path.join(WEB, 'index.html'))) throw new Error('找不到 ' + path.join(WEB, 'index.html'));
  fs.rmSync(WWW, { recursive: true, force: true });
  copyDir(WEB, WWW);
  fs.copyFileSync(path.join(ROOT, 'native-shell.js'), path.join(WWW, 'native-shell.js'));
  fs.rmSync(path.join(WWW, 'sw.js'), { force: true });          // App 的页面就在本机，不需要离线缓存脚本

  let local = true;
  fs.mkdirSync(path.join(WWW, 'vendor'), { recursive: true });
  for (const [file, url] of Object.entries(VENDOR)) {
    const cached = path.join(CACHE, file);
    try {
      if (!fs.existsSync(cached)) await download(url, cached);
      fs.copyFileSync(cached, path.join(WWW, 'vendor', file));
      console.log('[ok] 已内置 ' + file);
    } catch (e) {
      local = false;
      console.warn('[提示] 无法下载 ' + file + '（' + e.message + '），App 将在运行时从 CDN 加载（需要联网）');
    }
  }
  if (!local) fs.rmSync(path.join(WWW, 'vendor'), { recursive: true, force: true });

  const ep = endpointFromEnv();
  fs.writeFileSync(path.join(WWW, 'config.js'), 'window.MG_DEFAULT_ENDPOINT = ' + JSON.stringify(ep) + ';\nwindow.MG_LOCAL_VENDOR = ' + local + ';\n');
  console.log('[ok] www 已生成。预置服务器：' + (ep ? ep.host + (ep.port ? ':' + ep.port : '') : '（未预置，首次启动时在 App 内填写）') + '；本地库：' + (local ? '是' : '否'));
})().catch((e) => { console.error('[失败] ' + e.message); process.exit(1); });
