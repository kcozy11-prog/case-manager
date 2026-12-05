import { useMemo, useState } from "react";
import { COURT_SEARCH_URL, ECFS_URL, parseCourtPaste, applyCourtSyncSelection } from "../courtSync";
import { formatDotDateWithDay } from "../deadlineRules";

export default function CourtSyncModal({ caseObj, onApply, onClose }) {
  const [rawText, setRawText] = useState("");
  const [copiedNo, setCopiedNo] = useState(false);

  const parsed = useMemo(() => parseCourtPaste(rawText, caseObj), [rawText, caseObj]);

  // 체크 해제/선택 오버라이드 (key -> boolean)
  const [deadlineToggles, setDeadlineToggles] = useState({});
  const [hearingToggles, setHearingToggles] = useState({});
  const [progressToggles, setProgressToggles] = useState({});

  const deadlinesWithSel = parsed.deadlines.map((d) => ({
    ...d,
    selected: deadlineToggles[d.key] !== undefined ? deadlineToggles[d.key] : d.selected,
  }));
  const hearingsWithSel = parsed.hearings.map((h) => ({
    ...h,
    selected: hearingToggles[h.key] !== undefined ? hearingToggles[h.key] : h.selected,
  }));
  const progressWithSel = parsed.progress.map((p) => ({
    ...p,
    selected: progressToggles[p.key] !== undefined ? progressToggles[p.key] : p.selected,
  }));

  const selectedCount =
    deadlinesWithSel.filter((d) => d.selected).length +
    hearingsWithSel.filter((h) => h.selected).length +
    progressWithSel.filter((p) => p.selected).length;

  const openPortal = async (url) => {
    const cn = String(caseObj?.caseNumber || "").trim();
    if (cn && cn !== "—" && navigator?.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(cn);
        setCopiedNo(true);
        setTimeout(() => setCopiedNo(false), 2000);
      } catch {
        // 클립보드 권한이 없어도 페이지는 연다
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleApply = () => {
    if (selectedCount === 0) return;
    const nextCase = applyCourtSyncSelection(caseObj, {
      deadlines: deadlinesWithSel,
      hearings: hearingsWithSel,
      progress: progressWithSel,
    });
    onApply(nextCase);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 overflow-auto" onClick={onClose}>
      <div
        className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl my-auto overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">나의사건검색 붙여넣기</h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {caseObj?.court || ""} {caseObj?.caseNumber || ""} {caseObj?.title || ""}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => openPortal(COURT_SEARCH_URL)}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-400 text-slate-700 font-medium"
              title="사건번호를 복사하고 대법원 나의사건검색을 엽니다"
            >
              {copiedNo ? "번호 복사됨 ✓" : "나의사건검색 열기 ↗"}
            </button>
            <button
              type="button"
              onClick={() => openPortal(ECFS_URL)}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-400 text-slate-700 font-medium"
            >
              전자소송 ↗
            </button>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl px-1">
              ✕
            </button>
          </div>
        </div>

        {/* 본문 */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 bg-slate-50/50">
          {/* 1. 붙여넣기 */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900">1. 진행내용 또는 기일내용 표 붙여넣기</div>
              <span className="text-[11px] text-slate-400">나의사건검색 표를 드래그해 복사 후 붙여넣으세요</span>
            </div>
            <textarea
              className="input font-mono text-xs min-h-[120px]"
              placeholder={"예시:\n2026.10.16\t판결정본 송달 (원고)\t2026.10.20 송달됨\n2026.10.23\t피고 소송대리인 판결정본 송달\t2026.10.23 0시 도달\n2026.12.10\t변론기일(서관 101호 15:00)\t"}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setDeadlineToggles({});
                setHearingToggles({});
                setProgressToggles({});
              }}
              autoFocus
            />
            <div className="text-[11px] text-slate-400">
              날짜로 시작하는 줄만 자동으로 읽습니다. 이미 등록된 내역은 건너뛰고, 송달 결과 등이 바뀐 줄만 수정합니다.
            </div>
          </div>

          {/* 2. 불변기간 제안 */}
          {deadlinesWithSel.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-slate-900">2. 기한 자동 제안 ({deadlinesWithSel.length}건)</div>
                <span className="text-[11px] text-slate-400">반영 후 사건 상세에서 근거를 보고 확인 체크하세요</span>
              </div>
              <div className="divide-y divide-slate-100">
                {deadlinesWithSel.map((d) => (
                  <label key={d.key} className="py-2.5 flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-1 rounded border-slate-300"
                      checked={d.selected}
                      onChange={(e) => setDeadlineToggles((p) => ({ ...p, [d.key]: e.target.checked }))}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {d.alreadyExists && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-medium">이미 있음</span>
                        )}
                        <span className="text-sm font-bold text-slate-900">{d.title}</span>
                        <span className="text-xs font-bold text-rose-600 tabular-nums">
                          마감 {formatDotDateWithDay(d.dueDate)}
                        </span>
                        {d.zeroHour && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                            0시 도달 초일 산입
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{d.formula}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">원문: {d.sourceLine}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 3. 기일 */}
          {hearingsWithSel.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="text-sm font-bold text-slate-900">3. 기일 ({hearingsWithSel.length}건)</div>
              <div className="divide-y divide-slate-100">
                {hearingsWithSel.map((h) => (
                  <label key={h.key} className="py-2 flex items-center gap-3 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300"
                      checked={h.selected}
                      onChange={(e) => setHearingToggles((p) => ({ ...p, [h.key]: e.target.checked }))}
                    />
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        h.status === "new"
                          ? "bg-emerald-50 text-emerald-700"
                          : h.status === "updated"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {h.status === "new" ? "신규" : h.status === "updated" ? "변경" : "이미 있음"}
                    </span>
                    <span className="font-semibold text-slate-800 tabular-nums">
                      {formatDotDateWithDay(h.date)} {h.time}
                    </span>
                    <span className="font-medium text-slate-700">{h.type}</span>
                    <span className="text-slate-400 ml-auto truncate">{h.result}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 4. 진행내역 */}
          {progressWithSel.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="text-sm font-bold text-slate-900">4. 진행내역 ({progressWithSel.length}줄)</div>
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {progressWithSel.map((p) => (
                  <label key={p.key} className="py-2 flex items-center gap-3 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300"
                      checked={p.selected}
                      onChange={(e) => setProgressToggles((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                    />
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${
                        p.status === "new"
                          ? "bg-emerald-50 text-emerald-700"
                          : p.status === "updated"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {p.status === "new" ? "신규" : p.status === "updated" ? "결과 변경" : "이미 있음"}
                    </span>
                    <span className="text-slate-500 tabular-nums flex-shrink-0">{p.date}</span>
                    <span className={`flex-1 truncate ${p.status === "existing" ? "text-slate-400" : "text-slate-800 font-medium"}`}>
                      {p.content}
                    </span>
                    {p.result && (
                      <span className="text-slate-500 flex-shrink-0 max-w-[180px] truncate">
                        {p.status === "updated" && p.prevResult ? `${p.prevResult} -> ${p.result}` : p.result}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 푸터 */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            선택된 반영 항목 <strong className="text-slate-900">{selectedCount}건</strong>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost text-xs">취소</button>
            <button
              type="button"
              onClick={handleApply}
              disabled={selectedCount === 0}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-40"
              style={{ background: "#182B49" }}
            >
              선택 항목 반영하기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
