import { COURT_SEARCH_URL, ECFS_URL } from "../courtSync";
import { TypeBadge } from "./Badges";
import OverviewTab from "./OverviewTab";
import TodosTab from "./TodosTab";
import BriefsTab from "./BriefsTab";

export default function CaseDetailPanel({
  selected,
  activeTab,
  onChangeTab,
  showBackButton = false,
  onBack,
  copiedCaseNo,
  onCopyCaseNumber,
  bindingNotice,
  onCloseBindingNotice,
  onCopyBindingCode,
  onUpdateCase,
  onEditCase,
  onDeleteCase,
  onOpenCourtSync,
  onOpenClientNotice,
  onPushTodo,
}) {
  if (!selected) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400 text-sm py-20">
        사건을 선택하세요
      </div>
    );
  }

  const openCourtPortal = async (url) => {
    if (selected.caseNumber && selected.caseNumber !== "—") {
      await onCopyCaseNumber(selected.caseNumber);
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const pendingTodoCount = (selected.todos || []).filter((t) => t && !t.done && !t.fromCalendar).length;
  const pendingBriefCount = (selected.briefs || []).filter((b) => b && b.status !== "submitted").length;

  return (
    <div className="flex-1 flex flex-col min-w-0">
      {/* 상단 사건 헤더 */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-4">
        <div className="max-w-7xl mx-auto">
          {showBackButton && (
            <button
              type="button"
              onClick={onBack}
              className="text-xs text-slate-500 hover:text-slate-900 mb-2 inline-flex items-center gap-1 font-medium"
            >
              ← 사건 목록으로
            </button>
          )}

          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onUpdateCase({ ...selected, starred: !selected.starred })}
                  className={`text-lg leading-none transition-colors ${
                    selected.starred ? "text-amber-400" : "text-slate-300 hover:text-amber-300"
                  }`}
                  title={selected.starred ? "관심사건 해제" : "관심사건 고정"}
                >
                  ★
                </button>
                <TypeBadge type={selected.type} />
                {selected.collaboration && (
                  <span className="text-xs px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 font-semibold">
                    {selected.collaboration}
                  </span>
                )}
                {selected.stage && selected.stage !== "법원" && (
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                    {selected.stage} 단계
                  </span>
                )}
                <select
                  value={selected.status || "진행중"}
                  onChange={(e) => onUpdateCase({ ...selected, status: e.target.value })}
                  aria-label="사건 상태 변경"
                  className={`text-xs px-2 py-0.5 rounded-full font-semibold border cursor-pointer outline-none ${
                    selected.status === "종결"
                      ? "bg-slate-100 text-slate-600 border-slate-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  }`}
                >
                  <option value="진행중">진행중</option>
                  <option value="종결">종결</option>
                </select>
              </div>

              <div className="flex items-baseline gap-2.5 flex-wrap">
                {selected.caseNumber && selected.caseNumber !== "—" && (
                  <button
                    type="button"
                    onClick={() => openCourtPortal(COURT_SEARCH_URL)}
                    className="text-xl font-bold text-slate-900 underline decoration-slate-300 hover:decoration-slate-700 underline-offset-4"
                    title="누르면 사건번호를 복사하고 나의사건검색을 엽니다"
                  >
                    {selected.caseNumber}
                  </button>
                )}
                <h1 className="text-xl font-bold text-slate-900 leading-snug">{selected.title}</h1>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                <span>
                  {[
                    selected.court && selected.court !== "—" ? selected.court : "",
                    selected.division || "",
                    selected.partyRole || "",
                    selected.client ? `의뢰인 ${selected.client}` : "",
                    selected.opponent && selected.opponent !== "—" ? `상대방 ${selected.opponent}` : "",
                  ]
                    .filter(Boolean)
                    .join(" / ")}
                </span>
                {selected.caseNumber && selected.caseNumber !== "—" && (
                  <span className="inline-flex items-center gap-1 ml-1">
                    <button
                      type="button"
                      onClick={() => onCopyCaseNumber(selected.caseNumber)}
                      className="text-[11px] px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:border-slate-400 bg-white"
                    >
                      {copiedCaseNo ? "✓ 번호 복사됨" : "번호 복사"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openCourtPortal(COURT_SEARCH_URL)}
                      className="text-[11px] px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:border-slate-400 bg-white"
                      title="사건번호 복사 후 나의사건검색 열기"
                    >
                      나의사건검색 ↗
                    </button>
                    <button
                      type="button"
                      onClick={() => openCourtPortal(ECFS_URL)}
                      className="text-[11px] px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:border-slate-400 bg-white"
                      title="사건번호 복사 후 전자소송 열기"
                    >
                      전자소송 ↗
                    </button>
                  </span>
                )}
              </div>
            </div>

            {/* 우측 액션 버튼 */}
            <div className="flex items-center gap-1.5 flex-wrap flex-shrink-0">
              <button
                type="button"
                onClick={onOpenCourtSync}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition-colors"
              >
                나의사건검색 붙여넣기
              </button>
              <button
                type="button"
                onClick={() => onOpenClientNotice(selected, null, "progress_update")}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              >
                의뢰인 안내
              </button>
              <button
                type="button"
                onClick={() => onCopyBindingCode(selected)}
                title="Claude 사건 폴더 세션에 붙여넣을 연결 코드 복사"
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
              >
                연결 코드
              </button>
              <button
                type="button"
                onClick={onEditCase}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
              >
                수정
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`"${selected.title}" 사건을 삭제하시겠습니까?`)) {
                    onDeleteCase(selected.id);
                  }
                }}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-500 hover:bg-rose-50"
              >
                삭제
              </button>
            </div>
          </div>

          {bindingNotice && bindingNotice.caseId === selected.id && (
            <div
              className={`mt-3 px-3 py-2 rounded-lg border text-xs ${
                bindingNotice.copied
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-amber-50 border-amber-200 text-amber-800"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {bindingNotice.copied
                    ? "연결 코드를 복사했습니다. Claude 사건 폴더 세션에 붙여넣으세요."
                    : "클립보드 복사가 차단되었습니다. 아래 칸에서 Ctrl+C로 복사해 주세요."}
                </span>
                <button type="button" onClick={onCloseBindingNotice} className="text-slate-400 hover:text-slate-700 px-1">
                  ✕
                </button>
              </div>
              <textarea
                readOnly
                rows={2}
                value={bindingNotice.code}
                onFocus={(e) => e.target.select()}
                className="mt-1.5 w-full font-mono text-[11px] text-slate-600 bg-white border border-slate-200 rounded px-2 py-1 resize-none"
              />
            </div>
          )}

          {/* 탭 바 */}
          <div className="flex gap-5 mt-4 -mb-4">
            {[
              ["overview", "개요"],
              ["todos", `할 일${pendingTodoCount > 0 ? ` (${pendingTodoCount})` : ""}`],
              ["briefs", `서면${pendingBriefCount > 0 ? ` (${pendingBriefCount})` : ""}`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeTab(key)}
                className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                  activeTab === key
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-400 hover:text-slate-700"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 탭 본문 */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-7xl mx-auto">
          {activeTab === "overview" && (
            <OverviewTab
              c={selected}
              onUpdate={onUpdateCase}
              onOpenCourtSync={onOpenCourtSync}
              onOpenClientNotice={onOpenClientNotice}
              onEditCase={onEditCase}
            />
          )}
          {activeTab === "todos" && (
            <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <TodosTab
                c={selected}
                onUpdate={onUpdateCase}
                onPushTodo={onPushTodo}
                onOpenBriefs={() => onChangeTab("briefs")}
              />
            </div>
          )}
          {activeTab === "briefs" && (
            <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <BriefsTab c={selected} onUpdate={onUpdateCase} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
