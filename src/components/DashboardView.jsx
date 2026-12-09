import { useMemo, useState } from "react";
import { dday, fmtDate } from "../utils";
import { buildPendingTodos } from "../statsTodos";
import { yesterdayStr } from "../briefing";
import { formatDotDateWithDay, isDeadlineUnconfirmed } from "../deadlineRules";
import { isNonHearingEventType } from "../officialSchedules";
import { TypeBadge } from "./Badges";

function KpiCard({ value, label, sub, tone = "default", onClick }) {
  const numCls =
    tone === "danger"
      ? "text-rose-600"
      : tone === "warn"
        ? "text-amber-600"
        : "text-slate-900";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left bg-white rounded-xl border border-slate-200/90 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all ${
        onClick ? "hover:border-slate-300 hover:shadow-sm cursor-pointer" : "cursor-default"
      }`}
    >
      <div className={`text-3xl font-bold tracking-tight tabular-nums leading-none ${numCls}`}>
        {value}
      </div>
      <div className="text-xs font-medium text-slate-600 mt-2">{label}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5 truncate">{sub}</div>}
    </button>
  );
}

function formatDdayText(n) {
  if (n === null || n === undefined) return "";
  if (n === 0) return "D-day";
  if (n > 0) return `D-${n}`;
  return `D+${Math.abs(n)}`;
}

export default function DashboardView({
  cases = [],
  standaloneTodos = [],
  journalTasks = [],
  officialSchedules = {},
  consultations = {},
  todayDateStr,
  userName = "김명진 변호사",
  onSelectCase,
  onOpenNewCase,
  onNavigate,
  onQuickAddTodo,
  onToggleTodoDone,
  onQuickSubmitBrief,
  onConfirmDeadline,
  onOpenClientNotice,
}) {
  const [todoTab, setTodoTab] = useState("todos"); // todos | briefs
  const [scheduleFilter, setScheduleFilter] = useState("all"); // all | hearing | official | consult
  const [rightBottomTab, setRightBottomTab] = useState("starred"); // starred | recent
  const [quickText, setQuickText] = useState("");
  const [quickDue, setQuickDue] = useState("");

  const yest = yesterdayStr(todayDateStr);

  const activeCases = useMemo(
    () => (cases || []).filter((c) => c && c.status !== "종결"),
    [cases],
  );

  // 모든 미완료 불변기간 (마감 임박순)
  const allDeadlines = useMemo(() => {
    const out = [];
    for (const c of activeCases) {
      for (const m of c.memos || []) {
        if (!m || m.category !== "불변기간" || m.checked || !m.date) continue;
        const d = dday(m.date);
        out.push({
          ...m,
          caseId: c.id,
          caseTitle: c.title,
          caseType: c.type,
          caseNumber: c.caseNumber || "",
          dday: d,
          unconfirmed: isDeadlineUnconfirmed(m),
        });
      }
    }
    return out.sort((a, b) => (a.dday ?? 999) - (b.dday ?? 999));
  }, [activeCases]);

  const deadlines30 = useMemo(
    () => allDeadlines.filter((x) => x.dday !== null && x.dday <= 30),
    [allDeadlines],
  );
  const deadlines7Count = useMemo(
    () => allDeadlines.filter((x) => x.dday !== null && x.dday <= 7).length,
    [allDeadlines],
  );
  const unconfirmedCount = useMemo(
    () => allDeadlines.filter((x) => x.unconfirmed).length,
    [allDeadlines],
  );

  // 오늘과 14일 내 전체 일정 (법원/수사 기일 vs LBOX 회의/공적 일정 vs 수임 전 상담 명확 분리)
  const upcomingSchedules = useMemo(() => {
    const out = [];
    for (const c of activeCases) {
      for (const h of c.hearings || []) {
        if (!h || !h.date) continue;
        const d = dday(h.date);
        if (d === null || d < 0 || d > 14) continue;
        const isOff = isNonHearingEventType(h);
        out.push({
          key: `h:${c.id}:${h.id}`,
          kind: isOff ? "official" : "hearing",
          category: isOff ? (h.type || "공적 일정") : "기일",
          date: h.date,
          time: h.time || "",
          dday: d,
          title: isOff ? (h.summary || c.title) : c.title,
          sub: isOff
            ? ([h.summary ? c.title : "", h.result].filter(Boolean).join(" / ") || h.type || "공적 일정")
            : `${h.type || "기일"}${c.court || h.result ? ` (${[c.court, h.result].filter(Boolean).join(" ")})` : ""}`,
          caseObj: c,
          caseId: c.id,
          caseType: c.type,
          hearing: h,
        });
      }
    }

    for (const item of Object.values(officialSchedules || {})) {
      if (!item || !item.id || !item.date || item.dismissed) continue;
      const d = dday(item.date);
      if (d === null || d < 0 || d > 14) continue;
      out.push({
        key: `o:${item.id}`,
        kind: "official",
        category: item.category || "공적 일정",
        date: item.date,
        time: item.time || "",
        dday: d,
        title: item.summary || item.category || "공적 일정",
        sub: item.location || item.memo || "LBOX 공적 일정",
        official: item,
      });
    }

    for (const item of Object.values(consultations || {})) {
      if (!item || !item.id || !item.date || item.dismissed) continue;
      const d = dday(item.date);
      if (d === null || d < 0 || d > 14) continue;
      out.push({
        key: `c:${item.id}`,
        kind: "consult",
        category: "상담",
        date: item.date,
        time: item.time || "",
        dday: d,
        title: item.summary || "상담 일정",
        sub: item.location || item.memo || "수임 전 상담",
        caseId: item.caseId || "",
        consult: item,
      });
    }

    return out.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return String(a.time || "99:99").localeCompare(String(b.time || "99:99"));
    });
  }, [activeCases, officialSchedules, consultations]);

  const courtHearings = useMemo(
    () => upcomingSchedules.filter((s) => s.kind === "hearing"),
    [upcomingSchedules],
  );
  const officialItems = useMemo(
    () => upcomingSchedules.filter((s) => s.kind === "official"),
    [upcomingSchedules],
  );
  const consultItems = useMemo(
    () => upcomingSchedules.filter((s) => s.kind === "consult"),
    [upcomingSchedules],
  );

  const visibleSchedules = useMemo(() => {
    if (scheduleFilter === "hearing") return courtHearings;
    if (scheduleFilter === "official") return officialItems;
    if (scheduleFilter === "consult") return consultItems;
    return upcomingSchedules;
  }, [scheduleFilter, upcomingSchedules, courtHearings, officialItems, consultItems]);

  const todayHearingsCount = useMemo(
    () => courtHearings.filter((h) => h.dday === 0).length,
    [courtHearings],
  );
  const weekHearingsCount = useMemo(
    () => courtHearings.filter((h) => h.dday <= 7).length,
    [courtHearings],
  );
  const weekOfficialCount = useMemo(
    () => officialItems.filter((h) => h.dday <= 7).length,
    [officialItems],
  );

  // 미완료 할 일과 제출 대기 서면
  const pendingTodos = useMemo(
    () => buildPendingTodos(cases, new Date(), standaloneTodos, journalTasks),
    [cases, standaloneTodos, journalTasks],
  );

  const pendingBriefs = useMemo(() => {
    const out = [];
    for (const c of activeCases) {
      for (const b of c.briefs || []) {
        if (!b || b.status === "submitted") continue;
        out.push({ ...b, caseId: c.id, caseTitle: c.title, caseType: c.type });
      }
    }
    return out.sort((a, b) => (a.preparedDate || "").localeCompare(b.preparedDate || ""));
  }, [activeCases]);

  // 관심사건과 최근 진행내역
  const starredCases = useMemo(
    () => activeCases.filter((c) => Boolean(c.starred)),
    [activeCases],
  );

  const recentTimeline = useMemo(() => {
    const out = [];
    for (const c of activeCases) {
      for (const t of c.timeline || []) {
        if (!t || !t.date || !t.content) continue;
        out.push({
          ...t,
          caseId: c.id,
          caseTitle: c.title,
          caseType: c.type,
          caseNumber: c.caseNumber || "",
        });
      }
    }
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
  }, [activeCases]);

  const submitQuickTodo = (e) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed || !onQuickAddTodo) return;
    onQuickAddTodo(trimmed, quickDue);
    setQuickText("");
    setQuickDue("");
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* 인사말과 빠른 액션 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            안녕하세요, {userName}님
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {formatDotDateWithDay(todayDateStr)} 기준 오늘의 핵심 일정과 마감 현황입니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("cases")}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            전체 사건
          </button>
          <button
            type="button"
            onClick={() => onNavigate("calendar")}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            월간 캘린더
          </button>
          <button
            type="button"
            onClick={onOpenNewCase}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white transition-colors"
            style={{ background: "#182B49" }}
          >
            + 사건 등록
          </button>
        </div>
      </div>

      {/* 상단 4 KPI 카드 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          value={todayHearingsCount}
          label="오늘 법원 기일"
          sub={`7일 내 기일 ${weekHearingsCount}건 / 회의와 공적 ${weekOfficialCount}건`}
          onClick={() => onNavigate("calendar")}
        />
        <KpiCard
          value={deadlines7Count}
          label="7일 내 마감 기한"
          sub={`30일 내 마감 전체 ${deadlines30.length}건`}
          tone={deadlines7Count > 0 ? "danger" : "default"}
        />
        <KpiCard
          value={unconfirmedCount}
          label="미확인 기한"
          sub={unconfirmedCount > 0 ? "계산 근거 확인 후 체크 필요" : "모두 확인 완료"}
          tone={unconfirmedCount > 0 ? "warn" : "default"}
        />
        <KpiCard
          value={activeCases.length}
          label="진행 중 사건"
          sub={`제출 대기 서면 ${pendingBriefs.length}건`}
          onClick={() => onNavigate("cases")}
        />
      </div>

      {/* 메인 2x2 카드 그리드 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 좌상단: 할 일과 제출 대기 서면 */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTodoTab("todos")}
                className={`text-sm font-bold px-2.5 py-1 rounded-lg transition-colors ${
                  todoTab === "todos" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                할 일 <span className="ml-0.5 text-xs opacity-80">{pendingTodos.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setTodoTab("briefs")}
                className={`text-sm font-bold px-2.5 py-1 rounded-lg transition-colors ${
                  todoTab === "briefs" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                제출 대기 서면 <span className="ml-0.5 text-xs opacity-80">{pendingBriefs.length}</span>
              </button>
            </div>
            <span className="text-[11px] text-slate-400 hidden sm:inline">사건명 입력 시 자동 연결</span>
          </div>

          {todoTab === "todos" ? (
            <>
              <form onSubmit={submitQuickTodo} className="flex flex-col sm:flex-row gap-2 mb-3">
                <input
                  className="input flex-1"
                  placeholder="예: 홍길동 준비서면 초안 작성"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    className="input flex-1 sm:w-36 sm:flex-none"
                    value={quickDue}
                    onChange={(e) => setQuickDue(e.target.value)}
                    aria-label="마감일"
                  />
                  <button
                    type="submit"
                    disabled={!quickText.trim()}
                    className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-40 flex-shrink-0"
                    style={{ background: "#182B49" }}
                  >
                    추가
                  </button>
                </div>
              </form>

              {pendingTodos.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">
                  남아 있는 할 일이 없습니다.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
                  {pendingTodos.slice(0, 12).map((t, idx) => {
                    const d = t.dueDate ? dday(t.dueDate) : null;
                    return (
                      <div key={`${t.caseId}-${t.id}-${idx}`} className="py-2.5 flex items-start gap-2.5">
                        {!t.journal && onToggleTodoDone ? (
                          <button
                            type="button"
                            onClick={() => onToggleTodoDone(t)}
                            className="mt-0.5 w-4 h-4 rounded border border-slate-300 hover:border-slate-700 flex-shrink-0 transition-colors"
                            title="완료 처리"
                          />
                        ) : (
                          <span className="mt-1 w-2 h-2 rounded-full bg-sky-500 flex-shrink-0 ml-1" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (t.journal) onNavigate("journal");
                            else if (t.caseId && !t.standalone) onSelectCase(t.caseId, "todos");
                          }}
                          className="flex-1 min-w-0 text-left group"
                        >
                          <div className="text-sm text-slate-800 group-hover:text-indigo-700 truncate">
                            {t.text}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {t.caseTitle || (t.journal ? "업무일지" : "일반 할 일")}
                            {t.priority === "높음" && (
                              <span className="ml-1.5 text-rose-600 font-semibold">높음</span>
                            )}
                          </div>
                        </button>
                        {t.dueDate && (
                          <span
                            className={`text-xs flex-shrink-0 tabular-nums ${
                              t.overdue
                                ? "text-rose-600 font-semibold"
                                : d !== null && d <= 3
                                  ? "text-amber-600 font-semibold"
                                  : "text-slate-400"
                            }`}
                          >
                            {t.dueDate.slice(5).replace("-", "/")}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {pendingBriefs.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">
                  제출 대기 중인 서면이 없습니다.
                </div>
              ) : (
                pendingBriefs.map((b) => (
                  <div key={`${b.caseId}-${b.id}`} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectCase(b.caseId, "briefs")}
                      className="min-w-0 flex-1 text-left group"
                    >
                      <div className="text-sm font-medium text-slate-800 group-hover:text-indigo-700 truncate">
                        {b.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {b.caseTitle} {b.preparedDate ? `(작성 ${fmtDate(b.preparedDate)})` : ""}
                      </div>
                    </button>
                    {onQuickSubmitBrief && (
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => onQuickSubmitBrief(b.caseId, b.id, todayDateStr)}
                          className="text-[11px] px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors"
                        >
                          오늘 제출
                        </button>
                        {yest && (
                          <button
                            type="button"
                            onClick={() => onQuickSubmitBrief(b.caseId, b.id, yest)}
                            className="text-[11px] px-2 py-1 rounded-md border border-slate-200 hover:border-slate-400 text-slate-600 transition-colors"
                          >
                            어제
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* 우상단: 오늘과 다가오는 일정 (기일 / 회의와 공적 일정 / 상담 구분) */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900">오늘과 다가오는 일정 (14일)</h2>
            <button
              type="button"
              onClick={() => onNavigate("calendar")}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              달력 보기 →
            </button>
          </div>

          {/* 일정 유형 필터 탭 */}
          <div className="flex items-center gap-1.5 mb-3 flex-wrap">
            {[
              { key: "all", label: `전체 ${upcomingSchedules.length}`, activeCls: "bg-slate-900 text-white border-slate-900" },
              { key: "hearing", label: `기일 ${courtHearings.length}`, activeCls: "bg-sky-700 text-white border-sky-700" },
              { key: "official", label: `회의/공적 ${officialItems.length}`, activeCls: "bg-teal-700 text-white border-teal-700" },
              { key: "consult", label: `상담 ${consultItems.length}`, activeCls: "bg-violet-700 text-white border-violet-700" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setScheduleFilter(tab.key)}
                className={`text-[11px] px-2.5 py-1 rounded-full border font-medium transition-colors ${
                  scheduleFilter === tab.key
                    ? tab.activeCls
                    : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {visibleSchedules.length === 0 ? (
            <div className="text-xs text-slate-400 py-10 text-center">
              14일 안에 예정된 해당 일정이 없습니다.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
              {visibleSchedules.slice(0, 12).map((item) => (
                <div key={item.key} className="py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (item.caseId) onSelectCase(item.caseId, "overview");
                      else if (item.kind === "consult") onNavigate("journal");
                      else onNavigate("calendar");
                    }}
                    className="flex items-start gap-3 min-w-0 flex-1 text-left group"
                  >
                    <div className="w-20 sm:w-24 flex-shrink-0">
                      <div className={`text-xs font-semibold tabular-nums ${item.dday === 0 ? "text-rose-600" : "text-slate-700"}`}>
                        {item.dday === 0 ? "오늘" : formatDotDateWithDay(item.date).slice(5)}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {item.time || "시간 미정"}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {item.kind === "hearing" ? (
                          <TypeBadge type={item.caseType} />
                        ) : item.kind === "official" ? (
                          <span className="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded text-[11px] border font-semibold bg-teal-50 text-teal-800 border-teal-200">
                            {item.category}
                          </span>
                        ) : (
                          <span className="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded text-[11px] border font-semibold bg-violet-50 text-violet-700 border-violet-200">
                            상담
                          </span>
                        )}
                        <span className="text-sm font-medium text-slate-800 group-hover:text-indigo-700 truncate">
                          {item.title}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {item.sub}
                      </div>
                    </div>
                  </button>
                  {item.kind === "hearing" && onOpenClientNotice && item.caseObj && (
                    <button
                      type="button"
                      onClick={() => onOpenClientNotice(item.caseObj, item.hearing)}
                      className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 hover:border-slate-400 text-slate-600 flex-shrink-0 transition-colors"
                      title="의뢰인 기일 안내 카톡/메일 초안"
                    >
                      의뢰인 안내
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 좌하단: 기한 (30일 내 마감) */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-slate-900">기한 (30일 내 마감)</h2>
            <span className="text-[11px] text-slate-400">⚠ = 담당 변호사 미확인</span>
          </div>

          {deadlines30.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              30일 안에 마감되는 불변기간이 없습니다.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
              {deadlines30.map((m) => {
                const urgent = m.dday !== null && m.dday <= 3;
                return (
                  <div key={`${m.caseId}-${m.id}`} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectCase(m.caseId, "overview")}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                    >
                      <span
                        className={`w-12 text-xs font-bold tabular-nums flex-shrink-0 ${
                          urgent ? "text-rose-600" : "text-amber-600"
                        }`}
                      >
                        {formatDdayText(m.dday)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800 group-hover:text-indigo-700 truncate flex items-center gap-1.5">
                          <span className="truncate">{m.title}</span>
                          {m.unconfirmed && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 flex-shrink-0">
                              ⚠ 미확인
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {m.caseNumber && m.caseNumber !== "—" ? `${m.caseNumber} ` : ""}
                          {m.caseTitle}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-xs text-slate-500 tabular-nums">
                        {formatDotDateWithDay(m.date).slice(5)}
                      </span>
                      {m.unconfirmed && onConfirmDeadline && (
                        <button
                          type="button"
                          onClick={() => onConfirmDeadline(m.caseId, m.id)}
                          className="text-[11px] px-2 py-1 rounded-md text-white font-medium"
                          style={{ background: "#182B49" }}
                          title="계산 근거 확인 완료로 확정"
                        >
                          확인
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 우하단: 관심 사건과 최근 진행 */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRightBottomTab("starred")}
                className={`text-sm font-bold px-2.5 py-1 rounded-lg transition-colors ${
                  rightBottomTab === "starred" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                관심 사건 ★ <span className="ml-0.5 text-xs opacity-80">{starredCases.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightBottomTab("recent")}
                className={`text-sm font-bold px-2.5 py-1 rounded-lg transition-colors ${
                  rightBottomTab === "recent" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                최근 진행
              </button>
            </div>
          </div>

          {rightBottomTab === "starred" ? (
            starredCases.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">
                사건 목록에서 별표(★)를 눌러 핵심 사건을 고정해 두세요.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
                {starredCases.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCase(c.id, "overview")}
                    className="w-full py-2.5 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-amber-500 text-xs">★</span>
                        <TypeBadge type={c.type} />
                        <span className="text-sm font-semibold text-slate-800 truncate">{c.title}</span>
                      </div>
                      <span className="text-xs text-slate-400 flex-shrink-0">{c.client}</span>
                    </div>
                    {(c.issueMemo || c.caseNumber) && (
                      <div className="text-xs text-slate-500 truncate mt-1 pl-5">
                        {c.issueMemo || `${c.court || ""} ${c.caseNumber || ""}`.trim()}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )
          ) : recentTimeline.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">최근 기록된 진행내역이 없습니다.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
              {recentTimeline.map((t, idx) => (
                <button
                  key={`${t.caseId}-${t.id}-${idx}`}
                  type="button"
                  onClick={() => onSelectCase(t.caseId, "overview")}
                  className="w-full py-2.5 flex items-start justify-between gap-3 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-800 truncate">{t.content}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {t.caseTitle}
                      {t.detail ? ` (${t.detail})` : ""}
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 flex-shrink-0 tabular-nums">
                    {t.date.slice(5).replace("-", "/")}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
