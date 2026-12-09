import { useEffect, useMemo, useRef, useState } from "react";
import { todayStr } from "../utils";
import { parseBatch, validateBatch, defaultSelectedIds, isSelectableStatus, describeItem, opLabel } from "../claudeInbox";
import { formatMemoSentences } from "../memoFormat";
import {
  clearBatchDismissedKeys,
  dismissItemKey,
  filterReportByDismissed,
  loadDismissedKeys,
  saveDismissedKeys,
  summarizeQueuedBatch,
} from "../claudeInboxDismiss";

const MAX_FILE_BYTES = 1_000_000;

const STATUS_STYLE = {
  ok: { box: "border-slate-200 bg-white", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "정상" },
  warn: { box: "border-amber-300 bg-amber-50", badge: "bg-amber-100 text-amber-800 border-amber-300", label: "경고" },
  error: { box: "border-red-200 bg-red-50/60", badge: "bg-red-100 text-red-700 border-red-200", label: "오류" },
  applied: { box: "border-slate-200 bg-slate-50", badge: "bg-slate-200 text-slate-600 border-slate-300", label: "이미 반영됨" },
};

function caseHeading(group) {
  if (group.journal) return { title: "업무일지 · 위임 업무", sub: `반영하면 오늘(${todayStr}) 업무일지 위임 업무에 들어갑니다` };
  if (group.create) return { title: "신건 등록", sub: "반영하면 새 사건이 생성되고 로컬 브리지 스냅샷에도 바로 포함됩니다", create: true };
  const c = group.caseObj;
  if (!c) return { title: group.cmCaseId ? `앱에 없는 사건 (${group.cmCaseId})` : "사건 지정 없음", sub: "" };
  const sub = [c.client && `의뢰인 ${c.client}`, c.court && c.court !== "—" && c.court, c.caseNumber && c.caseNumber !== "—" && c.caseNumber]
    .filter(Boolean).join(" · ");
  return { title: c.title || c.id, sub, closed: c.status === "종결" };
}

function resultMessage(r) {
  if (!r) return null;
  const journalItems = r.journalItems || 0;
  const journalFailed = r.journalFailed || 0;
  const createdCases = r.createdCases || 0;
  const createdPending = r.createdPending || 0;
  const createdFailed = r.createdFailed || 0;
  if (r.items === 0 && r.failedItems === 0 && journalItems === 0 && journalFailed === 0 && createdCases === 0 && createdFailed === 0) {
    return { tone: "warn", text: `반영할 항목이 없었습니다${r.skipped ? `(고른 ${r.skipped}건은 그 사이 이미 반영되었거나 상태가 바뀌어 건너뜀. 다시 확인해 주세요)` : ""}.` };
  }
  const parts = [];
  if (createdCases) {
    parts.push(createdPending
      ? `신건 ${createdCases}건 등록은 서버 연결이 느려 저장을 이어서 진행합니다(이 기기에 보관되어 연결되면 자동 저장)`
      : `신건 ${createdCases}건을 등록했습니다(서버 저장 확인)`);
  }
  if (createdFailed) parts.push(`신건 ${createdFailed}건 등록 실패 — 새로고침 뒤 다시 확인해 주세요`);
  if (r.items) {
    parts.push(`사건 ${r.cases}곳에 ${r.items}건을 반영했습니다`);
    parts.push(r.pendingItems
      ? `이 중 ${r.pendingItems}건은 서버 연결이 느려 저장을 이어서 진행합니다(이 기기에 보관되어 연결되면 자동 저장)`
      : "서버 저장 확인");
  }
  if (journalItems) {
    parts.push(r.journalPending
      ? `업무일지 위임 업무 ${journalItems}건은 서버 연결이 느려 저장 확인을 기다리는 중입니다`
      : `오늘 업무일지 위임 업무에 ${journalItems}건을 넣었습니다`);
  }
  if (journalFailed) parts.push(`업무일지 위임 업무 ${journalFailed}건 저장 실패 — 새로고침 뒤 다시 확인해 주세요`);
  if (r.skipped) parts.push(`고른 항목 중 ${r.skipped}건은 상태가 바뀌어 건너뜀(다시 확인해 주세요)`);
  if (r.failedItems) parts.push(`${r.failedCases}곳 ${r.failedItems}건 저장 실패 — 새로고침 뒤 다시 확인해 주세요`);
  return { tone: r.failedItems || journalFailed || createdFailed ? "err" : r.pendingItems || r.journalPending || createdPending || r.skipped ? "warn" : "ok", text: parts.join(". ") + "." };
}

export default function ClaudeInboxModal({
  cases,
  ledger,
  journalEntries = null,
  ready,
  notReadyText = "",
  queuedBatches = [],
  onAckQueuedFile = null,
  onApply,
  onClose,
}) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [activeQueuedFile, setActiveQueuedFile] = useState("");
  const [localFileQueue, setLocalFileQueue] = useState([]);
  const [batch, setBatch] = useState(null);
  const [parseError, setParseError] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [dismissedKeys, setDismissedKeys] = useState(() => loadDismissedKeys());
  const [applying, setApplying] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [result, setResult] = useState(null);
  const [applyError, setApplyError] = useState("");
  const [dismissNotice, setDismissNotice] = useState("");
  const [manualInputMode, setManualInputMode] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  const report = useMemo(
    () => (batch ? validateBatch(batch, cases, ledger, { today: todayStr, journalEntries }) : null),
    [batch, cases, ledger, journalEntries],
  );
  const visibleReport = useMemo(
    () => (report && batch ? filterReportByDismissed(report, batch.batchId, dismissedKeys) : null),
    [report, batch, dismissedKeys],
  );
  const chosen = useMemo(
    () => (visibleReport ? visibleReport.items.filter((r) => selected.has(r.id) && isSelectableStatus(r.status)) : []),
    [visibleReport, selected],
  );
  const chosenWarn = chosen.filter((r) => r.status === "warn").length;

  const queuedSummaries = useMemo(
    () => (queuedBatches || []).map((q) => ({ ...q, summary: summarizeQueuedBatch(q) })),
    [queuedBatches],
  );

  const updateDismissedKeys = (nextSet) => {
    setDismissedKeys(nextSet);
    saveDismissedKeys(nextSet);
  };

  const load = (raw, name = "", queuedFile = "", { keepNotice = false, currentDismissed = dismissedKeys } = {}) => {
    setText(raw);
    setFileName(name);
    setActiveQueuedFile(queuedFile);
    setManualInputMode(false);
    setResult(null);
    setApplyError("");
    if (!keepNotice) setDismissNotice("");
    if (!String(raw).trim()) { setBatch(null); setParseError(""); setSelected(new Set()); return; }
    try {
      const b = parseBatch(raw);
      setBatch(b);
      setParseError("");
      const fullRep = validateBatch(b, cases, ledger, { today: todayStr, journalEntries });
      const visRep = filterReportByDismissed(fullRep, b.batchId, currentDismissed);
      setSelected(new Set(defaultSelectedIds(visRep)));
    } catch (e) {
      setBatch(null);
      setParseError(e.message || String(e));
      setSelected(new Set());
    }
  };

  // 로컬 브리지 대기 묶음이 있으면 열자마자 자동으로 첫 묶음을 불러옴
  useEffect(() => {
    if (!manualInputMode && !batch && !text.trim() && queuedBatches.length > 0) {
      const first = queuedBatches[0];
      if (first?.raw) load(first.raw, first.fileName || "대기 묶음", first.fileName || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedBatches, manualInputMode]);

  const readFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length || applying || discarding) return;
    const loaded = [];
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        setBatch(null);
        setFileName(file.name);
        setParseError(`파일이 너무 큽니다(${Math.round(file.size / 1024)}KB). 반영 파일은 1MB 이하여야 합니다.`);
        return;
      }
      try {
        loaded.push({ fileName: file.name, raw: await file.text() });
      } catch (e) {
        setParseError(`파일을 읽지 못했습니다: ${e.message || e}`);
        return;
      }
    }
    if (loaded.length > 0) {
      load(loaded[0].raw, loaded[0].fileName, "");
      setLocalFileQueue(loaded.slice(1));
    }
  };

  const pasteFromClipboard = async () => {
    if (applying || discarding) return;
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setParseError("클립보드가 비어 있습니다.");
        return;
      }
      load(clip, "클립보드", "");
    } catch (e) {
      setParseError(`클립보드를 읽지 못했습니다(브라우저 권한 확인 필요): ${e.message || e}`);
    }
  };

  const loadNextQueued = () => {
    if (applying || discarding) return;
    if (localFileQueue.length > 0) {
      const [next, ...rest] = localFileQueue;
      setLocalFileQueue(rest);
      load(next.raw, next.fileName, "");
      return;
    }
    const remaining = queuedBatches.filter((q) => q.fileName !== activeQueuedFile);
    if (remaining.length > 0) {
      load(remaining[0].raw, remaining[0].fileName, remaining[0].fileName);
    }
  };

  const discardQueuedBatch = async (targetFileName, { skipConfirm = false, targetBatchId = "" } = {}) => {
    if (!targetFileName || !onAckQueuedFile || applying || discarding) return;
    const matched = queuedSummaries.find((q) => q.fileName === targetFileName);
    const label = targetBatchId || matched?.summary?.batchId || targetFileName;
    if (!skipConfirm && !window.confirm(`대기 묶음 '${label}'을(를) 목록에서 삭제할까요? (로컬 보관함으로 이동됩니다)`)) {
      return;
    }
    setDiscarding(true);
    setApplyError("");
    try {
      const ok = await onAckQueuedFile(targetFileName);
      if (ok === false) {
        setApplyError("로컬 브리지와 연결되지 않아 대기 묶음을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }
      let nextDismissed = dismissedKeys;
      if (label) {
        nextDismissed = clearBatchDismissedKeys(dismissedKeys, label);
        updateDismissedKeys(nextDismissed);
      }
      const remaining = queuedBatches.filter((q) => q.fileName !== targetFileName);
      if (targetFileName === activeQueuedFile) {
        if (remaining.length > 0) {
          load(remaining[0].raw, remaining[0].fileName, remaining[0].fileName, { keepNotice: true, currentDismissed: nextDismissed });
        } else if (localFileQueue.length > 0) {
          const [next, ...rest] = localFileQueue;
          setLocalFileQueue(rest);
          load(next.raw, next.fileName, "", { keepNotice: true, currentDismissed: nextDismissed });
        } else {
          load("", "", "", { keepNotice: true, currentDismissed: nextDismissed });
          setManualInputMode(true);
        }
      }
      setDismissNotice(`대기 묶음(${label})을 삭제했습니다.`);
    } catch (e) {
      setApplyError(e.message || String(e));
    } finally {
      setDiscarding(false);
    }
  };

  const dismissItem = async (r) => {
    if (!batch || applying || discarding) return;
    const key = dismissItemKey(batch.batchId, r.id, r.index);
    const nextDismissed = new Set(dismissedKeys);
    nextDismissed.add(key);
    updateDismissedKeys(nextDismissed);
    setSelected((prev) => {
      if (!prev.has(r.id)) return prev;
      const next = new Set(prev);
      next.delete(r.id);
      return next;
    });
    if (report && activeQueuedFile && onAckQueuedFile) {
      const nextVis = filterReportByDismissed(report, batch.batchId, nextDismissed);
      if (nextVis.items.length === 0) {
        await discardQueuedBatch(activeQueuedFile, { skipConfirm: true, targetBatchId: batch.batchId });
      }
    }
  };

  const restoreDismissedInBatch = () => {
    if (!batch || applying || discarding) return;
    const nextDismissed = clearBatchDismissedKeys(dismissedKeys, batch.batchId);
    updateDismissedKeys(nextDismissed);
    if (report) {
      const nextVis = filterReportByDismissed(report, batch.batchId, nextDismissed);
      setSelected(new Set(defaultSelectedIds(nextVis)));
    }
  };

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const selectOk = () => setSelected(new Set(defaultSelectedIds(visibleReport)));
  const clearSel = () => setSelected(new Set());
  const reset = () => {
    if (applying || discarding) return;
    load("", "", "");
    setManualInputMode(true);
    setLocalFileQueue([]);
    if (fileRef.current) fileRef.current.value = "";
  };

  const apply = async () => {
    if (!batch || !chosen.length || !ready || applying || discarding) return;
    if (chosenWarn && !window.confirm(`경고가 있는 항목 ${chosenWarn}건이 포함되어 있습니다. 내용을 확인했고 반영할까요?`)) return;
    setApplying(true);
    setApplyError("");
    setDismissNotice("");
    setResult(null);
    try {
      const r = await onApply(batch, chosen.map((x) => x.id), Object.fromEntries(chosen.map((x) => [x.id, x.status])));
      setResult(r);
      setSelected(new Set());
      if (activeQueuedFile && onAckQueuedFile && !r.failedItems && !r.journalFailed && !r.createdFailed) {
        await onAckQueuedFile(activeQueuedFile);
        const nextDismissed = clearBatchDismissedKeys(dismissedKeys, batch.batchId);
        updateDismissedKeys(nextDismissed);
      }
    } catch (e) {
      setApplyError(e.message || String(e));
    } finally {
      setApplying(false);
    }
  };

  const msg = resultMessage(result);
  const pendingNextCount = localFileQueue.length + queuedBatches.filter((q) => q.fileName !== activeQueuedFile).length;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); readFiles(e.dataTransfer?.files); }}>
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between" style={{ background: "#1E293B" }}>
          <div>
            <div className="text-white font-semibold">Claude 반영</div>
            <div className="text-slate-400 text-xs">Claude·에이전트가 만든 반영 블록(cm-update-v1)을 확인하고, 고른 항목만 사건에 반영합니다.</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {queuedSummaries.length > 0 && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2.5 space-y-2 text-xs text-indigo-800">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span>PC 로컬 대기함에 반영 블록 <strong>{queuedSummaries.length}건</strong>이 도착해 있습니다(불필요한 항목이나 묶음은 바로 삭제 가능).</span>
                {pendingNextCount > 0 && (
                  <button
                    type="button"
                    disabled={applying || discarding}
                    onClick={loadNextQueued}
                    className="px-2 py-0.5 rounded bg-indigo-600 text-white hover:bg-indigo-500 text-[11px]"
                  >
                    다음 대기 묶음 ({pendingNextCount})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {queuedSummaries.map(({ fileName: qFile, raw, summary }) => {
                  const isActive = qFile === activeQueuedFile;
                  return (
                    <div
                      key={qFile}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] max-w-full ${
                        isActive
                          ? "bg-indigo-600 text-white border-indigo-600 font-medium"
                          : "bg-white text-slate-700 border-indigo-200 hover:border-indigo-400"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={applying || discarding}
                        onClick={() => load(raw, qFile, qFile)}
                        className="truncate max-w-[260px] text-left"
                        title={`${summary.batchId}${summary.folder ? ` (${summary.folder})` : ""}`}
                      >
                        {summary.folder ? `${summary.folder} (${summary.batchId})` : summary.batchId}
                        <span className={isActive ? "text-indigo-200 ml-1" : "text-slate-400 ml-1"}>
                          {summary.invalid ? "형식 오류" : `${summary.itemCount}건`}
                        </span>
                      </button>
                      {onAckQueuedFile && (
                        <button
                          type="button"
                          disabled={applying || discarding}
                          onClick={(e) => {
                            e.stopPropagation();
                            discardQueuedBatch(qFile, { targetBatchId: summary.batchId });
                          }}
                          className={`px-1 rounded text-[10px] leading-tight transition-colors ${
                            isActive
                              ? "text-indigo-100 hover:bg-indigo-500 hover:text-white"
                              : "text-slate-400 hover:text-red-600 hover:bg-red-50"
                          }`}
                          title="이 대기 묶음 삭제"
                          aria-label={`${summary.batchId} 대기 묶음 삭제`}
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {dismissNotice && (
            <div role="status" className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg flex items-center justify-between gap-2">
              <span>✓ {dismissNotice}</span>
              <button type="button" onClick={() => setDismissNotice("")} className="text-slate-400 hover:text-slate-600 text-xs">✕</button>
            </div>
          )}

          {/* 입력: 붙여넣기 · 클립보드 · 다중 파일 선택 · 끌어다 놓기 */}
          {!batch && (
            <div className={`space-y-2 rounded-xl ${dragOver ? "ring-2 ring-indigo-400 ring-offset-2" : ""}`}>
              <textarea
                className="w-full border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-mono resize-none focus:outline-none focus:ring-2 focus:ring-indigo-300"
                rows={7}
                placeholder={"반영 블록(JSON)을 그대로 붙여넣거나, 아래 버튼으로 클립보드·.cm.json 파일(여러 개 가능)을 불러오세요."}
                value={text}
                onChange={(e) => load(e.target.value)}
                aria-label="반영 블록 붙여넣기"
              />
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" className="btn-ghost text-xs" onClick={pasteFromClipboard}>📋 클립보드 바로 읽기</button>
                <input ref={fileRef} type="file" accept=".json,application/json" multiple className="hidden"
                  onChange={(e) => readFiles(e.target.files)} aria-label="반영 파일 선택" />
                <button type="button" className="btn-ghost text-xs" onClick={() => fileRef.current?.click()}>📂 파일 선택 (다중 가능)</button>
                <span className="text-[11px] text-slate-400">{fileName ? `읽은 파일: ${fileName}` : "파일 여러 개를 이 창에 끌어다 놓아도 됩니다."}</span>
              </div>
            </div>
          )}

          {parseError && (
            <div className="text-xs text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg flex items-start justify-between gap-2">
              <div className="min-w-0">
                {fileName && <div className="font-semibold mb-0.5">{fileName}</div>}
                <div>{parseError}</div>
              </div>
              {activeQueuedFile && onAckQueuedFile && (
                <button
                  type="button"
                  disabled={discarding}
                  onClick={() => discardQueuedBatch(activeQueuedFile)}
                  className="text-[11px] text-red-700 hover:bg-red-100 border border-red-300 rounded px-2 py-0.5 bg-white flex-shrink-0"
                >
                  이 묶음 삭제
                </button>
              )}
            </div>
          )}

          {visibleReport && (
            <>
              {/* 묶음 정보 */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs text-slate-600 min-w-0">
                    <span className="font-semibold text-slate-800">묶음 {batch.batchId}</span>
                    {batch.createdAt && <span className="text-slate-400"> · 작성 {batch.createdAt.replace("T", " ").slice(0, 16)}</span>}
                    {fileName && <span className="text-slate-400"> · {fileName}</span>}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {activeQueuedFile && onAckQueuedFile && (
                      <button
                        type="button"
                        disabled={applying || discarding}
                        onClick={() => discardQueuedBatch(activeQueuedFile, { targetBatchId: batch.batchId })}
                        className="text-[11px] text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded px-2 py-0.5 bg-white"
                      >
                        이 묶음 삭제
                      </button>
                    )}
                    {pendingNextCount > 0 && (
                      <button type="button" onClick={loadNextQueued} className="text-[11px] text-indigo-600 hover:text-indigo-800 border border-indigo-200 rounded px-2 py-0.5 bg-white">
                        다음 묶음 ({pendingNextCount})
                      </button>
                    )}
                    <button type="button" onClick={reset} className="text-[11px] text-slate-500 hover:text-indigo-600 border border-slate-200 rounded px-2 py-0.5 bg-white">다른 묶음 읽기</button>
                  </div>
                </div>
                {batch.source?.folder && (
                  <div className="text-[11px] text-slate-400 break-all">출처: {batch.source.folder}{batch.source.pc ? ` (${batch.source.pc})` : ""}</div>
                )}
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  <span className={`px-2 py-0.5 rounded-full border ${STATUS_STYLE.ok.badge}`}>정상 {visibleReport.counts.ok}</span>
                  <span className={`px-2 py-0.5 rounded-full border ${STATUS_STYLE.warn.badge}`}>경고 {visibleReport.counts.warn}</span>
                  <span className={`px-2 py-0.5 rounded-full border ${STATUS_STYLE.error.badge}`}>오류 {visibleReport.counts.error}</span>
                  <span className={`px-2 py-0.5 rounded-full border ${STATUS_STYLE.applied.badge}`}>이미 반영됨 {visibleReport.counts.applied}</span>
                  {visibleReport.dismissedCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 bg-white text-slate-500">
                      삭제됨 {visibleReport.dismissedCount}
                      <button
                        type="button"
                        onClick={restoreDismissedInBatch}
                        className="text-indigo-600 hover:underline font-medium"
                      >
                        되돌리기
                      </button>
                    </span>
                  )}
                  <span className="ml-auto flex gap-1.5">
                    <button type="button" onClick={selectOk} className="text-slate-500 hover:text-indigo-600 underline-offset-2 hover:underline">정상만 선택</button>
                    <span className="text-slate-300">|</span>
                    <button type="button" onClick={clearSel} className="text-slate-500 hover:text-indigo-600 underline-offset-2 hover:underline">모두 해제</button>
                  </span>
                </div>
              </div>

              {visibleReport.items.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center space-y-2">
                  <div className="text-sm text-slate-600 font-medium">이 묶음의 모든 항목을 삭제했습니다.</div>
                  <div className="flex items-center justify-center gap-2">
                    {visibleReport.dismissedCount > 0 && (
                      <button type="button" onClick={restoreDismissedInBatch} className="btn-ghost text-xs">
                        삭제한 항목 되돌리기
                      </button>
                    )}
                    <button type="button" onClick={reset} className="btn-ghost text-xs">
                      다른 묶음 읽기
                    </button>
                  </div>
                </div>
              ) : (
                /* 사건별 미리보기 */
                visibleReport.groups.map((g) => {
                  const h = caseHeading(g);
                  return (
                    <div key={g.key} className="space-y-2">
                      <div className="flex items-baseline gap-2 flex-wrap border-b border-slate-100 pb-1">
                        <span className={`text-sm font-bold ${g.caseObj || g.journal || g.create ? "text-slate-800" : "text-red-600"}`}>{h.title}</span>
                        {h.create && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">새 사건</span>}
                        {h.closed && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">종결</span>}
                        {h.sub && <span className="text-[11px] text-slate-400">{h.sub}</span>}
                      </div>
                      {g.items.map((r) => {
                        const st = STATUS_STYLE[r.status];
                        const d = describeItem(r.norm);
                        const selectable = isSelectableStatus(r.status);
                        const checked = selectable && selected.has(r.id);
                        const isCreate = r.op === "case.create";
                        return (
                          <div
                            key={`${r.index}-${r.id}`}
                            onClick={() => { if (selectable && !applying && !discarding) toggle(r.id); }}
                            className={`flex gap-2.5 border rounded-xl p-3 ${st.box} ${selectable ? "cursor-pointer" : "cursor-default"}`}
                          >
                            <input
                              type="checkbox"
                              className="mt-0.5 h-4 w-4 accent-indigo-600 flex-shrink-0"
                              checked={checked}
                              disabled={!selectable || applying || discarding}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggle(r.id)}
                              aria-label={`${opLabel(r.op)} ${d.title}`}
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start gap-2">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded border flex-shrink-0 mt-0.5 ${
                                  isCreate
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                }`}>{opLabel(r.op)}</span>
                                <span className={`text-sm font-medium leading-snug break-words min-w-0 flex-1 ${r.status === "applied" ? "text-slate-500" : "text-slate-800"}`}>{d.title}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full border flex-shrink-0 ${st.badge}`}>{st.label}</span>
                                <button
                                  type="button"
                                  disabled={applying || discarding}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    dismissItem(r);
                                  }}
                                  className="text-[11px] px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors flex-shrink-0"
                                  title="이 항목을 반영 목록에서 삭제"
                                  aria-label={`${d.title} 삭제`}
                                >
                                  삭제
                                </button>
                              </div>
                              {d.meta && <div className="text-xs text-slate-500">{d.meta}</div>}
                              {d.body && <div className={`text-xs text-slate-600 whitespace-pre-wrap break-words leading-relaxed ${isCreate ? "" : "line-clamp-6"}`}>{formatMemoSentences(d.body)}</div>}
                              {r.norm?.basis && <div className="text-[11px] text-slate-400 break-words">근거: {r.norm.basis}</div>}
                              {r.errors.map((m, i) => <div key={`e${i}`} className="text-[11px] text-red-600">✗ {m}</div>)}
                              {r.warnings.map((m, i) => <div key={`w${i}`} className="text-[11px] text-amber-700">⚠ {m}</div>)}
                              {r.notes.map((m, i) => <div key={`n${i}`} className="text-[11px] text-slate-500">✓ {m}</div>)}
                              <div className="text-[10px] text-slate-300">항목 {r.id || "(id 없음)"}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {(applyError || msg) && (
          <div className="px-5 pt-3">
            {applyError && <div className="text-xs text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">✗ {applyError}</div>}
            {msg && (
              <div role="status" className={`text-xs px-3 py-2 rounded-lg border ${
                msg.tone === "ok" ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                : msg.tone === "warn" ? "text-amber-800 bg-amber-50 border-amber-200"
                : "text-red-600 bg-red-50 border-red-200"
              }`}>{msg.tone === "ok" ? "✓ " : msg.tone === "warn" ? "⏱ " : "✗ "}{msg.text}</div>
            )}
          </div>
        )}

        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-[11px] text-slate-400 min-w-0">
            {!ready
              ? <span className="text-amber-600">{notReadyText || "서버 데이터를 확인하는 중이라 아직 반영할 수 없습니다."}</span>
              : visibleReport
                ? <>선택 {chosen.length}건{chosenWarn ? <span className="text-amber-700"> (경고 {chosenWarn}건 포함)</span> : ""} · 경고 항목은 내용을 보고 직접 고르세요.</>
                : "오류·이미 반영됨 항목은 고를 수 없습니다."}
          </div>
          <div className="flex gap-2 flex-shrink-0">
            <button type="button" className="btn-ghost" onClick={onClose}>닫기</button>
            <button type="button" className="btn-primary" onClick={apply} disabled={!ready || applying || discarding || chosen.length === 0}>
              {applying ? "반영 중…" : `선택 ${chosen.length}건 반영`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
