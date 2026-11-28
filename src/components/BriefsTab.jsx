import { useState, useEffect, useRef } from "react";
import { todayStr, fmtDate } from "../utils";
import { markBriefSubmitted, markBriefPending } from "../caseLink";
import { yesterdayStr } from "../briefing";

// 입력 중에는 로컬 상태만 쓰고, 포커스를 벗어날 때 한 번만 상위로 저장한다.
// 키 입력마다 Firestore 에 쓰고 그 반향으로 값이 되돌아와 한글 조합(IME)이
// 끊기던 문제(초성만 입력됨)를 막는다.
function BufferedTextarea({ value, onCommit, ...props }) {
  const [draft, setDraft] = useState(value ?? "");
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value ?? ""); }, [value]);
  return (
    <textarea {...props} value={draft}
      onFocus={() => { focused.current = true; }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { focused.current = false; if (draft !== (value ?? "")) onCommit(draft); }} />
  );
}

// 가벼운 서면 제출현황 추적
//  - 제출 대기: 작성해 두었으나 (아침 컨펌 전 등) 아직 제출하지 않은 서면
//  - 제출 완료: 제출했다고 사용자가 표시한 서면 (제출일 기록)
// brief: { id, title, details?, status:'pending'|'submitted', preparedDate, submittedDate }
export default function BriefsTab({ c, onUpdate }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const briefs = c.briefs || [];
  const pending = briefs.filter((b) => b.status !== "submitted");
  const submitted = briefs.filter((b) => b.status === "submitted");

  const add = () => {
    if (!title.trim()) return;
    onUpdate({
      ...c,
      briefs: [...briefs, {
        id: Date.now(), title: title.trim(), status: "pending",
        details: details.trim(), preparedDate: todayStr, submittedDate: "",
      }],
    });
    setTitle("");
    setDetails("");
  };

  const markSubmitted = (id, dateStr = todayStr) => onUpdate(markBriefSubmitted(c, id, dateStr));
  const yest = yesterdayStr(todayStr);
  const markPending = (id) => onUpdate(markBriefPending(c, id));
  const updateBrief = (id, patch) => onUpdate({
    ...c,
    briefs: briefs.map((b) => (b.id === id ? { ...b, ...patch } : b)),
  });
  const del = (id) => onUpdate({ ...c, briefs: briefs.filter((b) => b.id !== id) });

  return (
    <div className="space-y-5">
      {/* 빠른 추가 */}
      <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 space-y-2">
        <div className="flex gap-2">
          <input className="input flex-1" placeholder="서면 제목 (예: 준비서면 2호, 답변서)"
            value={title} onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) add(); }} />
          <button onClick={add} disabled={!title.trim()} className="btn-primary text-sm px-4 disabled:opacity-40">+ 추가</button>
        </div>
        <textarea className="input text-sm w-full min-h-[60px]" placeholder="상세 내용 메모 (쟁점, 보완할 자료, 제출 전 확인사항 등)"
          value={details} onChange={(e) => setDetails(e.target.value)} />
      </div>

      {/* 제출 대기 */}
      <div>
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">
          제출 대기 <span className="text-amber-500">{pending.length > 0 ? `· ${pending.length}` : ""}</span>
        </div>
        {pending.length === 0 ? (
          <div className="text-sm text-slate-400 italic">제출 대기 중인 서면이 없습니다.</div>
        ) : (
          <div className="space-y-1.5">
            {pending.map((b) => (
              <div key={b.id} className="rounded-lg px-3 py-2.5 border border-amber-200 bg-amber-50/40">
                <div className="flex items-center gap-3">
                  <button onClick={() => markSubmitted(b.id)}
                    className="flex-shrink-0 w-4 h-4 rounded border-2 border-amber-400 hover:bg-amber-400 hover:text-white flex items-center justify-center transition-colors"
                    title="제출 완료로 표시" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-700 truncate">{b.title}</div>
                    <div className="text-xs text-slate-400 flex items-center gap-1.5 flex-wrap">
                      {b.preparedDate && <span>작성 {fmtDate(b.preparedDate)}</span>}
                      {b.fromTodoId && <span className="px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px]" title="할 일 완료 시 자동으로 옮겨진 서면">할 일에서 이동</span>}
                    </div>
                  </div>
                  <button onClick={() => markSubmitted(b.id, todayStr)} className="text-xs text-amber-600 hover:text-amber-800 font-medium flex-shrink-0">오늘 제출</button>
                  {yest && (
                    <button onClick={() => markSubmitted(b.id, yest)} className="text-xs text-slate-500 hover:text-slate-700 flex-shrink-0" title={`어제(${yest}) 제출 완료로 기록`}>어제 제출</button>
                  )}
                  <button onClick={() => del(b.id)} className="text-slate-300 hover:text-red-400 flex-shrink-0 text-xs px-1">✕</button>
                </div>
                <BufferedTextarea className="input-sm w-full min-h-[52px] mt-2 text-xs bg-white/80" placeholder="상세 내용 메모"
                  value={b.details || ""} onCommit={(v) => updateBrief(b.id, { details: v })} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 제출 완료 */}
      <div>
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">
          제출 완료 {submitted.length > 0 ? `· ${submitted.length}` : ""}
        </div>
        {submitted.length === 0 ? (
          <div className="text-sm text-slate-400 italic">제출 완료한 서면이 없습니다.</div>
        ) : (
          <div className="space-y-1.5">
            {[...submitted].sort((a, b) => (b.submittedDate || "").localeCompare(a.submittedDate || "")).map((b) => (
              <div key={b.id} className="rounded-lg px-3 py-2.5 border border-slate-100 bg-slate-50">
                <div className="flex items-center gap-3">
                  <button onClick={() => markPending(b.id)}
                    className="flex-shrink-0 w-4 h-4 rounded bg-emerald-400 border-2 border-emerald-400 text-white flex items-center justify-center"
                    title="제출 대기로 되돌리기">
                    <span className="text-xs leading-none">✓</span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-slate-600 truncate">{b.title}</div>
                  </div>
                  <span className="text-xs text-emerald-600 flex-shrink-0">제출 {fmtDate(b.submittedDate)}</span>
                  <button onClick={() => del(b.id)} className="text-slate-300 hover:text-red-400 flex-shrink-0 text-xs px-1">✕</button>
                </div>
                {(b.details || "").trim() ? (
                  <BufferedTextarea className="input-sm w-full min-h-[52px] mt-2 text-xs bg-white/80" placeholder="상세 내용 메모"
                    value={b.details || ""} onCommit={(v) => updateBrief(b.id, { details: v })} />
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
