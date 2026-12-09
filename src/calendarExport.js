// ─────────────────────────────────────────────────────────────────────────────
//  월간 캘린더 데이터 생성 + 엑셀(CSV) / 워드 호환 리포트 내려받기 (순수 헬퍼)
// ─────────────────────────────────────────────────────────────────────────────

import { getKoreanHolidayName, getWeekdayKo, isDeadlineUnconfirmed } from "./deadlineRules.js";
import { isNonHearingEventType } from "./officialSchedules.js";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function isoDate(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * 지정한 연/월(1~12)의 캘린더 셀(42칸 또는 35칸)과 이벤트 목록을 구성한다.
 * - 기일(hearing), 불변기간(deadline), LBOX 회의/공적 일정(official), 상담(consult), 할 일(todo)을 명확히 구분한다.
 */
export function buildMonthCalendar(
  year,
  month,
  cases = [],
  todayStr = "",
  {
    includeTodos = false,
    includeHearings = true,
    includeDeadlines = true,
    includeOfficials = true,
    includeConsults = true,
    officialSchedules = {},
    consultations = {},
  } = {},
) {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const startDow = firstDay.getUTCDay(); // 0=일
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = startDow + daysInMonth > 35 ? 42 : 35;

  const eventsByDate = new Map();
  const pushEvent = (dateStr, ev) => {
    if (!dateStr) return;
    if (!eventsByDate.has(dateStr)) eventsByDate.set(dateStr, []);
    eventsByDate.get(dateStr).push(ev);
  };

  for (const c of Array.isArray(cases) ? cases : []) {
    if (!c || c.status === "종결") continue;
    const shortName = c.client || c.title || "";
    for (const h of c.hearings || []) {
      if (!h || !h.date) continue;
      const isOff = isNonHearingEventType(h);
      if (isOff && !includeOfficials) continue;
      if (!isOff && !includeHearings) continue;
      pushEvent(h.date, {
        id: `h:${c.id}:${h.id}`,
        kind: isOff ? "official" : "hearing",
        category: isOff ? (h.type || "공적 일정") : "기일",
        date: h.date,
        time: h.time || "",
        caseId: c.id,
        caseTitle: c.title,
        caseNumber: c.caseNumber || "",
        client: c.client || "",
        label: h.summary || h.type || (isOff ? "공적 일정" : "기일"),
        place: h.result || "",
        display: `${h.time ? `${h.time} ` : ""}${isOff ? (h.summary || `${shortName} ${h.type || ""}`.trim()) : shortName}`,
        tab: "overview",
      });
    }
    if (includeDeadlines) {
      for (const m of c.memos || []) {
        if (!m || m.category !== "불변기간" || m.checked || !m.date) continue;
        pushEvent(m.date, {
          id: `d:${c.id}:${m.id}`,
          kind: "deadline",
          category: "불변기간",
          date: m.date,
          time: "",
          caseId: c.id,
          caseTitle: c.title,
          caseNumber: c.caseNumber || "",
          client: c.client || "",
          label: m.title || "불변기간",
          unconfirmed: isDeadlineUnconfirmed(m),
          display: `${shortName} ${m.title || "기한"}`.trim(),
          tab: "overview",
        });
      }
    }
    if (includeTodos) {
      for (const t of c.todos || []) {
        if (!t || t.done || t.fromCalendar || !t.dueDate) continue;
        pushEvent(t.dueDate, {
          id: `t:${c.id}:${t.id}`,
          kind: "todo",
          category: "할 일",
          date: t.dueDate,
          time: "",
          caseId: c.id,
          caseTitle: c.title,
          caseNumber: c.caseNumber || "",
          client: c.client || "",
          label: t.text || "할 일",
          display: `${shortName} ${t.text || ""}`.trim(),
          tab: "todos",
        });
      }
    }
  }

  // LBOX 회의와 기타 공적 일정
  if (includeOfficials) {
    for (const item of Object.values(officialSchedules || {})) {
      if (!item || !item.id || !item.date || item.dismissed) continue;
      pushEvent(item.date, {
        id: `o:${item.id}`,
        officialId: item.id,
        kind: "official",
        category: item.category || "공적 일정",
        date: item.date,
        time: item.time || "",
        caseId: "",
        caseTitle: item.summary || "",
        caseNumber: "",
        client: "",
        label: item.summary || item.category || "공적 일정",
        place: item.location || "",
        memo: item.memo || "",
        raw: item,
        display: `${item.time ? `${item.time} ` : ""}${item.summary || item.category || "공적 일정"}`,
        tab: "",
      });
    }
  }

  // LBOX 수임 전 상담과 미팅 일정
  if (includeConsults) {
    for (const item of Object.values(consultations || {})) {
      if (!item || !item.id || !item.date || item.dismissed) continue;
      pushEvent(item.date, {
        id: `c:${item.id}`,
        consultId: item.id,
        kind: "consult",
        category: "상담",
        date: item.date,
        time: item.time || "",
        caseId: item.caseId || "",
        caseTitle: item.summary || "",
        caseNumber: "",
        client: "",
        label: item.summary || "상담",
        place: item.location || "",
        memo: item.memo || "",
        raw: item,
        display: `${item.time ? `${item.time} ` : ""}${item.summary || "상담"}`,
        tab: item.caseId ? "overview" : "journal",
      });
    }
  }

  for (const arr of eventsByDate.values()) {
    arr.sort((a, b) => {
      const order = { deadline: 0, hearing: 1, official: 2, consult: 3, todo: 4 };
      if (order[a.kind] !== order[b.kind]) return order[a.kind] - order[b.kind];
      return String(a.time || "99:99").localeCompare(String(b.time || "99:99"));
    });
  }

  const cells = [];
  const monthPrefix = `${year}-${pad2(month)}`;
  const monthEvents = [];

  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(Date.UTC(year, month - 1, 1 - startDow + i));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const dateStr = isoDate(y, m, d);
    const inMonth = dateStr.startsWith(monthPrefix);
    const events = eventsByDate.get(dateStr) || [];
    if (inMonth) monthEvents.push(...events);
    cells.push({
      dateStr,
      day: d,
      dow: dt.getUTCDay(),
      inMonth,
      isToday: dateStr === todayStr,
      holiday: getKoreanHolidayName(dateStr),
      events,
    });
  }

  return { year, month, cells, monthEvents };
}

function csvEscape(value) {
  const s = String(value ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsvString(rows) {
  return "\uFEFF" + rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

export function buildMonthScheduleCsv(year, month, cases = [], todayStr = "", extra = {}) {
  const { monthEvents } = buildMonthCalendar(year, month, cases, todayStr, { includeTodos: false, ...extra });
  const header = ["날짜", "요일", "구분", "시간", "의뢰인", "사건번호", "사건명/일정", "내용", "장소/비고"];
  const rows = monthEvents.map((ev) => [
    ev.date,
    getWeekdayKo(ev.date),
    ev.category || (ev.kind === "deadline" ? "불변기간" : ev.kind === "official" ? "공적 일정" : ev.kind === "consult" ? "상담" : "기일"),
    ev.time || "",
    ev.client || "",
    ev.caseNumber || "",
    ev.caseTitle || "",
    ev.label || "",
    ev.kind === "deadline" ? (ev.unconfirmed ? "미확인" : "확인완료") : (ev.place || ""),
  ]);
  return toCsvString([header, ...rows]);
}

export function buildCasesTableCsv(cases = []) {
  const header = [
    "관심", "구분", "진행단계", "상태", "관할기관", "사건번호", "사건명",
    "재판부/담당", "사건지위", "접수일자", "의뢰인", "의뢰인 연락처",
    "상대방", "상대방 대리인", "착수금", "입금액", "미수금", "쟁점 메모", "협업",
  ];
  const rows = (Array.isArray(cases) ? cases : []).filter(Boolean).map((c) => {
    const amt = Number(c.retainer?.amount) || 0;
    const paid = Number(c.retainer?.paidAmount) || 0;
    const due = Math.max(0, amt - paid);
    return [
      c.starred ? "★" : "",
      c.type || "",
      c.stage || "법원",
      c.status || "진행중",
      c.court || "",
      c.caseNumber || "",
      c.title || "",
      c.division || "",
      c.partyRole || "",
      c.filingDate || "",
      c.client || "",
      c.clientContact || "",
      c.opponent || "",
      c.opponentCounsel || "",
      amt || "",
      paid || "",
      due || "",
      c.issueMemo || "",
      c.collaboration || "",
    ];
  });
  return toCsvString([header, ...rows]);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 인쇄 및 워드(.doc)로 바로 열 수 있는 깔끔한 흰 바탕 월간 일정 리포트 HTML
 * (컬러셀과 음영 박스 없이 얇은 선과 명암 대비만 사용)
 */
export function buildMonthReportHtml(year, month, cases = [], todayStr = "", extra = {}) {
  const { cells, monthEvents } = buildMonthCalendar(year, month, cases, todayStr, { includeTodos: false, ...extra });
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  const kindColor = (kind) => (
    kind === "deadline" ? "#B91C1C"
    : kind === "official" ? "#0F766E"
    : kind === "consult" ? "#6D28D9"
    : "#1E3A8A"
  );
  const kindPrefix = (ev) => (
    ev.kind === "deadline" ? "[기한] "
    : ev.kind === "official" ? `[${ev.category || "공적"}] `
    : ev.kind === "consult" ? "[상담] "
    : ""
  );

  const calendarRows = weeks.map((w) => `<tr>${w.map((cell) => {
    const dayColor = cell.dow === 0 || cell.holiday ? "#B91C1C" : cell.dow === 6 ? "#1D4ED8" : "#111827";
    const items = cell.events.map((ev) => (
      `<div style="font-size:10px;color:${kindColor(ev.kind)};margin-top:2px;line-height:1.3;">${escapeHtml(kindPrefix(ev) + ev.display)}</div>`
    )).join("");
    return `<td style="vertical-align:top;height:74px;padding:4px 5px;border:1px solid #CBD5E1;opacity:${cell.inMonth ? "1" : "0.35"};">
      <div style="font-size:11px;font-weight:700;color:${dayColor};">${cell.day}${cell.holiday ? ` <span style="font-weight:400;font-size:9px;">${escapeHtml(cell.holiday)}</span>` : ""}</div>
      ${items}
    </td>`;
  }).join("")}</tr>`).join("");

  const listRows = monthEvents.length === 0
    ? `<tr><td colspan="6" style="padding:12px;text-align:center;color:#64748B;border-bottom:1px solid #E2E8F0;">해당 월에 등록된 일정이 없습니다.</td></tr>`
    : monthEvents.map((ev) => `<tr>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;white-space:nowrap;">${escapeHtml(ev.date.replace(/-/g, "."))} (${getWeekdayKo(ev.date)})</td>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;font-weight:700;color:${kindColor(ev.kind)};">${escapeHtml(ev.category || (ev.kind === "deadline" ? "불변기간" : "기일"))}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;">${escapeHtml(ev.time || "")}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;">${escapeHtml(ev.client || "")}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;">${escapeHtml(ev.caseTitle || "")}${ev.caseNumber ? ` (${escapeHtml(ev.caseNumber)})` : ""}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #E2E8F0;">${escapeHtml(ev.label)}${ev.place ? ` (${escapeHtml(ev.place)})` : ""}</td>
    </tr>`).join("");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${year}년 ${month}월 사건 및 공적 일정표</title>
<style>
  body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; color: #111827; margin: 24px; background: #FFFFFF; }
  h1 { font-size: 18px; margin: 0 0 12px; border-bottom: 2px solid #0F172A; padding-bottom: 6px; }
  h2 { font-size: 13px; margin: 22px 0 8px; color: #0F172A; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th { font-size: 11px; padding: 6px; border: 1px solid #CBD5E1; text-align: left; font-weight: 700; color: #0F172A; }
  .list-table { table-layout: auto; font-size: 11px; }
  .list-table th { border: none; border-top: 1.5px solid #0F172A; border-bottom: 1px solid #94A3B8; }
</style>
</head>
<body>
  <h1>${year}년 ${month}월 기일, 불변기간, 공적 일정표</h1>
  <table>
    <thead><tr><th>일</th><th>월</th><th>화</th><th>수</th><th>목</th><th>금</th><th>토</th></tr></thead>
    <tbody>${calendarRows}</tbody>
  </table>
  <h2>상세 일정 목록 (총 ${monthEvents.length}건)</h2>
  <table class="list-table">
    <thead><tr><th>일자</th><th>구분</th><th>시각</th><th>의뢰인</th><th>사건</th><th>내용</th></tr></thead>
    <tbody>${listRows}</tbody>
  </table>
</body>
</html>`;
}
