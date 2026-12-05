import { useMemo, useState } from "react";
import { buildMonthCalendar, buildMonthScheduleCsv, buildMonthReportHtml } from "../calendarExport";
import { getWeekdayKo } from "../deadlineRules";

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

export default function CalendarView({ cases = [], todayDateStr, onSelectCase }) {
  const initYear = Number(String(todayDateStr || "").slice(0, 4)) || new Date().getFullYear();
  const initMonth = Number(String(todayDateStr || "").slice(5, 7)) || (new Date().getMonth() + 1);

  const [year, setYear] = useState(initYear);
  const [month, setMonth] = useState(initMonth);
  const [includeTodos, setIncludeTodos] = useState(false);

  const calendar = useMemo(
    () => buildMonthCalendar(year, month, cases, todayDateStr, { includeTodos }),
    [year, month, cases, todayDateStr, includeTodos],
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

  const exportCsv = () => {
    const csv = buildMonthScheduleCsv(year, month, cases, todayDateStr);
    downloadBlob(csv, `사건일정_${year}년_${String(month).padStart(2, "0")}월.csv`, "text/csv;charset=utf-8");
  };

  const exportWord = () => {
    const html = buildMonthReportHtml(year, month, cases, todayDateStr);
    downloadBlob(html, `사건일정_${year}년_${String(month).padStart(2, "0")}월.doc`, "application/msword;charset=utf-8");
  };

  const printReport = () => {
    const html = buildMonthReportHtml(year, month, cases, todayDateStr);
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => win.print(), 200);
  };

  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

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
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={includeTodos}
              onChange={(e) => setIncludeTodos(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>할 일 마감일도 보기</span>
          </label>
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

      {/* 범례 */}
      <div className="flex items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200/80 font-medium">
          기일
        </span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/80 font-medium">
          ⚑ 기한 마감
        </span>
        {includeTodos && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 font-medium">
            할 일
          </span>
        )}
        <span className="text-slate-400 ml-auto">일정을 누르면 해당 사건으로 이동합니다</span>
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
                  {cell.events.map((ev) => {
                    const cls =
                      ev.kind === "deadline"
                        ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200/70"
                        : ev.kind === "hearing"
                          ? "bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/70"
                          : "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200/70";
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => onSelectCase(ev.caseId, ev.tab)}
                        title={`${ev.caseTitle} (${ev.label}${ev.place ? ` / ${ev.place}` : ""})`}
                        className={`w-full text-left text-[11px] leading-tight px-1.5 py-1 rounded border truncate transition-colors ${cls}`}
                      >
                        {ev.kind === "deadline" && <span className="mr-0.5">⚑</span>}
                        {ev.display}
                        {ev.unconfirmed && <span className="ml-0.5 font-bold">⚠</span>}
                      </button>
                    );
                  })}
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
              onClick={() => onSelectCase(ev.caseId, ev.tab)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-700 tabular-nums">
                  {ev.date.slice(5).replace("-", ".")}({getWeekdayKo(ev.date)}) {ev.time}
                </div>
                <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">{ev.caseTitle}</div>
                <div className="text-xs text-slate-500 truncate">{ev.label} {ev.place}</div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded flex-shrink-0 ${
                  ev.kind === "deadline"
                    ? "bg-rose-50 text-rose-700"
                    : ev.kind === "hearing"
                      ? "bg-sky-50 text-sky-800"
                      : "bg-amber-50 text-amber-800"
                }`}
              >
                {ev.kind === "deadline" ? "기한" : ev.kind === "hearing" ? "기일" : "할 일"}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
