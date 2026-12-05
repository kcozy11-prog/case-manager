import { useState } from "react";
import { fmtDate } from "../utils";

function eventKey(item, index) {
  return item.id || item.event?.id || `${item.summary}-${item.date}-${item.time}-${index}`;
}

function caseLabel(c) {
  const bits = [c.title, c.client && `의뢰인: ${c.client}`, c.caseNumber, c.court].filter(Boolean);
  return bits.join(" · ");
}

// onIgnore(eventId): '다시 보지 않기' — 무시 목록에 영구 저장되어 다음 동기화부터 수동 확인 목록에 오르지 않는다.
// onMarkConsult(item): '상담(사건 없음)으로 두기' — 수임 전 상담 일정으로 남겨 업무일지/캘린더에 보이고, 다음 동기화부터 여기 오르지 않는다.
// onMarkOfficial(item, category): '회의/공적 일정으로 두기' — LBOX 회의/공적 일정으로 분리해 대시보드와 캘린더에 구분 표시한다.
export default function UnmatchedCalendarEventsModal({
  events,
  cases,
  onAddToCase,
  onIgnore = null,
  onMarkConsult = null,
  onMarkOfficial = null,
  onClose,
}) {
  const initialSelections = Object.fromEntries(events.map((item, idx) => [eventKey(item, idx), ""]));
  const [selections, setSelections] = useState(initialSelections);
  const [dismissed, setDismissed] = useState(new Set());
  const [savingId, setSavingId] = useState(null);
  const [errors, setErrors] = useState({});

  const remaining = events.filter((item, idx) => !dismissed.has(eventKey(item, idx)));

  const setSelection = (key, caseId) => {
    setSelections(prev => ({ ...prev, [key]: caseId }));
  };

  const handleAdd = async (item, index) => {
    const key = eventKey(item, index);
    const caseId = selections[key];
    if (!caseId || !onAddToCase) return;
    const caseObj = cases.find(c => c.id === caseId);
    if (!caseObj) return;
    setSavingId(key);
    try {
      await onAddToCase(item, caseObj);
      setDismissed(prev => new Set([...prev, key]));
    } finally {
      setSavingId(null);
    }
  };

  const handleSkip = (item, index) => {
    setDismissed(prev => new Set([...prev, eventKey(item, index)]));
  };

  const handleIgnore = (item, index) => {
    const eventId = item.event?.id || item.id;
    if (onIgnore && eventId) onIgnore(eventId);
    setDismissed(prev => new Set([...prev, eventKey(item, index)]));
  };

  const handleConsult = async (item, index) => {
    const key = eventKey(item, index);
    setSavingId(key);
    setErrors(prev => ({ ...prev, [key]: "" }));
    try {
      await onMarkConsult(item);
      setDismissed(prev => new Set([...prev, key]));
    } catch (e) {
      setErrors(prev => ({ ...prev, [key]: e.message || "상담 일정 저장 실패" }));
    } finally {
      setSavingId(null);
    }
  };

  const handleOfficial = async (item, index, category) => {
    const key = eventKey(item, index);
    setSavingId(key);
    setErrors(prev => ({ ...prev, [key]: "" }));
    try {
      await onMarkOfficial(item, category);
      setDismissed(prev => new Set([...prev, key]));
    } catch (e) {
      setErrors(prev => ({ ...prev, [key]: e.message || "공적 일정 저장 실패" }));
    } finally {
      setSavingId(null);
    }
  };

  const skipAll = () => {
    setDismissed(prev => new Set([
      ...prev,
      ...remaining.map((item, idx) => eventKey(item, idx)),
    ]));
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between" style={{ background: "#1E293B" }}>
          <div>
            <div className="text-white font-semibold">⚖️ 수동 확인 필요한 LBOX 일정</div>
            <div className="text-slate-400 text-xs">사건번호가 일치하지 않는 LBOX 일정만 수동 확인합니다. 사건번호 없는 회의/세미나 등 공적 일정과 상담/미팅은 자동으로 분리되며, 아래에서도 바로 분류할 수 있습니다.</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
          {remaining.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              모든 일정을 처리했습니다. 🎉
            </div>
          ) : (
            remaining.map((item, idx) => {
              const key = eventKey(item, idx);
              return (
                <div key={key} className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-3">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-800 leading-snug">{item.summary}</div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
                      {item.date && <span>📅 {fmtDate(item.date)}{item.time ? ` ${item.time}` : ""}</span>}
                      {item.party && <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">당사자 {item.party}</span>}
                      {item.caseNumber && <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">{item.caseNumber}</span>}
                      {item.court && <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{item.court}</span>}
                    </div>
                    {item.reason && (
                      <div className="text-[11px] text-rose-500">자동 연결 보류: {item.reason}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      className="flex-1 min-w-[260px] border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white"
                      value={selections[key] || ""}
                      onChange={e => setSelection(key, e.target.value)}
                    >
                      <option value="">— 연결할 사건 선택 —</option>
                      {cases.filter(c => c.status === "진행중").map(c => (
                        <option key={c.id} value={c.id}>{caseLabel(c)}</option>
                      ))}
                      {cases.filter(c => c.status !== "진행중").map(c => (
                        <option key={c.id} value={c.id}>[종결] {caseLabel(c)}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleAdd(item, idx)}
                      disabled={!selections[key] || savingId === key}
                      className="text-xs bg-indigo-500 hover:bg-indigo-400 disabled:bg-slate-200 disabled:text-slate-400 text-white px-3 py-1.5 rounded-lg transition-colors font-medium whitespace-nowrap"
                    >
                      {savingId === key ? "추가 중…" : "선택 사건에 기일 추가"}
                    </button>
                    <button
                      onClick={() => handleSkip(item, idx)}
                      className="text-xs text-slate-400 hover:text-slate-700 border border-slate-200 hover:border-slate-400 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                      title="이번 동기화에서만 숨깁니다 (다음에 다시 표시)"
                    >
                      이번엔 건너뛰기
                    </button>
                    {onMarkOfficial && (item.event?.id || item.id) && (
                      <>
                        <button
                          onClick={() => handleOfficial(item, idx, "회의")}
                          disabled={savingId === key}
                          className="text-xs text-teal-700 hover:text-teal-900 border border-teal-200 hover:border-teal-400 bg-white px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                          title="법원 기일이 아닌 회의 일정으로 분류합니다. 대시보드와 캘린더에 구분 표시됩니다."
                        >
                          회의로 두기
                        </button>
                        <button
                          onClick={() => handleOfficial(item, idx, "공적 일정")}
                          disabled={savingId === key}
                          className="text-xs text-teal-700 hover:text-teal-900 border border-teal-200 hover:border-teal-400 bg-white px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                          title="세미나, 출장, 행사 등 공적 일정으로 분류합니다. 대시보드와 캘린더에 구분 표시됩니다."
                        >
                          공적 일정으로 두기
                        </button>
                      </>
                    )}
                    {onMarkConsult && (item.event?.id || item.id) && (
                      <button
                        onClick={() => handleConsult(item, idx)}
                        disabled={savingId === key}
                        className="text-xs text-violet-600 hover:text-violet-800 border border-violet-200 hover:border-violet-400 bg-white px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                        title="사건 없이 수임 전 상담 일정으로 남깁니다. 업무일지 그 날짜 「오늘 일정·상담」에 보이고, 다음 동기화부터 여기 오르지 않습니다."
                      >
                        상담(사건 없음)으로 두기
                      </button>
                    )}
                    {onIgnore && (
                      <button
                        onClick={() => handleIgnore(item, idx)}
                        className="text-xs text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-300 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                        title="이 일정을 영구히 숨깁니다 (다음 동기화에도 안 나옴)"
                      >
                        다시 보지 않기
                      </button>
                    )}
                  </div>
                  {errors[key] && <div className="text-[11px] text-rose-600">⚠ {errors[key]}</div>}
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex justify-between items-center">
          {remaining.length > 0 ? (
            <button onClick={skipAll} className="text-sm text-slate-400 hover:text-rose-600 transition-colors">
              남은 {remaining.length}건 모두 건너뛰기
            </button>
          ) : <span />}
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-700 border border-slate-200 hover:border-slate-400 px-4 py-1.5 rounded-lg transition-colors">
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
