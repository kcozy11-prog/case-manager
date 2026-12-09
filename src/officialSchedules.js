// ─────────────────────────────────────────────────────────────────────────────
//  LBOX 캘린더의 회의 및 기타 공적 일정 (순수 헬퍼)
//  - 변호사가 구글 캘린더 LBOX 분류에 법원 기일뿐 아니라 회의, 총회, 세미나,
//    출장 등 공적인 일정을 함께 기록할 때, 법원 기일과 섞이지 않게 자동/수동 분리한다.
//  - 저장 위치: users/{uid}/meta/officialSchedules 의 items[일정 id]
//  - 동기화는 일정 필드(제목, 날짜, 시각, 장소)만 갱신하고 메모와 사용자가 바꾼 분류는 보존한다.
// ─────────────────────────────────────────────────────────────────────────────

export const MEETING_KEYWORDS = [
  "회의", "총회", "이사회", "입대의", "위원회", "간담회", "면담", "협의", "보고회", "워크숍",
];

export const OFFICIAL_OTHER_KEYWORDS = [
  "세미나", "포럼", "강의", "강연", "특강", "교육", "연수", "출장", "현장방문", "현장점검",
  "행사", "개소식", "변협", "지방회", "외근", "공청회", "설명회", "간사", "자문",
];

export const OFFICIAL_KEYWORDS = [...MEETING_KEYWORDS, ...OFFICIAL_OTHER_KEYWORDS];

export const OFFICIAL_CATEGORIES = ["회의", "공적 일정"];

const COURT_HEARING_RE = /(변론준비|공판준비|증인신문|피의자신문|고소인신문|참고인신문|변론|조정|선고|공판|심문|감정|검증|기일)/;
const COURT_ORG_RE = /(지방법원|고등법원|가정법원|행정법원|회생법원|지방검찰청|검찰청|경찰서|지원)/;

const SCHEDULE_FIELDS = ["summary", "date", "time", "location", "start"];

export function inferOfficialCategory(summary) {
  const s = String(summary || "");
  if (MEETING_KEYWORDS.some((k) => k && s.includes(k))) return "회의";
  if (OFFICIAL_OTHER_KEYWORDS.some((k) => k && s.includes(k))) return "공적 일정";
  return "";
}

/**
 * 사건번호 없는 LBOX 일정이 법원 기일이 아니라 회의/기타 공적 일정인지 판정한다.
 * 법원명이나 법정 기일 낱말(변론, 조정 등)이 들어 있으면 법원 기일로 보아 false 반환.
 */
export function isOfficialScheduleSummary(summary) {
  const s = String(summary || "").trim();
  if (!s) return false;
  if (COURT_HEARING_RE.test(s) || COURT_ORG_RE.test(s)) return false;
  return Boolean(inferOfficialCategory(s));
}

/**
 * 사건에 이미 연결된 기일 항목 중에서도 실제로는 회의/공적 일정인지 보조 판별한다.
 */
export function isNonHearingEventType(hearing) {
  if (!hearing) return false;
  if (hearing.scheduleKind === "official" || hearing.scheduleKind === "meeting") return true;
  const t = String(hearing.type || "");
  if (COURT_HEARING_RE.test(t) || /조사/.test(t)) return false;
  return Boolean(inferOfficialCategory(t));
}

function eventDateTime(ev) {
  const date = ev?.start?.date || (ev?.start?.dateTime ? String(ev.start.dateTime).split("T")[0] : "") || "";
  const time = ev?.start?.dateTime
    ? new Date(ev.start.dateTime).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" })
    : "";
  return { date, time };
}

export function officialFromEvent(ev, categoryOverride = "") {
  if (!ev || !ev.id) return null;
  const summary = String(ev.summary || "").trim();
  const { date, time } = eventDateTime(ev);
  const start = ev.start?.dateTime ? { dateTime: ev.start.dateTime } : ev.start?.date ? { date: ev.start.date } : {};
  const category = categoryOverride || inferOfficialCategory(summary) || "공적 일정";
  return {
    id: String(ev.id),
    summary,
    date,
    time,
    location: String(ev.location || "").trim(),
    category,
    start,
  };
}

const sameValue = (a, b) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

export function officialPatch(existing = {}, incoming = [], { now = new Date().toISOString(), source = "auto" } = {}) {
  const items = {};
  for (const rec of incoming || []) {
    if (!rec || !rec.id) continue;
    const prev = existing?.[rec.id];
    if (!prev) {
      items[rec.id] = { ...rec, source, createdAt: now, updatedAt: now };
      continue;
    }
    const changed = {};
    for (const f of SCHEDULE_FIELDS) {
      if (!sameValue(prev[f], rec[f])) changed[f] = rec[f];
    }
    if (source === "manual") {
      if (prev.source !== "manual") changed.source = "manual";
      if (rec.category && prev.category !== rec.category) changed.category = rec.category;
      if (prev.dismissed) changed.dismissed = false;
    }
    if (Object.keys(changed).length) items[rec.id] = { ...changed, updatedAt: now };
  }
  return items;
}

export function officialsForDate(items = {}, dateKey) {
  return Object.values(items || {})
    .filter((item) => item && item.id && item.date === dateKey && !item.dismissed)
    .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99") || String(a.summary).localeCompare(String(b.summary), "ko"));
}

export function activeOfficialList(items = {}) {
  return Object.values(items || {})
    .filter((item) => item && item.id && item.date && !item.dismissed)
    .sort((a, b) => {
      if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
      return (a.time || "99:99").localeCompare(b.time || "99:99");
    });
}
