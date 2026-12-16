#!/usr/bin/env node
/* 在 `npx cap add android` 生成的工程上补充：权限、明文 HTTP、软键盘模式、版本号。可重复运行。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const manifestPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const gradlePath = path.join(ROOT, 'android', 'app', 'build.gradle');

function patchManifest(x) {
  const perms = ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.CAMERA'];
  for (const p of perms) if (!x.includes('android:name="' + p + '"')) x = x.replace('</manifest>', '    <uses-permission android:name="' + p + '" />\n</manifest>');
  for (const f of ['android.hardware.camera', 'android.hardware.location.gps'])
    if (!x.includes('android:name="' + f + '"')) x = x.replace('</manifest>', '    <uses-feature android:name="' + f + '" android:required="false" />\n</manifest>');
  if (!/usesCleartextTraffic/.test(x)) x = x.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
  if (!/windowSoftInputMode/.test(x)) x = x.replace(/(<activity[\s\S]*?android:name="\.MainActivity")/, '$1\n            android:windowSoftInputMode="adjustResize"');
  return x;
}

function patchGradle(g) {
  if (process.env.VERSION_CODE) g = g.replace(/versionCode\s+\d+/, 'versionCode ' + parseInt(process.env.VERSION_CODE, 10));
  if (process.env.VERSION_NAME) g = g.replace(/versionName\s+"[^"]*"/, 'versionName "' + process.env.VERSION_NAME + '"');
  return g;
}

module.exports = { patchManifest, patchGradle };

if (require.main === module) {
  if (!fs.existsSync(manifestPath)) { console.error('[失败] 找不到 AndroidManifest.xml，请先运行 npx cap add android'); process.exit(1); }
  fs.writeFileSync(manifestPath, patchManifest(fs.readFileSync(manifestPath, 'utf8')));
  if (fs.existsSync(gradlePath)) fs.writeFileSync(gradlePath, patchGradle(fs.readFileSync(gradlePath, 'utf8')));
  console.log('[ok] Android 工程已补充权限与设置');
}
