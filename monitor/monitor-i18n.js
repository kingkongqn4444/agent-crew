// Dashboard text in English and Vietnamese. Loaded first: every script reads text through tr(key, ...args),
// static HTML through data-i18n / data-i18n-title. Language = ?lang=en|vi, else the saved choice, else the browser language.
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`; // English plural
const I18N = {
  en: {
    'st.running': 'running', 'st.finished': 'done', 'st.stopped': 'stopped',
    'ss.running': '▶ running', 'ss.waiting': '⏸ waiting for you', 'ss.idle': '■ idle',
    'role.arch': 'Architect', 'role.dev': 'Coder', 'role.run': 'Runner', 'role.check': 'Reviewer', 'role.art': 'Artist',
    span: (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`),
    dur: (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`),
    hours: (n) => pl(n, 'hour'), steps: (n) => pl(n, 'step'), nTasks: (n) => pl(n, 'task'), nAgents: (n) => pl(n, 'agent'), nItems: (n) => pl(n, 'item'),
    readN: (n) => `read ${n}`, rw: (r, w) => `read ${r} · wrote ${w}`, reread: (n) => `re-read ${n}`,
    ctx: 'context', Ctx: 'Context', now: 'now', wk: 'week', session: (id) => `Session ${id}`,
    watching: (n, p, h) => `Watching ${pl(n, 'agent')} · ${pl(p, 'project')} in the last ${h}h · read-only, runs on this machine`,
    noAgentsWin: 'No agents in this time window.', noRunning: 'No agents running.', noAgents: 'No agents.', noMatch: 'No agents match the filter.',
    'kind.ctx': 'over 100K without handoff', 'kind.steps': 'over 60 steps', 'kind.output': 'long command output', 'kind.image': 'large images',
    'w.ctx': (w) => `context ${w.n}K > 100K with no handoff`, 'w.steps': (w) => `${pl(w.n, 'step')} > ${w.max}: split the work`,
    'w.output': (w) => `${w.n} long command outputs (largest ${w.len}K chars, ${w.tool}): use quiet-run.sh / grep`,
    'w.image': (w) => `${w.n} large images: use peek-image.sh`,
    wasteSum: (b, n, h) => `${b}/${pl(n, 'agent')} have warnings. Most common: ${h}`,
    'nav.all': 'All agents', 'nav.running': 'Running', 'nav.stopped': 'Stopped', 'nav.finished': 'Finished', 'nav.warn': 'With warnings',
    less: 'Show less ▴', more: (n) => `Show ${n} more ▾`,
    'h.bad': 'Server unreachable', 'h.warn': (n) => `${pl(n, 'agent')} stopped midway`, 'h.ok': 'All systems normal',
    crewCount: (run, n) => `${run ? `${run} running / ` : ''}${pl(n, 'task')}`, noAgentYet: 'working, no agents yet',
    allSessions: 'All sessions', sessProj: (r, g) => `${pl(r, 'session')} · ${pl(g, 'project')}`,
    totalAgents: 'Total agents', progress: (p) => `Overall progress ${p}%`, readSmall: 'read', acctLimit: 'Account limits', h5: '5 hours', week: 'Week',
    'q.in-progress': 'in progress', 'q.blocked': 'blocked', 'q.pending': 'pending',
    planDone: 'Plan fully done.', noPlan: 'No plan yet (plans/*/plan.md).', noDone: 'No finished tasks in this window.',
    pickTask: 'Pick a task to see details.', Steps: 'Steps', Tokens: 'Tokens', started: 'Started', ranFor: 'Running for', ended: 'Ended', fullReport: 'Open full report →',
    'ev.start': 'Task started', 'ev.done': 'Task finished', 'ev.stop': 'Stopped midway', noActivity: 'No activity yet.',
    'lane.stop': 'Stopped midway', 'lane.done': 'Done', newestFirst: 'newest first', sessReport: 'Open session report',
    hubProg: (d, n, p) => `${d} / ${pl(n, 'task')} done (${p}%)`,
    orgSum: (n, picked) => `${pl(n, 'agent')} in this session${picked ? '' : ' · pick another session on the left'}`,
    noSubAgents: 'This session has not called any sub-agents.', moreTasks: (n) => `+${n} more ${n === 1 ? 'task' : 'tasks'} → open List`,
    last25: 'Last 25 steps', finalReport: 'Final report', noReport: 'No report yet.', duration: 'Duration', tokRead: 'Tokens re-read', tokOut: 'Tokens written',
    warnings: 'Warnings', lastAt: 'Last activity', limitUse: 'Limit usage', mainSession: 'Main session', lastPrompt: 'Latest request', gone: 'No data left for this item.', close: 'Close',
    calcLimit: 'calculating limit %…', share: (a, b) => `${a} of 5h usage · ${b} week`,
    shareTip: 'Estimate: token cost of this session (sub-agents included) / total cost of every Claude Code session on this machine in the same window, times the account %. Usage on claude.ai is not counted.',
    acct: (f, rf, w, rw) => `Account: 5h <b>${f}</b> (resets ${rf}) · week <b>${w}</b> (resets ${rw})`,
    noAcct: 'No account % yet (needs the hook that caches limits)', active30: ' · sessions active in the last 30 min',
    noSess30: 'No sessions active in the last 30 minutes.',
    // static page text
    autoRefresh: '⟳ Auto refresh (3s) · ', autoRefreshTip: 'Reloads data every 3 seconds', window: 'Window', crewList: 'Crews',
    mapTitle: 'Task map', modeMap: '⌘ Execution map', modeList: '☰ List', queueTitle: '☰ Plan queue', doneTitle: '✓ Finished',
    detailTitle: '◎ Task detail', feedTitle: '〜 Recent activity', toLog: 'View detailed log →', sessTitle: 'Main Claude sessions',
    wasteTitle: '⚠ Token waste warnings', wasteHint: '(fix this habit in the next brief)', tlTitle: 'Agent timeline',
    byModelTitle: 'Tokens written per model', ctxTitle: 'Context of running agents', agentsTitle: 'Agent details', agentsHint: '(click to see the last 25 steps)',
  },
  vi: {
    'st.running': 'đang chạy', 'st.finished': 'xong', 'st.stopped': 'đã dừng',
    'ss.running': '▶ đang chạy', 'ss.waiting': '⏸ chờ bạn', 'ss.idle': '■ im lặng',
    'role.arch': 'Kiến trúc sư', 'role.dev': 'Thợ code', 'role.run': 'Chạy việc', 'role.check': 'Kiểm tra', 'role.art': 'Họa sĩ',
    span: (m) => (m < 60 ? `${m} phút` : `${Math.floor(m / 60)}g${String(m % 60).padStart(2, '0')}`),
    dur: (m) => (m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`),
    hours: (n) => `${n} giờ`, steps: (n) => `${n} bước`, nTasks: (n) => `${n} tác vụ`, nAgents: (n) => `${n} agent`, nItems: (n) => `${n} việc`,
    readN: (n) => `đọc ${n}`, rw: (r, w) => `đọc ${r} · viết ${w}`, reread: (n) => `đọc lại ${n}`,
    ctx: 'ngữ cảnh', Ctx: 'Ngữ cảnh', now: 'bây giờ', wk: 'tuần', session: (id) => `Phiên ${id}`,
    watching: (n, p, h) => `Theo dõi ${n} agent · ${p} project trong ${h} giờ qua · chỉ đọc, chạy trên máy này`,
    noAgentsWin: 'Không có agent trong khung giờ này.', noRunning: 'Không có agent nào đang chạy.', noAgents: 'Không có agent nào.', noMatch: 'Không có agent khớp bộ lọc.',
    'kind.ctx': 'quá 100K không bàn giao', 'kind.steps': 'quá 60 bước', 'kind.output': 'kết quả lệnh dài', 'kind.image': 'ảnh cỡ lớn',
    'w.ctx': (w) => `ngữ cảnh ${w.n}K > 100K mà chưa bàn giao`, 'w.steps': (w) => `${w.n} bước > ${w.max}: chia nhỏ việc`,
    'w.output': (w) => `${w.n} kết quả lệnh dài (lớn nhất ${w.len}K ký tự, ${w.tool}): dùng quiet-run.sh / grep`,
    'w.image': (w) => `${w.n} ảnh cỡ lớn: dùng peek-image.sh`,
    wasteSum: (b, n, h) => `${b}/${n} agent có cảnh báo. Hay gặp nhất: ${h}`,
    'nav.all': 'Tất cả agent', 'nav.running': 'Đang chạy', 'nav.stopped': 'Đã dừng', 'nav.finished': 'Đã xong', 'nav.warn': 'Có cảnh báo',
    less: 'Thu gọn ▴', more: (n) => `Xem thêm ${n} ▾`,
    'h.bad': 'Mất kết nối server', 'h.warn': (n) => `${n} agent dừng giữa chừng`, 'h.ok': 'Hệ thống ổn định',
    crewCount: (run, n) => `${run ? `${run} chạy / ` : ''}${n} tác vụ`, noAgentYet: 'đang làm, chưa gọi agent',
    allSessions: 'Tất cả phiên', sessProj: (r, g) => `${r} phiên · ${g} project`,
    totalAgents: 'Tổng agent', progress: (p) => `Tiến độ chung ${p}%`, readSmall: 'đã đọc', acctLimit: 'Giới hạn tài khoản', h5: '5 giờ', week: 'Tuần',
    'q.in-progress': 'đang làm', 'q.blocked': 'kẹt', 'q.pending': 'chờ',
    planDone: 'Kế hoạch đã xong hết.', noPlan: 'Chưa có kế hoạch (plans/*/plan.md).', noDone: 'Chưa có tác vụ xong trong khung giờ này.',
    pickTask: 'Chọn một tác vụ để xem chi tiết.', Steps: 'Số bước', Tokens: 'Token', started: 'Bắt đầu', ranFor: 'Đã chạy', ended: 'Kết thúc', fullReport: 'Xem báo cáo đầy đủ →',
    'ev.start': 'Bắt đầu tác vụ', 'ev.done': 'Hoàn thành tác vụ', 'ev.stop': 'Dừng giữa chừng', noActivity: 'Chưa có hoạt động.',
    'lane.stop': 'Đã dừng giữa chừng', 'lane.done': 'Xong', newestFirst: 'mới nhất trước', sessReport: 'Xem báo cáo phiên',
    hubProg: (d, n, p) => `${d} / ${n} tác vụ xong (${p}%)`,
    orgSum: (n, picked) => `${n} agent trong phiên này${picked ? '' : ' · chọn phiên khác ở cột trái'}`,
    noSubAgents: 'Phiên này chưa gọi agent con nào.', moreTasks: (n) => `+${n} tác vụ khác → xem Danh sách`,
    last25: '25 bước gần nhất', finalReport: 'Báo cáo cuối', noReport: 'Chưa có báo cáo.', duration: 'Thời lượng', tokRead: 'Token đọc lại', tokOut: 'Token viết',
    warnings: 'Cảnh báo', lastAt: 'Lần cuối', limitUse: 'Mức dùng giới hạn', mainSession: 'Phiên chính', lastPrompt: 'Yêu cầu gần nhất', gone: 'Không còn dữ liệu cho mục này.', close: 'Đóng',
    calcLimit: 'đang tính % giới hạn…', share: (a, b) => `chiếm ${a} lượng dùng 5h · ${b} tuần`,
    shareTip: 'Ước tính: chi phí token của phiên này (kể cả agent con) / tổng chi phí mọi phiên Claude Code trên máy trong cùng khung, nhân với % tài khoản. Không tính phần dùng trên claude.ai.',
    acct: (f, rf, w, rw) => `Tài khoản: 5h <b>${f}</b> (reset ${rf}) · tuần <b>${w}</b> (reset ${rw})`,
    noAcct: 'Chưa có số % tài khoản (cần hook ghi cache giới hạn)', active30: ' · phiên hoạt động trong 30 phút qua',
    noSess30: 'Không có phiên nào hoạt động trong 30 phút qua.',
    autoRefresh: '⟳ Tự động cập nhật (3s) · ', autoRefreshTip: 'Tự tải lại dữ liệu mỗi 3 giây', window: 'Khung giờ', crewList: 'Danh sách crew',
    mapTitle: 'Bản đồ điều phối tác vụ', modeMap: '⌘ Sơ đồ thực thi', modeList: '☰ Danh sách', queueTitle: '☰ Hàng đợi kế hoạch', doneTitle: '✓ Đã xong',
    detailTitle: '◎ Chi tiết tác vụ', feedTitle: '〜 Hoạt động gần đây', toLog: 'Xem nhật ký chi tiết →', sessTitle: 'Phiên Claude chính',
    wasteTitle: '⚠ Cảnh báo lãng phí token', wasteHint: '(sửa thói quen này trong brief tiếp theo)', tlTitle: 'Dòng thời gian agent',
    byModelTitle: 'Token viết ra theo model', ctxTitle: 'Ngữ cảnh agent đang chạy', agentsTitle: 'Chi tiết từng agent', agentsHint: '(bấm để xem 25 bước gần nhất)',
  },
};

let LANG = (() => {
  const q = new URLSearchParams(location.search).get('lang');
  let saved = null; try { saved = localStorage.getItem('crew-lang'); } catch { /* storage blocked */ }
  return I18N[q] ? q : I18N[saved] ? saved : /^vi/i.test(navigator.language || '') ? 'vi' : 'en';
})();
const LOC = () => (LANG === 'vi' ? 'vi-VN' : 'en-GB');

/** Text for a key in the current language (falls back to English, then the key itself). */
function tr(key, ...args) {
  const v = I18N[LANG][key] ?? I18N.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}
/** Warning text built from the server's numbers, so it follows the language; older servers only send `t`. */
const wt = (w) => (w.n != null ? tr('w.' + w.k, w) : w.t);

function applyStatic() {
  document.documentElement.lang = LANG;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = tr(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = tr(el.dataset.i18nTitle); });
  document.querySelectorAll('#win option').forEach((o) => { o.textContent = tr('hours', o.value); });
  document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === LANG));
}

function setLang(l) {
  if (!I18N[l] || l === LANG) return;
  LANG = l; try { localStorage.setItem('crew-lang', l); } catch { /* storage blocked */ }
  applyStatic(); orgKey = ''; drawerHtml = ''; render();
}

document.addEventListener('click', (e) => { const b = e.target.closest('[data-lang]'); if (b) setLang(b.dataset.lang); });
window.addEventListener('DOMContentLoaded', applyStatic);
