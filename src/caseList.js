// 사건 목록 표시 규칙
//  - 기본 목록에는 진행 중 사건만 보인다.
//  - 종결 사건은 '종결' 목록을 고르거나, 검색어를 넣었을 때만 보인다.
//  - 검색 중에는 진행 중·종결을 모두 찾되, 진행 중 사건을 먼저 보여 준다.
export const CLOSED_STATUS = "종결";
export const LIST_STATUSES = ["진행중", "종결"];
export const CASE_SORT_OPTIONS = [
  ["urgent", "임박순"],
  ["default", "등록순"],
  ["name", "가나다순"],
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isClosedCase(c) {
  return c?.status === CLOSED_STATUS;
}

export function getCaseNextDeadline(c) {
  const list = (c?.memos || [])
    .filter((m) => m && m.category === "불변기간" && !m.checked && typeof m.date === "string" && ISO_DATE_RE.test(m.date.trim()))
    .sort((a, b) => a.date.localeCompare(b.date));
  return list[0] || null;
}

export function caseUrgencyKey(c, today = "") {
  const dates = [];
  for (const m of c?.memos || []) {
    if (m && m.category === "불변기간" && !m.checked && typeof m.date === "string" && ISO_DATE_RE.test(m.date.trim())) {
      dates.push(m.date.trim());
    }
  }
  for (const h of c?.hearings || []) {
    if (h && typeof h.date === "string" && ISO_DATE_RE.test(h.date.trim())) {
      const d = h.date.trim();
      if (!today || d >= today) dates.push(d);
    }
  }
  for (const t of c?.todos || []) {
    if (t && !t.done && !t.fromCalendar && typeof t.dueDate === "string" && ISO_DATE_RE.test(t.dueDate.trim())) {
      dates.push(t.dueDate.trim());
    }
  }
  if (dates.length === 0) return "\uffff";
  dates.sort();
  return dates[0];
}

function isActionableCase(c) {
  if (getCaseNextDeadline(c)) return true;
  if ((c?.todos || []).some((t) => t && !t.done && !t.fromCalendar)) return true;
  if ((c?.briefs || []).some((b) => b && b.status !== "submitted")) return true;
  return false;
}

function sortCaseGroup(arr, sort = "default", today = "") {
  if (sort === "name") {
    return [...arr].sort((a, b) => String(a?.title || "").localeCompare(String(b?.title || ""), "ko"));
  }
  if (sort === "urgent") {
    return [...arr].sort((a, b) => {
      const ka = caseUrgencyKey(a, today);
      const kb = caseUrgencyKey(b, today);
      if (ka !== kb) return ka < kb ? -1 : 1;
      const ta = (a?.todos || []).filter((t) => t && !t.done && !t.fromCalendar).length;
      const tb = (b?.todos || []).filter((t) => t && !t.done && !t.fromCalendar).length;
      if (ta !== tb) return tb - ta;
      return String(a?.title || "").localeCompare(String(b?.title || ""), "ko");
    });
  }
  return arr;
}

export function matchesCaseSearch(c, query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return [
    c?.title,
    c?.client,
    c?.clientContact,
    c?.opponent,
    c?.opponentCounsel,
    c?.caseNumber,
    c?.court,
    c?.division,
    c?.manager,
    c?.managerOrg,
    c?.managerContact,
    c?.receiptNumber,
    c?.collaboration,
    c?.issueMemo,
  ]
    .some((v) => typeof v === "string" && v.toLowerCase().includes(q));
}

export function filterCaseList(
  cases = [],
  { search = "", status = "진행중", type = "전체", sort = "default", onlyActionable = false, onlyStarred = false, onlyCollaboration = false, today = "" } = {},
) {
  const q = String(search || "").trim();
  const list = (Array.isArray(cases) ? cases : []).filter((c) => {
    if (!c) return false;
    if (type && type !== "전체" && c.type !== type) return false;
    if (onlyStarred && !c.starred) return false;
    if (onlyCollaboration && !String(c.collaboration || "").trim()) return false;
    if (q) return matchesCaseSearch(c, q);
    const statusMatch = status === CLOSED_STATUS ? isClosedCase(c) : !isClosedCase(c);
    if (!statusMatch) return false;
    if (onlyActionable && !isActionableCase(c)) return false;
    return true;
  });
  if (!q) return sortCaseGroup(list, sort, today);
  return [
    ...sortCaseGroup(list.filter((c) => !isClosedCase(c)), sort, today),
    ...sortCaseGroup(list.filter((c) => isClosedCase(c)), sort, today),
  ];
}

export function countCasesByListStatus(cases = []) {
  const list = Array.isArray(cases) ? cases : [];
  const closed = list.filter((c) => isClosedCase(c)).length;
  return { 진행중: list.length - closed, 종결: closed };
}

export function countStarredCases(cases = []) {
  return (Array.isArray(cases) ? cases : []).filter((c) => c && !isClosedCase(c) && Boolean(c.starred)).length;
}

// 처음 열 때 오른쪽에 보여 줄 사건: 진행 중 사건이 있으면 그 첫 사건.
export function firstActiveCaseId(cases = []) {
  const list = Array.isArray(cases) ? cases : [];
  return (list.find((c) => c && !isClosedCase(c)) || list[0])?.id || null;
}
