import { dday, fmtDate, TYPES } from "../utils";
import { CASE_SORT_OPTIONS, getCaseNextDeadline } from "../caseList";
import { isDeadlineUnconfirmed, formatDotDateWithDay } from "../deadlineRules";
import { buildCasesTableCsv } from "../calendarExport";
import { isNonHearingEventType } from "../officialSchedules";
import { TypeBadge } from "./Badges";
import PhoneChips from "./PhoneChips";

function downloadTextFile(content, filename, mime = "text/csv;charset=utf-8") {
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

function formatDdayLabel(n) {
  if (n === null || n === undefined) return "";
  if (n === 0) return "D-day";
  if (n > 0) return `D-${n}`;
  return `D+${Math.abs(n)}`;
}

export default function CaseListView({
  filtered = [],
  statusFilter,
  onlyStarred,
  typeFilter,
  caseSort,
  onlyActionable,
  onlyCollaboration = false,
  search,
  statusCounts = {},
  starredCount = 0,
  viewMode = "table", // table | split
  onChangeStatusFilter,
  onToggleOnlyStarred,
  onChangeTypeFilter,
  onChangeCaseSort,
  onToggleOnlyActionable,
  onToggleOnlyCollaboration,
  onChangeSearch,
  onChangeViewMode,
  onSelectCase,
  onToggleStar,
  onOpenNewCase,
}) {
  const searching = search.trim().length > 0;

  const handleExportCsv = () => {
    const csv = buildCasesTableCsv(filtered);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(csv, `사건목록_${stamp}.csv`);
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      {/* 상단 제목과 액션 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">사건 목록</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            행을 누르면 사건 상세로 이동합니다. ⚠ 표시는 아직 확인 체크하지 않은 불변기간입니다.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="hidden md:inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onChangeViewMode("table")}
              className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                viewMode === "table" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              표 보기
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode("split")}
              className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                viewMode === "split" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              분할 보기
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            엑셀 내려받기
          </button>
          <button
            type="button"
            onClick={onOpenNewCase}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white transition-colors"
            style={{ background: "#182B49" }}
          >
            + 사건 등록
          </button>
        </div>
      </div>

      {/* 상태 탭 (진행중 / 관심사건 / 종결) */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        {[
          { key: "active", label: `진행중 사건 ${statusCounts["진행중"] ?? 0}`, active: !onlyStarred && statusFilter === "진행중" && !searching, onClick: () => { onToggleOnlyStarred(false); onChangeStatusFilter("진행중"); } },
          { key: "starred", label: `관심사건 ★ ${starredCount}`, active: onlyStarred && !searching, onClick: () => { onChangeStatusFilter("진행중"); onToggleOnlyStarred(true); } },
          { key: "closed", label: `종결 사건 ${statusCounts["종결"] ?? 0}`, active: !onlyStarred && statusFilter === "종결" && !searching, onClick: () => { onToggleOnlyStarred(false); onChangeStatusFilter("종결"); } },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={tab.onClick}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px ${
              tab.active
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
        {searching && (
          <span className="ml-2 text-xs text-indigo-600 font-medium">
            검색 결과 (종결 사건 포함)
          </span>
        )}
      </div>

      {/* 단일 행 필터 바 */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="input bg-white"
          style={{ width: "136px" }}
          value={typeFilter}
          onChange={(e) => onChangeTypeFilter(e.target.value)}
          aria-label="사건구분 필터"
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t === "전체" ? "사건구분 전체" : t}
            </option>
          ))}
        </select>

        <select
          className="input bg-white"
          style={{ width: "130px" }}
          value={caseSort}
          onChange={(e) => onChangeCaseSort(e.target.value)}
          aria-label="정렬 기준"
        >
          {CASE_SORT_OPTIONS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onToggleOnlyActionable}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            onlyActionable
              ? "bg-amber-50 border-amber-400 text-amber-800"
              : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
          }`}
        >
          할 일과 기한만
        </button>

        {onToggleOnlyCollaboration && (
          <button
            type="button"
            onClick={onToggleOnlyCollaboration}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              onlyCollaboration
                ? "bg-teal-50 border-teal-400 text-teal-800"
                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            협업만
          </button>
        )}

        <input
          className="input bg-white flex-1 min-w-[200px] max-w-sm"
          placeholder="사건번호, 사건명, 의뢰인, 담당 수사관, 전화번호 검색"
          value={search}
          onChange={(e) => onChangeSearch(e.target.value)}
        />

        <span className="text-xs text-slate-500 ml-auto tabular-nums">
          총 {filtered.length}건
        </span>
      </div>

      {/* 모바일 전용 사건 카드 리스트 (가로 스크롤 없음) */}
      <div className="md:hidden space-y-2.5">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/90 py-10 text-center text-sm text-slate-400">
            {searching
              ? "검색 조건에 맞는 사건이 없습니다."
              : onlyStarred
                ? "관심사건으로 표시된 사건이 없습니다."
                : "표시할 사건이 없습니다."}
          </div>
        ) : (
          filtered.map((c) => {
            const nextHearing = (c.hearings || [])
              .filter((h) => h && !isNonHearingEventType(h) && dday(h.date) >= 0)
              .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
            const nextDeadline = getCaseNextDeadline(c);
            const dlDday = nextDeadline ? dday(nextDeadline.date) : null;
            const dlUnconfirmed = nextDeadline ? isDeadlineUnconfirmed(nextDeadline) : false;
            const pendingTodosCount = (c.todos || []).filter((t) => t && !t.done && !t.fromCalendar).length;

            return (
              <div
                key={c.id}
                onClick={() => onSelectCase(c.id, "overview")}
                className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:bg-slate-50 transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStar(c);
                      }}
                      className={`text-base leading-none pr-0.5 ${c.starred ? "text-amber-400" : "text-slate-300"}`}
                      aria-label={c.starred ? "관심사건 해제" : "관심사건 고정"}
                    >
                      ★
                    </button>
                    <TypeBadge type={c.type} />
                    {c.collaboration && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 font-semibold">
                        {c.collaboration}
                      </span>
                    )}
                    {c.stage && c.stage !== "법원" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">
                        {c.stage}
                      </span>
                    )}
                    {c.status === "종결" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">종결</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {pendingTodosCount > 0 && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        할 일 {pendingTodosCount}
                      </span>
                    )}
                    {nextDeadline && (
                      <span
                        className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                          dlDday !== null && dlDday <= 3 ? "text-rose-600" : "text-amber-600"
                        }`}
                      >
                        {formatDdayLabel(dlDday)}{dlUnconfirmed ? " ⚠" : ""}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  {c.caseNumber && c.caseNumber !== "—" && (
                    <div className="text-xs font-semibold text-slate-500">{c.caseNumber}</div>
                  )}
                  <div className="text-base font-bold text-slate-900 leading-snug mt-0.5">{c.title}</div>
                </div>

                <div className="text-xs text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
                  {c.court && c.court !== "—" && <span>{c.court}</span>}
                  {c.division && <span className="text-slate-700 font-medium">{c.division}</span>}
                  {c.client && <span>의뢰인 {c.client}</span>}
                  {c.opponent && c.opponent !== "—" && <span>상대방 {c.opponent}</span>}
                  {c.manager && <span>담당 {c.manager}</span>}
                </div>

                {(c.division || c.managerContact) && (
                  <PhoneChips
                    text={[c.division, c.managerContact].filter(Boolean).join(" ")}
                    compact
                  />
                )}

                {(nextHearing || nextDeadline) && (
                  <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                    {nextDeadline && (
                      <div className="flex items-center justify-between gap-2 text-rose-700">
                        <span className="font-medium truncate">
                          기한: {nextDeadline.title}{dlUnconfirmed ? " (미확인)" : ""}
                        </span>
                        <span className="tabular-nums flex-shrink-0">
                          {formatDotDateWithDay(nextDeadline.date).slice(5)}
                        </span>
                      </div>
                    )}
                    {nextHearing && (
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span className="truncate">
                          기일: {nextHearing.type}{nextHearing.result ? ` (${nextHearing.result})` : ""}
                        </span>
                        <span className="tabular-nums flex-shrink-0">
                          {fmtDate(nextHearing.date).slice(5)}{nextHearing.time ? ` ${nextHearing.time}` : ""}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 데스크톱 전체 폭 테이블 (흰 바탕 + 얇은 가로선, 컬러셀 없음) */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-x-auto">
        <table className="w-full text-left border-collapse table-fixed min-w-[1140px]">
          <colgroup>
            <col className="w-[3%]" />
            <col className="w-[7.5%]" />
            <col className="w-[10%]" />
            <col className="w-[29.5%]" />
            <col className="w-[7%]" />
            <col className="w-[6.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[8.5%]" />
            <col className="w-[10%]" />
            <col className="w-[10.5%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
              <th className="py-3 pl-3 pr-1 text-center whitespace-nowrap">★</th>
              <th className="py-3 px-1.5 whitespace-nowrap">구분</th>
              <th className="py-3 px-2 whitespace-nowrap">관할기관</th>
              <th className="py-3 px-3 whitespace-nowrap">사건번호와 사건명</th>
              <th className="py-3 px-2 whitespace-nowrap">재판부/담당</th>
              <th className="py-3 px-1.5 whitespace-nowrap">지위</th>
              <th className="py-3 px-2 whitespace-nowrap">의뢰인</th>
              <th className="py-3 px-2 whitespace-nowrap">상대방</th>
              <th className="py-3 px-2 whitespace-nowrap">다음 기일</th>
              <th className="py-3 pl-2 pr-3 whitespace-nowrap">다음 기한</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-12 text-center text-sm text-slate-400">
                  {searching
                    ? "검색 조건에 맞는 사건이 없습니다."
                    : onlyStarred
                      ? "관심사건으로 표시된 사건이 없습니다."
                      : "표시할 사건이 없습니다."}
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const nextHearing = (c.hearings || [])
                  .filter((h) => h && !isNonHearingEventType(h) && dday(h.date) >= 0)
                  .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
                const nextDeadline = getCaseNextDeadline(c);
                const dlDday = nextDeadline ? dday(nextDeadline.date) : null;
                const dlUnconfirmed = nextDeadline ? isDeadlineUnconfirmed(nextDeadline) : false;
                const pendingTodosCount = (c.todos || []).filter((t) => t && !t.done && !t.fromCalendar).length;

                return (
                  <tr
                    key={c.id}
                    onClick={() => onSelectCase(c.id, "overview")}
                    className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                  >
                    <td
                      className="py-3 pl-3 pr-1 align-top text-center"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStar(c);
                      }}
                    >
                      <button
                        type="button"
                        className={`text-base leading-none transition-colors ${
                          c.starred ? "text-amber-400" : "text-slate-300 hover:text-amber-300"
                        }`}
                        title={c.starred ? "관심사건 해제" : "관심사건 고정"}
                      >
                        ★
                      </button>
                    </td>
                    <td className="py-3 px-1.5 align-top">
                      <TypeBadge type={c.type} />
                      {c.status === "종결" && (
                        <div className="mt-1 text-[10px] text-slate-400 font-medium">종결</div>
                      )}
                    </td>
                    <td className="py-3 px-2 align-top">
                      <div className="text-xs font-medium text-slate-700 leading-snug break-keep break-words">
                        {c.court || "—"}
                      </div>
                      {c.stage && c.stage !== "법원" && (
                        <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded border border-slate-200 text-slate-500 whitespace-nowrap">
                          {c.stage} 단계
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {c.caseNumber && c.caseNumber !== "—" && (
                          <span className="text-xs font-bold text-slate-900 underline decoration-slate-300 underline-offset-2 whitespace-nowrap">
                            {c.caseNumber}
                          </span>
                        )}
                        {c.collaboration && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-semibold whitespace-nowrap">
                            {c.collaboration}
                          </span>
                        )}
                        {pendingTodosCount > 0 && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold whitespace-nowrap"
                            title={`미완료 할 일 ${pendingTodosCount}건`}
                          >
                            할 일 {pendingTodosCount}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-800 mt-0.5 leading-snug break-keep break-words">
                        {c.title}
                      </div>
                      {c.issueMemo && (
                        <div className="text-[11px] text-slate-400 truncate mt-0.5" title={c.issueMemo}>
                          {c.issueMemo}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2 align-top text-xs text-slate-600 leading-snug break-keep break-words">
                      {c.division || "—"}
                    </td>
                    <td className="py-3 px-1.5 align-top text-xs text-slate-600 leading-snug break-keep break-words">
                      {c.partyRole || "—"}
                    </td>
                    <td className="py-3 px-2 align-top text-xs font-medium text-slate-800 leading-snug break-keep break-words">
                      {c.client || "—"}
                    </td>
                    <td className="py-3 px-2 align-top text-xs text-slate-600 leading-snug break-keep break-words">
                      {c.opponent || "—"}
                    </td>
                    <td className="py-3 px-2 align-top">
                      {nextHearing ? (
                        <div>
                          <div className="text-xs font-medium text-slate-800 tabular-nums flex flex-wrap gap-x-1 leading-snug">
                            <span className="whitespace-nowrap">{fmtDate(nextHearing.date)}</span>
                            {nextHearing.time && (
                              <span className="whitespace-nowrap text-slate-500">{nextHearing.time}</span>
                            )}
                          </div>
                          <div
                            className="text-[11px] text-slate-500 leading-snug break-keep break-words line-clamp-2 mt-0.5"
                            title={`${nextHearing.type}${nextHearing.result ? ` (${nextHearing.result})` : ""}`}
                          >
                            {nextHearing.type}
                            {nextHearing.result ? ` (${nextHearing.result})` : ""}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-3 pl-2 pr-3 align-top">
                      {nextDeadline ? (
                        <div>
                          <div
                            className={`text-xs font-bold tabular-nums flex flex-wrap items-center gap-x-1 gap-y-0.5 leading-snug ${
                              dlDday !== null && dlDday <= 3 ? "text-rose-600" : "text-amber-600"
                            }`}
                          >
                            <span className="whitespace-nowrap">{formatDdayLabel(dlDday)}</span>
                            <span className="font-normal text-slate-400 whitespace-nowrap">
                              {formatDotDateWithDay(nextDeadline.date).slice(5)}
                            </span>
                            {dlUnconfirmed && <span title="담당 변호사 미확인">⚠</span>}
                          </div>
                          <div
                            className="text-[11px] text-slate-600 leading-snug break-keep break-words line-clamp-2 mt-0.5"
                            title={nextDeadline.title}
                          >
                            {nextDeadline.title}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
