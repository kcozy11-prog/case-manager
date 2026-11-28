import { diffDaysStr } from "./briefing.js";
import { sortPendingTodos } from "./todoSort.js";

export const BRIDGE_BASE = "http://127.0.0.1:18765";

function cleanStr(v) {
  const s = String(v ?? "").trim();
  return s === "—" ? "" : s;
}

export function buildBridgeSnapshot({ cases = [], standaloneTodos = [], journalTasks = [], today = "" } = {}) {
  const allCases = Array.isArray(cases) ? cases.filter(Boolean) : [];
  const activeCases = allCases.filter((c) => c.status === "진행중");

  const urgentSchedules = [];
  const todos = [];
  const pendingBriefs = [];

  for (const c of activeCases) {
    for (const m of c.memos || []) {
      if (!m || m.category !== "불변기간" || m.checked || !m.date) continue;
      urgentSchedules.push({
        id: `dl:${c.id}:${m.id}`,
        kind: "deadline",
        label: m.title || "불변기간",
        caseId: c.id,
        caseTitle: c.title,
        date: m.date,
        time: "",
        dday: diffDaysStr(m.date, today),
      });
    }

    for (const h of c.hearings || []) {
      if (!h || !h.date) continue;
      const d = diffDaysStr(h.date, today);
      if (d === null || d < 0 || d > 7) continue;
      urgentSchedules.push({
        id: `hr:${c.id}:${h.id}`,
        kind: "hearing",
        label: h.type || "기일",
        caseId: c.id,
        caseTitle: c.title,
        date: h.date,
        time: h.time || "",
        dday: d,
      });
    }

    for (const t of c.todos || []) {
      if (!t || t.done || t.fromCalendar || !t.text) continue;
      const d = t.dueDate ? diffDaysStr(t.dueDate, today) : null;
      todos.push({
        uid: `case:${c.id}:${t.id}`,
        actionType: "toggleCaseTodo",
        caseId: c.id,
        todoId: t.id,
        caseTitle: c.title,
        text: t.text,
        dueDate: t.dueDate || "",
        dday: d,
        priority: t.priority || "보통",
        overdue: d !== null && d < 0,
        source: "case",
      });
    }

    for (const b of c.briefs || []) {
      if (!b || b.status === "submitted") continue;
      pendingBriefs.push({
        uid: `brief:${c.id}:${b.id}`,
        caseId: c.id,
        caseTitle: c.title,
        briefId: b.id,
        title: b.title || "서면",
        preparedDate: b.preparedDate || "",
      });
    }
  }

  for (const t of Array.isArray(standaloneTodos) ? standaloneTodos : []) {
    if (!t || t.done || t.fromCalendar || !t.text) continue;
    const d = t.dueDate ? diffDaysStr(t.dueDate, today) : null;
    todos.push({
      uid: `standalone:${t.id}`,
      actionType: "toggleStandaloneTodo",
      caseId: "",
      todoId: t.id,
      caseTitle: "일반 할 일",
      text: t.text,
      dueDate: t.dueDate || "",
      dday: d,
      priority: t.priority || "보통",
      overdue: d !== null && d < 0,
      source: "standalone",
    });
  }

  for (const t of Array.isArray(journalTasks) ? journalTasks : []) {
    if (!t || t.done || !t.text) continue;
    const rawId = String(t.id || "").replace(/^journal:(today|tomorrow):/, "");
    const d = t.dueDate ? diffDaysStr(t.dueDate, today) : null;
    todos.push({
      uid: `journal:${t.journalList || "today"}:${rawId}`,
      actionType: "toggleJournalTodo",
      caseId: t.cmCaseId || "",
      rawId,
      journalList: t.journalList || "today",
      caseTitle: t.cmCaseTitle || "업무일지",
      text: t.text,
      dueDate: t.dueDate || today,
      dday: d !== null ? d : 0,
      priority: t.priority || "보통",
      overdue: d !== null && d < 0,
      source: "journal",
    });
  }

  urgentSchedules.sort((a, b) => {
    const da = a.dday === null ? 999 : a.dday;
    const db = b.dday === null ? 999 : b.dday;
    if (da !== db) return da - db;
    if (a.kind !== b.kind) return a.kind === "deadline" ? -1 : 1;
    return String(a.time || "").localeCompare(String(b.time || ""));
  });

  const sortedTodos = sortPendingTodos(todos);

  return {
    format: "cm-bridge-snapshot-v1",
    updatedAt: new Date().toISOString(),
    today,
    cases: allCases.map((c) => ({
      cmCaseId: String(c.id ?? ""),
      caseNumber: cleanStr(c.caseNumber),
      title: String(c.title ?? ""),
      client: cleanStr(c.client),
      opponent: cleanStr(c.opponent),
      court: cleanStr(c.court),
      status: String(c.status ?? ""),
      todos: (c.todos || [])
        .filter((t) => t && !t.done && !t.fromCalendar)
        .map((t) => ({ id: t.id, text: t.text, dueDate: t.dueDate || "", priority: t.priority || "보통" })),
      hearings: (c.hearings || [])
        .filter((h) => h && h.date && (!today || h.date >= today))
        .map((h) => ({ id: h.id, date: h.date, time: h.time || "", type: h.type || "" })),
      deadlines: (c.memos || [])
        .filter((m) => m && m.category === "불변기간" && !m.checked)
        .map((m) => ({ id: m.id, title: m.title || "", date: m.date || "" })),
      pendingBriefs: (c.briefs || [])
        .filter((b) => b && b.status !== "submitted")
        .map((b) => ({ id: b.id, title: b.title || "", preparedDate: b.preparedDate || "" })),
    })),
    sticky: {
      urgentSchedules,
      todos: sortedTodos,
      pendingBriefs,
    },
  };
}

async function fetchBridge(path, options = {}, timeoutMs = 1200) {
  if (typeof fetch !== "function") return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${BRIDGE_BASE}${path}`, {
      ...options,
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function pushBridgeSnapshot(snapshot) {
  return fetchBridge("/snapshot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  }, 2000);
}

export function pollBridgeInbox() {
  return fetchBridge("/inbox", { method: "GET" }, 1200);
}

export function ackBridgeBatch(fileName) {
  return fetchBridge("/ack-batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName }),
  }, 1500);
}

export function ackBridgeActions(actionIds) {
  if (!Array.isArray(actionIds) || actionIds.length === 0) return Promise.resolve(null);
  return fetchBridge("/ack-actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actionIds }),
  }, 1500);
}
