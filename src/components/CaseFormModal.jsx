import { useState } from "react";
import { todayStr, fmtDate, TYPES, STAGES, PARTY_ROLES, RECEIPT_TYPES, COLLABORATION_PRESETS, emptyCase, MEMO_CATEGORIES, MEMO_CAT_STYLE } from "../utils";
import { getTimelineActivity, DEFAULT_TIMELINE_ACTIVITY_TYPE, TIMELINE_ACTIVITY_TYPES } from "../timelineActivity";

function FormSection({ title, children }) {
  return (
    <div>
      <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{title}</div>
      {children}
    </div>
  );
}

export default function CaseFormModal({ initial, onSave, onClose }) {
  const [form, setForm] = useState(() => {
    const base = emptyCase();
    if (!initial) return base;
    return {
      ...base,
      ...initial,
      retainer: { ...base.retainer, ...(initial.retainer || {}) },
    };
  });
  const [newHearing, setNewHearing] = useState({ date: todayStr, time: "", type: "", result: "", memo: "" });
  const [newTimeline, setNewTimeline] = useState({ date: todayStr, content: "", activityType: DEFAULT_TIMELINE_ACTIVITY_TYPE });

  const set = (path, val) => {
    setForm((prev) => {
      const next = { ...prev };
      const parts = path.split(".");
      if (parts.length === 2) next[parts[0]] = { ...prev[parts[0]], [parts[1]]: val };
      else next[path] = val;
      return next;
    });
  };

  const addHearing = () => {
    if (!newHearing.date || !newHearing.type.trim()) return;
    setForm((p) => ({ ...p, hearings: [...p.hearings, { id: Date.now(), ...newHearing }] }));
    setNewHearing({ date: todayStr, time: "", type: "", result: "", memo: "" });
  };
  const delHearing = (id) => setForm((p) => ({ ...p, hearings: p.hearings.filter((h) => h.id !== id) }));

  const addTimeline = () => {
    if (!newTimeline.content.trim()) return;
    setForm((p) => ({ ...p, timeline: [...p.timeline, { id: Date.now(), ...newTimeline }] }));
    setNewTimeline({ date: todayStr, content: "", activityType: DEFAULT_TIMELINE_ACTIVITY_TYPE });
  };
  const delTimeline = (id) => setForm((p) => ({ ...p, timeline: p.timeline.filter((t) => t.id !== id) }));

  const [newMemo, setNewMemo] = useState({ category: "일반메모", title: "", content: "" });
  const addMemo = () => {
    if (!newMemo.title.trim()) return;
    setForm((p) => ({ ...p, memos: [...(p.memos || []), { id: Date.now(), ...newMemo, date: todayStr }] }));
    setNewMemo({ category: "일반메모", title: "", content: "" });
  };
  const delMemo = (id) => setForm((p) => ({ ...p, memos: (p.memos || []).filter((m) => m.id !== id) }));

  return (
    <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 overflow-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl my-auto overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between" style={{ background: "#182B49" }}>
          <div className="text-white font-semibold">{initial?.id && !initial._isNew ? "사건 수정" : "새 사건 등록"}</div>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          <FormSection title="기본 정보와 진행 단계">
            <div className="space-y-2.5">
              {/* 진행 단계 라디오 */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-slate-500 mr-1">진행 단계</span>
                {STAGES.map((st) => (
                  <label key={st} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer mr-2">
                    <input
                      type="radio"
                      name="case-stage"
                      checked={(form.stage || "법원") === st}
                      onChange={() => set("stage", st)}
                    />
                    <span>{st}</span>
                  </label>
                ))}
                <label className="inline-flex items-center gap-1.5 text-xs text-amber-700 font-medium cursor-pointer ml-auto">
                  <input
                    type="checkbox"
                    checked={Boolean(form.starred)}
                    onChange={(e) => set("starred", e.target.checked)}
                  />
                  <span>★ 관심사건</span>
                </label>
              </div>

              <input
                className="input w-full"
                placeholder="사건명 * (예: 손해배상 청구, 사기 고소)"
                value={form.title}
                onChange={(e) => set("title", e.target.value)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select className="input" value={form.type} onChange={(e) => set("type", e.target.value)}>
                  {TYPES.slice(1).map((t) => <option key={t}>{t}</option>)}
                </select>
                <select className="input" value={form.partyRole || ""} onChange={(e) => set("partyRole", e.target.value)}>
                  <option value="">사건지위 선택</option>
                  {PARTY_ROLES.map((r) => <option key={r}>{r}</option>)}
                </select>
                <select className="input" value={form.status} onChange={(e) => set("status", e.target.value)}>
                  <option>진행중</option>
                  <option>종결</option>
                </select>
              </div>

              {form.status === "종결" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <select className="input" value={form.closeResult || ""} onChange={(e) => set("closeResult", e.target.value)}>
                    <option value="">결과 선택</option>
                    <option>승소</option><option>일부승</option><option>패소</option>
                    <option>조정과 화해</option><option>취하</option><option>기타</option>
                  </select>
                  <input className="input" type="date" value={form.closedDate || ""} onChange={(e) => set("closedDate", e.target.value)} title="확정/종결일" />
                  <input className="input" placeholder="종결 사유(선택)" value={form.closeReason || ""} onChange={(e) => set("closeReason", e.target.value)} />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  className="input"
                  placeholder="관할 법원 또는 수사기관"
                  value={form.court}
                  onChange={(e) => set("court", e.target.value)}
                />
                <input
                  className="input"
                  placeholder="사건번호"
                  value={form.caseNumber}
                  onChange={(e) => set("caseNumber", e.target.value)}
                />
                <input
                  className="input"
                  placeholder="재판부 / 담당 수사관 또는 검사 (연락처 함께 기재 가능)"
                  value={form.division || ""}
                  onChange={(e) => set("division", e.target.value)}
                />
                <input
                  className="input"
                  placeholder="접수번호 (경찰/검찰 단계 등, 선택)"
                  value={form.receiptNumber || ""}
                  onChange={(e) => set("receiptNumber", e.target.value)}
                />
                <input
                  className="input"
                  type="date"
                  value={form.filingDate || ""}
                  onChange={(e) => set("filingDate", e.target.value)}
                  title="접수일자"
                />
                <input
                  className="input"
                  type="number"
                  placeholder="소가 (원, 선택)"
                  value={form.claimValue || ""}
                  onChange={(e) => set("claimValue", e.target.value)}
                />
              </div>

              <textarea
                className="input w-full min-h-[64px] resize-y"
                placeholder="쟁점 메모 (핵심 쟁점과 진행 전략)"
                value={form.issueMemo || ""}
                onChange={(e) => set("issueMemo", e.target.value)}
              />
            </div>
          </FormSection>

          <FormSection title="당사자와 대리인">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input className="input" placeholder="의뢰인 이름" value={form.client} onChange={(e) => set("client", e.target.value)} />
              <input className="input" placeholder="의뢰인 연락처" value={form.clientContact} onChange={(e) => set("clientContact", e.target.value)} />
              <input className="input sm:col-span-2" placeholder="의뢰인 이메일 (선택, 안내 메일 발송용)" value={form.clientEmail || ""} onChange={(e) => set("clientEmail", e.target.value)} />
              <input className="input" placeholder="상대방" value={form.opponent} onChange={(e) => set("opponent", e.target.value)} />
              <input className="input" placeholder="상대방 대리인 이름과 연락처 (선택)" value={form.opponentCounsel || ""} onChange={(e) => set("opponentCounsel", e.target.value)} />
            </div>
          </FormSection>

          <FormSection title="협업">
            <div className="flex flex-wrap items-center gap-2">
              {COLLABORATION_PRESETS.map((preset) => {
                const active = (form.collaboration || "").trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => set("collaboration", active ? "" : preset)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? "bg-teal-700 text-white border-teal-700"
                        : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
              <input
                className="input flex-1 min-w-[180px]"
                placeholder="협업 표기 (예: 청평 협업, 타 사무소 협업 시 입력)"
                value={form.collaboration || ""}
                onChange={(e) => set("collaboration", e.target.value)}
              />
            </div>
          </FormSection>

          <FormSection title="담당자">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input className="input" placeholder="이름 (내부 담당자 등)" value={form.manager} onChange={(e) => set("manager", e.target.value)} />
              <input className="input" placeholder="소속" value={form.managerOrg} onChange={(e) => set("managerOrg", e.target.value)} />
              <input className="input" placeholder="연락처" value={form.managerContact} onChange={(e) => set("managerContact", e.target.value)} />
            </div>
          </FormSection>

          <FormSection title="선임약정과 수임 정산">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input className="input" type="number" placeholder="착수금 (원, 부가세 포함)" value={form.retainer.amount} onChange={(e) => set("retainer.amount", e.target.value)} />
              <input className="input" type="date" value={form.retainer.date} onChange={(e) => set("retainer.date", e.target.value)} title="수임일" />
              <input className="input" type="number" placeholder="착수금 입금액 (원)" value={form.retainer.paidAmount || ""} onChange={(e) => set("retainer.paidAmount", e.target.value)} />
              <div className="input flex items-center text-slate-500 bg-slate-50">
                미수금: {(() => {
                  const due = Math.max(0, (Number(form.retainer.amount) || 0) - (Number(form.retainer.paidAmount) || 0));
                  return due > 0 ? `${due.toLocaleString()}원` : "없음";
                })()}
              </div>
              <input className="input" type="date" value={form.retainer.dueDate || ""} onChange={(e) => set("retainer.dueDate", e.target.value)} title="잔금 납부 약속일" />
              <input className="input" type="date" value={form.retainer.paidDate || ""} onChange={(e) => set("retainer.paidDate", e.target.value)} title="실제 입금일 (증빙 기한 산정 기준)" />
              <select className="input" value={form.retainer.receiptType || "미지정"} onChange={(e) => set("retainer.receiptType", e.target.value)}>
                {RECEIPT_TYPES.map((rt) => <option key={rt} value={rt}>{rt === "미지정" ? "증빙 유형 선택" : rt}</option>)}
              </select>
              <input className="input" placeholder="국세청 승인번호 (발행 완료 시)" value={form.retainer.receiptApprovalNo || ""} onChange={(e) => set("retainer.receiptApprovalNo", e.target.value)} />
            </div>
            <input className="input w-full mt-2" placeholder="성공보수 조건 (예: 승소 시 회수금의 10%)" value={form.retainer.successFee} onChange={(e) => set("retainer.successFee", e.target.value)} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
              <input className="input" type="number" placeholder="성공보수 약정액 (원, 선택)" value={form.retainer.successFeeAmount} onChange={(e) => set("retainer.successFeeAmount", e.target.value)} />
              <input className="input" type="number" placeholder="성공보수 수금액 (원, 선택)" value={form.retainer.successFeeCollected || ""} onChange={(e) => set("retainer.successFeeCollected", e.target.value)} />
            </div>
          </FormSection>

          <FormSection title="기일">
            {form.hearings.map((h) => (
              <div key={h.id} className="flex items-center gap-2 text-sm mb-1.5 bg-slate-50 rounded px-2 py-1.5">
                <span className="text-slate-400 w-24">{fmtDate(h.date)}</span>
                {h.time && <span className="text-indigo-500 text-xs font-medium">{h.time}</span>}
                <span className="text-slate-700 flex-1">{h.type}</span>
                {h.result && <span className="text-slate-400 text-xs">{h.result}</span>}
                <button type="button" onClick={() => delHearing(h.id)} className="text-slate-300 hover:text-red-400 ml-1">✕</button>
              </div>
            ))}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
              <input className="input" type="date" value={newHearing.date} onChange={(e) => setNewHearing((p) => ({ ...p, date: e.target.value }))} />
              <input className="input" type="time" value={newHearing.time} onChange={(e) => setNewHearing((p) => ({ ...p, time: e.target.value }))} />
              <input className="input" placeholder="기일 종류" value={newHearing.type} onChange={(e) => setNewHearing((p) => ({ ...p, type: e.target.value }))} />
              <div className="flex gap-1">
                <input className="input flex-1" placeholder="장소/결과" value={newHearing.result} onChange={(e) => setNewHearing((p) => ({ ...p, result: e.target.value }))} />
                <button type="button" onClick={addHearing} className="btn-primary px-2.5">+</button>
              </div>
            </div>
          </FormSection>

          <FormSection title="진행경과">
            {form.timeline.map((t) => (
              <div key={t.id} className="flex items-start gap-2 text-sm mb-1.5 bg-slate-50 rounded px-2 py-1.5">
                <span className="text-slate-400 w-24 flex-shrink-0">{fmtDate(t.date)}</span>
                {getTimelineActivity(t.activityType) && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium flex-shrink-0 ${getTimelineActivity(t.activityType).className}`}>
                    {getTimelineActivity(t.activityType).label}
                  </span>
                )}
                <span className="text-slate-700 flex-1">{t.content}</span>
                <button type="button" onClick={() => delTimeline(t.id)} className="text-slate-300 hover:text-red-400 ml-1">✕</button>
              </div>
            ))}
            <div className="flex flex-col sm:flex-row gap-2 mt-2">
              <input className="input w-full sm:w-36 flex-shrink-0" type="date" value={newTimeline.date} onChange={(e) => setNewTimeline((p) => ({ ...p, date: e.target.value }))} />
              <select className="input w-full sm:w-28 flex-shrink-0" value={newTimeline.activityType} onChange={(e) => setNewTimeline((p) => ({ ...p, activityType: e.target.value }))}>
                {TIMELINE_ACTIVITY_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
              <input className="input flex-1" placeholder="경과 내용" value={newTimeline.content} onChange={(e) => setNewTimeline((p) => ({ ...p, content: e.target.value }))} />
              <button type="button" onClick={addTimeline} className="btn-primary px-2.5">+</button>
            </div>
          </FormSection>

          <FormSection title="메모">
            {(form.memos || []).map((m) => (
              <div key={m.id} className="flex items-start gap-2 text-sm mb-1.5 bg-slate-50 rounded px-2 py-1.5">
                <span className={`text-xs px-1.5 py-0.5 rounded border flex-shrink-0 mt-0.5 ${MEMO_CAT_STYLE[m.category] || MEMO_CAT_STYLE["일반메모"]}`}>
                  {m.category}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-slate-700 truncate">{m.title}</div>
                  {m.content && <div className="text-xs text-slate-400 truncate">{m.content}</div>}
                </div>
                <button type="button" onClick={() => delMemo(m.id)} className="text-slate-300 hover:text-red-400 ml-1 flex-shrink-0">✕</button>
              </div>
            ))}
            <div className="space-y-2 mt-2">
              <div className="flex gap-2">
                <select className="input" style={{ width: "auto" }} value={newMemo.category} onChange={(e) => setNewMemo((p) => ({ ...p, category: e.target.value }))}>
                  {MEMO_CATEGORIES.map((cat) => <option key={cat}>{cat}</option>)}
                </select>
                <input className="input flex-1" placeholder="제목 *" value={newMemo.title} onChange={(e) => setNewMemo((p) => ({ ...p, title: e.target.value }))} />
              </div>
              <div className="flex gap-1">
                <textarea className="input flex-1 resize-none" rows={2} placeholder="내용" value={newMemo.content} onChange={(e) => setNewMemo((p) => ({ ...p, content: e.target.value }))} />
                <button type="button" onClick={addMemo} className="btn-primary px-2.5 self-end">+</button>
              </div>
            </div>
          </FormSection>
        </div>

        <div className="px-5 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">취소</button>
          <button
            type="button"
            onClick={() => { if (!form.title.trim()) return; onSave(form); onClose(); }}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ background: "#182B49" }}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
