import { useMemo, useState } from "react";
import { buildMonthCalendar, buildMonthScheduleCsv, buildMonthReportHtml } from "../calendarExport";
import { formatDotDateWithDay, getWeekdayKo } from "../deadlineRules";
import { OFFICIAL_CATEGORIES } from "../officialSchedules";

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CalendarView({
  cases = [],
  officialSchedules = {},
  consultations = {},
  todayDateStr,
  onSelectCase,
  onNavigateJournal,
  onUpdateOfficial,
  onDismissOfficial,
}) {
  const initYear = Number(String(todayDateStr || "").slice(0, 4)) || new Date().getFullYear();
  const initMonth = Number(String(todayDateStr || "").slice(5, 7)) || (new Date().getMonth() + 1);

  const [year, setYear] = useState(initYear);
  const [month, setMonth] = useState(initMonth);
  const [showHearings, setShowHearings] = useState(true);
  const [showDeadlines, setShowDeadlines] = useState(true);
  const [showOfficials, setShowOfficials] = useState(true);
  const [showConsults, setShowConsults] = useState(true);
  const [includeTodos, setIncludeTodos] = useState(false);

  // 회의/공적 일정 상세 편집 팝업 상태
  const [selectedOfficial, setSelectedOfficial] = useState(null);
  const [officialMemoDraft, setOfficialMemoDraft] = useState("");
  const [officialCatDraft, setOfficialCatDraft] = useState("회의");

  const calendar = useMemo(
    () =>
      buildMonthCalendar(year, month, cases, todayDateStr, {
        includeHearings: showHearings,
        includeDeadlines: showDeadlines,
        includeOfficials: showOfficials,
        includeConsults: showConsults,
        includeTodos,
        officialSchedules,
        consultations,
      }),
    [year, month, cases, todayDateStr, showHearings, showDeadlines, showOfficials, showConsults, includeTodos, officialSchedules, consultations],
  );

  const moveMonth = (delta) => {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth() + 1);
  };

  const goToday = () => {
    setYear(initYear);
    setMonth(initMonth);
  };

  const extraExport = { officialSchedules, consultations };

  const exportCsv = () => {
    const csv = buildMonthScheduleCsv(year, month, cases, todayDateStr, extraExport);
    downloadBlob(csv, `사건일정_${year}년_${String(month).padStart(2, "0")}월.csv`, "text/csv;charset=utf-8");
  };

  const exportWord = () => {
    const html = buildMonthReportHtml(year, month, cases, todayDateStr, extraExport);
    downloadBlob(html, `사건일정_${year}년_${String(month).padStart(2, "0")}월.doc`, "application/msword;charset=utf-8");
  };

  const printReport = () => {
    const html = buildMonthReportHtml(year, month, cases, todayDateStr, extraExport);
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => win.print(), 200);
  };

  const handleEventClick = (ev) => {
    if (ev.caseId) {
      onSelectCase(ev.caseId, ev.tab || "overview");
      return;
    }
    if (ev.kind === "official" && ev.raw) {
      setSelectedOfficial(ev.raw);
      setOfficialMemoDraft(ev.raw.memo || "");
      setOfficialCatDraft(ev.raw.category || "회의");
      return;
    }
    if (ev.kind === "consult" && onNavigateJournal) {
      onNavigateJournal();
    }
  };

  const saveOfficialModal = async () => {
    if (!selectedOfficial || !onUpdateOfficial) {
      setSelectedOfficial(null);
      return;
    }
    await onUpdateOfficial(selectedOfficial.id, {
      category: officialCatDraft,
      memo: officialMemoDraft,
    });
    setSelectedOfficial(null);
  };

  const dismissOfficialModal = async () => {
    if (!selectedOfficial || !onDismissOfficial) return;
    if (!window.confirm(`"${selectedOfficial.summary}" 일정을 캘린더에서 숨길까요?`)) return;
    await onDismissOfficial(selectedOfficial.id);
    setSelectedOfficial(null);
  };

  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

  const eventTone = (kind) =>
    kind === "deadline"
      ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200/70"
      : kind === "hearing"
        ? "bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/70"
        : kind === "official"
          ? "bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200/80"
          : kind === "consult"
            ? "bg-violet-50 hover:bg-violet-100 text-violet-800 border-violet-200/80"
            : "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200/70";

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      {/* 상단 바 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-xl font-bold text-slate-900 tracking-tight tabular-nums">
            {year}년 {month}월
          </h1>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
            <button type="button" onClick={() => moveMonth(-1)} className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 border-r border-slate-200">
              ‹
            </button>
            <button type="button" onClick={goToday} className="px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 border-r border-slate-200">
              오늘
            </button>
            <button type="button" onClick={() => moveMonth(1)} className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">
              ›
            </button>
          </div>
        </div>

        {/* 리포트 내려받기 */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-slate-400 mr-1">{month}월 리포트</span>
          <button
            type="button"
            onClick={exportWord}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            워드(.doc)
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            엑셀(.csv)
          </button>
          <button
            type="button"
            onClick={printReport}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            인쇄
          </button>
        </div>
      </div>

      {/* 구분별 토글 필터 범례 (눌러서 켜고 끄기 가능) */}
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        <button
          type="button"
          onClick={() => setShowHearings((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-medium transition-opacity ${
            showHearings ? "bg-sky-50 text-sky-800 border-sky-200" : "bg-white text-slate-400 border-slate-200 opacity-60 line-through"
          }`}
        >
          기일
        </button>
        <button
          type="button"
          onClick={() => setShowDeadlines((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-medium transition-opacity ${
            showDeadlines ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-white text-slate-400 border-slate-200 opacity-60 line-through"
          }`}
        >
          ⚑ 기한 마감
        </button>
        <button
          type="button"
          onClick={() => setShowOfficials((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-medium transition-opacity ${
            showOfficials ? "bg-teal-50 text-teal-800 border-teal-200" : "bg-white text-slate-400 border-slate-200 opacity-60 line-through"
          }`}
        >
          회의/공적 일정
        </button>
        <button
          type="button"
          onClick={() => setShowConsults((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-medium transition-opacity ${
            showConsults ? "bg-violet-50 text-violet-800 border-violet-200" : "bg-white text-slate-400 border-slate-200 opacity-60 line-through"
          }`}
        >
          상담/미팅
        </button>
        <button
          type="button"
          onClick={() => setIncludeTodos((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-medium transition-opacity ${
            includeTodos ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-white text-slate-400 border-slate-200"
          }`}
        >
          할 일 마감
        </button>
        <span className="text-slate-400 ml-auto hidden sm:inline">항목을 눌러 켜고 끌 수 있습니다</span>
      </div>

      {/* 데스크톱 월간 달력 그리드 */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="grid grid-cols-7 border-b border-slate-200">
          {weekdays.map((wd, idx) => (
            <div
              key={wd}
              className={`py-2.5 text-center text-xs font-semibold ${
                idx === 0 ? "text-rose-600" : idx === 6 ? "text-sky-700" : "text-slate-600"
              }`}
            >
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {calendar.cells.map((cell) => {
            const isSunOrHol = cell.dow === 0 || Boolean(cell.holiday);
            const isSat = cell.dow === 6;
            return (
              <div
                key={cell.dateStr}
                className={`min-h-[112px] p-2 border-b border-r border-slate-100 last:border-r-0 ${
                  cell.isToday ? "bg-amber-50/40" : cell.inMonth ? "bg-white" : "bg-slate-50/40"
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span
                    className={`text-xs tabular-nums ${
                      cell.isToday
                        ? "font-bold text-slate-900 underline decoration-amber-500 decoration-2 underline-offset-2"
                        : !cell.inMonth
                          ? "text-slate-300"
                          : isSunOrHol
                            ? "font-semibold text-rose-600"
                            : isSat
                              ? "font-semibold text-sky-700"
                              : "font-medium text-slate-700"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {cell.holiday && cell.inMonth && (
                    <span className="text-[10px] text-rose-500 truncate max-w-[80px]">{cell.holiday}</span>
                  )}
                </div>

                <div className="space-y-1">
                  {cell.events.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => handleEventClick(ev)}
                      title={`${ev.category || ""} ${ev.caseTitle || ev.label}${ev.place ? ` (${ev.place})` : ""}`}
                      className={`w-full text-left text-[11px] leading-tight px-1.5 py-1 rounded border truncate transition-colors ${eventTone(ev.kind)}`}
                    >
                      {ev.kind === "deadline" && <span className="mr-0.5">⚑</span>}
                      {ev.kind === "official" && <span className="font-semibold mr-1">[{ev.category}]</span>}
                      {ev.kind === "consult" && <span className="font-semibold mr-1">[상담]</span>}
                      {ev.display}
                      {ev.unconfirmed && <span className="ml-0.5 font-bold">⚠</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 모바일(좁은 화면) 월간 일정 목록 */}
      <div className="md:hidden bg-white rounded-xl border border-slate-200/90 divide-y divide-slate-100">
        {calendar.monthEvents.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            {month}월에 예정된 일정이 없습니다.
          </div>
        ) : (
          calendar.monthEvents.map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => handleEventClick(ev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-700 tabular-nums">
                  {ev.date.slice(5).replace("-", ".")}({getWeekdayKo(ev.date)}) {ev.time}
                </div>
                <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                  {ev.caseTitle || ev.label}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {ev.kind === "official" || ev.kind === "consult"
                    ? (ev.place || ev.memo || "")
                    : `${ev.label}${ev.place ? ` (${ev.place})` : ""}`}
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded flex-shrink-0 border ${eventTone(ev.kind)}`}
              >
                {ev.category || (ev.kind === "deadline" ? "기한" : "기일")}
              </span>
            </button>
          ))
        )}
      </div>

      {/* 회의/공적 일정 상세 및 분류 변경 모달 */}
      {selectedOfficial && (
        <div
          className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
          onClick={() => setSelectedOfficial(null)}
        >
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-slate-900">{selectedOfficial.summary}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {formatDotDateWithDay(selectedOfficial.date)} {selectedOfficial.time || ""}
                  {selectedOfficial.location ? ` / ${selectedOfficial.location}` : ""}
                </div>
              </div>
              <button type="button" onClick={() => setSelectedOfficial(null)} className="text-slate-400 hover:text-slate-700 text-lg px-1">
                ✕
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-600 mb-1.5">일정 분류</div>
                <div className="flex gap-2">
                  {OFFICIAL_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setOfficialCatDraft(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        officialCatDraft === cat
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-600 mb-1">메모</div>
                <textarea
                  className="input min-h-[84px]"
                  placeholder="회의 안건, 참석자, 준비사항 메모"
                  value={officialMemoDraft}
                  onChange={(e) => setOfficialMemoDraft(e.target.value)}
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
              {onDismissOfficial ? (
                <button
                  type="button"
                  onClick={dismissOfficialModal}
                  className="text-xs text-rose-500 hover:text-rose-700"
                >
                  일정 숨기기
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedOfficial(null)} className="btn-ghost text-xs">취소</button>
                <button
                  type="button"
                  onClick={saveOfficialModal}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white"
                  style={{ background: "#182B49" }}
                >
                  저장
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
