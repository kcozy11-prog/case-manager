// Claude 반영 창에서 사용자가 삭제(제외)한 개별 항목 관리 및 로컬 대기 묶음 요약 유틸

export const DISMISSED_STORAGE_KEY = "caseManager.claudeDismissedItems.v1";
export const MAX_DISMISSED_KEYS = 500;

export function dismissItemKey(batchId, itemId, index = 0) {
  const b = String(batchId ?? "").trim();
  const id = String(itemId ?? "").trim();
  if (id) return `${b}::id::${id}`;
  return `${b}::idx::${Number.isFinite(Number(index)) ? Number(index) : 0}`;
}

export function loadDismissedKeys(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  if (!storage || typeof storage.getItem !== "function") return new Set();
  try {
    const raw = storage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v) => typeof v === "string" && v.length > 0));
  } catch {
    return new Set();
  }
}

export function saveDismissedKeys(keySet, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  if (!storage || typeof storage.setItem !== "function") return;
  try {
    const arr = Array.from(keySet || []).filter((v) => typeof v === "string" && v.length > 0);
    const trimmed = arr.length > MAX_DISMISSED_KEYS ? arr.slice(arr.length - MAX_DISMISSED_KEYS) : arr;
    storage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota or privacy mode errors */
  }
}

export function filterReportByDismissed(report, batchId, dismissedKeys) {
  if (!report) return null;
  const set = dismissedKeys instanceof Set ? dismissedKeys : new Set(dismissedKeys || []);
  const isDismissed = (r) => set.has(dismissItemKey(batchId, r?.id, r?.index));

  const visibleItems = (report.items || []).filter((r) => !isDismissed(r));
  const counts = { ok: 0, warn: 0, error: 0, applied: 0 };
  for (const r of visibleItems) {
    if (r && Object.prototype.hasOwnProperty.call(counts, r.status)) {
      counts[r.status] += 1;
    }
  }

  const visibleGroups = (report.groups || [])
    .map((g) => ({ ...g, items: (g.items || []).filter((r) => !isDismissed(r)) }))
    .filter((g) => g.items.length > 0);

  return {
    ...report,
    items: visibleItems,
    groups: visibleGroups,
    counts,
    totalCount: (report.items || []).length,
    dismissedCount: (report.items || []).length - visibleItems.length,
  };
}

export function clearBatchDismissedKeys(keySet, batchId) {
  const prefix = `${String(batchId ?? "").trim()}::`;
  const next = new Set();
  for (const k of keySet || []) {
    if (!String(k).startsWith(prefix)) next.add(k);
  }
  return next;
}

export function summarizeQueuedBatch(q) {
  const fileName = String(q?.fileName || "");
  const fallbackLabel = fileName.replace(/\.cm\.json$/i, "").replace(/\.json$/i, "") || "대기 묶음";
  try {
    const parsed = JSON.parse(String(q?.raw || ""));
    const batchId = typeof parsed?.batchId === "string" && parsed.batchId.trim() ? parsed.batchId.trim() : fallbackLabel;
    const rawFolder = typeof parsed?.source?.folder === "string" ? parsed.source.folder.trim() : "";
    const shortFolder = rawFolder ? rawFolder.split(/[\\/]/).filter(Boolean).pop() || rawFolder : "";
    const itemCount = Array.isArray(parsed?.items) ? parsed.items.length : 0;
    return { fileName, batchId, folder: shortFolder, itemCount, invalid: false };
  } catch {
    return { fileName, batchId: fallbackLabel, folder: "", itemCount: 0, invalid: true };
  }
}
