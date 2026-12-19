import { useState, useEffect, useRef } from "react";
import { dday, fmtDate, fmtMoney, todayStr, STAGES, COLLABORATION_PRESETS, MEMO_CAT_STYLE } from "../utils";
import { getTimelineActivity, DEFAULT_TIMELINE_ACTIVITY_TYPE, TIMELINE_ACTIVITY_TYPES, setTimelineActivityType, collectTimelineActivityTypes } from "../timelineActivity";
import { DdayBadge } from "./Badges";
import PhoneChips from "./PhoneChips";
import { HEARING_TYPE_OPTIONS, hearingMemoText, setHearingMemo } from "../hearingUtils";
import {
  DEADLINE_RULES,
  calculateStatutoryDeadline,
  formatDotDateWithDay,
  getDeadlineRule,
  isDeadlineUnconfirmed,
} from "../deadlineRules";
import { buildAppealDeadlineFromHearing } from "../courtSync";
import { isNonHearingEventType } from "../officialSchedules";
import { formatMemoSentences } from "../memoFormat";

const RULE_GROUPS = ["민사", "강제집행", "가사", "행정", "형사", "회생/파산"];

function DetailRow({ label, value, sub, phoneSource = "", detectPhones = false, emphasize = false }) {
  const phonesText = detectPhones ? (phoneSource || [value, sub].filter(Boolean).join(" ")) : "";
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-xs border-b border-slate-100 last:border-b-0">
      <span className="text-slate-400 flex-shrink-0 w-24 pt-0.5">{label}</span>
      <div className="text-right min-w-0 flex-1">
        <div className={`break-words whitespace-pre-wrap ${emphasize && value ? "text-slate-900 font-semibold" : "text-slate-800 font-medium"}`}>
          {value || "—"}
        </div>
        {sub && <div className="text-[11px] text-slate-500 mt-0.5 break-words">{sub}</div>}
        {phonesText && <PhoneChips text={phonesText} compact align="right" className="mt-1" />}
      </div>
    </div>
  );
}

function HearingRow({
  h,
  upcoming,
  onDelete,
  onAddDeadline,
  onOpenNotice,
  editingMemo,
  onStartMemo,
  onChangeMemo,
  onSaveMemo,
  onCancelMemo,
}) {
  const isOfficial = isNonHearingEventType(h);
  const isJudgment = !isOfficial && /선고|판결/.test(h.type || "");
  const memo = hearingMemoText(h);
  const isEditingMemo = editingMemo !== null;
  const rowTone = upcoming
    ? (isOfficial ? "bg-teal-50/40 border-teal-200/80" : "bg-sky-50/40 border-sky-200/80")
    : "bg-slate-50/70 border-slate-200/70";
  return (
    <div className={`rounded-lg px-3.5 py-2.5 border ${rowTone}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <DdayBadge dateStr={h.date} small />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-800 flex items-center gap-1.5 flex-wrap">
              <span>{formatDotDateWithDay(h.date)}</span>
              {h.time && (
                <span className={`${isOfficial ? "text-teal-700" : "text-indigo-600"} font-semibold tabular-nums`}>
                  {h.time}
                </span>
              )}
              {isOfficial && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-semibold">
                  {h.type || "공적 일정"}
                </span>
              )}
              {!isOfficial && <span>{h.type}</span>}
              {isOfficial && h.summary && h.summary !== h.type && (
                <span className="text-slate-700 font-medium">{h.summary}</span>
              )}
              {h.fromCalendar && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-600 font-medium">LBOX</span>
              )}
              {h.source === "courtSync" && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-medium">법원</span>
              )}
            </div>
            {h.result && <div className="text-xs text-slate-500 mt-0.5 truncate">{h.result}</div>}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {onOpenNotice && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onOpenNotice(h); }}
              className="text-[11px] text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-400 bg-white rounded px-2 py-0.5 transition-colors"
              title="이 기일 기준 의뢰인 안내 초안 작성"
            >
              의뢰인 안내
            </button>
          )}
          {isJudgment && onAddDeadline && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onAddDeadline(h); }}
              className="text-[11px] text-rose-600 hover:text-rose-800 border border-rose-200 hover:border-rose-400 bg-white rounded px-2 py-0.5 transition-colors"
              title="법정 규칙과 공휴일을 반영해 상소기한 계산 추가"
            >
              ↪ 상소기한 계산
            </button>
          )}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onStartMemo(h); }}
            className={`text-[11px] border rounded px-2 py-0.5 bg-white transition-colors ${
              memo
                ? "text-indigo-600 border-indigo-200 hover:border-indigo-400"
                : "text-slate-500 border-slate-200 hover:text-indigo-600 hover:border-indigo-300"
            }`}
          >
            {memo ? "메모 수정" : "+ 메모"}
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete(h.id); }}
            className="text-xs text-slate-300 hover:text-rose-500 px-1 transition-colors"
            title="기일 삭제"
          >
            ✕
          </button>
        </div>
      </div>
      {isEditingMemo ? (
        <div className="mt-2 space-y-1.5 pl-9">
          <textarea
            className="input-sm w-full min-h-[64px] text-xs"
            placeholder="기일 진행 메모를 입력하세요..."
            value={editingMemo}
            onChange={(e) => onChangeMemo(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") onCancelMemo(); }}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancelMemo} className="text-xs text-slate-400 hover:text-slate-600 px-1">취소</button>
            <button type="button" onClick={() => onSaveMemo(h.id)} className="btn-primary text-xs px-2.5 py-1">메모 저장</button>
          </div>
        </div>
      ) : (
        memo && (
          <div className="mt-2 ml-9 text-xs text-slate-600 whitespace-pre-wrap leading-relaxed bg-white border border-slate-100 rounded-md px-2.5 py-1.5">
            {formatMemoSentences(memo)}
          </div>
        )
      )}
    </div>
  );
}

export default function OverviewTab({ c, onUpdate, onOpenCourtSync, onOpenClientNotice, onEditCase }) {
  // ── 불변기간 규칙 계산기 상태 ──
  const [ruleId, setRuleId] = useState("manual");
  const [baseDate, setBaseDate] = useState(todayStr);
  const [customDays, setCustomDays] = useState("");
  const [zeroHour, setZeroHour] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualDueDate, setManualDueDate] = useState("");
  const [showCompletedDeadlines, setShowCompletedDeadlines] = useState(false);

  // ── 기일 추가 상태 ──
  const [newHearing, setNewHearing] = useState({ type: "변론기일", customType: "", date: "", time: "", result: "" });
  const [editingHearingMemoId, setEditingHearingMemoId] = useState(null);
  const [editingHearingMemo, setEditingHearingMemo] = useState("");

  // ── 진행경과 상태 ──
  const [newTimeline, setNewTimeline] = useState("");
  const [newTimelineDetail, setNewTimelineDetail] = useState("");
  const [newTimelineActivityType, setNewTimelineActivityType] = useState(DEFAULT_TIMELINE_ACTIVITY_TYPE);
  const [newTimelineDate, setNewTimelineDate] = useState(todayStr);
  const [editingTimelineId, setEditingTimelineId] = useState(null);
  const [editingTimelineDate, setEditingTimelineDate] = useState("");
  const [editingTimelineContentId, setEditingTimelineContentId] = useState(null);
  const [editingTimelineContent, setEditingTimelineContent] = useState("");
  const [editingTimelineDetailId, setEditingTimelineDetailId] = useState(null);
  const [editingTimelineDetail, setEditingTimelineDetail] = useState("");
  const [editingTimelineTypeId, setEditingTimelineTypeId] = useState(null);
  const [timelineFilter, setTimelineFilter] = useState("all");

  // ── 우측 패널: 협업, 재판부, 쟁점 메모 버퍼링 (IME 한글 조합 안전) ──
  const [collaborationDraft, setCollaborationDraft] = useState(c.collaboration || "");
  const [divisionDraft, setDivisionDraft] = useState(c.division || "");
  const [issueMemoDraft, setIssueMemoDraft] = useState(c.issueMemo || "");
  const [savedMemoFlash, setSavedMemoFlash] = useState(false);
  const [mobileQuickEditOpen, setMobileQuickEditOpen] = useState(false);
  const prevCaseIdRef = useRef(c.id);

  useEffect(() => {
    if (prevCaseIdRef.current !== c.id) {
      prevCaseIdRef.current = c.id;
      setDivisionDraft(c.division || "");
      setIssueMemoDraft(c.issueMemo || "");
      setSavedMemoFlash(false);
      setMobileQuickEditOpen(false);
    }
  }, [c.id, c.division, c.issueMemo]);

  useEffect(() => {
    setCollaborationDraft(c.collaboration || "");
  }, [c.id, c.collaboration]);

  const saveCollaboration = (nextVal) => {
    const trimmed = String(nextVal ?? "").trim();
    setCollaborationDraft(trimmed);
    if (trimmed !== (c.collaboration || "")) {
      onUpdate({ ...c, collaboration: trimmed });
    }
  };

  const saveQuickSideInfo = () => {
    onUpdate({
      ...c,
      collaboration: collaborationDraft.trim(),
      division: divisionDraft.trim(),
      issueMemo: issueMemoDraft,
    });
    setSavedMemoFlash(true);
    setTimeout(() => setSavedMemoFlash(false), 1800);
  };

  // ── 규칙 계산 미리보기 ──
  const selectedRule = ruleId !== "manual" ? getDeadlineRule(ruleId) : null;
  const parsedCustomDays = Number(customDays) > 0 ? Math.floor(Number(customDays)) : null;
  const calculatedPreview = selectedRule && baseDate
    ? calculateStatutoryDeadline({ ruleId, baseDate, zeroHour, customDays: parsedCustomDays })
    : null;

  const addDeadline = () => {
    if (selectedRule && calculatedPreview) {
      const title = manualTitle.trim() || calculatedPreview.title;
      onUpdate({
        ...c,
        memos: [
          ...(c.memos || []),
          {
            id: Date.now(),
            category: "불변기간",
            title,
            content: calculatedPreview.formula,
            date: calculatedPreview.dueDate,
            checked: false,
            confirmed: false,
            ruleId: calculatedPreview.ruleId,
            baseDate: calculatedPreview.baseDate,
            zeroHour: calculatedPreview.zeroHour,
            basis: calculatedPreview.basis,
            formula: calculatedPreview.formula,
          },
        ],
      });
      setManualTitle("");
      setCustomDays("");
      setZeroHour(false);
      return;
    }

    if (!manualTitle.trim() || !manualDueDate) return;
    onUpdate({
      ...c,
      memos: [
        ...(c.memos || []),
        {
          id: Date.now(),
          category: "불변기간",
          title: manualTitle.trim(),
          content: "",
          date: manualDueDate,
          checked: false,
          confirmed: true,
        },
      ],
    });
    setManualTitle("");
    setManualDueDate("");
  };

  const toggleDeadlineConfirm = (id) => {
    onUpdate({
      ...c,
      memos: (c.memos || []).map((m) =>
        m && m.id === id
          ? {
              ...m,
              confirmed: m.confirmed === false ? true : false,
              confirmedAt: m.confirmed === false ? new Date().toISOString() : "",
            }
          : m,
      ),
    });
  };

  const toggleDeadlineDone = (id) => {
    onUpdate({
      ...c,
      memos: (c.memos || []).map((m) => (m && m.id === id ? { ...m, checked: !m.checked } : m)),
    });
  };

  const deleteDeadline = (id) => {
    onUpdate({ ...c, memos: (c.memos || []).filter((m) => m && m.id !== id) });
  };

  const addAppealDeadline = (h) => {
    const calc = buildAppealDeadlineFromHearing(c, h);
    if (!calc) return;
    onUpdate({
      ...c,
      memos: [
        ...(c.memos || []),
        {
          id: Date.now(),
          category: "불변기간",
          title: calc.title,
          content: `${calc.formula} (선고일 기준 추정, 민사 등은 송달일로 기산일 조정 필요)`,
          date: calc.dueDate,
          checked: false,
          confirmed: false,
          ruleId: calc.ruleId,
          baseDate: calc.baseDate,
          basis: calc.basis,
          formula: calc.formula,
        },
      ],
    });
  };

  // ── 기일 핸들러 ──
  const newHearingType = newHearing.type === "직접 입력" ? newHearing.customType.trim() : newHearing.type;
  const addHearing = () => {
    if (!newHearing.date || !newHearingType) return;
    onUpdate({
      ...c,
      hearings: [
        ...(c.hearings || []),
        {
          id: Date.now(),
          date: newHearing.date,
          time: newHearing.time,
          type: newHearingType,
          result: newHearing.result.trim(),
        },
      ],
    });
    setNewHearing({ type: "변론기일", customType: "", date: "", time: "", result: "" });
  };
  const deleteHearing = (id) => onUpdate({ ...c, hearings: (c.hearings || []).filter((h) => h.id !== id) });
  const startEditHearingMemo = (h) => { setEditingHearingMemoId(h.id); setEditingHearingMemo(hearingMemoText(h)); };
  const saveHearingMemo = (id) => {
    onUpdate({ ...c, hearings: setHearingMemo(c.hearings || [], id, editingHearingMemo) });
    setEditingHearingMemoId(null);
    setEditingHearingMemo("");
  };
  const cancelHearingMemo = () => { setEditingHearingMemoId(null); setEditingHearingMemo(""); };

  // ── 진행경과 핸들러 ──
  const addTimeline = () => {
    if (!newTimeline.trim()) return;
    onUpdate({
      ...c,
      timeline: [
        ...(c.timeline || []),
        {
          id: Date.now(),
          date: newTimelineDate || todayStr,
          content: newTimeline.trim(),
          detail: newTimelineDetail.trim(),
          activityType: newTimelineActivityType,
        },
      ],
    });
    setNewTimeline("");
    setNewTimelineDetail("");
    setNewTimelineActivityType(DEFAULT_TIMELINE_ACTIVITY_TYPE);
    setNewTimelineDate(todayStr);
  };
  const updateTimelineDate = (id, newDate) => {
    onUpdate({ ...c, timeline: (c.timeline || []).map((t) => (t.id === id ? { ...t, date: newDate } : t)) });
    setEditingTimelineId(null);
  };
  const saveTimelineContent = (id) => {
    onUpdate({ ...c, timeline: (c.timeline || []).map((t) => (t.id === id ? { ...t, content: editingTimelineContent } : t)) });
    setEditingTimelineContentId(null);
  };
  const saveTimelineDetail = (id) => {
    onUpdate({ ...c, timeline: (c.timeline || []).map((t) => (t.id === id ? { ...t, detail: editingTimelineDetail } : t)) });
    setEditingTimelineDetailId(null);
  };
  const deleteTimeline = (id) => onUpdate({ ...c, timeline: (c.timeline || []).filter((t) => t.id !== id) });
  const updateTimelineActivityType = (id, activityType) => {
    onUpdate({ ...c, timeline: setTimelineActivityType(c.timeline || [], id, activityType) });
    setEditingTimelineTypeId(null);
  };

  // 파생 데이터
  const activeDeadlines = (c.memos || [])
    .filter((m) => m && m.category === "불변기간" && !m.checked)
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const completedDeadlines = (c.memos || [])
    .filter((m) => m && m.category === "불변기간" && m.checked)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const referenceMemos = (c.memos || [])
    .filter((m) => m && m.category !== "불변기간")
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const hearings = c.hearings || [];
  const upcomingHearings = [...hearings]
    .filter((h) => dday(h.date) >= 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const pastHearings = [...hearings]
    .filter((h) => dday(h.date) < 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const timeline = c.timeline || [];
  const usedTimelineTypes = collectTimelineActivityTypes(timeline);
  const filterActive =
    timelineFilter !== "all" &&
    (timelineFilter === "untyped"
      ? usedTimelineTypes.hasUntyped
      : usedTimelineTypes.types.some((t) => t.value === timelineFilter));
  const visibleTimeline = [...timeline]
    .filter((t) => {
      if (!filterActive) return true;
      if (timelineFilter === "untyped") return !getTimelineActivity(t.activityType);
      return t.activityType === timelineFilter;
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const retainerDue = Math.max(0, (Number(c.retainer?.amount) || 0) - (Number(c.retainer?.paidAmount) || 0));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[auto_1fr] gap-4 lg:gap-5 items-start">
      {/* ── 좌측 주 작업 영역 (PC 8 cols, 모바일에서는 기본정보 카드 다음 순서) ── */}
      <div className="order-2 lg:order-none lg:col-start-1 lg:col-span-8 lg:row-start-1 lg:row-span-2 space-y-5 min-w-0">
        {c.status === "종결" && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-white font-semibold">종결</span>
              {c.closeResult && <span className="text-sm font-bold text-slate-800">{c.closeResult}</span>}
              {c.closedDate && <span className="text-xs text-slate-500">확정 {fmtDate(c.closedDate)}</span>}
            </div>
            {c.closeReason && <div className="text-xs text-slate-500 mt-1">{c.closeReason}</div>}
          </div>
        )}

        {/* 1. 불변기간 카드 */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-base font-bold text-slate-900 whitespace-nowrap">기한 (불변기간)</h3>
            <span className="text-[11px] text-slate-400">자동 계산 결과는 변호사 확인 체크로 확정</span>
          </div>

          {activeDeadlines.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">등록된 임박 기한이 없습니다.</div>
          ) : (
            <div className="space-y-2.5">
              {activeDeadlines.map((m) => {
                const d = dday(m.date);
                const unconfirmed = isDeadlineUnconfirmed(m);
                const urgentBorder =
                  d !== null && d <= 0
                    ? "border-l-4 border-l-rose-600 border-slate-200"
                    : d !== null && d <= 7
                      ? "border-l-4 border-l-rose-400 border-slate-200"
                      : "border-l-4 border-l-amber-400 border-slate-200";
                const dLabel = d === null ? "" : d === 0 ? "D-day" : d > 0 ? `D-${d}` : `D+${Math.abs(d)}`;

                return (
                  <div key={m.id} className={`rounded-lg border ${urgentBorder} bg-white p-3.5 space-y-2`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-bold text-sm text-slate-900">{m.title}</div>
                      <div className={`text-xs font-bold tabular-nums flex-shrink-0 ${d !== null && d <= 3 ? "text-rose-600" : "text-amber-700"}`}>
                        {dLabel} ({formatDotDateWithDay(m.date)})
                      </div>
                    </div>

                    {(m.formula || m.content) && (
                      <div className="text-xs text-slate-600 bg-slate-50 rounded-md px-3 py-2 whitespace-pre-wrap break-words leading-relaxed">
                        {formatMemoSentences(m.formula || m.content)}
                      </div>
                    )}

                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                      {unconfirmed ? (
                        <button
                          type="button"
                          onClick={() => toggleDeadlineConfirm(m.id)}
                          className="text-xs font-semibold px-3 py-1 rounded-md text-white transition-colors"
                          style={{ background: "#182B49" }}
                        >
                          ⚠ 확인 체크
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleDeadlineConfirm(m.id)}
                          className="text-xs px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                          title="미확인 상태로 되돌리기"
                        >
                          ✓ 확인 완료
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleDeadlineDone(m.id)}
                        className="text-xs px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                      >
                        완료 처리
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDeadline(m.id)}
                        className="text-xs px-2.5 py-1 rounded-md border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition-colors"
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 규칙 기반 기한 추가 */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="text-xs font-semibold text-slate-700">기한 추가 (25개 법정 규칙 자동 계산)</div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                className="input sm:col-span-5"
                value={ruleId}
                onChange={(e) => setRuleId(e.target.value)}
                aria-label="불변기간 규칙 선택"
              >
                <option value="manual">규칙 없이 직접 입력</option>
                {RULE_GROUPS.map((grp) => (
                  <optgroup key={grp} label={grp}>
                    {DEADLINE_RULES.filter((r) => r.category === grp).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label} ({r.periodLabel})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {selectedRule ? (
                <>
                  <input
                    type="date"
                    className="input sm:col-span-4"
                    value={baseDate}
                    onChange={(e) => setBaseDate(e.target.value)}
                    title={`기산일 (${selectedRule.triggerLabel})`}
                  />
                  <input
                    type="number"
                    min="1"
                    className="input sm:col-span-3"
                    placeholder={`기본 ${selectedRule.periodLabel}`}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    title="기간 일수를 직접 바꿀 때만 입력"
                  />
                </>
              ) : (
                <>
                  <input
                    className="input sm:col-span-4"
                    placeholder="기한 이름 (예: 준비서면 제출)"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addDeadline(); }}
                  />
                  <input
                    type="date"
                    className="input sm:col-span-3"
                    value={manualDueDate}
                    onChange={(e) => setManualDueDate(e.target.value)}
                  />
                </>
              )}
            </div>

            {selectedRule && (
              <div className="space-y-2">
                {selectedRule.allowZeroHour && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={zeroHour}
                      onChange={(e) => setZeroHour(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>기산일 0시 도달(전자송달 간주 등)이면 체크 (초일 산입)</span>
                  </label>
                )}

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <input
                    className="input flex-1"
                    placeholder={`기한 이름 (비우면 "${selectedRule.label}" 적용)`}
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={addDeadline}
                    disabled={!calculatedPreview}
                    className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-40 flex-shrink-0"
                    style={{ background: "#182B49" }}
                  >
                    계산 결과 추가
                  </button>
                </div>

                {calculatedPreview && (
                  <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-bold text-rose-600 mr-2">
                      예상 마감 {formatDotDateWithDay(calculatedPreview.dueDate)}
                    </span>
                    <span className="text-slate-500">{calculatedPreview.formula}</span>
                  </div>
                )}
              </div>
            )}

            {!selectedRule && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={addDeadline}
                  disabled={!manualTitle.trim() || !manualDueDate}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-40"
                  style={{ background: "#182B49" }}
                >
                  직접 추가
                </button>
              </div>
            )}
          </div>

          {completedDeadlines.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCompletedDeadlines((v) => !v)}
                className="text-xs text-slate-400 hover:text-slate-600"
              >
                {showCompletedDeadlines ? "▼" : "▶"} 완료 처리된 기한 {completedDeadlines.length}건
              </button>
              {showCompletedDeadlines && (
                <div className="mt-2 space-y-1.5">
                  {completedDeadlines.map((m) => (
                    <div key={m.id} className="flex items-center justify-between text-xs text-slate-400 px-2.5 py-1.5 rounded bg-slate-50">
                      <span className="line-through truncate">{m.title} ({fmtDate(m.date)})</span>
                      <button
                        type="button"
                        onClick={() => toggleDeadlineDone(m.id)}
                        className="text-indigo-500 hover:underline ml-2 flex-shrink-0"
                      >
                        복원
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. 기일 카드 */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-base font-bold text-slate-900">기일</h3>
            {hearings.some((h) => isNonHearingEventType(h)) && (
              <span className="text-[11px] text-teal-700">사건 연결 회의와 공적 일정은 청록색으로 구분 표시</span>
            )}
          </div>

          <div className="flex gap-2 flex-wrap">
            <select
              className="input-sm"
              style={{ width: "118px" }}
              value={newHearing.type}
              onChange={(e) => setNewHearing((p) => ({ ...p, type: e.target.value }))}
              aria-label="기일 유형"
            >
              {HEARING_TYPE_OPTIONS.map((t) => <option key={t}>{t}</option>)}
            </select>
            {newHearing.type === "직접 입력" && (
              <input
                className="input-sm"
                style={{ width: "110px" }}
                placeholder="유형 입력"
                value={newHearing.customType}
                onChange={(e) => setNewHearing((p) => ({ ...p, customType: e.target.value }))}
              />
            )}
            <input
              className="input-sm"
              style={{ width: "136px" }}
              type="date"
              value={newHearing.date}
              onChange={(e) => setNewHearing((p) => ({ ...p, date: e.target.value }))}
            />
            <input
              className="input-sm"
              style={{ width: "96px" }}
              type="time"
              value={newHearing.time}
              onChange={(e) => setNewHearing((p) => ({ ...p, time: e.target.value }))}
            />
            <input
              className="input-sm flex-1 min-w-[120px]"
              placeholder={
                newHearing.type === "회의"
                  ? "장소/안건 (선택)"
                  : newHearing.type === "피의자신문" || newHearing.type === "고소인신문"
                    ? "수사기관/장소 (선택)"
                    : "법정/장소 (선택)"
              }
              value={newHearing.result}
              onChange={(e) => setNewHearing((p) => ({ ...p, result: e.target.value }))}
            />
            <button
              type="button"
              onClick={addHearing}
              disabled={!newHearing.date || !newHearingType}
              className="px-3.5 py-1 rounded-lg text-xs font-semibold text-white disabled:opacity-40"
              style={{ background: "#182B49" }}
            >
              추가
            </button>
          </div>

          {hearings.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">등록된 기일이 없습니다.</div>
          ) : (
            <div className="space-y-2">
              {upcomingHearings.length > 0 && (
                <>
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">예정 기일</div>
                  {upcomingHearings.map((h) => (
                    <HearingRow
                      key={h.id}
                      h={h}
                      upcoming
                      onDelete={deleteHearing}
                      onAddDeadline={addAppealDeadline}
                      onOpenNotice={onOpenClientNotice ? (hr) => onOpenClientNotice(c, hr) : null}
                      editingMemo={editingHearingMemoId === h.id ? editingHearingMemo : null}
                      onStartMemo={startEditHearingMemo}
                      onChangeMemo={setEditingHearingMemo}
                      onSaveMemo={saveHearingMemo}
                      onCancelMemo={cancelHearingMemo}
                    />
                  ))}
                </>
              )}
              {pastHearings.length > 0 && (
                <>
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide pt-2">지난 기일</div>
                  {pastHearings.map((h) => (
                    <HearingRow
                      key={h.id}
                      h={h}
                      onDelete={deleteHearing}
                      onAddDeadline={addAppealDeadline}
                      onOpenNotice={onOpenClientNotice ? (hr) => onOpenClientNotice(c, hr, "hearing_result") : null}
                      editingMemo={editingHearingMemoId === h.id ? editingHearingMemo : null}
                      onStartMemo={startEditHearingMemo}
                      onChangeMemo={setEditingHearingMemo}
                      onSaveMemo={saveHearingMemo}
                      onCancelMemo={cancelHearingMemo}
                    />
                  ))}
                </>
              )}
            </div>
          )}
        </section>

        {/* 3. 진행경과 카드 */}
        <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-base font-bold text-slate-900">진행경과</h3>
              {c.courtSyncedAt && (
                <div className="text-[11px] text-slate-400 mt-0.5">
                  나의사건검색 마지막 반영: {new Date(c.courtSyncedAt).toLocaleString("ko-KR")}
                </div>
              )}
            </div>
            {onOpenCourtSync && (
              <button
                type="button"
                onClick={onOpenCourtSync}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-400 text-slate-700 bg-white transition-colors"
              >
                나의사건검색 표 붙여넣기
              </button>
            )}
          </div>

          {/* 빠른 입력 */}
          <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            <div className="flex gap-2 flex-wrap">
              <input
                type="date"
                className="input-sm"
                style={{ width: "130px" }}
                value={newTimelineDate}
                onChange={(e) => setNewTimelineDate(e.target.value)}
              />
              <select
                className="input-sm"
                style={{ width: "108px" }}
                value={newTimelineActivityType}
                onChange={(e) => setNewTimelineActivityType(e.target.value)}
                aria-label="진행경과 유형"
              >
                {TIMELINE_ACTIVITY_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
              <input
                className="input-sm flex-1 min-w-[180px]"
                placeholder="경과 한줄 입력..."
                value={newTimeline}
                onChange={(e) => setNewTimeline(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addTimeline(); }}
              />
              <button
                type="button"
                onClick={addTimeline}
                disabled={!newTimeline.trim()}
                className="px-3.5 py-1 rounded-lg text-xs font-semibold text-white disabled:opacity-40"
                style={{ background: "#182B49" }}
              >
                추가
              </button>
            </div>
            <textarea
              className="input-sm w-full min-h-[54px] text-xs"
              placeholder="상세 메모 (상담 내용, 송달 결과, 다음 액션 등)"
              value={newTimelineDetail}
              onChange={(e) => setNewTimelineDetail(e.target.value)}
            />
          </div>

          {/* 유형 필터 */}
          {(usedTimelineTypes.types.length > 0 || usedTimelineTypes.hasUntyped) && (
            <div className="flex gap-1.5 flex-wrap items-center">
              <button
                type="button"
                onClick={() => setTimelineFilter("all")}
                className={`text-[11px] px-2.5 py-0.5 rounded-full border transition-colors ${
                  !filterActive ? "bg-slate-900 text-white border-slate-900" : "text-slate-500 border-slate-200 hover:border-slate-400"
                }`}
              >
                전체 {timeline.length}
              </button>
              {usedTimelineTypes.types.map((type) => {
                const count = timeline.filter((t) => t.activityType === type.value).length;
                return (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => setTimelineFilter(timelineFilter === type.value ? "all" : type.value)}
                    className={`text-[11px] px-2.5 py-0.5 rounded-full border transition-colors ${
                      timelineFilter === type.value ? "bg-slate-900 text-white border-slate-900" : `${type.className} hover:opacity-80`
                    }`}
                  >
                    {type.label} {count}
                  </button>
                );
              })}
              {usedTimelineTypes.hasUntyped && (
                <button
                  type="button"
                  onClick={() => setTimelineFilter(timelineFilter === "untyped" ? "all" : "untyped")}
                  className={`text-[11px] px-2.5 py-0.5 rounded-full border border-dashed transition-colors ${
                    timelineFilter === "untyped" ? "bg-slate-900 text-white border-slate-900" : "text-slate-400 border-slate-300"
                  }`}
                >
                  미분류 {timeline.filter((t) => !getTimelineActivity(t.activityType)).length}
                </button>
              )}
            </div>
          )}

          {timeline.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">등록된 경과가 없습니다.</div>
          ) : visibleTimeline.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">해당 유형의 경과가 없습니다.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleTimeline.map((t) => {
                const activity = getTimelineActivity(t.activityType);
                const typeBadge = editingTimelineTypeId === t.id ? (
                  <select
                    className="input-sm"
                    style={{ width: "auto", fontSize: "11px", padding: "1px 6px" }}
                    value={activity ? t.activityType : ""}
                    onChange={(e) => updateTimelineActivityType(t.id, e.target.value)}
                    onBlur={() => setEditingTimelineTypeId(null)}
                    autoFocus
                  >
                    <option value="">미분류</option>
                    {TIMELINE_ACTIVITY_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>{type.label}</option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingTimelineTypeId(t.id)}
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-medium transition-opacity hover:opacity-75 ${
                      activity ? activity.className : "border-dashed text-slate-400 border-slate-300"
                    }`}
                    title="유형 변경"
                  >
                    {activity ? activity.label : "유형"}
                  </button>
                );

                return (
                  <div key={t.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2">
                        {editingTimelineId === t.id ? (
                          <input
                            type="date"
                            className="input-sm"
                            style={{ width: "130px", fontSize: "11px" }}
                            value={editingTimelineDate}
                            onChange={(e) => setEditingTimelineDate(e.target.value)}
                            onBlur={() => updateTimelineDate(t.id, editingTimelineDate)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") updateTimelineDate(t.id, editingTimelineDate);
                              if (e.key === "Escape") setEditingTimelineId(null);
                            }}
                            autoFocus
                          />
                        ) : (
                          <button
                            type="button"
                            className="text-xs text-slate-400 hover:text-indigo-600 tabular-nums"
                            onClick={() => { setEditingTimelineId(t.id); setEditingTimelineDate(t.date); }}
                            title="날짜 수정"
                          >
                            {fmtDate(t.date)}
                          </button>
                        )}
                        {typeBadge}
                        {t.source === "courtSync" && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">법원</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => { setEditingTimelineContentId(t.id); setEditingTimelineContent(t.content); }}
                          className="text-xs text-slate-300 hover:text-indigo-600"
                          title="내용 수정"
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEditingTimelineDetailId(t.id); setEditingTimelineDetail(t.detail || ""); }}
                          className={`text-xs ${t.detail ? "text-indigo-500 hover:text-indigo-700" : "text-slate-300 hover:text-indigo-600"}`}
                        >
                          상세
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTimeline(t.id)}
                          className="text-xs text-slate-300 hover:text-rose-500"
                          title="삭제"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    {editingTimelineContentId === t.id ? (
                      <div className="flex gap-1.5">
                        <input
                          className="input-sm flex-1 text-sm"
                          value={editingTimelineContent}
                          onChange={(e) => setEditingTimelineContent(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveTimelineContent(t.id);
                            if (e.key === "Escape") setEditingTimelineContentId(null);
                          }}
                          autoFocus
                        />
                        <button type="button" onClick={() => saveTimelineContent(t.id)} className="btn-primary text-xs px-2.5 py-1">저장</button>
                        <button type="button" onClick={() => setEditingTimelineContentId(null)} className="text-xs text-slate-400 px-1">취소</button>
                      </div>
                    ) : (
                      <div className="text-sm text-slate-800">{t.content}</div>
                    )}

                    {editingTimelineDetailId === t.id ? (
                      <div className="mt-1.5 space-y-1">
                        <textarea
                          className="input-sm w-full min-h-[64px] text-xs"
                          value={editingTimelineDetail}
                          onChange={(e) => setEditingTimelineDetail(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Escape") setEditingTimelineDetailId(null); }}
                          autoFocus
                        />
                        <div className="flex justify-end gap-2">
                          <button type="button" onClick={() => setEditingTimelineDetailId(null)} className="text-xs text-slate-400 px-1">취소</button>
                          <button type="button" onClick={() => saveTimelineDetail(t.id)} className="btn-primary text-xs px-2.5 py-1">상세 저장</button>
                        </div>
                      </div>
                    ) : (
                      t.detail && (
                        <div className="text-xs text-slate-500 mt-1 whitespace-pre-wrap break-words leading-relaxed bg-slate-50 rounded-md px-2.5 py-1.5">
                          <div>{formatMemoSentences(t.detail)}</div>
                          <PhoneChips text={t.detail} compact className="mt-1.5" />
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. 참고 메모 카드 (일반메모, 의뢰인요청, 기일메모, 공식결과메모 등 비불변기간 메모 표시) */}
        {referenceMemos.length > 0 && (
          <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">참고 메모 ({referenceMemos.length})</h3>
              {onEditCase && (
                <button
                  type="button"
                  onClick={onEditCase}
                  className="text-xs text-slate-500 hover:text-slate-900 border border-slate-200 rounded px-2 py-0.5"
                >
                  편집
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {referenceMemos.map((m) => (
                <div key={m.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-medium flex-shrink-0 ${
                          MEMO_CAT_STYLE[m.category] || MEMO_CAT_STYLE["일반메모"]
                        }`}
                      >
                        {m.category || "일반메모"}
                      </span>
                      <span className="text-sm font-semibold text-slate-800 break-words">{m.title}</span>
                    </div>
                    {m.date && (
                      <span className="text-[11px] text-slate-400 tabular-nums flex-shrink-0">
                        {fmtDate(m.date)}
                      </span>
                    )}
                  </div>
                  {m.content && (
                    <div className="text-xs text-slate-600 whitespace-pre-wrap break-words leading-relaxed bg-slate-50 rounded-md px-2.5 py-1.5">
                      <div>{formatMemoSentences(m.content)}</div>
                      <PhoneChips text={`${m.title || ""} ${m.content || ""}`} compact className="mt-1.5" />
                    </div>
                  )}
                  {!m.content && <PhoneChips text={m.title || ""} compact className="mt-1" />}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ── 기본 정보 카드 (모바일 맨 위 order-1, PC 우측 상단 4 cols) ── */}
      <section className="order-1 lg:order-none lg:col-start-9 lg:col-span-4 lg:row-start-1 bg-white rounded-xl border border-slate-200/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-bold text-slate-900">기본 정보와 연락처</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMobileQuickEditOpen((v) => !v)}
              className="lg:hidden text-xs text-slate-600 hover:text-slate-900 border border-slate-200 rounded px-2 py-0.5 bg-white"
            >
              {mobileQuickEditOpen ? "편집 닫기" : "빠른 편집"}
            </button>
            {onEditCase && (
              <button
                type="button"
                onClick={onEditCase}
                className="text-xs text-slate-500 hover:text-slate-900 border border-slate-200 rounded px-2 py-0.5"
              >
                전체 수정
              </button>
            )}
          </div>
        </div>

        {/* 핵심 기본 정보 및 연락처 (항상 전체 표시, 전화번호 자동 감지 시 원터치 통화) */}
        <div>
          <DetailRow label="관할 기관" value={c.court} />
          <DetailRow label="재판부/수사관" value={c.division} detectPhones emphasize />
          <DetailRow label="사건지위" value={c.partyRole} />
          <DetailRow
            label="접수일자"
            value={c.filingDate ? fmtDate(c.filingDate) : ""}
            sub={c.receiptNumber ? `접수번호 ${c.receiptNumber}` : ""}
          />
          {c.claimValue ? <DetailRow label="소가" value={fmtMoney(c.claimValue)} /> : null}
          <DetailRow
            label="의뢰인"
            value={c.client}
            sub={[c.clientContact, c.clientEmail].filter(Boolean).join(" / ")}
            phoneSource={c.clientContact}
            detectPhones
          />
          <DetailRow
            label="상대방"
            value={c.opponent}
            sub={c.opponentCounsel ? `대리인 ${c.opponentCounsel}` : ""}
            phoneSource={c.opponentCounsel}
            detectPhones
          />
          {(c.manager || c.managerOrg || c.managerContact) && (
            <DetailRow
              label="담당자"
              value={c.manager}
              sub={[c.managerOrg, c.managerContact].filter(Boolean).join(" / ")}
              phoneSource={[c.manager, c.managerOrg, c.managerContact].filter(Boolean).join(" ")}
              detectPhones
            />
          )}
        </div>

        {/* 모바일에서 편집 창이 접혀 있을 때도 쟁점 메모가 있으면 바로 표시 */}
        {!mobileQuickEditOpen && c.issueMemo && (
          <div className="lg:hidden mt-3 pt-2.5 border-t border-slate-100">
            <div className="text-[11px] text-slate-400 mb-1">쟁점 메모</div>
            <div className="text-xs text-slate-700 whitespace-pre-wrap break-words leading-relaxed bg-slate-50 rounded-md px-2.5 py-2">
              <div>{formatMemoSentences(c.issueMemo)}</div>
              <PhoneChips text={c.issueMemo} compact className="mt-1.5" />
            </div>
          </div>
        )}

        {/* 진행 단계, 협업, 재판부/수사관, 쟁점 메모 빠른 편집 (PC 상시 표시, 모바일 토글) */}
        <div className={`${mobileQuickEditOpen ? "block" : "hidden"} lg:block mt-3 pt-3 border-t border-slate-100 space-y-3`}>
          <div>
            <div className="text-[11px] text-slate-400 mb-1">진행 단계</div>
            <div className="grid grid-cols-4 gap-1">
              {STAGES.map((st) => {
                const active = (c.stage || "법원") === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => onUpdate({ ...c, stage: st })}
                    className={`text-[11px] py-1 rounded border transition-colors ${
                      active
                        ? "bg-slate-900 text-white border-slate-900 font-semibold"
                        : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400 mb-1">협업</div>
            <div className="flex items-center gap-1.5">
              {COLLABORATION_PRESETS.map((preset) => {
                const active = (c.collaboration || "").trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => saveCollaboration(active ? "" : preset)}
                    className={`text-[11px] px-2.5 py-1 rounded border transition-colors whitespace-nowrap ${
                      active
                        ? "bg-teal-700 text-white border-teal-700 font-semibold"
                        : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
              <input
                className="input-sm flex-1 min-w-0"
                placeholder="직접 입력 (해당 시)"
                value={collaborationDraft}
                onChange={(e) => setCollaborationDraft(e.target.value)}
                onBlur={() => saveCollaboration(collaborationDraft)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                aria-label="협업 표시"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">재판부 / 담당 수사관 (전화번호 함께 기재 가능)</label>
              <input
                className="input-sm"
                placeholder="예: 제12민사부 / 수사관 홍길동 경위 02-1234-5678"
                value={divisionDraft}
                onChange={(e) => setDivisionDraft(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">쟁점 메모</label>
              <textarea
                className="input-sm min-h-[84px] resize-y leading-relaxed"
                placeholder="핵심 쟁점, 증거 포인트, 다음 기일 전략을 짧게 적어 두세요."
                value={issueMemoDraft}
                onChange={(e) => setIssueMemoDraft(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-emerald-600 font-medium">
                {savedMemoFlash ? "✓ 저장되었습니다" : ""}
              </span>
              <button
                type="button"
                onClick={saveQuickSideInfo}
                className="px-3 py-1 rounded-md text-xs font-semibold text-white"
                style={{ background: "#182B49" }}
              >
                저장
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── 선임약정과 정산 요약 카드 (모바일 맨 아래 order-3, PC 우측 하단 4 cols) ── */}
      <section className="order-3 lg:order-none lg:col-start-9 lg:col-span-4 lg:row-start-2 bg-white rounded-xl border border-slate-200/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <h3 className="text-sm font-bold text-slate-900 mb-2">선임약정과 정산</h3>
        <DetailRow label="착수금" value={fmtMoney(c.retainer?.amount)} />
        <DetailRow label="입금액" value={fmtMoney(c.retainer?.paidAmount)} sub={c.retainer?.paidDate ? `입금일 ${fmtDate(c.retainer.paidDate)}` : ""} />
        <div className="flex items-center justify-between py-1.5 text-xs border-b border-slate-100">
          <span className="text-slate-400">미수금</span>
          <span className={`font-bold ${retainerDue > 0 ? "text-rose-600" : "text-emerald-600"}`}>
            {retainerDue > 0 ? fmtMoney(retainerDue) : "완납"}
          </span>
        </div>
        <DetailRow label="수임일" value={fmtDate(c.retainer?.date)} sub={c.retainer?.dueDate ? `약속일 ${fmtDate(c.retainer.dueDate)}` : ""} />
        <DetailRow
          label="증빙 발행"
          value={
            c.retainer?.receiptType && c.retainer.receiptType !== "미지정"
              ? `${c.retainer.receiptType} (${c.retainer.receiptIssued ? "발행 완료" : "미발행"})`
              : "미지정"
          }
          sub={c.retainer?.receiptApprovalNo ? `승인번호 ${c.retainer.receiptApprovalNo}` : ""}
        />
        <DetailRow
          label="성공보수"
          value={c.retainer?.successFee || "—"}
          sub={c.retainer?.successFeeCollected > 0 ? `수금 ${fmtMoney(c.retainer.successFeeCollected)}` : ""}
        />
      </section>
    </div>
  );
}
