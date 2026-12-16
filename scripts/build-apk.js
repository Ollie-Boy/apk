#!/usr/bin/env node
/* 一键构建 APK：node scripts/build-apk.js [--check] [--release]
 * 环境变量：SERVER_URL(预置服务器，如 http://192.168.1.10:3000)  SYNC_TOKEN  VERSION_NAME  VERSION_CODE
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const args = process.argv.slice(2);

function run(cmd, a, opts) {
  const r = spawnSync(cmd, a, Object.assign({ cwd: ROOT, stdio: 'inherit', shell: true, env: process.env }, opts || {}));
  if (r.status !== 0) { console.error('\n[失败] ' + cmd + ' ' + a.join(' ')); process.exit(r.status || 1); }
}
function probe(cmd, a) { const r = spawnSync(cmd, a, { shell: true, encoding: 'utf8' }); return r.status === 0 ? ((r.stdout || '') + (r.stderr || '')).trim().split('\n')[0] : null; }

function check() {
  let ok = true;
  const node = process.versions.node, major = parseInt(node, 10);
  console.log('Node.js  : ' + node + (major >= 18 ? '  OK' : '  需要 18 或更高')); ok = ok && major >= 18;
  const java = probe('java', ['-version']);
  const jv = java && (java.match(/"(\d+)/) || [])[1];
  console.log('Java     : ' + (java || '未找到') + (jv && +jv >= 17 ? '  OK' : '  需要 JDK 17 或更高')); ok = ok && !!jv && +jv >= 17;
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  console.log('Android SDK: ' + (sdk || '未设置 ANDROID_HOME') + (sdk && fs.existsSync(sdk) ? '  OK' : '  请安装 Android Studio 或命令行工具并设置 ANDROID_HOME')); ok = ok && !!sdk && fs.existsSync(sdk);
  return ok;
}

if (args.includes('--check')) process.exit(check() ? 0 : 1);
if (!check()) { console.error('\n环境还不满足构建要求（见上）。也可以改用 GitHub Actions 在线构建，参见 README。'); process.exit(1); }

const release = args.includes('--release');
if (!fs.existsSync(path.join(ROOT, 'node_modules'))) run('npm', ['install']);
run('node', [path.join('scripts', 'prepare-www.js')]);
if (!fs.existsSync(path.join(ROOT, 'android'))) run('npx', ['cap', 'add', 'android']);
run('node', [path.join('scripts', 'patch-android.js')]);
const icons = spawnSync('npx', ['capacitor-assets', 'generate', '--android'], { cwd: ROOT, stdio: 'inherit', shell: true });
if (icons.status !== 0) console.warn('[提示] 图标生成失败，将使用默认图标（不影响使用）');
run('npx', ['cap', 'sync', 'android']);
run(isWin ? 'gradlew.bat' : './gradlew', [release ? 'assembleRelease' : 'assembleDebug'], { cwd: path.join(ROOT, 'android') });

const out = path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', release ? 'release' : 'debug');
const apk = fs.existsSync(out) ? fs.readdirSync(out).find((f) => f.endsWith('.apk')) : null;
if (!apk) { console.error('[失败] 没有找到生成的 APK：' + out); process.exit(1); }
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const dest = path.join(ROOT, 'dist', release ? 'MarketGuard-release.apk' : 'MarketGuard-debug.apk');
fs.copyFileSync(path.join(out, apk), dest);
console.log('\n[完成] APK 已生成：' + dest);
