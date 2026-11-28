import { buildPendingTodos } from "./statsTodos.js";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function shiftDateStr(dateStr, deltaDays = 0) {
  const m = DATE_RE.exec(String(dateStr || "").trim());
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

export function yesterdayStr(todayDateStr) {
  return shiftDateStr(todayDateStr, -1);
}

export function diffDaysStr(targetDateStr, todayDateStr) {
  const mt = DATE_RE.exec(String(targetDateStr || "").trim());
  const mb = DATE_RE.exec(String(todayDateStr || "").trim());
  if (!mt || !mb) return null;
  const tUtc = Date.UTC(Number(mt[1]), Number(mt[2]) - 1, Number(mt[3]));
  const bUtc = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  return Math.round((tUtc - bUtc) / 86400000);
}

const KIND_PRIORITY = { deadline: 0, hearing: 1, todo: 2, brief: 3 };

function bucketOrder(item) {
  if (item.kind === "brief") return 3;
  if (item.dday !== null && item.dday < 0) return 0;
  if (item.dday === 0) return 1;
  if (item.dday === 1) return 2;
  if (item.dday !== null && item.dday <= 7) return 4;
  return 5;
}

export function buildUnifiedBriefing(cases = [], standaloneTodos = [], journalTasks = [], todayDateStr = "") {
  const activeCases = (Array.isArray(cases) ? cases : []).filter((c) => c && c.status === "진행중");
  const items = [];

  for (const c of activeCases) {
    for (const m of c.memos || []) {
      if (!m || m.category !== "불변기간" || m.checked || !m.date) continue;
      items.push({
        kind: "deadline",
        kindLabel: "불변기간",
        caseId: c.id,
        caseTitle: c.title,
        title: m.title || "불변기간",
        date: m.date,
        dday: diffDaysStr(m.date, todayDateStr),
        tab: "overview",
      });
    }

    for (const h of c.hearings || []) {
      if (!h || !h.date) continue;
      const d = diffDaysStr(h.date, todayDateStr);
      if (d === null || d < 0 || d > 7) continue;
      items.push({
        kind: "hearing",
        kindLabel: h.type || "기일",
        caseId: c.id,
        caseTitle: c.title,
        title: `${h.type || "기일"}${h.time ? ` (${h.time})` : ""}`,
        date: h.date,
        time: h.time || "",
        dday: d,
        tab: "overview",
      });
    }

    for (const b of c.briefs || []) {
      if (!b || b.status === "submitted") continue;
      items.push({
        kind: "brief",
        kindLabel: "제출대기",
        caseId: c.id,
        caseTitle: c.title,
        briefId: b.id,
        title: b.title || "서면",
        date: b.preparedDate || "",
        dday: null,
        tab: "briefs",
      });
    }
  }

  const refDate = DATE_RE.test(String(todayDateStr || "")) ? new Date(`${todayDateStr}T12:00:00+09:00`) : new Date();
  const pendingTodos = buildPendingTodos(cases, refDate, standaloneTodos, journalTasks);
  for (const t of pendingTodos) {
    const d = t.dueDate ? diffDaysStr(t.dueDate, todayDateStr) : null;
    if ((d !== null && d <= 7) || t.journal || t.priority === "높음") {
      items.push({
        kind: "todo",
        kindLabel: t.sourceLabel || "할 일",
        caseId: t.caseId || "",
        caseTitle: t.caseTitle || "일반 할 일",
        title: t.text,
        date: t.dueDate || "",
        dday: d,
        priority: t.priority,
        journal: !!t.journal,
        standalone: !!t.standalone,
        overdue: d !== null && d < 0,
        tab: "todos",
      });
    }
  }

  items.sort((a, b) => {
    const ba = bucketOrder(a);
    const bb = bucketOrder(b);
    if (ba !== bb) return ba - bb;
    const da = a.dday === null ? 999 : a.dday;
    const db = b.dday === null ? 999 : b.dday;
    if (da !== db) return da - db;
    const ka = KIND_PRIORITY[a.kind] ?? 9;
    const kb = KIND_PRIORITY[b.kind] ?? 9;
    if (ka !== kb) return ka - kb;
    return String(a.caseTitle || "").localeCompare(String(b.caseTitle || ""), "ko");
  });

  return { items, count: items.length };
}
