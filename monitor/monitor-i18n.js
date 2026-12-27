// Dashboard text in English and Vietnamese. Loaded first: every script reads text through tr(key, ...args),
// static HTML through data-i18n / data-i18n-title. Language = ?lang=en|vi, else the saved choice, else English.
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`; // English plural
const I18N = {
  en: {
    'st.running': 'running', 'st.finished': 'done', 'st.stopped': 'stopped',
    'ss.running': '▶ running', 'ss.waiting': '⏸ waiting for you', 'ss.idle': '■ idle',
    'role.arch': 'Architect', 'role.dev': 'Coder', 'role.run': 'Runner', 'role.check': 'Reviewer', 'role.art': 'Artist',
    span: (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`),
    dur: (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`),
    hours: (n) => pl(n, 'hour'), steps: (n) => pl(n, 'step'), nAgents: (n) => pl(n, 'agent'), nItems: (n) => pl(n, 'item'),
    readN: (n) => `read ${n}`, rw: (r, w) => `read ${r} · wrote ${w}`, reread: (n) => `re-read ${n}`,
    ctx: 'context', Ctx: 'Context', now: 'now', wk: 'week', session: (id) => `Session ${id}`,
    watching: (n, p, h) => `Watching ${pl(n, 'agent')} · ${pl(p, 'project')} in the last ${h}h · read-only, runs on this machine`,
    noAgentsWin: 'No agents in this time window.', noRunning: 'No agents running.', noMatch: 'No agents match the filter.',
    'kind.ctx': 'over 100K without handoff', 'kind.steps': 'over 60 steps', 'kind.output': 'long command output', 'kind.image': 'large images',
    'w.ctx': (w) => `context ${w.n}K > 100K with no handoff`, 'w.steps': (w) => `${pl(w.n, 'step')} > ${w.max}: split the work`,
    'w.output': (w) => `${w.n} long command outputs (largest ${w.len}K chars, ${w.tool}): use quiet-run.sh / grep`,
    'w.image': (w) => `${w.n} large images: use peek-image.sh`,
    wasteSum: (b, n, h) => `${b}/${pl(n, 'agent')} have warnings. Most common: ${h}`,
    'nav.running': 'Running',
    less: 'Show less ▴', more: (n) => `Show ${n} more ▾`,
    'h.bad': 'Server unreachable', 'h.warn': (n) => `${pl(n, 'agent')} stopped midway`, 'h.ok': 'All systems normal',
    crewCount: (run, n) => `${run ? `${run} running / ` : ''}${pl(n, 'task')}`, noAgentYet: 'working, no agents yet',
    allSessions: 'All sessions', sessProj: (r, g) => `${pl(r, 'session')} · ${pl(g, 'project')}`,
    pickTask: 'Pick a task to see details.', Steps: 'Tool calls', Tokens: 'Tokens', started: 'Started', ranFor: 'Running for', ended: 'Ended', fullReport: 'Open full report →',
    'ev.start': 'Task started', 'ev.done': 'Task finished', 'ev.stop': 'Stopped midway', noActivity: 'No activity yet.',
    'lane.stop': 'Stopped midway', 'lane.done': 'Done', newestFirst: 'newest first', sessReport: 'Open session report',
    hubProg: (d, n, p) => `${d} / ${pl(n, 'task')} done (${p}%)`,
    orgSum: (n, picked) => `${pl(n, 'agent')} in this session${picked ? '' : ' · pick another session on the left'}`,
    noSubAgents: 'This session has not called any sub-agents.', moreTasks: (n) => `+${n} more ${n === 1 ? 'task' : 'tasks'} → open List`,
    last25: 'Last 25 tool calls', finalReport: 'Final report', noReport: 'No report yet.', duration: 'Duration', tokRead: 'Tokens re-read', tokOut: 'Tokens written',
    warnings: 'Warnings', lastAt: 'Last activity', limitUse: 'Limit usage', mainSession: 'Main session', lastPrompt: 'Latest request', gone: 'No data left for this item.', close: 'Close',
    calcLimit: 'calculating limit %…', share: (a, b) => `${a} of 5h usage · ${b} week`,
    shareTip: 'Estimate: token cost of this session (sub-agents included) / total cost of every Claude Code session on this machine in the same window, times the account %. Usage on claude.ai is not counted.',
    acct: (f, rf, w, rw) => `Account: 5h <b>${f}</b> (resets ${rf}) · week <b>${w}</b> (resets ${rw})`,
    noAcct: 'No account % yet (needs the hook that caches limits)', active30: ' · sessions active in the last 30 min',
    noSess30: 'No sessions active in the last 30 minutes.',
    'st.quiet': 'quiet', calls: (n, max) => `tool calls ${n}/${max}`, uses: (n) => pl(n, 'tool call'),
    viewSimple: 'Simple', viewFull: 'Details', 'sv.project': 'Project', 'sv.pick': 'Showing', 'sv.after': 'Starts after', 'sv.log': 'See what the agent did', 'sv.legend': 'What do the marks mean?',
    'sv.need': (n) => (n === 1 ? '1 task needs your attention' : `${n} tasks need your attention`), 'sv.doing': (n) => `Working on ${pl(n, 'task')}`, 'sv.allOk': 'All done and checked',
    'sv.allSaid': 'Agents say it is all done, but not every task has a recorded check', 'sv.ready': 'The plan is ready. Nothing has started yet.', 'sv.paused': 'Nothing is running right now', 'sv.planBad': (n) => `The plan has ${pl(n, 'problem')} to fix before it can run`,
    'sv.count': (ok, said, all) => `${ok} of ${pl(all, 'task')} checked${said ? ` · ${said} reported done, not checked` : ''}`, 'sv.others': (n) => `Other agents working (${n})`, 'sv.stoppedWhy': 'The agent stopped before finishing.',
    'sv.g.need': 'needs attention', 'sv.g.doing': 'in progress', 'sv.g.said': 'done, not checked', 'sv.g.ok': 'done and checked', 'sv.g.todo': 'not started',
    'sv.l.need': 'The agent hit a problem or stopped.', 'sv.l.doing': 'An agent is on it.', 'sv.l.said': 'Reported done, but no test result or review is recorded.', 'sv.l.ok': 'Tests or a review passed, and the proof is recorded.', 'sv.l.todo': 'Waiting for its turn.',
    'sv.emptyTitle': 'No plan yet', 'sv.how1': 'In Claude Code, type <code>/crew:go</code> and what you want done.', 'sv.how2': 'The plan appears here before any agent starts.', 'sv.how3': 'Each step is ticked as agents finish it.',
    'rr.title': 'Run report', 'rr.pick': 'Run', 'rr.none': 'No run sheet yet (plans/*/plan.md).', 'rr.owns': 'Files', 'rr.gate': 'Evidence', 'rr.why': 'Reason', 'rr.open': 'Read the log →',
    'rr.counter': (a, b, c, d) => `${a}/${b} steps reported done · ${c}/${d} units verified`, 'rr.after': (l) => `after ${l}`, 'rr.others': 'Other agents at work',
    'rr.unreported': (n) => `finished, but ${pl(n, 'step')} not reported`, 'rr.mismatch': (a, b) => `The agent counts ${a} steps, the plan has ${b}: its marks are ignored.`,
    'rr.noMarks': 'The agent has not reported any step. Its activity:', 'rr.attempt': (n) => `Attempt ${n}`,
    's.todo': 'not started', 's.doing': 'working on it', 's.done': 'agent says done', 's.verified': 'verified', 's.failed': 'failed / stuck',
    'u.waiting': 'not started', 'u.started': 'in progress, no agent seen', 'u.running': 'running', 'u.quiet': 'quiet', 'u.stopped': 'stopped',
    'u.finished': 'agent done, not checked yet', 'u.unproven': 'done, no evidence yet', 'u.verified': 'verified', 'u.blocked': 'failed / stuck',
    'pf.missing': 'The plan was not checked before launch.', 'pf.stale': 'The plan changed after the last check: run preflight again.',
    'pf.ok': (w) => `Pre-launch check passed (${pl(w, 'warning')})`, 'pf.fail': (n) => `Pre-launch check found ${pl(n, 'error')}`,
    estimate: (k, c, n, s) => `Estimate: re-reads ~${k}, ~${c} tool calls (from ${pl(n, 'agent')}, ${s})`, 'scope.this project': 'this project', 'scope.all projects': 'all projects',
    'now.test': 'Running tests', 'now.command': 'Running a command', 'now.read': 'Reading', 'now.search': 'Searching', 'now.edit': 'Editing', 'now.agent': 'Waiting for a helper agent',
    'now.web': 'Browsing', 'now.other': 'Using a tool', 'now.thinking': 'Thinking', 'now.quiet': (m, w) => `Quiet for ${m}${w ? `, waiting on: ${w}` : ''}`,
    'log.log': 'Log', 'log.brief': 'Brief', 'log.report': 'Final report', 'log.raw': 'Raw data', 'log.prep': 'Preparation', 'log.step': (n) => `Step ${n}`,
    'log.failures': (n) => pl(n, 'failure'), 'log.loading': 'Loading…', 'log.empty': 'No actions yet.', 'log.noBrief': 'No brief found.', 'log.attempts': 'Attempts',
    'act.read': (n) => `Read ${pl(n, 'file')}`, 'act.search': (n) => `Searched ${pl(n, 'time')}`, 'act.edit': (t) => `Edited ${t}`, 'act.test': 'Ran tests',
    'act.command': 'Ran a command', 'act.agent': 'Called an agent', 'act.web': 'Browsed the web', 'act.other': 'Used a tool', times: (n) => `(${n} times)`,
    'res.ok': 'passed', 'res.fail': 'failed', 'res.code': (c) => `code ${c}`, 'res.unknown': 'result unknown', 'res.running': 'still running', secs: (n) => pl(n, 'second'),
    // static page text
    autoRefresh: '⟳ Auto refresh (3s) · ', autoRefreshTip: 'Reloads data every 3 seconds', window: 'Window', crewList: 'Crews',
    mapTitle: 'Task map', modeMap: '⌘ Execution map', modeList: '☰ List',
    detailTitle: '◎ Task detail', feedTitle: '〜 Recent activity', toLog: 'View detailed log →', sessTitle: 'Main Claude sessions',
    wasteTitle: '⚠ Token waste warnings', wasteHint: '(fix this habit in the next brief)', tlTitle: 'Agent timeline',
    byModelTitle: 'Tokens written per model', ctxTitle: 'Context of running agents', statsTitle: 'Technical numbers: tokens, models, timeline',
    // board (Simple view) and ops page (Details)
    'bd.todo': 'To do', 'bd.doing': 'In progress', 'bd.need': 'Needs you', 'bd.done': 'Done', 'bd.thisRun': 'This plan', 'bd.allRuns': 'All plans', 'bd.checked': 'checked', 'bd.unchecked': 'not checked', 'bd.empty': 'Nothing here',
    'bd.k.test': 'Testing', 'bd.k.command': 'Running', 'bd.k.read': 'Reading', 'bd.k.search': 'Searching', 'bd.k.edit': 'Editing', 'bd.k.agent': 'Waiting', 'bd.k.web': 'Browsing', 'bd.k.other': 'Working', 'bd.k.thinking': 'Thinking', 'bd.k.quiet': 'Quiet',
    'op.title': 'Agents', 'op.live': 'Live', 'op.offline': 'Offline', 'op.now': 'Agents at work', 'op.nowSub': (run, quiet) => `${run} running · ${quiet} quiet`,
    'op.calls': 'Actions', 'op.callsSub': (h) => `Past ${pl(h, 'hour')}`, 'op.rate': 'Actions per minute', 'op.rateSub': (peak) => `Right now · peak ${peak}`,
    'op.grid': 'Latest actions', 'op.gridHint': 'One square is one thing an agent did', 'op.s0': 'Running', 'op.s1': 'Done', 'op.s2': 'Failed', 'op.s3': 'Unknown',
    'op.gridShown': (n, all) => `showing the newest ${n} of ${all}`, 'op.gridLabel': (run, ok, fail, unknown) => `Latest actions: ${run} running, ${ok} done, ${fail} failed, ${unknown} unknown.`, 'op.chart': 'Actions over time', 'op.none': 'No actions in this time window',
    'op.f.all': 'All', 'op.search': 'Search agents…', 'op.c.start': 'Started', 'op.c.agent': 'Agent', 'op.c.model': 'Model', 'op.c.calls': 'Tool calls', 'op.c.read': 'Tokens re-read', 'op.c.time': 'Duration', 'op.c.status': 'Status', 'op.log': 'Log',
  },
  vi: {
    'st.running': 'đang chạy', 'st.finished': 'xong', 'st.stopped': 'đã dừng',
    'ss.running': '▶ đang chạy', 'ss.waiting': '⏸ chờ bạn', 'ss.idle': '■ im lặng',
    'role.arch': 'Kiến trúc sư', 'role.dev': 'Thợ code', 'role.run': 'Chạy việc', 'role.check': 'Kiểm tra', 'role.art': 'Họa sĩ',
    span: (m) => (m < 60 ? `${m} phút` : `${Math.floor(m / 60)}g${String(m % 60).padStart(2, '0')}`),
    dur: (m) => (m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`),
    hours: (n) => `${n} giờ`, steps: (n) => `${n} bước`, nAgents: (n) => `${n} agent`, nItems: (n) => `${n} việc`,
    readN: (n) => `đọc ${n}`, rw: (r, w) => `đọc ${r} · viết ${w}`, reread: (n) => `đọc lại ${n}`,
    ctx: 'ngữ cảnh', Ctx: 'Ngữ cảnh', now: 'bây giờ', wk: 'tuần', session: (id) => `Phiên ${id}`,
    watching: (n, p, h) => `Theo dõi ${n} agent · ${p} project trong ${h} giờ qua · chỉ đọc, chạy trên máy này`,
    noAgentsWin: 'Không có agent trong khung giờ này.', noRunning: 'Không có agent nào đang chạy.', noMatch: 'Không có agent khớp bộ lọc.',
    'kind.ctx': 'quá 100K không bàn giao', 'kind.steps': 'quá 60 bước', 'kind.output': 'kết quả lệnh dài', 'kind.image': 'ảnh cỡ lớn',
    'w.ctx': (w) => `ngữ cảnh ${w.n}K > 100K mà chưa bàn giao`, 'w.steps': (w) => `${w.n} bước > ${w.max}: chia nhỏ việc`,
    'w.output': (w) => `${w.n} kết quả lệnh dài (lớn nhất ${w.len}K ký tự, ${w.tool}): dùng quiet-run.sh / grep`,
    'w.image': (w) => `${w.n} ảnh cỡ lớn: dùng peek-image.sh`,
    wasteSum: (b, n, h) => `${b}/${n} agent có cảnh báo. Hay gặp nhất: ${h}`,
    'nav.running': 'Đang chạy',
    less: 'Thu gọn ▴', more: (n) => `Xem thêm ${n} ▾`,
    'h.bad': 'Mất kết nối server', 'h.warn': (n) => `${n} agent dừng giữa chừng`, 'h.ok': 'Hệ thống ổn định',
    crewCount: (run, n) => `${run ? `${run} chạy / ` : ''}${n} tác vụ`, noAgentYet: 'đang làm, chưa gọi agent',
    allSessions: 'Tất cả phiên', sessProj: (r, g) => `${r} phiên · ${g} project`,
    pickTask: 'Chọn một tác vụ để xem chi tiết.', Steps: 'Lượt công cụ', Tokens: 'Token', started: 'Bắt đầu', ranFor: 'Đã chạy', ended: 'Kết thúc', fullReport: 'Xem báo cáo đầy đủ →',
    'ev.start': 'Bắt đầu tác vụ', 'ev.done': 'Hoàn thành tác vụ', 'ev.stop': 'Dừng giữa chừng', noActivity: 'Chưa có hoạt động.',
    'lane.stop': 'Đã dừng giữa chừng', 'lane.done': 'Xong', newestFirst: 'mới nhất trước', sessReport: 'Xem báo cáo phiên',
    hubProg: (d, n, p) => `${d} / ${n} tác vụ xong (${p}%)`,
    orgSum: (n, picked) => `${n} agent trong phiên này${picked ? '' : ' · chọn phiên khác ở cột trái'}`,
    noSubAgents: 'Phiên này chưa gọi agent con nào.', moreTasks: (n) => `+${n} tác vụ khác → xem Danh sách`,
    last25: '25 lượt công cụ gần nhất', finalReport: 'Báo cáo cuối', noReport: 'Chưa có báo cáo.', duration: 'Thời lượng', tokRead: 'Token đọc lại', tokOut: 'Token viết',
    warnings: 'Cảnh báo', lastAt: 'Lần cuối', limitUse: 'Mức dùng giới hạn', mainSession: 'Phiên chính', lastPrompt: 'Yêu cầu gần nhất', gone: 'Không còn dữ liệu cho mục này.', close: 'Đóng',
    calcLimit: 'đang tính % giới hạn…', share: (a, b) => `chiếm ${a} lượng dùng 5h · ${b} tuần`,
    shareTip: 'Ước tính: chi phí token của phiên này (kể cả agent con) / tổng chi phí mọi phiên Claude Code trên máy trong cùng khung, nhân với % tài khoản. Không tính phần dùng trên claude.ai.',
    acct: (f, rf, w, rw) => `Tài khoản: 5h <b>${f}</b> (reset ${rf}) · tuần <b>${w}</b> (reset ${rw})`,
    noAcct: 'Chưa có số % tài khoản (cần hook ghi cache giới hạn)', active30: ' · phiên hoạt động trong 30 phút qua',
    noSess30: 'Không có phiên nào hoạt động trong 30 phút qua.',
    'st.quiet': 'im lặng', calls: (n, max) => `lượt công cụ ${n}/${max}`, uses: (n) => `${n} lượt công cụ`,
    viewSimple: 'Đơn giản', viewFull: 'Chi tiết', 'sv.project': 'Dự án', 'sv.pick': 'Đang xem', 'sv.after': 'Làm sau', 'sv.log': 'Xem agent đã làm gì', 'sv.legend': 'Các dấu này nghĩa là gì?',
    'sv.need': (n) => `Có ${n} việc cần bạn xem`, 'sv.doing': (n) => `Đang làm ${n} việc`, 'sv.allOk': 'Đã xong hết và đã kiểm tra',
    'sv.allSaid': 'Agent báo xong hết, nhưng còn việc chưa ghi kết quả kiểm tra', 'sv.ready': 'Kế hoạch đã sẵn sàng, chưa bắt đầu', 'sv.paused': 'Hiện không có việc nào đang chạy', 'sv.planBad': (n) => `Kế hoạch có ${n} lỗi cần sửa trước khi chạy`,
    'sv.count': (ok, said, all) => `${ok}/${all} việc đã kiểm tra${said ? ` · ${said} việc báo xong, chưa kiểm tra` : ''}`, 'sv.others': (n) => `Agent khác đang làm (${n})`, 'sv.stoppedWhy': 'Agent dừng khi chưa làm xong.',
    'sv.g.need': 'cần xem', 'sv.g.doing': 'đang làm', 'sv.g.said': 'xong, chưa kiểm tra', 'sv.g.ok': 'xong, đã kiểm tra', 'sv.g.todo': 'chưa làm',
    'sv.l.need': 'Agent gặp lỗi hoặc đã dừng.', 'sv.l.doing': 'Đang có agent làm.', 'sv.l.said': 'Đã báo xong, nhưng chưa ghi kết quả test hay soát lại.', 'sv.l.ok': 'Test hoặc soát lại đã đạt, có ghi bằng chứng.', 'sv.l.todo': 'Đang chờ tới lượt.',
    'sv.emptyTitle': 'Chưa có kế hoạch nào', 'sv.how1': 'Trong Claude Code, gõ <code>/crew:go</code> kèm việc cần làm.', 'sv.how2': 'Kế hoạch hiện ở đây trước khi agent chạy.', 'sv.how3': 'Bước nào xong sẽ được tick ngay.',
    'rr.title': 'Báo cáo lần chạy', 'rr.pick': 'Lần chạy', 'rr.none': 'Chưa có bảng kế hoạch (plans/*/plan.md).', 'rr.owns': 'Phụ trách file', 'rr.gate': 'Bằng chứng', 'rr.why': 'Lý do', 'rr.open': 'Xem nhật ký →',
    'rr.counter': (a, b, c, d) => `${a}/${b} bước báo xong · ${c}/${d} việc đã kiểm chứng`, 'rr.after': (l) => `làm sau ${l}`, 'rr.others': 'Agent khác đang làm',
    'rr.unreported': (n) => `xong nhưng còn ${n} bước chưa báo`, 'rr.mismatch': (a, b) => `Agent đếm ${a} bước, kế hoạch có ${b}: bỏ qua các dấu của agent.`,
    'rr.noMarks': 'Agent chưa báo bước nào. Đang làm gì:', 'rr.attempt': (n) => `Lần ${n}`,
    's.todo': 'chưa làm', 's.doing': 'đang làm', 's.done': 'agent báo xong', 's.verified': 'đã kiểm chứng', 's.failed': 'lỗi / kẹt',
    'u.waiting': 'chưa làm', 'u.started': 'đang làm, chưa thấy agent', 'u.running': 'đang chạy', 'u.quiet': 'im lặng', 'u.stopped': 'đã dừng',
    'u.finished': 'agent làm xong, chưa kiểm tra', 'u.unproven': 'xong, chưa có bằng chứng', 'u.verified': 'đã kiểm chứng', 'u.blocked': 'lỗi / kẹt',
    'pf.missing': 'Kế hoạch chưa được kiểm tra trước khi chạy.', 'pf.stale': 'Kế hoạch đã đổi sau lần kiểm tra: cần kiểm tra lại.',
    'pf.ok': (w) => `Kiểm tra trước khi chạy: đạt (${w} cảnh báo)`, 'pf.fail': (n) => `Kiểm tra trước khi chạy: ${n} lỗi`,
    estimate: (k, c, n, s) => `Ước tính: đọc lại ~${k}, ~${c} lượt công cụ (từ ${n} agent, ${s})`, 'scope.this project': 'dự án này', 'scope.all projects': 'mọi dự án',
    'now.test': 'Đang chạy test', 'now.command': 'Đang chạy lệnh', 'now.read': 'Đang đọc', 'now.search': 'Đang tìm', 'now.edit': 'Đang sửa', 'now.agent': 'Đang chờ agent phụ',
    'now.web': 'Đang tra web', 'now.other': 'Đang dùng công cụ', 'now.thinking': 'Đang suy nghĩ', 'now.quiet': (m, w) => `Im lặng ${m}${w ? `, đang chờ: ${w}` : ''}`,
    'log.log': 'Nhật ký', 'log.brief': 'Đề bài', 'log.report': 'Báo cáo cuối', 'log.raw': 'Dữ liệu thô', 'log.prep': 'Chuẩn bị', 'log.step': (n) => `Bước ${n}`,
    'log.failures': (n) => `${n} chỗ lỗi`, 'log.loading': 'Đang tải…', 'log.empty': 'Chưa có hành động nào.', 'log.noBrief': 'Không tìm thấy đề bài.', 'log.attempts': 'Các lần chạy',
    'act.read': (n) => `Đọc ${n} file`, 'act.search': (n) => `Tìm kiếm ${n} lần`, 'act.edit': (t) => `Sửa ${t}`, 'act.test': 'Chạy test',
    'act.command': 'Chạy lệnh', 'act.agent': 'Gọi agent', 'act.web': 'Tra web', 'act.other': 'Dùng công cụ', times: (n) => `(${n} lần)`,
    'res.ok': 'đạt', 'res.fail': 'lỗi', 'res.code': (c) => `mã ${c}`, 'res.unknown': 'không rõ kết quả', 'res.running': 'đang chạy', secs: (n) => `${n} giây`,
    autoRefresh: '⟳ Tự động cập nhật (3s) · ', autoRefreshTip: 'Tự tải lại dữ liệu mỗi 3 giây', window: 'Khung giờ', crewList: 'Danh sách crew',
    mapTitle: 'Bản đồ điều phối tác vụ', modeMap: '⌘ Sơ đồ thực thi', modeList: '☰ Danh sách',
    detailTitle: '◎ Chi tiết tác vụ', feedTitle: '〜 Hoạt động gần đây', toLog: 'Xem nhật ký chi tiết →', sessTitle: 'Phiên Claude chính',
    wasteTitle: '⚠ Cảnh báo lãng phí token', wasteHint: '(sửa thói quen này trong brief tiếp theo)', tlTitle: 'Dòng thời gian agent',
    byModelTitle: 'Token viết ra theo model', ctxTitle: 'Ngữ cảnh agent đang chạy', statsTitle: 'Số liệu kỹ thuật: token, model, dòng thời gian',
    'bd.todo': 'Chưa làm', 'bd.doing': 'Đang làm', 'bd.need': 'Cần bạn xem', 'bd.done': 'Đã xong', 'bd.thisRun': 'Kế hoạch này', 'bd.allRuns': 'Mọi kế hoạch', 'bd.checked': 'đã kiểm tra', 'bd.unchecked': 'chưa kiểm tra', 'bd.empty': 'Trống',
    'bd.k.test': 'Đang test', 'bd.k.command': 'Chạy lệnh', 'bd.k.read': 'Đang đọc', 'bd.k.search': 'Đang tìm', 'bd.k.edit': 'Đang sửa', 'bd.k.agent': 'Đang chờ', 'bd.k.web': 'Tra web', 'bd.k.other': 'Đang làm', 'bd.k.thinking': 'Suy nghĩ', 'bd.k.quiet': 'Im lặng',
    'op.title': 'Agent', 'op.live': 'Trực tiếp', 'op.offline': 'Mất kết nối', 'op.now': 'Agent đang làm', 'op.nowSub': (run, quiet) => `${run} đang chạy · ${quiet} im lặng`,
    'op.calls': 'Thao tác', 'op.callsSub': (h) => `${h} giờ qua`, 'op.rate': 'Thao tác mỗi phút', 'op.rateSub': (peak) => `Lúc này · cao nhất ${peak}`,
    'op.grid': 'Thao tác gần nhất', 'op.gridHint': 'Mỗi ô là một việc agent đã làm', 'op.s0': 'Đang chạy', 'op.s1': 'Xong', 'op.s2': 'Lỗi', 'op.s3': 'Không rõ',
    'op.gridShown': (n, all) => `hiện ${n} ô mới nhất trong ${all} thao tác`, 'op.gridLabel': (run, ok, fail, unknown) => `Thao tác gần nhất: ${run} đang chạy, ${ok} xong, ${fail} lỗi, ${unknown} không rõ.`, 'op.chart': 'Thao tác theo thời gian', 'op.none': 'Chưa có thao tác trong khung giờ này',
    'op.f.all': 'Tất cả', 'op.search': 'Tìm agent…', 'op.c.start': 'Bắt đầu', 'op.c.agent': 'Agent', 'op.c.model': 'Model', 'op.c.calls': 'Lượt công cụ', 'op.c.read': 'Token đọc lại', 'op.c.time': 'Thời lượng', 'op.c.status': 'Trạng thái', 'op.log': 'Nhật ký',
  },
};
let LANG = (() => {
  const q = new URLSearchParams(location.search).get('lang');
  let saved = null; try { saved = localStorage.getItem('crew-lang'); } catch { /* storage blocked */ }
  return I18N[q] ? q : I18N[saved] ? saved : 'en';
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
  applyStatic(); orgKey = ''; drawerHtml = ''; reportHtmlKey = ''; render();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-lang]'); if (b) setLang(b.dataset.lang); });
window.addEventListener('DOMContentLoaded', applyStatic);
