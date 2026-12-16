/* ============================================================================
 * native-shell.js —— 仅在 Android 应用(Capacitor)里加载，不改变页面外观。
 * 补齐手机 WebView 与浏览器的行为差异：
 *   1. 文件导出（Excel / CSV / 附件）  -> 生成文件后弹出系统「保存 / 发送」面板
 *   2. 地图导航等外部链接               -> 用系统浏览器 / 地图应用打开
 *   3. 手机返回键                       -> 先关弹窗 / 侧边栏，再回工作台，最后连按两次退出
 *   4. 状态栏颜色随深浅色主题切换
 *   5. 服务器设置入口（登录页 + 首次启动提示），办案人员无需运维权限即可连接同步服务
 *   6. 软键盘弹出时把当前输入框滚动到可见位置；回到前台时自动拉取最新数据
 * ========================================================================== */
(function () {
  'use strict';
  var C = window.Capacitor;
  if (!C) return;
  var plugin = function (n) { return (C.Plugins && C.Plugins[n]) || null; };
  var toast = function (m, t) { try { showToast(m, t || 'info'); } catch (_) {} };

  /* ---------- 1. downloads ---------- */
  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1] || ''); };
      r.onerror = rej; r.readAsDataURL(blob);
    });
  }
  async function saveAndShare(blob, name) {
    var FS = plugin('Filesystem'), SH = plugin('Share');
    if (!FS) throw new Error('Filesystem plugin missing');
    var safe = String(name || 'download').replace(/[\\/:*?"<>|]/g, '_');
    var out = await FS.writeFile({ path: 'exports/' + Date.now() + '_' + safe, data: await blobToBase64(blob), directory: 'CACHE', recursive: true });
    toast('文件已生成：' + safe, 'success');
    if (SH) { try { await SH.share({ title: safe, dialogTitle: '保存或发送文件', files: [out.uri] }); } catch (e) { /* user closed the sheet */ } }
  }
  async function handleDownload(href, name) {
    try {
      var blob = await (await fetch(href)).blob();
      await saveAndShare(blob, name);
    } catch (e) { toast('导出失败：' + (e && e.message ? e.message : e), 'error'); }
  }
  var isDl = function (a) { return a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:)/i.test(a.href || ''); };
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {          // SheetJS and the page's own exports create <a download> and call click()
    if (isDl(this)) { handleDownload(this.href, this.getAttribute('download')); return; }
    return origClick.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {          // taps on real download links
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (isDl(a)) { e.preventDefault(); e.stopPropagation(); handleDownload(a.href, a.getAttribute('download')); }
  }, true);

  /* ---------- 2. external links ---------- */
  var origOpen = window.open;
  window.open = function (url) {
    try {
      if (url && /^https?:/i.test(url) && plugin('Browser')) { plugin('Browser').open({ url: String(url) }); return null; }
      if (url && /^(tel|mailto|geo|sms|androidamap|baidumap):/i.test(url)) { location.href = url; return null; }
    } catch (_) {}
    return origOpen ? origOpen.apply(window, arguments) : null;
  };

  /* ---------- 3. back button ---------- */
  var CLOSERS = { 'enterprise-detail-modal': 'closeEnterpriseDetailModal', 'self-profile-modal': 'closeSelfProfileModal', 'change-password-modal': 'closeChangePasswordModal',
    'edit-user-modal': 'closeEditUserModal', 'photo-lightbox-modal': 'closePhotoLightbox', 'notice-detail-modal': 'closeNoticeDetailModal',
    'mail-detail-modal': 'closeMailDetailModal', 'approval-detail-modal': 'closeApprovalDetailModal' };
  var lastBack = 0;
  function onBack() {
    var dlg = document.getElementById('mg-server-dialog');
    if (dlg) { dlg.remove(); return; }
    var open = Array.prototype.filter.call(document.querySelectorAll('.fixed.inset-0.z-50'), function (m) { return !m.classList.contains('hidden'); });
    if (open.length) {
      var top = open[open.length - 1], fn = window[CLOSERS[top.id]];
      if (typeof fn === 'function') fn(); else top.classList.add('hidden');
      return;
    }
    var sb = document.getElementById('sidebar'), bd = document.getElementById('sidebar-backdrop');
    if (sb && bd && !bd.classList.contains('hidden') && typeof closeMobileSidebar === 'function') { closeMobileSidebar(); return; }
    try {
      if (typeof activeSubModule !== 'undefined' && activeSubModule) { switchTab('today'); return; }
      if (typeof activeTab !== 'undefined' && activeTab && activeTab !== 'today' && document.getElementById('btn-back-workspace')) { switchTab('today'); return; }
    } catch (_) {}
    var now = Date.now();
    if (now - lastBack < 2000) { var A = plugin('App'); if (A && A.exitApp) A.exitApp(); return; }
    lastBack = now; toast('再按一次返回键退出应用');
  }
  var App = plugin('App');
  if (App && App.addListener) {
    App.addListener('backButton', onBack);
    App.addListener('appStateChange', function (s) {
      if (s && s.isActive && typeof pullCloudDBFromServer === 'function') { try { pullCloudDBFromServer(true); } catch (_) {} }
    });
  }

  /* ---------- 4. status bar follows the theme ---------- */
  function syncStatusBar() {
    var SB = plugin('StatusBar'); if (!SB) return;
    var dark = document.documentElement.classList.contains('dark');
    try { SB.setBackgroundColor({ color: dark ? '#0f172a' : '#ffffff' }); SB.setStyle({ style: dark ? 'DARK' : 'LIGHT' }); } catch (_) {}
  }
  syncStatusBar();
  new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  /* ---------- 5. server settings ---------- */
  function endpointStored() { try { return !!localStorage.getItem(CLOUD_ENDPOINT_KEY); } catch (_) { return false; } }
  function endpointBaked() { var d = window.MG_DEFAULT_ENDPOINT; return !!(d && (d.host || d.port)); }
  function openServerDialog() {
    if (document.getElementById('mg-server-dialog')) return;
    var cfg = getCloudEndpointConfig();
    var wrap = document.createElement('div');
    wrap.id = 'mg-server-dialog';
    wrap.className = 'fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/50';
    wrap.innerHTML =
      '<div class="apple-card w-full max-w-md p-6" style="max-height:calc(100dvh - 1.5rem);overflow-y:auto">' +
      '<h3 class="text-lg font-bold text-slate-900 dark:text-white">服务器设置</h3>' +
      '<p class="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">填写办公网同步服务器的地址，保存后账号与业务数据将与电脑端同步。</p>' +
      '<label class="text-xs font-semibold text-slate-600 dark:text-slate-300">服务器地址</label>' +
      '<input id="mg-srv-host" class="apple-input w-full mt-1 mb-3" placeholder="例如 http://192.168.1.10 或 https://sync.example.cn" autocapitalize="off" autocomplete="off" />' +
      '<label class="text-xs font-semibold text-slate-600 dark:text-slate-300">端口（地址里已包含时可留空）</label>' +
      '<input id="mg-srv-port" class="apple-input w-full mt-1 mb-3" inputmode="numeric" placeholder="例如 3000" />' +
      '<label class="text-xs font-semibold text-slate-600 dark:text-slate-300">同步令牌</label>' +
      '<input id="mg-srv-token" class="apple-input w-full mt-1" autocapitalize="off" autocomplete="off" />' +
      '<div id="mg-srv-msg" class="text-xs mt-2" style="min-height:1.25rem"></div>' +
      '<div class="flex flex-wrap gap-2 justify-end mt-3">' +
      '<button type="button" id="mg-srv-test" class="apple-btn-secondary py-1.5 px-3 text-xs">测试连接</button>' +
      '<button type="button" id="mg-srv-skip" class="apple-btn-secondary py-1.5 px-3 text-xs">稍后</button>' +
      '<button type="button" id="mg-srv-save" class="apple-btn-primary py-1.5 px-4 text-xs">保存</button></div></div>';
    document.body.appendChild(wrap);
    var $ = function (id) { return document.getElementById(id); };
    $('mg-srv-host').value = cfg.host; $('mg-srv-port').value = cfg.port; $('mg-srv-token').value = cfg.token;
    var say = function (t, ok) { var m = $('mg-srv-msg'); m.textContent = t; m.className = 'text-xs mt-2 ' + (ok ? 'text-emerald-600' : 'text-rose-600'); };
    var read = function () { return { host: $('mg-srv-host').value.trim(), port: $('mg-srv-port').value.trim(), token: $('mg-srv-token').value.trim() || DEFAULT_SYNC_TOKEN }; };
    $('mg-srv-test').onclick = async function () {
      var c = read(), origin;
      try { origin = buildCloudBaseOrigin(c); if (!origin) throw new Error('empty'); } catch (_) { say('服务器地址格式不正确', false); return; }
      say('正在连接…', true);
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 6000);
      try {
        var r = await fetch(origin + '/api/sync', { headers: { 'X-Sync-Token': c.token }, signal: ctl.signal });
        if (r.status === 401) say('服务器可以连接，但同步令牌不正确', false);
        else if (r.ok) say('连接成功', true);
        else say('服务器返回异常（' + r.status + '）', false);
      } catch (e) { say('无法连接：请检查地址、端口、网络，以及服务器是否允许手机访问', false); }
      finally { clearTimeout(timer); }
    };
    $('mg-srv-skip').onclick = function () { try { localStorage.setItem('mg_server_prompt_done', '1'); } catch (_) {} wrap.remove(); };
    $('mg-srv-save').onclick = function () {
      var c = read();
      try { if (!buildCloudBaseOrigin(c)) throw new Error('empty'); } catch (_) { say('服务器地址格式不正确', false); return; }
      localStorage.setItem(CLOUD_ENDPOINT_KEY, JSON.stringify(c));
      try { localStorage.setItem('mg_server_prompt_done', '1'); } catch (_) {}
      wrap.remove(); toast('服务器设置已保存', 'success');
      try { pullCloudDBFromServer(false); } catch (_) {}
    };
  }
  window.openServerDialog = openServerDialog;
  function addLoginLink() {
    var form = document.getElementById('login-form');
    if (!form || document.getElementById('mg-server-link')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'mg-server-link'; b.textContent = '⚙ 服务器设置';
    b.className = 'mt-4 w-full text-center text-xs text-slate-500 hover:text-blue-600 dark:text-slate-400';
    b.onclick = openServerDialog; form.appendChild(b);
  }
  function boot() {
    addLoginLink();
    if (!endpointStored() && !endpointBaked() && !localStorage.getItem('mg_server_prompt_done')) setTimeout(openServerDialog, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  /* ---------- 6. keyboard ---------- */
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) setTimeout(function () { try { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} }, 320);
  });
})();
