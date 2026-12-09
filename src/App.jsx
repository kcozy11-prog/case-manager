import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { auth, provider, db, firebaseProjectId } from "./firebase";
import { onAuthStateChanged, signOut, signInWithPopup, GoogleAuthProvider } from "firebase/auth";
import { collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch, getDoc, getDocFromServer, getDocsFromServer, runTransaction, arrayUnion, updateDoc, deleteField, FieldPath } from "firebase/firestore";
import { TYPES, todayStr, dday, fmtDate, emptyCase, SAMPLE_CASES, localDateStr } from "./utils";
import { LIST_STATUSES, CASE_SORT_OPTIONS, filterCaseList, countCasesByListStatus, countStarredCases, firstActiveCaseId } from "./caseList";
import { TypeBadge } from "./components/Badges";
import LoginScreen from "./components/LoginScreen";
import AppLogo from "./components/AppLogo";
import SidebarNav from "./components/SidebarNav";
import DashboardView from "./components/DashboardView";
import CaseListView from "./components/CaseListView";
import CaseDetailPanel from "./components/CaseDetailPanel";
import CalendarView from "./components/CalendarView";
import FinanceView from "./components/FinanceView";
import CourtSyncModal from "./components/CourtSyncModal";
import ClientNoticeModal from "./components/ClientNoticeModal";
import CaseItem from "./components/CaseItem";
import AiParseModal from "./components/AiParseModal";
import ClaudeInboxModal from "./components/ClaudeInboxModal";
import { isDeadlineUnconfirmed } from "./deadlineRules";
import { buildFinanceSummary } from "./financeUtils";
import { buildDemoCases, buildDemoSchedules } from "./demoData";
import { officialFromEvent, officialPatch, isNonHearingEventType } from "./officialSchedules";
import { planBatch, planCaseCreates, planJournalItems, addDelegatedToJournalEntry, buildBindingCode, buildAllBindingsExport, buildLedgerPatch, ledgerBatchesToPrune, ledgerItemIds } from "./claudeInbox";
import { resolveClaudeGuard, claudeLedgerEntries } from "./claudeGuard";
import CaseFormModal from "./components/CaseFormModal";
import { fetchCalendarEvents, syncEventsWithCases, mergeCalendarEventIntoCase, fetchWorkCalendarEvents, syncWorkEventsWithCases, inferCaseType, fetchWorkTasks, matchTasksToCases, mergeTaskIntoCaseTodos } from "./calendarSync";
import UnmatchedTasksModal from "./components/UnmatchedTasksModal";
import UnmatchedCalendarEventsModal from "./components/UnmatchedCalendarEventsModal";
import { consultFromEvent, consultPatch, buildCaseFromConsult } from "./consultations";
import StandaloneTodosModal from "./components/StandaloneTodosModal";
import { migrateLegacyData, exportToGoogleSheet } from "./migrateLegacy";
import { openSpreadsheetUrl } from "./exportOpen";
import JournalApp from "./components/journal/JournalApp";
import { collectAllUserData } from "./backupStore";
import RestoreModal from "./components/RestoreModal";
import { readRestoreSource, spreadsheetIdFromInput, sheetUrlFromId, restoreParamFromSearch, recentSourceList } from "./restoreSource";
import { readUserSnapshotAt, kstToReadTime } from "./pitrRead";
import { buildRestorePlan, applyPlanSelection, revertRestoreForCase, RESTORE_FIELDS } from "./restorePlan";
import { computeRetainerPayups, markBriefSubmitted, markTodoDone } from "./caseLink";
import { isBriefDraftingTodo, moveTodoToBrief } from "./todoBrief";
import { parseJsonArray, carryForwardTasks, dropResurrectedTodayTasks, normalizeTaskItem, createTaskCompletion } from "./journalLogic";
import { buildBridgeSnapshot, matchCaseForQuickTodo, pushBridgeSnapshot, pollBridgeInbox, ackBridgeBatch, ackBridgeActions } from "./localBridge";
import BriefsTab from "./components/BriefsTab";
import GlobalSearch from "./components/GlobalSearch";
import { ensureTaskCalendar, upsertTaskEvent, CalendarAuthError } from "./calendarPush";
import { mergeGoogleTaskIntoStandaloneTodos, readStandaloneTodos, STANDALONE_TODOS_CASE_ID } from "./standaloneTodos";
import { diffCase, applyCaseDiff, normalizeCaseDoc, stableStringify } from "./caseMerge";
import { createCaseWriter, bindWriterLifecycle, pendingNotice } from "./caseWriter";
import { createPendingStore } from "./pendingWrites";
import { lastBackupInfo, backupAgeLabel, formatBackupDate } from "./backupStatus";
import { subscribeJournal } from "./journalStore";
import { journalPendingTasks, journalTodayKey } from "./journalTasks";
import {
  planOverdueOnce, OVERDUE_ONCE_CUTOFF, buildCleanupEntry, appendCleanupEntry, newestCleanup, findCleanup, markCleanupUndone,
  hiddenTaskRecords, mergeHiddenTasks, unhideTasks, linkedTaskIds, isHiddenGoogleTask, planCleanupUndo,
} from "./overdueCleanup";

// 화면 전용 표시는 문서에 저장하지 않는다
function stripTransient(c) {
  const { _isNew, ...rest } = c || {};
  return rest;
}

// Claude 반영 저장 결과(사건|묶음 → { applied, skipped }). 반영 창의 결과 안내에 쓴다.
const claudeCommitResults = new Map();

// Claude 반영: 사건 문서와 반영 기록(meta/claudeInbox)을 한 트랜잭션에서 읽고 쓴다.
//  - 저장 순간의 최신 문서·반영 기록으로 보호 정보를 풀어(claudeGuard.js) 다른 기기에서 고친 내용을 덮지 않고,
//    지운 항목을 되살리지 않는다.
//  - 실제로 들어간(또는 이미 있던) 항목만 같은 트랜잭션에서 반영 기록에 남긴다(저장과 기록이 함께 되거나 함께 안 됨).
//  - 이 기기에 보관되었다가 앱을 다시 열어 보내는 저장도 같은 길로 간다.
async function commitClaudeDiff(uid, caseId, diff) {
  const ref = doc(db, "users", uid, "cases", caseId);
  const ledgerRef = doc(db, "users", uid, "meta", "claudeInbox");
  const guard = diff.claude;
  const resultKey = `${caseId}|${guard.batchId}`;
  let committedDiff = null; // 실제로 쓴 diff — 저장 뒤 화면 겹쳐 보기에 쓴다(건너뛴 항목이 다시 보이지 않게)
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const ledgerSnap = await tx.get(ledgerRef);
    if (!snap.exists()) {
      claudeCommitResults.set(resultKey, { applied: [], skipped: (guard.items || []).map((g) => ({ itemId: g.itemId, reason: "case-missing" })) });
      committedDiff = null;
      return "missing"; // Claude 반영은 사건을 새로 만들지 않는다
    }
    const latest = normalizeCaseDoc(snap.data(), todayStr);
    const ledger = ledgerSnap.exists() ? ledgerSnap.data() : null;
    const { diff: resolved, applied, skipped } = resolveClaudeGuard(latest, diff, { skipItemIds: [...ledgerItemIds(ledger, guard.batchId)] });
    const merged = applyCaseDiff(latest, resolved);
    const changed = stableStringify(merged) !== stableStringify(latest);
    if (changed) tx.set(ref, merged);
    const entries = claudeLedgerEntries(guard, applied, skipped, caseId);
    if (Object.keys(entries).length) tx.set(ledgerRef, buildLedgerPatch(guard.batchId, entries, new Date().toISOString()), { merge: true });
    claudeCommitResults.set(resultKey, { applied, skipped });
    committedDiff = changed ? resolved : null;
    return changed ? "saved" : "unchanged";
  });
  return { result, committedDiff };
}

// Claude 반영의 신건 등록(op case.create): 새 사건 문서와 반영 기록(meta/claudeInbox)을 한 트랜잭션에서 읽고 쓴다.
//  - 이미 반영 기록에 있거나(사용자가 지운 뒤 되살리지 않음) 서버에 같은 사건 id 가 이미 있으면 덮어쓰지 않고 건너뛴다.
//  - 새로 생성한 경우에만 사건 문서와 반영 기록을 함께 기록한다.
async function commitClaudeCreateCase(uid, caseId, diff, newCase) {
  const ref = doc(db, "users", uid, "cases", caseId);
  const ledgerRef = doc(db, "users", uid, "meta", "claudeInbox");
  const guard = diff.claude;
  const resultKey = `${caseId}|${guard.batchId}`;
  let committedDiff = null;
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const ledgerSnap = await tx.get(ledgerRef);
    const latest = snap.exists() ? normalizeCaseDoc(snap.data(), todayStr) : null;
    const ledger = ledgerSnap.exists() ? ledgerSnap.data() : null;
    const { applied, skipped } = resolveClaudeGuard(latest, diff, { skipItemIds: [...ledgerItemIds(ledger, guard.batchId)] });
    if (applied.length && newCase) {
      tx.set(ref, newCase);
      const entries = claudeLedgerEntries(guard, applied, skipped, caseId);
      if (Object.keys(entries).length) tx.set(ledgerRef, buildLedgerPatch(guard.batchId, entries, new Date().toISOString()), { merge: true });
      claudeCommitResults.set(resultKey, { applied, skipped });
      // 빈 diff 를 두면 서버 스냅샷이 올 때까지 newCase 를 겹쳐 보여 주고, 도착 즉시 정리되며 다른 기기 수정을 덮지 않는다.
      committedDiff = { set: {}, arrays: {} };
      return "created";
    }
    const entries = claudeLedgerEntries(guard, [], skipped, caseId);
    if (Object.keys(entries).length) tx.set(ledgerRef, buildLedgerPatch(guard.batchId, entries, new Date().toISOString()), { merge: true });
    claudeCommitResults.set(resultKey, { applied: [], skipped });
    committedDiff = null;
    return "unchanged";
  });
  return { result, committedDiff };
}

// Claude 반영의 위임 업무(op delegated): 반영하는 날의 업무일지 문서와 반영 기록을 한 트랜잭션에서 읽고 쓴다.
//  - 저장 순간의 그날 일지에 없는 항목만 얹는다(다른 기기에서 그 사이 고친 칸은 그대로). 일지가 없으면 할 일 이월을 넣어 만든다.
//  - 반영 기록에 이미 있는 항목은 건너뛰고, 들어갔거나 이미 있던 항목은 반영 기록에 남긴다.
async function commitClaudeJournal(uid, batchId, dateKey, planned, journalEntries) {
  const ref = doc(db, "users", uid, "journal", dateKey);
  const ledgerRef = doc(db, "users", uid, "meta", "claudeInbox");
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const ledgerSnap = await tx.get(ledgerRef);
    const done = ledgerItemIds(ledgerSnap.exists() ? ledgerSnap.data() : null, batchId);
    const todo = planned.filter((p) => !done.has(p.itemId));
    const { entry, added } = addDelegatedToJournalEntry(journalEntries, dateKey, snap.exists() ? snap.data() : null, todo.map((p) => p.item));
    const at = new Date().toISOString();
    if (entry) tx.set(ref, { ...entry, entryDate: dateKey, _savedAt: at });
    const entries = Object.fromEntries(todo.map((p) => [p.itemId, { fp: p.fp, caseId: `journal:${dateKey}` }]));
    if (Object.keys(entries).length) tx.set(ledgerRef, buildLedgerPatch(batchId, entries, at), { merge: true });
    return { added: added.length };
  });
}

// 서버의 최신 사건 문서를 읽어 이번 수정분(diff)만 얹는다.
// 트랜잭션이므로 읽은 뒤 다른 기기가 고치면 다시 읽어 얹는다 → 옛 판본으로 문서 전체를 덮어쓰지 않는다.
async function commitCaseDiff(uid, caseId, diff, newCase) {
  if (diff && diff.claude && caseId !== STANDALONE_TODOS_CASE_ID) {
    if (diff.claude.mode === "create") return commitClaudeCreateCase(uid, caseId, diff, newCase);
    return commitClaudeDiff(uid, caseId, diff);
  }
  if (caseId === STANDALONE_TODOS_CASE_ID) {
    const ref = doc(db, "users", uid, "meta", "standaloneTodos");
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const latest = { todos: readStandaloneTodos(snap.exists() ? snap.data() : null) };
      const merged = applyCaseDiff(latest, diff);
      if (stableStringify(merged.todos) === stableStringify(latest.todos)) return "unchanged";
      tx.set(ref, { todos: merged.todos, updatedAt: new Date().toISOString() }, { merge: true });
      return "saved";
    });
  }
  const ref = doc(db, "users", uid, "cases", caseId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      if (!newCase) return "missing"; // 다른 기기에서 지운 사건은 되살리지 않는다
      tx.set(ref, newCase);
      return "created";
    }
    const latest = normalizeCaseDoc(snap.data(), todayStr);
    const merged = applyCaseDiff(latest, diff);
    if (stableStringify(merged) === stableStringify(latest)) return "unchanged";
    tx.set(ref, merged);
    return "saved";
  });
}

export default function App() {
  const demoMode = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "demo";
  const [demoCases, setDemoCases] = useState(() => (demoMode ? buildDemoCases(todayStr) : []));
  const [demoStandaloneTodos, setDemoStandaloneTodos] = useState(() => (
    demoMode ? [{ id: 9001, text: "이신 법무법인 등기부등본 발급", details: "", priority: "보통", dueDate: todayStr, done: false }] : []
  ));
  const [user, setUser] = useState(() => (demoMode ? { uid: "demo", displayName: "김명진 변호사" } : null));
  const [authLoading, setAuthLoading] = useState(!demoMode);
  const [serverCases, setServerCases] = useState([]);
  // 서버 판본을 받았는지. 기기 캐시(옛 판본일 수 있음)만 본 상태에서는 자동 동기화·일괄 정리를 하지 않는다.
  const [casesSynced, setCasesSynced] = useState(demoMode);
  const [serverStandaloneTodos, setServerStandaloneTodos] = useState([]);
  const [writerState, setWriterState] = useState({ pending: 0, waiting: false, error: null });
  const writerNotice = pendingNotice(writerState);
  const [writerTick, setWriterTick] = useState(0);
  const writerRef = useRef(null);
  const [selectedId, setSelectedId] = useState(() => (demoMode ? "demo-c1" : null));
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("진행중"); // 진행중 | 종결 (종결 사건은 검색·종결 목록에서만)
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [typeFilter, setTypeFilter] = useState("전체");
  const [caseSort, setCaseSort] = useState(() => {
    try { return localStorage.getItem("caseManager.caseSort") || "urgent"; } catch { return "urgent"; }
  });
  const [onlyActionable, setOnlyActionable] = useState(false);
  const [onlyCollaboration, setOnlyCollaboration] = useState(false);
  const [caseListMode, setCaseListMode] = useState(() => {
    try { return localStorage.getItem("caseManager.caseListMode") || "table"; } catch { return "table"; }
  });
  const [copiedCaseNo, setCopiedCaseNo] = useState(false);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [bridgeBatches, setBridgeBatches] = useState([]);
  const processedWidgetActionIdsRef = useRef(new Set());
  const [activeTab, setActiveTab] = useState("overview");
  const [activeView, setActiveView] = useState("dashboard"); // dashboard | cases | caseDetail | calendar | finance | journal
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showCourtSync, setShowCourtSync] = useState(false);
  const [clientNoticeTarget, setClientNoticeTarget] = useState(null); // { caseObj, hearing, kind }
  // 업무일지에 저장하지 않은 입력이 있는지 (화면을 바꾸거나 로그아웃할 때 경고)
  const journalDirtyRef = useRef(false);
  const onJournalDirtyChange = useCallback((d) => { journalDirtyRef.current = !!d; }, []);
  const confirmLeaveJournal = useCallback(() => (
    !journalDirtyRef.current || window.confirm(
      "업무일지에 저장하지 않은 내용이 있습니다.\n화면을 바꾸면 입력은 이 기기에 초안으로만 남습니다(업무일지를 다시 열면 복구할 수 있습니다). 계속할까요?",
    )
  ), []);
  const navigateView = useCallback((nextView) => {
    if (nextView === activeView) return;
    if (activeView === "journal" && !confirmLeaveJournal()) return;
    setActiveView(nextView);
  }, [activeView, confirmLeaveJournal]);
  const changeCaseListMode = useCallback((mode) => {
    setCaseListMode(mode);
    try { localStorage.setItem("caseManager.caseListMode", mode); } catch { /* ignore */ }
  }, []);
  const [showSearch, setShowSearch] = useState(false);
  const [showAdv, setShowAdv] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showStandaloneTodos, setShowStandaloneTodos] = useState(false);
  const [editCase, setEditCase] = useState(null);
  const [showAI, setShowAI] = useState(false);
  // Claude 반영 검토함: 창을 연 동안 반영 기록(meta/claudeInbox)을 실시간으로 받는다.
  // serverSeen: 이번에 창을 연 뒤 서버 판본을 한 번이라도 받았는지 (받기 전에는 반영을 막는다)
  const [showClaudeInbox, setShowClaudeInbox] = useState(false);
  const [claudeLedger, setClaudeLedger] = useState(null); // { data, serverSeen }
  const claudeLedgerRef = useRef(null);
  claudeLedgerRef.current = claudeLedger;
  const [bindingNotice, setBindingNotice] = useState(null); // { caseId, code, copied }
  const [showRestore, setShowRestore] = useState(false);
  const [restoreDefaultInput, setRestoreDefaultInput] = useState("");
  // 링크(?restore=시트 id)로 열면 복원 창을 그 파일로 채워 연다
  const [restoreLink, setRestoreLink] = useState(() => (typeof window === "undefined" ? "" : restoreParamFromSearch(window.location.search)));
  // 기한 지난 할 일 1회 정리 기록 (위쪽 안내줄·되돌리기)
  const [todoCleanupDoc, setTodoCleanupDoc] = useState(null);
  const [showCleanupList, setShowCleanupList] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  // 1회 정리 확인이 끝났는지. 끝나기 전에는 Google 할 일 자동 동기화를 시작하지 않는다
  // (동기화가 옛 화면 판본으로 계산해 방금 지운 할 일을 다시 써 넣지 않도록).
  const [overdueOnceSettled, setOverdueOnceSettled] = useState(false);
  // 1회 정리 진행 상태 (이 기기): idle | running | done | error — 결과를 안내줄로 알린다
  const [overdueOnceState, setOverdueOnceState] = useState({ phase: "idle" });
  // 앱을 연 날과 오늘이 다르면(자정을 넘김) D-day 를 맞추도록 새로고침을 권한다
  const [dayChanged, setDayChanged] = useState(false);
  // 업무일지(미완료 오늘·내일 할 일을 사건 화면 '미완료 할 일'에 함께 세기 위해)
  const [journalEntries, setJournalEntries] = useState({});
  // 업무일지를 서버 판본으로 받았는지(Claude 반영 위임 업무가 기기 사본으로 할 일 이월을 계산하지 않게)
  const [journalServerSeen, setJournalServerSeen] = useState(false);
  const journalEntriesRef = useRef(journalEntries);
  journalEntriesRef.current = journalEntries;
  // 수임 전 상담 일정(meta/consultations) — 업무일지, 대시보드, 캘린더
  const [consultations, setConsultations] = useState(() => (demoMode ? buildDemoSchedules().consultations : {}));
  // LBOX 회의와 기타 공적 일정(meta/officialSchedules) — 기일과 분리해 대시보드, 캘린더, 업무일지에 표시
  const [officialSchedules, setOfficialSchedules] = useState(() => (demoMode ? buildDemoSchedules().officialSchedules : {}));
  // 내보내기 기록(meta/exports) — 마지막 백업 날짜 표시용
  const [exportItems, setExportItems] = useState([]);
  const [backupNoticeHiddenOn, setBackupNoticeHiddenOn] = useState(() => {
    try { return localStorage.getItem("caseManager.backupNoticeHiddenOn") || ""; } catch { return ""; }
  });
  const [mobileView, setMobileView] = useState("list");
  const [googleToken, setGoogleToken] = useState(() => sessionStorage.getItem("googleToken"));
  const [calSyncing, setCalSyncing] = useState(false);
  const [calResult, setCalResult] = useState(null);
  const [taskSyncing, setTaskSyncing] = useState(false);
  const [taskResult, setTaskResult] = useState(null);
  const [unmatchedTasks, setUnmatchedTasks] = useState(null); // null or array
  const [unmatchedCalendarEvents, setUnmatchedCalendarEvents] = useState(null); // null or array
  const [caseSaveMsg, setCaseSaveMsg] = useState(null); // 업무일지→사건 저장 결과 진단 배너
  const autoCalendarSyncStarted = useRef(false);
  const autoTaskSyncStarted = useRef(false);

  // Auth 상태 감지
  useEffect(() => {
    if (demoMode) return undefined;
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return unsub;
  }, [demoMode]);

  // 사건 저장 대기열 (사건별 순서 보장 · 서버 연결 대기 · 화면 즉시 반영)
  useEffect(() => {
    if (!user || demoMode) return undefined;
    // 대기 중인 저장은 사용자별로 이 기기에 보관한다. 앱을 다시 열면 보관분을 불러와 화면에 겹쳐 보이고,
    // 서버 판본을 받은 뒤(casesSynced → release) 같은 diff 병합 경로로 보낸다.
    const writer = createCaseWriter({
      commit: (caseId, diff, newCase) => commitCaseDiff(user.uid, caseId, diff, newCase),
      onChange: (s) => { setWriterState(s); setWriterTick((t) => t + 1); },
      isOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
      store: createPendingStore(user.uid),
      startPaused: true,
    });
    writerRef.current = writer;
    setWriterState(writer.state());
    setWriterTick((t) => t + 1);
    // online → 바로 다시 보냄, 화면 숨김 → 보내 봄, 대기분이 있으면 창 닫기 전에 물음
    const unbind = bindWriterLifecycle(writer);
    return () => {
      unbind();
      writer.dispose();
      if (writerRef.current === writer) writerRef.current = null;
      setWriterState({ pending: 0, waiting: false, error: null });
    };
  }, [user]);

  // Firestore 실시간 동기화
  // includeMetadataChanges: 캐시 판본(fromCache)에서 서버 판본으로 넘어가는 순간을 알기 위해 켠다.
  useEffect(() => {
    if (demoMode) return undefined;
    setCasesSynced(false);
    if (!user) { setServerCases([]); setSelectedId(null); return; }
    const colRef = collection(db, "users", user.uid, "cases");
    let seeded = false;
    const unsub = onSnapshot(colRef, { includeMetadataChanges: true }, async (snapshot) => {
      const fromServer = !snapshot.metadata.fromCache;
      if (snapshot.empty) {
        // 서버가 '비어 있음'을 확인했을 때만 예시 사건을 넣는다 (캐시가 잠깐 비어 보이는 순간에는 넣지 않음)
        if (fromServer && !seeded) {
          seeded = true;
          const batch = writeBatch(db);
          SAMPLE_CASES.forEach(c => batch.set(doc(colRef, c.id), c));
          await batch.commit();
        }
        return;
      }
      // 기존 memo(string) → memos(array) 마이그레이션은 normalizeCaseDoc 이 맡는다
      const data = snapshot.docs.map(d => normalizeCaseDoc(d.data(), todayStr));
      const writer = writerRef.current;
      if (writer) writer.reconcile(data);
      setServerCases(data);
      if (fromServer) {
        setCasesSynced(true);
        // 서버 판본을 받은 뒤에 대기분(지난번에 이 기기에 보관된 것 포함)을 보내기 시작한다
        if (writer) writer.release();
      }
      const visible = writer ? writer.overlay(data) : data;
      setSelectedId(prev => {
        if (prev && visible.find(c => c.id === prev)) return prev;
        return firstActiveCaseId(visible);
      });
    }, (error) => {
      console.error("Firestore 동기화 오류:", error);
    });
    return unsub;
  }, [user]);

  // 사건과 연결하지 않는 일반 할 일 실시간 동기화
  useEffect(() => {
    if (demoMode) return undefined;
    if (!user) { setServerStandaloneTodos([]); return; }
    const ref = doc(db, "users", user.uid, "meta", "standaloneTodos");
    const unsub = onSnapshot(ref, (snapshot) => {
      const todos = readStandaloneTodos(snapshot.data());
      if (writerRef.current) writerRef.current.reconcile([{ id: STANDALONE_TODOS_CASE_ID, todos }]);
      setServerStandaloneTodos(todos);
    }, (error) => {
      console.error("일반 할 일 동기화 오류:", error);
    });
    return unsub;
  }, [user]);

  // 화면에 보이는 사건 = 서버 판본 + 아직 서버에 반영 중인 저장분 (미리보기 모드에서는 demoCases)
  const cases = useMemo(
    () => (demoMode ? demoCases : (writerRef.current ? writerRef.current.overlay(serverCases) : serverCases)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [demoMode, demoCases, serverCases, writerTick],
  );
  const standaloneTodos = useMemo(() => {
    if (demoMode) return demoStandaloneTodos;
    if (!writerRef.current) return serverStandaloneTodos;
    const [pseudo] = writerRef.current.overlay([{ id: STANDALONE_TODOS_CASE_ID, todos: serverStandaloneTodos }]);
    return Array.isArray(pseudo?.todos) ? pseudo.todos : serverStandaloneTodos;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoMode, demoStandaloneTodos, serverStandaloneTodos, writerTick]);
  const casesRef = useRef(cases);
  casesRef.current = cases;
  const standaloneTodosRef = useRef(standaloneTodos);
  standaloneTodosRef.current = standaloneTodos;

  const selected = cases.find(c => c.id === selectedId);

  // 사건 저장: next 는 저장할 사건, base 는 그 수정의 출발점(화면이 보던 판본, 새 사건이면 null).
  // 바뀐 부분만 서버 최신 문서에 얹으므로, 그 사이 다른 기기·자동 동기화가 저장한 내용이 지워지지 않는다.
  // select=false: 캘린더·할 일 자동 동기화처럼 백그라운드 저장일 때는 보고 있던 사건을 바꾸지 않는다.
  // claudeGuard: Claude 반영 저장 보호 정보(planBatch 의 guard) — 저장 순간 서버 최신본에 맞춰 풀린다(commitClaudeDiff)
  const saveCase = useCallback((next, { base, select = true, claudeGuard = null } = {}) => {
    if (demoMode) {
      const clean = stripTransient(next);
      if (select) setSelectedId(clean.id);
      setDemoCases((prev) => {
        const exists = prev.some((x) => x.id === clean.id);
        return exists ? prev.map((x) => (x.id === clean.id ? clean : x)) : [clean, ...prev];
      });
      return Promise.resolve("saved");
    }
    const writer = writerRef.current;
    if (!user || !writer || !next?.id) return Promise.resolve("skipped");
    const clean = stripTransient(next);
    if (select) setSelectedId(clean.id);
    const from = base === undefined ? (casesRef.current.find(x => x.id === clean.id) || null) : base;
    const work = from
      ? writer.submit(clean.id, claudeGuard ? { ...diffCase(from, clean), claude: claudeGuard } : diffCase(from, clean))
      : writer.submit(clean.id, claudeGuard ? { ...diffCase({ id: clean.id }, clean), claude: claudeGuard } : diffCase({ id: clean.id }, clean), { newCase: clean });
    work.catch(() => {}); // 실패는 상단 배너(writerState.error)로 알린다
    return work;
  }, [user, demoMode]);

  // 캘린더에서 가져온 할일 일괄 삭제 (1회 마이그레이션) — 서버 판본을 받은 뒤에만
  const calTodoMigrated = useRef(false);
  useEffect(() => {
    if (!user || !casesSynced || cases.length === 0 || calTodoMigrated.current) return;
    calTodoMigrated.current = true;
    const dirty = cases.filter(c => (c.todos || []).some(t => t.fromCalendar));
    dirty.forEach(c => {
      saveCase({ ...c, todos: (c.todos || []).filter(t => !t.fromCalendar) }, { base: c, select: false });
    });
  }, [user, casesSynced, cases, saveCase]);

  // 사건분류 자동 재분류 (1회 마이그레이션) — 서버 판본을 받은 뒤에만
  const typeReclassified = useRef(false);
  useEffect(() => {
    if (!user || !casesSynced || cases.length === 0 || typeReclassified.current) return;
    if (localStorage.getItem("typeReclassified_v1")) { typeReclassified.current = true; return; }
    typeReclassified.current = true;
    localStorage.setItem("typeReclassified_v1", "1");

    let count = 0;
    for (const c of cases) {
      const newType = inferCaseType(c.caseNumber, c.court, c.title);
      // 민사로 분류된 것 중 새 카테고리에 해당하는 건만 변경
      if (c.type === "민사" && newType !== "민사") {
        saveCase({ ...c, type: newType }, { base: c, select: false });
        console.log(`[사건분류] "${c.title}" 민사 → ${newType}`);
        count++;
      }
    }
    if (count > 0) console.log(`[사건분류] ${count}건 재분류 완료`);
  }, [user, casesSynced, cases, saveCase]);

  // 로그인/토큰 상태가 바뀌면 자동 동기화 플래그 초기화
  useEffect(() => {
    if (!user || !googleToken) {
      autoCalendarSyncStarted.current = false;
      autoTaskSyncStarted.current = false;
    }
  }, [user, googleToken]);

  // 동적 타이틀
  useEffect(() => {
    document.title = selected ? `${selected.title} — 사건 관리` : "사건 관리";
  }, [selected]);

  // 기본은 진행 중 사건만. 종결 사건은 '종결' 목록을 고르거나 검색할 때만 보인다.
  const filtered = useMemo(
    () => filterCaseList(cases, { search, status: statusFilter, type: typeFilter, sort: caseSort, onlyActionable, onlyStarred, onlyCollaboration, today: todayStr }),
    [cases, search, statusFilter, typeFilter, caseSort, onlyActionable, onlyStarred, onlyCollaboration],
  );
  const changeCaseSort = useCallback((nextSort) => {
    setCaseSort(nextSort);
    try { localStorage.setItem("caseManager.caseSort", nextSort); } catch { /* ignore */ }
  }, []);
  const statusCounts = useMemo(() => countCasesByListStatus(cases), [cases]);
  const starredCount = useMemo(() => countStarredCases(cases), [cases]);
  const unconfirmedDeadlineCount = useMemo(() => {
    let n = 0;
    for (const c of cases) {
      if (!c || c.status === "종결") continue;
      for (const m of c.memos || []) {
        if (isDeadlineUnconfirmed(m)) n += 1;
      }
    }
    return n;
  }, [cases]);
  const financeSummary = useMemo(() => buildFinanceSummary(cases, todayStr), [cases]);
  const searching = search.trim().length > 0;

  const openCase = useCallback((caseId, tab = "overview") => {
    if (!caseId) return;
    if (activeView === "journal" && !confirmLeaveJournal()) return;
    setSelectedId(caseId);
    setActiveTab(tab || "overview");
    if (caseListMode === "split") {
      setActiveView("cases");
      setMobileView("detail");
    } else {
      setActiveView("caseDetail");
    }
  }, [activeView, confirmLeaveJournal, caseListMode]);

  // 가장 가까운 예정 기일 계산 (회의와 기타 공적 일정 제외)
  const nextHearing = useMemo(() => {
    let best = null;
    for (const c of cases) {
      if (c.status === "종결") continue;
      for (const h of (c.hearings || [])) {
        if (isNonHearingEventType(h)) continue;
        const d = dday(h.date);
        if (d === null || d < 0) continue;
        if (!best || d < best.dday) {
          best = { ...h, dday: d, caseTitle: c.title, caseId: c.id, client: c.client };
        }
      }
    }
    return best;
  }, [cases]);

  // 일반 할 일 저장: base 는 그 수정의 출발점(화면이 보던 목록). 바뀐 할 일만 서버 최신 목록에 얹는다.
  const saveStandaloneTodos = useCallback((standaloneCase, base) => {
    if (demoMode) {
      setDemoStandaloneTodos(Array.isArray(standaloneCase?.todos) ? standaloneCase.todos : []);
      return Promise.resolve("saved");
    }
    const writer = writerRef.current;
    if (!user || !writer) return Promise.resolve("skipped");
    const before = { id: STANDALONE_TODOS_CASE_ID, todos: Array.isArray(base?.todos) ? base.todos : standaloneTodosRef.current };
    const after = { id: STANDALONE_TODOS_CASE_ID, todos: Array.isArray(standaloneCase?.todos) ? standaloneCase.todos : [] };
    const work = writer.submit(STANDALONE_TODOS_CASE_ID, diffCase(before, after));
    work.catch(() => {});
    return work;
  }, [user, demoMode]);

  // 업무일지 → 사건 기록 전용 저장: 서버 반영(트랜잭션 완료)을 확인해 결과를 배너로 알린다.
  //  - 서버에 닿지 않으면 저장 대기열이 연결될 때까지 들고 있다가 자동으로 보낸다(10초 넘으면 대기 안내).
  //  - base: 일지에서 기록을 만들 때 출발한 사건 판본 (없으면 현재 화면 판본)
  const saveCaseFromJournal = useCallback(async (c, base) => {
    if (!user) { setCaseSaveMsg({ type: "err", text: "로그인이 필요합니다. 로그아웃 후 다시 로그인하세요." }); throw new Error("로그인 필요"); }
    setCaseSaveMsg({ type: "pending", text: `사건 "${c.title || c.id}" 저장 확인 중…` });
    const work = saveCase(c, { base, select: true });
    const outcome = await Promise.race([
      work.then((result) => ({ result }), (error) => ({ error })),
      new Promise((res) => setTimeout(() => res({ timeout: true }), 10000)),
    ]);
    if (outcome.error) {
      setCaseSaveMsg({ type: "err", text: `✗ 서버 저장 실패: ${outcome.error.code || outcome.error.message}. 권한·문서 크기(1MB)를 확인하세요.` });
      throw outcome.error;
    }
    if (outcome.timeout) {
      setCaseSaveMsg({ type: "warn", text: "⏱ 서버 연결 대기 중(10초 초과). 연결되면 자동으로 저장합니다. 이 창을 닫지 마세요." });
      return;
    }
    if (outcome.result === "missing") {
      setCaseSaveMsg({ type: "err", text: "✗ 서버에 사건 문서가 없습니다(다른 기기에서 삭제되었을 수 있음)." });
      throw new Error("사건 문서 없음");
    }
    setCaseSaveMsg({ type: "ok", text: `✓ 사건 "${c.title || c.id}"에 저장 완료 (서버 확인됨)` });
  }, [user, saveCase]);

  const deleteCase = useCallback(async (caseId) => {
    if (demoMode) {
      setDemoCases((prev) => prev.filter((c) => c.id !== caseId));
      setSelectedId((prev) => (prev === caseId ? null : prev));
      setActiveView("cases");
      setMobileView("list");
      return;
    }
    if (!user) return;
    if (writerRef.current) writerRef.current.dropCase(caseId);
    await deleteDoc(doc(db, "users", user.uid, "cases", caseId));
    setActiveView("cases");
    setMobileView("list");
  }, [user, demoMode]);

  // 대시보드 빠른 할 일 추가: 사건명과 유일하게 맞으면 사건 할 일로, 아니면 일반 할 일로 저장
  const quickAddDashboardTodo = useCallback((text, dueDate = "") => {
    const clean = String(text || "").trim();
    if (!clean) return;
    const matched = matchCaseForQuickTodo(clean, casesRef.current);
    const newTodo = {
      id: Date.now(),
      text: clean,
      details: "",
      priority: "보통",
      dueDate: dueDate || "",
      done: false,
    };
    if (matched) {
      saveCase({ ...matched, todos: [...(matched.todos || []), newTodo] }, { base: matched, select: false });
    } else {
      saveStandaloneTodos({ todos: [...standaloneTodosRef.current, newTodo] }, { todos: standaloneTodosRef.current });
    }
  }, [saveCase, saveStandaloneTodos]);

  // 대시보드 할 일 체크 완료 처리 (서면 작성 할 일은 제출 대기 서면으로 자동 이동)
  const toggleDashboardTodoDone = useCallback((todo) => {
    if (!todo) return;
    if (todo.standalone) {
      const nextTodos = standaloneTodosRef.current.map((t) =>
        t.id === todo.id ? { ...t, done: !t.done, completedDate: todayStr } : t,
      );
      saveStandaloneTodos({ todos: nextTodos }, { todos: standaloneTodosRef.current });
      return;
    }
    const target = casesRef.current.find((c) => c.id === todo.caseId);
    if (!target) return;
    const next = isBriefDraftingTodo(todo.text)
      ? moveTodoToBrief(target, todo.id, todayStr).caseObj
      : markTodoDone(target, todo.id, todayStr);
    saveCase(next, { base: target, select: false });
  }, [saveCase, saveStandaloneTodos]);

  // 대시보드 불변기간 확인 체크
  const confirmDeadlineMemo = useCallback((caseId, memoId) => {
    const target = casesRef.current.find((c) => c.id === caseId);
    if (!target) return;
    const nextMemos = (target.memos || []).map((m) =>
      m && m.id === memoId ? { ...m, confirmed: true, confirmedAt: new Date().toISOString() } : m,
    );
    saveCase({ ...target, memos: nextMemos }, { base: target, select: false });
  }, [saveCase]);

  // 착수금 일괄 완납처리: 약정액 > 입금액인 사건 모두 paidAmount=amount (멱등)
  const bulkMarkRetainersPaid = useCallback(async () => {
    if (!user) return;
    const changed = computeRetainerPayups(cases);
    if (changed.length === 0) { alert("완납처리할 미입금 사건이 없습니다."); return; }
    if (!window.confirm(`착수금 미입금·부분입금 ${changed.length}건을 약정 착수금만큼 '입금 완료'로 일괄 처리할까요?`)) return;
    const byId = new Map(cases.map((c) => [c.id, c]));
    const works = changed.map((c) => saveCase(c, { base: byId.get(c.id) || null, select: false }));
    const outcome = await Promise.race([
      Promise.allSettled(works).then((rs) => rs.filter((r) => r.status === "rejected").length),
      new Promise((res) => setTimeout(() => res(-1), 15000)),
    ]);
    if (outcome === -1) alert(`${changed.length}건 완납처리를 저장 중입니다. 서버 연결이 확인되면 자동으로 반영됩니다.`);
    else if (outcome > 0) alert(`${changed.length}건 중 ${outcome}건 저장 실패. 상단 안내를 확인하세요.`);
    else alert(`${changed.length}건 착수금 완납처리 완료.`);
  }, [user, cases, saveCase]);

  // ── 기한 지난 할 일 1회 정리 (2026. 10. 7. 요청) ──────────────────────────
  // 사건·일반 할 일마다 바뀐 판본을 저장한다(바뀐 부분만 서버 최신 문서에 얹음).
  // 연결이 느리면 15초 뒤 결과를 먼저 돌려주고, 저장은 대기열이 이어서 한다.
  const saveTodoChanges = useCallback(async (changes) => {
    const works = changes.map((ch) => (ch.standalone
      ? saveStandaloneTodos({ todos: ch.next.todos }, { todos: ch.base.todos })
      : saveCase(ch.next, { base: ch.base, select: false })));
    return Promise.race([
      Promise.allSettled(works).then((rs) => ({ failed: rs.filter((r) => r.status === "rejected" || r.value === "missing").length })),
      new Promise((res) => setTimeout(() => res({ failed: 0, pending: true }), 15000)),
    ]);
  }, [saveCase, saveStandaloneTodos]);

  const todoCleanupRefs = useCallback(() => ({
    log: doc(db, "users", user.uid, "meta", "todoCleanup"),
    taskSync: doc(db, "users", user.uid, "meta", "taskSync"),
  }), [user]);

  // 요청 당시 기한이 지난 미완료 할 일을 계정당 한 번만 지운다(기준일 OVERDUE_ONCE_CUTOFF, 상시 기능 아님).
  //  - 기기 캐시가 아니라 서버 판본을 직접 읽어 계산한다.
  //  - 되돌리기 기록과 '정리함' 표시를 한 트랜잭션으로 먼저 남긴다. 다른 기기가 먼저 했으면 하지 않는다.
  //  - Google 할 일에서 온 항목은 숨김 기록을 남겨 다음 동기화 때 다시 들어오지 않게 한다.
  const runOverdueOnce = useCallback(async ({ onWork } = {}) => {
    if (!user) return { already: true };
    const refs = todoCleanupRefs();
    const first = await getDocFromServer(refs.log);
    if (first.exists() && first.data().overdueOnce) return { already: true };
    if (onWork) onWork();
    const [casesSnap, standaloneSnap] = await Promise.all([
      getDocsFromServer(collection(db, "users", user.uid, "cases")),
      getDocFromServer(doc(db, "users", user.uid, "meta", "standaloneTodos")),
    ]);
    const casesNow = casesSnap.docs.map((d) => normalizeCaseDoc({ ...d.data(), id: d.id }, todayStr));
    const standaloneNow = readStandaloneTodos(standaloneSnap.exists() ? standaloneSnap.data() : null);
    const { changes } = planOverdueOnce(casesNow, standaloneNow, OVERDUE_ONCE_CUTOFF);
    const at = new Date().toISOString();
    const entry = changes.length ? buildCleanupEntry(changes, at) : null;
    const hidden = entry ? hiddenTaskRecords(entry) : [];
    const claimed = await runTransaction(db, async (tx) => {
      const logSnap = await tx.get(refs.log);
      const data = logSnap.exists() ? logSnap.data() : {};
      if (data.overdueOnce) return false; // 다른 기기가 먼저 정리함
      const syncSnap = hidden.length ? await tx.get(refs.taskSync) : null;
      tx.set(refs.log, {
        ...(entry ? { entries: appendCleanupEntry(data.entries, entry) } : {}),
        overdueOnce: { at, cutoff: OVERDUE_ONCE_CUTOFF, count: entry ? entry.items.length : 0 },
        updatedAt: at,
      }, { merge: true });
      if (syncSnap) {
        tx.set(refs.taskSync, { deletedTasks: mergeHiddenTasks(syncSnap.exists() ? syncSnap.data().deletedTasks : [], hidden) }, { merge: true });
      }
      return true;
    });
    if (!claimed) return { already: true };
    if (!entry) return { count: 0 };
    return { count: entry.items.length, ...(await saveTodoChanges(changes)) };
  }, [user, todoCleanupRefs, saveTodoChanges]);

  // 실행하고 결과를 상태로 남긴다(실패해도 지운 것은 없다 — 다음에 앱을 열거나 '다시 시도'로 다시 한다)
  const startOverdueOnce = useCallback(() => (
    runOverdueOnce({ onWork: () => setOverdueOnceState({ phase: "running" }) })
      .then((result) => setOverdueOnceState({ phase: "done", ...result }))
      .catch((e) => {
        console.warn("기한 지난 할 일 1회 정리 실패:", e);
        setOverdueOnceState({ phase: "error", message: String(e?.code || e?.message || e) });
      })
      .finally(() => setOverdueOnceSettled(true))
  ), [runOverdueOnce]);

  const overdueOnceStarted = useRef(false);
  useEffect(() => {
    if (demoMode || !user || !casesSynced || overdueOnceStarted.current) return;
    overdueOnceStarted.current = true;
    startOverdueOnce();
  }, [demoMode, user, casesSynced, startOverdueOnce]);

  // 정리 기록 구독: 가장 최근 정리를 위쪽 안내줄로 보여 준다(닫거나 되돌리기 전까지, 모든 기기에서)
  useEffect(() => {
    if (demoMode || !user) { setTodoCleanupDoc(null); return undefined; }
    return onSnapshot(doc(db, "users", user.uid, "meta", "todoCleanup"),
      (snap) => setTodoCleanupDoc(snap.exists() ? snap.data() : null),
      (e) => console.warn("정리 기록 동기화 오류:", e));
  }, [user]);
  const cleanupNotice = useMemo(() => {
    const newest = newestCleanup(todoCleanupDoc?.entries);
    if (!newest || newest.undoneAt || todoCleanupDoc?.noticeClosedFor === newest.at) return null;
    return newest;
  }, [todoCleanupDoc]);
  // 1회 정리를 했는데 지울 할 일이 없었던 경우도 알린다(닫기 전까지)
  const overdueOnceZero = useMemo(() => {
    const once = todoCleanupDoc?.overdueOnce;
    if (!once || once.count !== 0 || todoCleanupDoc?.noticeClosedFor === once.at) return null;
    return once;
  }, [todoCleanupDoc]);

  // 정리 되돌리기: 지운 할 일을 원래 사건(또는 일반 할 일)에 다시 넣는다. 이미 있는 것은 넣지 않는다.
  const undoCleanupEntry = useCallback(async (at) => {
    if (!user) throw new Error("로그인이 필요합니다.");
    if (!casesSynced) throw new Error("서버 데이터를 확인하는 중입니다. 잠시 뒤 다시 시도해 주세요.");
    const refs = todoCleanupRefs();
    const snap = await getDocFromServer(refs.log);
    const entry = findCleanup(snap.exists() ? snap.data().entries : [], at);
    if (!entry || entry.undoneAt) return null;
    const { changes, missing, present, taskIds } = planCleanupUndo(casesRef.current, standaloneTodosRef.current, entry);
    const saved = changes.length ? await saveTodoChanges(changes) : { failed: 0 };
    const undoneAt = new Date().toISOString();
    await runTransaction(db, async (tx) => {
      const logSnap = await tx.get(refs.log);
      const syncSnap = taskIds.length ? await tx.get(refs.taskSync) : null;
      tx.set(refs.log, { entries: markCleanupUndone(logSnap.exists() ? logSnap.data().entries : [], at, undoneAt), updatedAt: undoneAt }, { merge: true });
      if (syncSnap && syncSnap.exists()) {
        tx.set(refs.taskSync, { deletedTasks: unhideTasks(syncSnap.data().deletedTasks, taskIds, at) }, { merge: true });
      }
    });
    return { restored: changes.reduce((n, ch) => n + ch.restored.length, 0), missing, present, ...saved };
  }, [user, casesSynced, todoCleanupRefs, saveTodoChanges]);

  const undoCleanupNotice = useCallback(async () => {
    if (!cleanupNotice || cleanupBusy) return;
    if (!window.confirm(`정리한 할 일 ${(cleanupNotice.items || []).length}건을 모두 되살릴까요?`)) return;
    setCleanupBusy(true);
    try {
      const r = await undoCleanupEntry(cleanupNotice.at);
      if (!r) return;
      const extra = [r.present ? `이미 있던 ${r.present}건 제외` : "", r.missing ? `사건이 없어진 ${r.missing}건 제외` : ""].filter(Boolean).join(", ");
      setCaseSaveMsg(r.failed
        ? { type: "err", text: `되살린 할 일 중 ${r.failed}곳을 저장하지 못했습니다. 새로고침해 확인해 주세요.` }
        : { type: r.pending ? "warn" : "ok", text: `할 일 ${r.restored}건을 되살렸습니다${extra ? `(${extra})` : ""}.${r.pending ? " 서버 연결이 느려 저장을 이어서 진행합니다." : ""}` });
    } catch (e) {
      setCaseSaveMsg({ type: "err", text: `되돌리기 실패: ${e.message || e}` });
    } finally {
      setCleanupBusy(false);
    }
  }, [cleanupNotice, cleanupBusy, undoCleanupEntry]);

  const closeCleanupNotice = useCallback(() => {
    const at = cleanupNotice?.at || overdueOnceZero?.at;
    if (!user || !at) return;
    setShowCleanupList(false);
    setDoc(doc(db, "users", user.uid, "meta", "todoCleanup"), { noticeClosedFor: at }, { merge: true })
      .catch((e) => console.warn("안내 닫기 저장 실패", e));
  }, [user, cleanupNotice, overdueOnceZero]);

  const applyAI = useCallback((result, matchedCase) => {
    if (matchedCase) {
      const updated = { ...matchedCase };

      const cat = result.memoCategory || "일반메모";
      const title = result.memoTitle || "AI 파싱 메모";
      const content = result.memoContent || result.memo || "";
      if (title || content) {
        updated.memos = [...(updated.memos || []), {
          id: Date.now(), category: cat, title, content, date: todayStr,
        }];
      }

      if (result.hearingDate && result.hearingType) {
        updated.hearings = [...(updated.hearings || []), {
          id: Date.now() + 1, date: result.hearingDate, time: result.hearingTime || "", type: result.hearingType, result: ""
        }];
      }

      if (result.timelineContent) {
        updated.timeline = [...(updated.timeline || []), {
          id: Date.now() + 2,
          date: todayStr,
          content: result.timelineContent,
          activityType: "other",
        }];
      }

      saveCase(updated, { base: matchedCase });
      setSelectedId(matchedCase.id);
      setActiveTab("overview");
      setMobileView("detail");
    } else {
      const nc = emptyCase();
      if (result.caseIdentifiers?.length) nc.title = result.caseIdentifiers[0];
      if (result.memoContent || result.memo) {
        nc.memos = [{ id: Date.now(), category: result.memoCategory || "일반메모",
          title: result.memoTitle || "메모", content: result.memoContent || result.memo, date: todayStr }];
      }
      if (result.hearingDate && result.hearingType) {
        nc.hearings = [{ id: Date.now() + 1, date: result.hearingDate, time: result.hearingTime || "", type: result.hearingType, result: "" }];
      }
      setEditCase({ ...nc, _isNew: true });
      setShowForm(true);
    }
  }, [saveCase]);

  // ── Claude 반영 검토함 ──────────────────────────────────────────────────
  useEffect(() => {
    if (demoMode || !user || (!showClaudeInbox && bridgeBatches.length === 0)) { setClaudeLedger(null); return undefined; }
    const ref = doc(db, "users", user.uid, "meta", "claudeInbox");
    return onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
      const fromServer = !snap.metadata.fromCache;
      setClaudeLedger((prev) => ({ data: snap.exists() ? snap.data() : {}, serverSeen: !!prev?.serverSeen || fromServer }));
    }, (error) => {
      console.error("Claude 반영 기록 동기화 오류:", error);
    });
  }, [user, showClaudeInbox, bridgeBatches.length]);

  // 고른 항목을 사건별로 저장한다. 저장은 사건 문서와 반영 기록을 한 트랜잭션에서 쓰고(commitClaudeDiff),
  // 그 순간의 서버 최신본에 맞춰 이미 있거나 다른 기기에서 처리된 항목은 건너뛴다.
  // 연결이 느리면 25초 뒤 결과를 먼저 돌려주고(대기열의 재시도 간격 15초보다 길게) 저장은 대기열이 이어서 한다.
  const applyClaudeBatch = useCallback(async (batch, selectedIds, seen = null) => {
    if (!user) throw new Error("로그인이 필요합니다.");
    if (!casesSynced) throw new Error("서버 데이터를 받기 전에는 반영할 수 없습니다. 잠시 뒤 다시 시도해 주세요.");
    const ledgerState = claudeLedgerRef.current;
    if (!ledgerState?.serverSeen) throw new Error("반영 기록을 서버에서 아직 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    const journalEntriesNow = journalEntriesRef.current;
    const plan = planBatch(batch, casesRef.current, selectedIds, { today: todayStr, ledger: ledgerState.data, seen, journalEntries: journalEntriesNow });
    const createPlan = planCaseCreates(batch, casesRef.current, selectedIds, { today: todayStr, ledger: ledgerState.data, seen, journalEntries: journalEntriesNow });
    const journalPlan = planJournalItems(batch, casesRef.current, selectedIds, {
      today: todayStr, ledger: ledgerState.data, seen, journalEntries: journalEntriesNow, createdAt: new Date().toISOString(),
    });
    if (journalPlan.items.length && !journalServerSeen) throw new Error("업무일지를 서버에서 아직 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    const planned = plan.reduce((n, ch) => n + ch.itemIds.length, 0) + createPlan.length + journalPlan.items.length;
    const summary = {
      cases: 0, items: 0, pendingItems: 0, failedCases: 0, failedItems: 0, skipped: selectedIds.length - planned,
      journalItems: 0, journalPending: 0, journalFailed: 0,
      createdCases: 0, createdPending: 0, createdFailed: 0, createdCaseIds: [],
    };
    const withTimeout = (work, ms = 25000) => Promise.race([work, new Promise((res) => setTimeout(() => res("pending"), ms))]);
    const SAVED = ["saved", "created", "unchanged"];
    const resultKey = (caseId) => `${caseId}|${batch.batchId}`;
    const settle = (p) => p.then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason }));

    // 위임 업무 → 오늘 업무일지 (사건 저장보다 먼저: 같은 반영 기록 문서를 쓰므로 차례로)
    if (journalPlan.items.length) {
      const n = journalPlan.items.length;
      try {
        const r = await withTimeout(commitClaudeJournal(user.uid, batch.batchId, journalPlan.dateKey, journalPlan.items, journalEntriesNow));
        if (r === "pending") { summary.journalItems += n; summary.journalPending += n; }
        else { summary.journalItems += r.added; summary.skipped += n - r.added; }
      } catch (e) {
        console.error("Claude 반영(위임 업무) 저장 실패", e);
        summary.journalFailed += n;
      }
    }

    // 신건 등록(case.create): 기존 신건 저장 경로(saveCase → caseWriter)로 차례로 저장
    const createdNewCases = [];
    if (createPlan.length) {
      createPlan.forEach((ch) => claudeCommitResults.delete(resultKey(ch.caseId)));
      const createResults = [];
      let slowCreate = false;
      for (const ch of createPlan) {
        const work = saveCase(ch.newCase, { base: null, select: false, claudeGuard: ch.guard });
        if (slowCreate) { work.catch(() => {}); createResults.push({ status: "fulfilled", value: "pending" }); continue; }
        const r = await settle(withTimeout(work));
        createResults.push(r);
        if (r.status === "fulfilled" && r.value === "pending") slowCreate = true;
      }
      createResults.forEach((r, i) => {
        const ch = createPlan[i];
        if (r.status === "fulfilled" && SAVED.includes(r.value)) {
          const info = claudeCommitResults.get(resultKey(ch.caseId));
          claudeCommitResults.delete(resultKey(ch.caseId));
          const done = info ? info.applied.length : (r.value === "created" ? 1 : 0);
          if (done) {
            summary.createdCases += done;
            summary.createdCaseIds.push(ch.caseId);
            createdNewCases.push(ch.newCase);
          } else {
            summary.skipped += 1;
          }
        } else if (r.status === "fulfilled" && r.value === "pending") {
          summary.createdCases += 1;
          summary.createdPending += 1;
          summary.createdCaseIds.push(ch.caseId);
          createdNewCases.push(ch.newCase);
        } else {
          summary.createdFailed += 1;
        }
      });
    }

    if (plan.length) {
      plan.forEach((ch) => claudeCommitResults.delete(resultKey(ch.caseId)));
      // 사건마다 차례로 저장한다(사건 저장이 모두 같은 반영 기록 문서를 함께 쓰므로 동시에 보내면 서로 다툰다).
      // 연결이 느려 한 곳이 대기로 넘어가면 나머지는 대기열에 넣고 기다리지 않는다(대기열이 이어서 저장).
      const results = [];
      let slow = false;
      for (const ch of plan) {
        const work = saveCase(ch.next, { base: ch.base, select: false, claudeGuard: ch.guard });
        if (slow) { work.catch(() => {}); results.push({ status: "fulfilled", value: "pending" }); continue; }
        const r = await settle(withTimeout(work));
        results.push(r);
        if (r.status === "fulfilled" && r.value === "pending") slow = true;
      }
      results.forEach((r, i) => {
        const ch = plan[i];
        const n = ch.itemIds.length;
        if (r.status === "fulfilled" && SAVED.includes(r.value)) {
          const info = claudeCommitResults.get(resultKey(ch.caseId));
          claudeCommitResults.delete(resultKey(ch.caseId));
          const done = info ? info.applied.length : n;
          if (done) summary.cases++;
          summary.items += done;
          summary.skipped += n - done; // 저장 순간 이미 있거나 다른 기기에서 처리·삭제된 항목
        } else if (r.status === "fulfilled" && r.value === "pending") {
          summary.cases++; summary.items += n; summary.pendingItems += n;
        } else {
          summary.failedCases++; summary.failedItems += n;
        }
      });
    }

    if (createdNewCases.length > 0) {
      setSelectedId(createdNewCases[0].id);
      // 생성 직후 로컬 브리지 스냅샷에 새 사건(cmCaseId)이 지연 없이 바로 포함되도록 즉시 동기화한다.
      const existingIds = new Set(casesRef.current.map((c) => c?.id));
      const mergedForSnapshot = [...casesRef.current, ...createdNewCases.filter((c) => !existingIds.has(c.id))];
      const snap = buildBridgeSnapshot({
        cases: mergedForSnapshot,
        standaloneTodos: standaloneTodosRef.current,
        journalTasks: journalPendingTasks(journalEntriesRef.current, journalTodayKey()),
        today: localDateStr(new Date()),
      });
      pushBridgeSnapshot(snap).then((res) => {
        if (res?.ok) setBridgeConnected(true);
      });
    }

    // 반영 기록 문서가 너무 커지지 않게 오래된 묶음을 정리한다(실패해도 반영에는 영향 없음)
    if (summary.items || summary.journalItems || summary.createdCases) {
      const prune = ledgerBatchesToPrune(claudeLedgerRef.current?.data).filter((id) => id !== batch.batchId);
      if (prune.length) {
        const args = prune.flatMap((id) => [new FieldPath("batches", id), deleteField()]);
        updateDoc(doc(db, "users", user.uid, "meta", "claudeInbox"), ...args).catch((e) => console.warn("Claude 반영 기록 정리 실패", e));
      }
    }
    return summary;
  }, [user, casesSynced, saveCase, journalServerSeen]);

  // 사건 화면 「연결 코드 복사」: Claude 사건 폴더 세션에 붙여넣을 한 줄 JSON. 클립보드가 막히면 직접 복사하게 보여 준다.
  const copyBindingCode = useCallback(async (c) => {
    const code = buildBindingCode(c);
    try {
      // 권한 확인 등으로 응답이 없으면 2초 뒤 직접 복사 칸을 보여 준다
      await Promise.race([
        navigator.clipboard.writeText(code),
        new Promise((_, reject) => setTimeout(() => reject(new Error("clipboard timeout")), 2000)),
      ]);
      setBindingNotice({ caseId: c.id, code, copied: true });
    } catch {
      setBindingNotice({ caseId: c.id, code, copied: false });
    }
  }, []);

  const downloadAllBindings = useCallback(() => {
    const json = buildAllBindingsExport(cases, new Date().toISOString());
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `case-manager-bindings-${todayStr}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [cases]);

  const copyCaseNumber = useCallback(async (caseNumber) => {
    const clean = String(caseNumber || "").trim();
    if (!clean || clean === "—") return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedCaseNo(true);
      setTimeout(() => setCopiedCaseNo(false), 1500);
    } catch { /* ignore */ }
  }, []);

  const quickSubmitBrief = useCallback((caseId, briefId, dateStr = todayStr) => {
    const target = casesRef.current.find((x) => x.id === caseId);
    if (!target) return;
    saveCase(markBriefSubmitted(target, briefId, dateStr), { base: target, select: false });
  }, [saveCase]);

  const handleAckBridgeBatch = useCallback(async (fileName) => {
    if (!fileName) return false;
    const res = await ackBridgeBatch(fileName);
    if (res === null) return false;
    setBridgeBatches((prev) => prev.filter((b) => b.fileName !== fileName));
    return true;
  }, []);

  // 전역 키보드 단축키 (입력 칸 밖에서 Ctrl+K 검색, Alt+J 업무일지 전환, Alt+I Claude 반영)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || "").toUpperCase();
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSearch(true);
        return;
      }
      if (inInput) return;
      if (e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        navigateView(activeView === "journal" ? "dashboard" : "journal");
      } else if (e.altKey && e.key.toLowerCase() === "i" && casesSynced) {
        e.preventDefault();
        setShowClaudeInbox(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeView, navigateView, casesSynced]);


  // ── 구글 캘린더 동기화 ──────────────────────────────────────────────────
  const refreshGoogleToken = useCallback(async () => {
    try {
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const t = cred?.accessToken;
      if (t) { sessionStorage.setItem("googleToken", t); setGoogleToken(t); }
      return t;
    } catch (e) { console.error("토큰 갱신 실패:", e); return null; }
  }, []);

  const syncCalendar = useCallback(async () => {
    setCalSyncing(true); setCalResult(null);
    try {
      let token = googleToken;
      let data = token ? await fetchCalendarEvents(token) : null;
      if (!data) {
        token = await refreshGoogleToken();
        if (!token) { setCalResult({ error: "Google 인증이 필요합니다." }); return; }
        data = await fetchCalendarEvents(token);
      }
      if (!data?.items) { setCalResult({ error: "캘린더 데이터를 가져올 수 없습니다." }); return; }

      // '다시 보지 않기'로 무시한 일정 목록 (기기 간 공유)
      let ignoredEventIds = new Set();
      try {
        const snap = await getDoc(doc(db, "users", user.uid, "meta", "calendarSync"));
        if (snap.exists()) ignoredEventIds = new Set(snap.data().ignoredEventIds || []);
      } catch (e) { console.warn("캘린더 무시 목록 로드 실패", e); }
      // 이미 「상담 일정」으로 둔 일정 (사건번호 없는 상담 일정은 수동 확인 창 대신 여기로 간다)
      let consultItems = null;
      try {
        const snap = await getDoc(doc(db, "users", user.uid, "meta", "consultations"));
        consultItems = snap.exists() ? (snap.data().items || {}) : {};
      } catch (e) { console.warn("상담 일정 목록 로드 실패", e); }
      // 이미 「회의/공적 일정」으로 둔 일정 (법원 기일과 섞이지 않게 분리)
      let officialItems = null;
      try {
        const snap = await getDoc(doc(db, "users", user.uid, "meta", "officialSchedules"));
        officialItems = snap.exists() ? (snap.data().items || {}) : {};
      } catch (e) { console.warn("공적 일정 목록 로드 실패", e); }

      // 동기화가 계산에 쓴 판본(base)을 함께 넘겨, 동기화로 바뀐 부분만 서버 최신 문서에 얹는다.
      // (저장은 대기열이 사건별로 순서대로 보내므로 여기서 기다리지 않는다)
      const { updates, newHearingCount, newCaseCount, skippedCount, unmatchedEvents, consultEvents, officialEvents } = syncEventsWithCases(data.items, cases, {
        ignoredEventIds,
        consultEventIds: new Set(Object.keys(consultItems || {})),
        officialEventIds: new Set(Object.keys(officialItems || {})),
      });
      // 상담 일정 저장: 일정 칸만 고치고 메모·연결 사건은 그대로 둔다. 목록을 읽지 못했으면 덮어쓰지 않도록 건너뛴다.
      if (consultItems && consultEvents?.length) {
        const patch = consultPatch(consultItems, consultEvents);
        if (Object.keys(patch).length) {
          setDoc(doc(db, "users", user.uid, "meta", "consultations"), { items: patch, updatedAt: new Date().toISOString() }, { merge: true })
            .catch((e) => console.warn("상담 일정 저장 실패", e));
        }
      }
      // 회의/공적 일정 저장: 일정 칸만 갱신하고 메모와 사용자가 지정한 분류는 보존한다.
      if (officialItems && officialEvents?.length) {
        const patch = officialPatch(officialItems, officialEvents);
        if (Object.keys(patch).length) {
          setDoc(doc(db, "users", user.uid, "meta", "officialSchedules"), { items: patch, updatedAt: new Date().toISOString() }, { merge: true })
            .catch((e) => console.warn("공적 일정 저장 실패", e));
        }
      }
      const baseById = new Map(cases.map(c => [c.id, c]));
      for (const [id, uc] of updates) saveCase(uc, { base: baseById.get(id) || null, select: false });

      // 회사업무 캘린더 → 공식결과메모
      const mergedCases = cases.map(c => updates.has(c.id) ? updates.get(c.id) : c);
      const mergedById = new Map(mergedCases.map(c => [c.id, c]));
      const workEvents = await fetchWorkCalendarEvents(token);
      const workResult = syncWorkEventsWithCases(workEvents, mergedCases);
      for (const [id, uc] of workResult.updates) saveCase(uc, { base: mergedById.get(id) || null, select: false });

      if (unmatchedEvents?.length > 0) {
        setUnmatchedCalendarEvents(unmatchedEvents);
      }

      setCalResult({
        hearings: newHearingCount || 0,
        newCases: newCaseCount || 0,
        memos: workResult.newMemoCount || 0,
        total: data.items.length,
        skipped: skippedCount || 0,
        manual: unmatchedEvents?.length || 0,
        consults: consultEvents?.length || 0,
        officials: officialEvents?.length || 0,
      });
      setTimeout(() => setCalResult(null), 4000);
    } catch (e) {
      setCalResult({ error: e.message });
    } finally { setCalSyncing(false); }
  }, [googleToken, cases, user, saveCase, refreshGoogleToken]);

  // 수동 확인 LBOX 일정 영구 무시 (다음 동기화부터 숨김, 기기 간 공유)
  const ignoreUnmatchedCalendarEvent = useCallback(async (eventId) => {
    if (!user || !eventId) return;
    try {
      await setDoc(doc(db, "users", user.uid, "meta", "calendarSync"),
        { ignoredEventIds: arrayUnion(eventId) }, { merge: true });
    } catch (e) { console.warn("캘린더 일정 무시 저장 실패", e); }
  }, [user]);

  // 수동 확인 LBOX 일정을 선택한 사건에 기일로 추가
  const addUnmatchedCalendarEventToCase = useCallback(async (calendarItem, caseObj) => {
    const ev = calendarItem?.event || calendarItem;
    if (!ev || !caseObj) return;
    const merged = mergeCalendarEventIntoCase({ ...caseObj, hearings: [...(caseObj.hearings || [])], memos: [...(caseObj.memos || [])], timeline: [...(caseObj.timeline || [])] }, ev);
    saveCase(merged.caseObj, { base: caseObj });
  }, [saveCase]);

  // ── 수임 전 상담 일정 (meta/consultations) ─────────────────────────────────
  useEffect(() => {
    if (demoMode) return undefined;
    if (!user) { setConsultations({}); return undefined; }
    return onSnapshot(doc(db, "users", user.uid, "meta", "consultations"),
      (snap) => setConsultations(snap.exists() ? (snap.data().items || {}) : {}),
      (e) => console.warn("상담 일정 구독 오류", e));
  }, [user, demoMode]);

  // ── LBOX 회의와 기타 공적 일정 (meta/officialSchedules) ───────────────────
  useEffect(() => {
    if (demoMode) return undefined;
    if (!user) { setOfficialSchedules({}); return undefined; }
    return onSnapshot(doc(db, "users", user.uid, "meta", "officialSchedules"),
      (snap) => setOfficialSchedules(snap.exists() ? (snap.data().items || {}) : {}),
      (e) => console.warn("공적 일정 구독 오류", e));
  }, [user, demoMode]);

  const markCalendarEventAsOfficial = useCallback(async (calendarItem, category = "공적 일정") => {
    const rec = officialFromEvent(calendarItem?.event || calendarItem, category);
    if (!rec) throw new Error("일정 id가 없어 공적 일정으로 둘 수 없습니다.");
    if (demoMode) {
      setOfficialSchedules((prev) => ({ ...prev, [rec.id]: { ...rec, source: "manual" } }));
      return;
    }
    if (!user) throw new Error("로그인이 필요합니다.");
    const patch = officialPatch(officialSchedules, [rec], { source: "manual" });
    if (!Object.keys(patch).length) return;
    await setDoc(doc(db, "users", user.uid, "meta", "officialSchedules"), { items: patch, updatedAt: new Date().toISOString() }, { merge: true });
  }, [user, demoMode, officialSchedules]);

  const updateOfficialFields = useCallback(async (id, fields) => {
    if (!id) return;
    if (demoMode) {
      setOfficialSchedules((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], ...fields } } : prev));
      return;
    }
    if (!user) throw new Error("로그인이 필요합니다.");
    const args = Object.entries(fields).flatMap(([k, v]) => [new FieldPath("items", id, k), v]);
    await updateDoc(doc(db, "users", user.uid, "meta", "officialSchedules"), ...args,
      new FieldPath("items", id, "updatedAt"), new Date().toISOString());
  }, [user, demoMode]);

  const dismissOfficialSchedule = useCallback((id) => updateOfficialFields(id, { dismissed: true }), [updateOfficialFields]);

  // 수동 확인 창 「상담(사건 없음)으로 두기」: 일정으로 남기고 다음 동기화부터 수동 확인 창에 올리지 않는다
  const markCalendarEventAsConsult = useCallback(async (calendarItem) => {
    const rec = consultFromEvent(calendarItem?.event || calendarItem);
    if (!user || !rec) throw new Error("일정 id가 없어 상담 일정으로 둘 수 없습니다.");
    const patch = consultPatch(consultations, [rec], { source: "manual" });
    if (!Object.keys(patch).length) return;
    await setDoc(doc(db, "users", user.uid, "meta", "consultations"), { items: patch, updatedAt: new Date().toISOString() }, { merge: true });
  }, [user, consultations]);

  // 상담 일정의 상담 메모·연결 사건 칸만 고친다(다른 칸과 다른 상담은 그대로)
  const updateConsultFields = useCallback(async (id, fields) => {
    if (!user || !id) throw new Error("로그인이 필요합니다.");
    const args = Object.entries(fields).flatMap(([k, v]) => [new FieldPath("items", id, k), v]);
    await updateDoc(doc(db, "users", user.uid, "meta", "consultations"), ...args,
      new FieldPath("items", id, "updatedAt"), new Date().toISOString());
  }, [user]);
  const saveConsultMemo = useCallback((id, memo) => updateConsultFields(id, { memo }), [updateConsultFields]);

  // 업무일지 「사건 만들기」: 상담 일정으로 새 사건 초안을 만들어 사건 등록 창을 연다.
  // 저장하면 상담 일정에 그 사건을 연결한다(창을 닫으면 아무것도 바뀌지 않음).
  const createCaseFromConsult = useCallback((consult) => {
    const nc = buildCaseFromConsult(consult, {
      baseCase: emptyCase(), today: todayStr,
      makeId: () => Date.now() + Math.floor(Math.random() * 10000),
      mergeEvent: mergeCalendarEventIntoCase,
    });
    setEditCase({ ...nc, _isNew: true, _fromConsultId: consult.id });
    setShowForm(true);
  }, []);

  // ── Google Tasks 동기화 ────────────────────────────────────────────────────
  const syncTasks = useCallback(async () => {
    setTaskSyncing(true); setTaskResult(null);
    try {
      let token = googleToken;
      let tasks = token ? await fetchWorkTasks(token) : null;
      if (tasks === null) {
        token = await refreshGoogleToken();
        if (!token) { setTaskResult({ error: "Google 인증이 필요합니다." }); return; }
        tasks = await fetchWorkTasks(token);
      }
      if (tasks === null) { setTaskResult({ error: "Google Tasks 데이터를 가져올 수 없습니다." }); return; }

      // 영구 무시 목록·앱에서 지운 Google 할 일 기록 로드 (기기 간 공유)
      let ignoredIds = new Set();
      let deletedTasks = [];
      try {
        const snap = await getDoc(doc(db, "users", user.uid, "meta", "taskSync"));
        if (snap.exists()) {
          ignoredIds = new Set(snap.data().ignoredTaskIds || []);
          deletedTasks = snap.data().deletedTasks || [];
        }
      } catch (e) { console.warn("무시 목록 로드 실패", e); }
      // 앱에서 지운 Google 할 일은 다시 가져오지 않는다 (Google 쪽에서 기한을 바꾸면 다시 가져온다)
      const linkedIds = linkedTaskIds(cases, standaloneTodos);
      const liveTasks = tasks.filter(task => !isHiddenGoogleTask(task, deletedTasks, linkedIds));

      let tasksForCaseMatching = liveTasks;
      let standaloneAddedCount = 0;
      let standaloneUpdatedCount = 0;
      const standaloneTaskIds = new Set((standaloneTodos || []).map(t => t.calendarTaskId).filter(Boolean));
      if (standaloneTaskIds.size > 0) {
        let nextStandaloneTodos = standaloneTodos;
        for (const task of liveTasks) {
          if (!task.id || !standaloneTaskIds.has(task.id)) continue;
          const merged = mergeGoogleTaskIntoStandaloneTodos(nextStandaloneTodos, task);
          nextStandaloneTodos = merged.todos;
          if (merged.added) standaloneAddedCount++;
          if (merged.updated) standaloneUpdatedCount++;
        }
        if (standaloneAddedCount || standaloneUpdatedCount) {
          saveStandaloneTodos({ todos: nextStandaloneTodos }, { todos: standaloneTodos });
        }
        tasksForCaseMatching = liveTasks.filter(task => !standaloneTaskIds.has(task.id));
      }

      const { matched, unmatched } = matchTasksToCases(tasksForCaseMatching, cases);

      // 미매칭 중 (1) 이미 완료된 할일, (2) 영구 무시한 할일 제외
      const visibleUnmatched = unmatched.filter(({ task }) =>
        task.status !== "completed" && !ignoredIds.has(task.id));

      // 자동 매칭된 항목을 사건 할 일로 추가/갱신 (Google Tasks notes 포함)
      let addedCount = 0;
      let updatedCount = 0;
      const updatedCases = new Map();
      for (const { task, caseObj } of matched) {
        const ref = updatedCases.get(caseObj.id) || caseObj;
        const merged = mergeTaskIntoCaseTodos(ref, task);
        if (merged.added) addedCount++;
        if (merged.updated) updatedCount++;
        // 바뀐 것이 없으면 저장하지 않는다 (매번 연결된 사건 전체를 다시 저장하던 문제)
        if (merged.added || merged.updated) updatedCases.set(caseObj.id, merged.caseObj);
      }
      const taskBaseById = new Map(cases.map(c => [c.id, c]));
      for (const [id, uc] of updatedCases) saveCase(uc, { base: taskBaseById.get(id) || null, select: false });

      // 미매칭 태스크 모달 표시 (완료·무시 제외분만)
      if (visibleUnmatched.length > 0) {
        setUnmatchedTasks(visibleUnmatched);
      }

      setTaskResult({
        added: addedCount + standaloneAddedCount,
        updated: updatedCount + standaloneUpdatedCount,
        unmatched: visibleUnmatched.length,
        total: tasks.length,
      });
      setTimeout(() => setTaskResult(null), 4000);
    } catch (e) {
      setTaskResult({ error: e.message });
    } finally { setTaskSyncing(false); }
  }, [googleToken, cases, standaloneTodos, user, saveCase, saveStandaloneTodos, refreshGoogleToken]);

  // 미매칭 할일 영구 무시 (다음 동기화부터 숨김, 기기 간 공유)
  const ignoreUnmatchedTask = useCallback(async (taskId) => {
    if (!user || !taskId) return;
    try {
      await setDoc(doc(db, "users", user.uid, "meta", "taskSync"),
        { ignoredTaskIds: arrayUnion(taskId) }, { merge: true });
    } catch (e) { console.warn("할일 무시 저장 실패", e); }
  }, [user]);

  // 미매칭 태스크를 특정 사건에 수동 추가 (추가 후엔 다시 안 뜨도록 무시 목록에도 등록)
  const addUnmatchedTaskToCase = useCallback(async (task, caseObj) => {
    const merged = mergeTaskIntoCaseTodos({ ...caseObj, todos: [...(caseObj.todos || [])] }, task);
    saveCase(merged.caseObj, { base: caseObj });
    await ignoreUnmatchedTask(task.id);
  }, [saveCase, ignoreUnmatchedTask]);

  // 미매칭 태스크를 사건과 연결하지 않는 일반 할 일로 추가
  const addUnmatchedTaskToStandalone = useCallback(async (task) => {
    const merged = mergeGoogleTaskIntoStandaloneTodos(standaloneTodos, task);
    saveStandaloneTodos({ todos: merged.todos }, { todos: standaloneTodos });
    await ignoreUnmatchedTask(task.id);
  }, [standaloneTodos, saveStandaloneTodos, ignoreUnmatchedTask]);

  // ── 할일 → 구글 캘린더 쓰기 (전용 '업무 할일' 캘린더, 단방향) ──────────────
  const taskCalIdRef = useRef(null);
  const pushTaskToCalendar = useCallback(async ({ eventId, title, details, date, time }) => {
    let token = googleToken;
    if (!token) {
      token = await refreshGoogleToken();
      if (!token) throw new Error("Google 인증이 필요합니다.");
    }
    const run = async (tk) => {
      if (!taskCalIdRef.current) taskCalIdRef.current = await ensureTaskCalendar(tk);
      return upsertTaskEvent(tk, taskCalIdRef.current, { eventId, title, details, date, time });
    };
    try {
      return await run(token);
    } catch (e) {
      if (e instanceof CalendarAuthError) {
        const nt = await refreshGoogleToken();
        if (!nt) throw new Error("Google 인증 실패. 다시 로그인하세요.");
        taskCalIdRef.current = null;
        return await run(nt);
      }
      throw e;
    }
  }, [googleToken, refreshGoogleToken]);

  useEffect(() => {
    // 자동 동기화는 서버 판본을 받은 뒤에만 시작한다 (오래된 기기 캐시로 계산해 저장하지 않도록)
    if (!user || !googleToken || !casesSynced || cases.length === 0 || calSyncing || autoCalendarSyncStarted.current) return;
    autoCalendarSyncStarted.current = true;
    syncCalendar();
  }, [user, googleToken, casesSynced, cases.length, calSyncing, syncCalendar]);

  useEffect(() => {
    if (!user || !googleToken || !casesSynced || !overdueOnceSettled || cases.length === 0 || taskSyncing || autoTaskSyncStarted.current) return;
    autoTaskSyncStarted.current = true;
    syncTasks();
  }, [user, googleToken, casesSynced, overdueOnceSettled, cases.length, taskSyncing, syncTasks]);

  const runMigration = useCallback(async () => {
    if (!user) return;
    let token = googleToken;
    if (!token) {
      token = await refreshGoogleToken();
      if (!token) { alert("Google 인증이 필요합니다."); return; }
    }
    if (!window.confirm("구글 시트 '사건진행부'에서 민사/형사 사건을 가져옵니다.\n이미 앱에 있는 사건은 건드리지 않고, 없는 사건만 새로 추가합니다. 진행하시겠습니까?")) return;
    const report = (result) => alert(`시트의 민사 ${result.civil}건, 형사 ${result.criminal}건 중 새 사건 ${result.added}건을 추가했습니다. (이미 있는 사건 ${result.skipped}건은 그대로 둠)`);
    try {
      report(await migrateLegacyData(user.uid, token));
    } catch (e) {
      if (e.message.includes("인증") || e.message.includes("401")) {
        const newToken = await refreshGoogleToken();
        if (newToken) {
          report(await migrateLegacyData(user.uid, newToken));
        } else { alert("Google 인증 실패. 로그아웃 후 다시 로그인하세요."); }
      } else {
        alert("가져오기 오류: " + e.message);
      }
    }
  }, [user, googleToken, refreshGoogleToken]);

  // 내보내기·복원 전 백업·복원에 쓴 파일 주소를 기억해 둔다 (복원 창의 '최근 파일' 목록, 기기 간 공유)
  const recordRestoreSource = useCallback(async ({ url, title, kind }) => {
    if (!user || !url) return;
    try {
      await setDoc(doc(db, "users", user.uid, "meta", "exports"), {
        items: arrayUnion({ url, title: title || "", kind, at: new Date().toISOString(), ...(kind === "source" ? {} : { fromServer: true }) }),
      }, { merge: true });
    } catch (e) { console.warn("[복원] 파일 목록 기록 실패", e); }
  }, [user]);

  // 업무일지 구독 → 오늘 기준 미완료 오늘·내일 할 일
  useEffect(() => {
    if (demoMode) { setJournalEntries({}); setJournalServerSeen(true); return undefined; }
    setJournalServerSeen(false);
    if (!user) { setJournalEntries({}); return undefined; }
    return subscribeJournal(user.uid, (map, meta) => {
      setJournalEntries(map);
      if (!meta?.fromCache) setJournalServerSeen(true);
    });
  }, [user, demoMode]);
  const journalTasks = useMemo(() => journalPendingTasks(journalEntries, journalTodayKey()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [journalEntries, dayChanged]);

  // ── PC 로컬 브리지(바탕화면 포스트잇 · CLI) 실시간 동기화 ──────────────────
  // 127.0.0.1:18765 로컬 브리지가 켜져 있을 때만 조용히 연결되며, 없는 환경에서는 아무 오류 없이 건너뛴다.
  const applyWidgetActions = useCallback(async (actions) => {
    if (!user || !casesSynced || !Array.isArray(actions) || actions.length === 0) return;
    const nowToday = localDateStr(new Date());
    const dateKey = journalTodayKey();
    const ackIds = [];

    const mutateJournalList = async (listField, updater) => {
      const ref = doc(db, "users", user.uid, "journal", dateKey);
      const entriesSnap = journalEntriesRef.current || {};
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists() ? snap.data() : {};
        const rawArr = snap.exists() && existing[listField]
          ? parseJsonArray(existing[listField])
          : listField === "todayTasks"
            ? dropResurrectedTodayTasks(entriesSnap, dateKey, carryForwardTasks(entriesSnap, dateKey)).items
            : [];
        const { nextArr, completedItem } = updater(rawArr);
        const patch = { ...existing, [listField]: JSON.stringify(nextArr), _savedAt: new Date().toISOString() };
        if (completedItem && listField === "todayTasks") {
          const prevDone = parseJsonArray(existing.todayTaskCompletions);
          const rec = createTaskCompletion(completedItem);
          if (rec) patch.todayTaskCompletions = JSON.stringify([...prevDone, rec]);
        }
        tx.set(ref, patch, { merge: true });
      });
    };

    for (const act of actions) {
      if (!act || !act.id || processedWidgetActionIdsRef.current.has(act.id)) continue;
      processedWidgetActionIdsRef.current.add(act.id);
      try {
        if (act.actionType === "toggleCaseTodo") {
          const target = casesRef.current.find((c) => c.id === act.caseId);
          const todo = target?.todos?.find((t) => String(t.id) === String(act.todoId));
          if (target && todo && !todo.done) {
            const next = isBriefDraftingTodo(todo.text)
              ? moveTodoToBrief(target, todo.id, nowToday).caseObj
              : markTodoDone(target, todo.id, nowToday);
            saveCase(next, { base: target, select: false });
          }
        } else if (act.actionType === "toggleStandaloneTodo") {
          const nextTodos = standaloneTodosRef.current.map((t) =>
            String(t.id) === String(act.todoId) ? { ...t, done: true, completedDate: nowToday } : t,
          );
          saveStandaloneTodos({ todos: nextTodos }, { todos: standaloneTodosRef.current });
        } else if (act.actionType === "toggleJournalTodo") {
          const listField = act.journalList === "tomorrow" ? "tomorrowTasks" : "todayTasks";
          await mutateJournalList(listField, (arr) => {
            let completedItem = null;
            const nextArr = arr.map((it) => {
              if (it && String(it.id) === String(act.rawId)) {
                completedItem = it;
                return { ...it, done: true };
              }
              return it;
            });
            return { nextArr, completedItem };
          });
        } else if ((act.actionType === "addSmartTodo" || act.actionType === "addStandaloneTodo") && String(act.text || "").trim()) {
          const cleanText = String(act.text).trim();
          const due = act.dueDate || nowToday;
          const matched = act.caseId
            ? casesRef.current.find((c) => c.id === act.caseId)
            : (act.actionType === "addSmartTodo" ? matchCaseForQuickTodo(cleanText, casesRef.current) : null);
          if (matched) {
            const newTodo = {
              id: Date.now() + Math.floor(Math.random() * 1000),
              text: cleanText,
              details: "",
              priority: act.priority === "높음" ? "높음" : "보통",
              dueDate: due,
              done: false,
            };
            saveCase({ ...matched, todos: [...(matched.todos || []), newTodo] }, { base: matched, select: false });
          } else {
            // 사건 매칭이 안 되면 숨겨진 일반 할 일 대신 업무일지 '오늘 할 일'로 직행
            await mutateJournalList("todayTasks", (arr) => {
              const item = normalizeTaskItem({ text: cleanText, dueDate: due, done: false, createdAt: new Date().toISOString() }, "today");
              return { nextArr: item ? [...arr, item] : arr, completedItem: null };
            });
          }
        } else if (act.actionType === "editTodo" && String(act.text || "").trim()) {
          const cleanText = String(act.text).trim();
          const nextDue = act.dueDate !== undefined ? String(act.dueDate || "").trim() : undefined;
          if (act.source === "case") {
            const target = casesRef.current.find((c) => c.id === act.caseId);
            if (target) {
              const nextTodos = (target.todos || []).map((t) =>
                String(t.id) === String(act.todoId) ? { ...t, text: cleanText, ...(nextDue !== undefined ? { dueDate: nextDue } : {}) } : t,
              );
              saveCase({ ...target, todos: nextTodos }, { base: target, select: false });
            }
          } else if (act.source === "standalone") {
            const nextTodos = standaloneTodosRef.current.map((t) =>
              String(t.id) === String(act.todoId) ? { ...t, text: cleanText, ...(nextDue !== undefined ? { dueDate: nextDue } : {}) } : t,
            );
            saveStandaloneTodos({ todos: nextTodos }, { todos: standaloneTodosRef.current });
          } else if (act.source === "journal") {
            const listField = act.journalList === "tomorrow" ? "tomorrowTasks" : "todayTasks";
            await mutateJournalList(listField, (arr) => ({
              nextArr: arr.map((it) =>
                it && String(it.id) === String(act.rawId) ? { ...it, text: cleanText, ...(nextDue !== undefined ? { dueDate: nextDue } : {}) } : it,
              ),
              completedItem: null,
            }));
          }
        } else if (act.actionType === "deleteTodo") {
          if (act.source === "case") {
            const target = casesRef.current.find((c) => c.id === act.caseId);
            if (target) {
              const nextTodos = (target.todos || []).filter((t) => String(t.id) !== String(act.todoId));
              saveCase({ ...target, todos: nextTodos }, { base: target, select: false });
            }
          } else if (act.source === "standalone") {
            const nextTodos = standaloneTodosRef.current.filter((t) => String(t.id) !== String(act.todoId));
            saveStandaloneTodos({ todos: nextTodos }, { todos: standaloneTodosRef.current });
          } else if (act.source === "journal") {
            const listField = act.journalList === "tomorrow" ? "tomorrowTasks" : "todayTasks";
            await mutateJournalList(listField, (arr) => {
              let removed = null;
              const nextArr = arr.filter((it) => {
                if (it && String(it.id) === String(act.rawId)) {
                  removed = it;
                  return false;
                }
                return true;
              });
              return { nextArr, completedItem: removed };
            });
          }
        } else if (act.actionType === "submitBrief") {
          quickSubmitBrief(act.caseId, act.briefId, act.date || nowToday);
        }
        ackIds.push(act.id);
      } catch (e) {
        console.warn("[로컬 브리지] 위젯 작업 반영 오류:", e);
      }
    }
    if (ackIds.length > 0) ackBridgeActions(ackIds);
  }, [user, casesSynced, saveCase, saveStandaloneTodos, quickSubmitBrief]);

  useEffect(() => {
    if (demoMode || !user || !casesSynced) return undefined;
    const timer = setTimeout(() => {
      const snap = buildBridgeSnapshot({ cases, standaloneTodos, journalTasks, today: localDateStr(new Date()) });
      pushBridgeSnapshot(snap).then((res) => {
        if (res?.ok) setBridgeConnected(true);
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [demoMode, user, casesSynced, cases, standaloneTodos, journalTasks]);

  useEffect(() => {
    if (demoMode || !user || !casesSynced) return undefined;
    let alive = true;
    const loop = async () => {
      while (alive) {
        const data = await pollBridgeInbox({ wait: true });
        if (!alive) break;
        if (!data) {
          setBridgeConnected(false);
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        setBridgeConnected(true);
        setBridgeBatches(Array.isArray(data.outboxBatches) ? data.outboxBatches : []);
        if (Array.isArray(data.widgetActions) && data.widgetActions.length > 0) {
          await applyWidgetActions(data.widgetActions);
        }
      }
    };
    loop();
    return () => { alive = false; };
  }, [demoMode, user, casesSynced, applyWidgetActions]);

  // 내보내기 기록 구독 → 마지막 백업 N일 전
  useEffect(() => {
    if (demoMode || !user) { setExportItems([]); return undefined; }
    return onSnapshot(doc(db, "users", user.uid, "meta", "exports"),
      (snap) => setExportItems(snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : []),
      (e) => console.warn("[백업] 내보내기 기록 구독 오류", e));
  }, [demoMode, user]);
  const backupInfo = useMemo(() => lastBackupInfo(exportItems, Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exportItems, dayChanged]);
  const todayKeyKst = localDateStr(new Date());
  const showBackupNotice = !demoMode && !!user && casesSynced && backupInfo.stale && backupNoticeHiddenOn !== todayKeyKst;
  const hideBackupNoticeToday = useCallback(() => {
    const k = localDateStr(new Date());
    setBackupNoticeHiddenOn(k);
    try { localStorage.setItem("caseManager.backupNoticeHiddenOn", k); } catch { /* 이 기기에서만 숨김 */ }
  }, []);

  const loadRecentSources = useCallback(async () => {
    if (!user) return [];
    const snap = await getDoc(doc(db, "users", user.uid, "meta", "exports"));
    return recentSourceList(snap.exists() ? snap.data().items : []);
  }, [user]);

  const runExport = useCallback(async () => {
    if (!user || cases.length === 0) return;
    let token = googleToken;
    if (!token) {
      token = await refreshGoogleToken();
      if (!token) { alert("Google 인증이 필요합니다."); return; }
    }
    try {
      // 서버 판본 전체를 읽어, 사람이 읽는 시트와 '복원용 원본'(숨김 시트)을 함께 만든다.
      // 백업은 서버 데이터로만 만든다 — 서버에 닿지 못하면 기기 캐시(옛 사본일 수 있음)로 만들지 않고 멈춘다.
      let all;
      try {
        all = await Promise.race([
          collectAllUserData(user.uid, { requireServer: true }),
          new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("서버 응답 없음(20초)"), { code: "timeout" })), 20000)),
        ]);
      } catch (e) {
        alert(`서버에 연결되지 않아 내보내기(백업)를 하지 않았습니다. 백업은 서버 데이터로만 만듭니다. 연결된 뒤 다시 시도해 주세요.\n(${e.code || e.message})`);
        return;
      }
      const exportCases = all.cases.map(c => normalizeCaseDoc(c, todayStr));
      const exportTitle = `사건관리 내보내기 ${new Date().toLocaleDateString("ko-KR")}`;
      const options = { title: exportTitle, raw: { data: all, info: { fromServer: all.fromServer, appBuild: __BUILD_TIME__ } } };
      let url = await exportToGoogleSheet(token, exportCases, all.journal, options);
      if (!url) {
        // 기존 토큰에 쓰기 권한 없음 → 새 권한으로 재인증
        provider.setCustomParameters({ prompt: "consent" });
        token = await refreshGoogleToken();
        provider.setCustomParameters({});
        if (!token) { alert("Google 인증 실패."); return; }
        url = await exportToGoogleSheet(token, exportCases, all.journal, options);
      }
      if (url) recordRestoreSource({ url, title: exportTitle, kind: "export" });
      if (url) openSpreadsheetUrl(url);
      else alert("내보내기 실패. 로그아웃 후 다시 로그인해주세요.");
    } catch (e) {
      alert("내보내기 오류: " + e.message);
    }
  }, [user, cases, googleToken, refreshGoogleToken, recordRestoreSource]);

  // ── 데이터 복원 ────────────────────────────────────────────────────────────
  // Google 토큰이 필요한 작업: 없거나 만료되면 한 번 다시 로그인해 이어서 한다
  const withGoogleToken = useCallback(async (fn) => {
    let token = googleToken || await refreshGoogleToken();
    if (!token) throw new Error("Google 인증이 필요합니다.");
    try {
      return await fn(token);
    } catch (e) {
      if (!e?.authError) throw e;
      token = await refreshGoogleToken();
      if (!token) throw new Error("Google 인증이 필요합니다.");
      return fn(token);
    }
  }, [googleToken, refreshGoogleToken]);

  const readServerSnapshot = useCallback(async () => {
    try {
      const all = await collectAllUserData(user.uid, { requireServer: true });
      return { ...all, cases: all.cases.map((c) => normalizeCaseDoc(c, todayStr)) };
    } catch (e) {
      throw new Error(`서버에서 지금 데이터를 읽지 못했습니다(${e?.code || e?.message || e}). 서버에 연결되어 있어야 복원할 수 있습니다.`);
    }
  }, [user]);

  // 지난 시점(한국시간 날짜·시각)의 서버 데이터와 지금을 비교한다 (Firestore 과거 판본 조회)
  const analyzeRestoreAt = useCallback(async (dateStr, timeStr, { includeCrossCheck = true } = {}) => {
    if (!user) throw new Error("로그인이 필요합니다.");
    const readTime = kstToReadTime(dateStr, timeStr);
    if (!readTime) throw new Error("날짜와 시각을 확인해 주세요.");
    if (Date.parse(readTime) >= Date.now() - 60000) throw new Error("지난 시각을 골라 주세요(지금보다 1분 이상 앞선 시각).");
    const idToken = await user.getIdToken();
    const snapshot = await readUserSnapshotAt({ projectId: firebaseProjectId, uid: user.uid, idToken, readTime });
    const current = await readServerSnapshot();
    const plan = buildRestorePlan(
      { ...snapshot, cases: snapshot.cases.map((c) => normalizeCaseDoc(c, todayStr)) },
      { cases: current.cases, journal: current.journal },
      { ignoreTitles: SAMPLE_CASES.map((c) => c.title), includeCrossCheck },
    );
    const [y, m, d] = dateStr.split("-").map(Number);
    return { plan, label: `${y}. ${m}. ${d}. ${timeStr} 시점`, kind: "pitr" };
  }, [user, readServerSnapshot]);

  // 내보내기 파일(주소)과 지금 서버 데이터를 비교해 복원 후보를 만든다. 주소가 없으면 업무일지 기록만 대조.
  const analyzeRestore = useCallback(async (input, { includeCrossCheck = true } = {}) => {
    if (!user) throw new Error("로그인이 필요합니다.");
    let source = null;
    if (String(input || "").trim()) {
      const id = spreadsheetIdFromInput(input);
      if (!id) throw new Error("구글 시트 주소(https://docs.google.com/spreadsheets/d/…)를 확인해 주세요.");
      source = await withGoogleToken((token) => readRestoreSource(token, id));
      try { localStorage.setItem("restoreSourceUrl", sheetUrlFromId(id)); } catch { /* 저장 못 해도 진행 */ }
      recordRestoreSource({ url: sheetUrlFromId(id), title: source.fileTitle, kind: "source" });
    }
    const current = await readServerSnapshot();
    const snapshot = source ? source.snapshot : { source: "none", cases: [], journal: {} };
    const plan = buildRestorePlan(snapshot, { cases: current.cases, journal: current.journal }, {
      ignoreTitles: SAMPLE_CASES.map((c) => c.title),
      includeCrossCheck: !source || includeCrossCheck,
    });
    return { plan, label: source ? source.fileTitle : "업무일지 기록", kind: source ? source.kind : "journal" };
  }, [user, withGoogleToken, readServerSnapshot, recordRestoreSource]);

  // 고른 후보를 적용: ① 지금 데이터 전체를 백업 파일로 저장(실패하면 중단) ② 사건마다 고른 항목만 서버 최신 문서에 얹음
  // ③ 없어진 날짜의 업무일지만 새로 씀 ④ 되돌리기용 기록을 남김
  const applyRestore = useCallback(async (bundle, selectedIds, targetFor = {}) => {
    if (!user) throw new Error("로그인이 필요합니다.");
    const stamp = new Date();
    const at = stamp.toISOString();
    const all = await readServerSnapshot();
    const backupTitle = `사건관리 복원 전 백업 ${stamp.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}`;
    let backupUrl = null;
    try {
      backupUrl = await withGoogleToken(async (token) => {
        const url = await exportToGoogleSheet(token, all.cases, all.journal, {
          raw: { data: all, info: { fromServer: true, appBuild: __BUILD_TIME__ } },
          title: backupTitle,
        });
        if (!url) throw Object.assign(new Error("Google 시트 권한이 필요합니다."), { authError: true });
        return url;
      });
    } catch (e) {
      throw new Error(`복원 전 백업을 만들지 못해 복원을 멈췄습니다: ${e.message || e}`);
    }
    recordRestoreSource({ url: backupUrl, title: backupTitle, kind: "backup" });

    let seq = Date.now();
    const { changes, journal } = applyPlanSelection(bundle.plan, selectedIds, all.cases, {
      makeId: () => ++seq, now: at, label: bundle.label, emptyCase, targetFor,
    });
    // 저장은 대기열이 서버 최신 문서에 얹는다. 연결이 끊겨 오래 걸리면 1분 뒤에는 결과를 먼저 보여 준다(대기열이 이어서 저장).
    const withTimeout = (work) => Promise.race([work, new Promise((res) => setTimeout(() => res("pending"), 60000))]);
    const results = await Promise.allSettled(changes.map((ch) => withTimeout(saveCase(ch.next, { base: ch.base, select: false }))));
    const failed = results.filter((r) => r.status === "rejected" || r.value === "missing").length;

    let journalCount = 0;
    for (const j of journal) {
      const ref = doc(db, "users", user.uid, "journal", j.date);
      const written = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) return false; // 그 사이 생긴 일지는 건드리지 않는다
        tx.set(ref, { ...j.entry, _savedAt: at });
        return true;
      });
      if (written) journalCount++;
    }

    const okChanges = changes.filter((_, i) => results[i].status === "fulfilled" && results[i].value !== "missing");
    await setDoc(doc(db, "users", user.uid, "meta", "restoreLog"), {
      entries: arrayUnion({ at, source: bundle.label, backupUrl, cases: okChanges.map((c) => c.log), journalDates: journal.map((j) => j.date) }),
    }, { merge: true });

    const added = okChanges.reduce((n, c) => n + Object.values(c.log.added).reduce((m, ids) => m + ids.length, 0), 0);
    const status = okChanges.reduce((n, c) => n + c.log.status.length + Object.keys(c.log.info).length, 0);
    return { backupUrl, cases: okChanges.length, added, status, created: okChanges.filter((c) => c.created).length, journal: journalCount, failed };
  }, [user, readServerSnapshot, withGoogleToken, saveCase, recordRestoreSource]);

  const readRestoreLog = useCallback(async () => {
    const snap = await getDocFromServer(doc(db, "users", user.uid, "meta", "restoreLog"));
    const data = snap.exists() ? snap.data() : {};
    const undone = new Set(data.undone || []);
    const entries = (data.entries || []).filter((e) => e && !undone.has(e.at));
    return entries.sort((a, b) => String(a.at).localeCompare(String(b.at))).pop() || null;
  }, [user]);

  const loadLastRestore = useCallback(async () => {
    if (!user) return null;
    const last = await readRestoreLog();
    return last ? { at: last.at, source: last.source, caseCount: (last.cases || []).length, journalCount: (last.journalDates || []).length } : null;
  }, [user, readRestoreLog]);

  // 마지막 복원 되돌리기: 복원으로 더한 항목만 빼고, 바꾼 상태는 그 뒤 손대지 않은 것만 되돌린다.
  const undoLastRestore = useCallback(async () => {
    if (!user) throw new Error("로그인이 필요합니다.");
    const last = await readRestoreLog();
    if (!last) return null;
    const all = await readServerSnapshot();
    const byId = new Map(all.cases.map((c) => [c.id, c]));
    let cases = 0;
    let skipped = 0;
    for (const log of last.cases || []) {
      const cur = byId.get(log.caseId);
      if (!cur) continue;
      if (log.created) {
        // 복원으로 만든 사건: 그 뒤 새 항목을 더하지 않았을 때만 지운다
        const untouched = RESTORE_FIELDS.every((f) => (cur[f] || []).every((it) => (log.added?.[f] || []).map(String).includes(String(it?.id))));
        if (!untouched) { skipped++; continue; }
        if (writerRef.current) writerRef.current.dropCase(cur.id);
        await deleteDoc(doc(db, "users", user.uid, "cases", cur.id));
        cases++;
        continue;
      }
      saveCase(revertRestoreForCase(cur, log), { base: cur, select: false });
      cases++;
    }
    let journal = 0;
    for (const date of last.journalDates || []) {
      const ref = doc(db, "users", user.uid, "journal", date);
      const removed = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        // 복원한 뒤 다시 저장한 일지는 지우지 않는다
        if (!snap.exists() || snap.data()?._savedAt !== last.at) return false;
        tx.delete(ref);
        return true;
      });
      if (removed) journal++; else skipped++;
    }
    await setDoc(doc(db, "users", user.uid, "meta", "restoreLog"), { undone: arrayUnion(last.at) }, { merge: true });
    return { cases, journal, skipped };
  }, [user, readRestoreLog, readServerSnapshot, saveCase]);

  const openRestore = useCallback((input = "") => {
    let fallback = "";
    try { fallback = localStorage.getItem("restoreSourceUrl") || ""; } catch { fallback = ""; }
    setRestoreDefaultInput(input || fallback);
    setShowRestore(true);
  }, []);

  // ?restore= 링크로 열었으면, 서버 데이터를 받은 뒤 복원 창을 그 파일로 채워 연다 (주소창에서는 바로 지운다)
  useEffect(() => {
    if (!restoreLink) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("restore")) {
        url.searchParams.delete("restore");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch { /* 주소 정리 실패는 무시 */ }
    if (!user || !casesSynced) return;
    openRestore(restoreLink);
    setRestoreLink("");
  }, [restoreLink, user, casesSynced, openRestore]);

  // 자정을 넘기면 D-day·'오늘' 기준이 앱을 연 날짜에 머물러 있으므로 새로고침을 권한다
  useEffect(() => {
    const check = () => { if (localDateStr(new Date()) !== todayStr) setDayChanged(true); };
    const timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);

  const handleToken = useCallback((t) => {
    sessionStorage.setItem("googleToken", t); setGoogleToken(t);
  }, []);

  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-900">
        <div className="text-slate-400 text-sm">로딩 중...</div>
      </div>
    );
  }

  if (!user) return <LoginScreen onToken={handleToken} />;

  const handleLogout = () => {
    if (activeView === "journal" && !confirmLeaveJournal()) return;
    if ((writerRef.current?.state().pending || 0) > 0 && !window.confirm("서버에 아직 보내지 못한 사건 저장이 있습니다. 이 기기에 보관되어 다시 로그인하면 이어서 보냅니다. 로그아웃할까요?")) return;
    sessionStorage.removeItem("googleToken");
    setGoogleToken(null);
    signOut(auth);
  };

  const navHighlight = activeView === "caseDetail" ? "cases" : activeView;

  return (
    <>
      <style>{`
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', -apple-system, sans-serif; background: #F5F7FA; color: #0F172A; }
        .input { border: 1px solid #E2E8F0; border-radius: 8px; padding: 6px 10px; font-size: 13px;
          color: #1E293B; background: white; outline: none; width: 100%; }
        .input:focus { border-color: #182B49; box-shadow: 0 0 0 2px rgba(24,43,73,0.12); }
        .input-sm { border: 1px solid #E2E8F0; border-radius: 6px; padding: 5px 8px; font-size: 12px;
          color: #1E293B; background: white; outline: none; width: 100%; }
        .input-sm:focus { border-color: #182B49; box-shadow: 0 0 0 2px rgba(24,43,73,0.10); }
        .btn-primary { background: #182B49; color: white; border: none; border-radius: 8px;
          padding: 7px 14px; font-size: 13px; cursor: pointer; font-weight: 600; transition: background 0.15s; }
        .btn-primary:hover { background: #1E3A5F; }
        .btn-primary:disabled { background: #94A3B8; cursor: not-allowed; }
        .btn-ghost { background: white; color: #475569; border: 1px solid #E2E8F0; border-radius: 8px;
          padding: 7px 14px; font-size: 13px; cursor: pointer; transition: all 0.15s; }
        .btn-ghost:hover { background: #F8FAFC; border-color: #CBD5E1; color: #0F172A; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: #CBD5E1; border-radius: 3px; }
      `}</style>

      <div className="flex h-[100dvh] overflow-hidden" style={{ background: "#F5F7FA", minHeight: "100vh" }}>
        {/* 좌측 고정 네이비 사이드바 */}
        <SidebarNav
          activeView={navHighlight}
          onNavigate={navigateView}
          activeCaseCount={statusCounts["진행중"] ?? 0}
          unconfirmedDeadlineCount={unconfirmedDeadlineCount}
          pendingReceiptCount={financeSummary.pendingReceiptCount}
          standaloneTodoCount={standaloneTodos.filter((t) => t && !t.done).length}
          bridgeBatchCount={bridgeBatches.length}
          calSyncing={calSyncing}
          taskSyncing={taskSyncing}
          casesSynced={casesSynced}
          backupInfo={demoMode ? { stale: false, none: false } : backupInfo}
          user={user}
          demoMode={demoMode}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          onOpenSearch={() => setShowSearch(true)}
          onOpenStandaloneTodos={() => setShowStandaloneTodos(true)}
          onSyncCalendar={syncCalendar}
          onSyncTasks={syncTasks}
          onOpenAI={() => setShowAI(true)}
          onOpenClaudeInbox={() => setShowClaudeInbox(true)}
          onRunMigration={runMigration}
          onRunExport={runExport}
          onOpenRestore={() => openRestore()}
          onDownloadBindings={downloadAllBindings}
          onBulkMarkPaid={bulkMarkRetainersPaid}
          onLogout={handleLogout}
        />

        {/* 우측 메인 콘텐츠 영역 */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* 모바일 상단 미니 헤더 */}
          <div className="lg:hidden flex items-center justify-between px-4 py-2.5 bg-white border-b border-slate-200 flex-shrink-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="flex items-center gap-2 text-sm font-bold text-slate-900"
            >
              <span className="text-lg">☰</span>
              <span>법률 업무 통합</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSearch(true)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600"
              >
                🔍
              </button>
              <button
                type="button"
                onClick={() => { setEditCase(null); setShowForm(true); }}
                className="text-xs px-3 py-1.5 rounded-lg text-white font-semibold"
                style={{ background: "#182B49" }}
              >
                + 사건
              </button>
            </div>
          </div>

          {/* 데모 미리보기 배너 */}
          {demoMode && (
            <div className="px-4 py-1.5 text-xs bg-amber-50 border-b border-amber-200 text-amber-900 flex items-center justify-between gap-2 flex-shrink-0">
              <span>
                <strong>로컬 미리보기 모드</strong> (가상 예시 데이터로 동작 중이며 실제 Firestore에는 저장되지 않습니다)
              </span>
              <a href="/case-manager/" className="underline font-semibold flex-shrink-0">
                실제 로그인 모드로 열기
              </a>
            </div>
          )}

          {/* 상태 알림 배너들 */}
          {caseSaveMsg && (
            <div className={`px-4 py-2 text-xs flex items-center justify-between gap-3 flex-shrink-0 ${
              caseSaveMsg.type === "ok" ? "bg-emerald-600 text-white"
              : caseSaveMsg.type === "warn" ? "bg-amber-500 text-white"
              : caseSaveMsg.type === "pending" ? "bg-slate-700 text-white"
              : "bg-red-600 text-white"
            }`}>
              <span className="font-medium break-all">{caseSaveMsg.text}</span>
              <button onClick={() => setCaseSaveMsg(null)} className="flex-shrink-0 text-white/80 hover:text-white text-base leading-none px-1">✕</button>
            </div>
          )}
          {dayChanged && (
            <div className="px-4 py-2 text-xs flex items-center justify-between gap-3 bg-sky-600 text-white flex-shrink-0">
              <span className="font-medium">날짜가 바뀌었습니다. 새로고침하면 D-day와 오늘 기준이 맞춰집니다.</span>
              <button onClick={() => window.location.reload()} className="flex-shrink-0 border border-white/60 rounded px-2 py-0.5 hover:bg-white/10">새로고침</button>
            </div>
          )}
          {cleanupNotice && (
            <div className="px-4 py-2 text-xs bg-slate-700 text-white flex-shrink-0">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="font-medium">기한 지난 미완료 할 일 {(cleanupNotice.items || []).length}건을 정리했습니다.</span>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button onClick={() => setShowCleanupList((v) => !v)} className="border border-white/60 rounded px-2 py-0.5 hover:bg-white/10">
                    {showCleanupList ? "목록 닫기" : "지운 목록"}
                  </button>
                  <button onClick={undoCleanupNotice} disabled={cleanupBusy} className="border border-white/60 rounded px-2 py-0.5 hover:bg-white/10 disabled:opacity-50">
                    {cleanupBusy ? "되살리는 중..." : "되돌리기"}
                  </button>
                  <button onClick={closeCleanupNotice} disabled={cleanupBusy} className="text-white/80 hover:text-white px-1">✕</button>
                </div>
              </div>
              {showCleanupList && (
                <ul className="mt-2 max-h-40 overflow-y-auto text-xs text-slate-200 space-y-0.5">
                  {(cleanupNotice.items || []).map((it, i) => (
                    <li key={i} className="break-words">
                      {it.caseTitle} / {it.todo?.text || "(내용 없음)"} (기한 {fmtDate(it.todo?.dueDate)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {!cleanupNotice && overdueOnceState.phase === "running" && (
            <div className="px-4 py-2 text-xs bg-slate-700 text-white font-medium flex-shrink-0">기한 지난 미완료 할 일을 정리하는 중...</div>
          )}
          {!cleanupNotice && overdueOnceState.phase === "error" && (
            <div className="px-4 py-2 text-xs flex items-center justify-between gap-3 bg-red-600 text-white flex-shrink-0">
              <span className="font-medium break-all">기한 지난 할 일 정리를 하지 못했습니다({overdueOnceState.message}).</span>
              <button onClick={startOverdueOnce} className="flex-shrink-0 border border-white/60 rounded px-2 py-0.5">다시 시도</button>
            </div>
          )}
          {!cleanupNotice && overdueOnceState.phase !== "running" && overdueOnceZero && (
            <div className="px-4 py-2 text-xs flex items-center justify-between gap-3 bg-slate-700 text-white flex-shrink-0">
              <span className="font-medium">기한 지난 할 일 정리: 지울 항목이 없습니다.</span>
              <button onClick={closeCleanupNotice} className="text-white/80 hover:text-white px-1">✕</button>
            </div>
          )}
          {showBackupNotice && (
            <div className="px-4 py-2 text-xs flex items-center justify-between gap-3 bg-rose-600 text-white flex-wrap flex-shrink-0">
              <span className="font-medium">
                ⚠ {backupInfo.none ? "내보내기(백업) 기록이 없습니다." : `${backupAgeLabel(backupInfo)}입니다(${formatBackupDate(backupInfo.at)}).`} 7일이 넘었으니 내보내기로 백업해 두세요.
              </span>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={runExport} className="border border-white/70 rounded px-2 py-0.5 hover:bg-white/10">지금 내보내기</button>
                <button onClick={hideBackupNoticeToday} className="text-white/80 hover:text-white px-1">오늘은 닫기</button>
              </div>
            </div>
          )}
          {writerNotice && (
            <div className={`px-4 py-2 text-xs flex items-center justify-between gap-3 text-white flex-shrink-0 ${writerNotice.tone === "warn" ? "bg-amber-500" : "bg-slate-700"}`}>
              <span className="font-medium break-all">⏱ {writerNotice.text}</span>
              <button onClick={() => writerRef.current?.retryNow()} className="flex-shrink-0 border border-white/60 rounded px-2 py-0.5">지금 다시 시도</button>
            </div>
          )}
          {writerState.error && (
            <div className="px-4 py-2 text-xs flex items-center justify-between gap-3 bg-red-600 text-white flex-shrink-0">
              <span className="font-medium break-all">✗ 사건 저장 실패({writerState.error.code || writerState.error.message}).</span>
              <button onClick={() => writerRef.current?.clearError()} className="text-white/80 hover:text-white px-1">✕</button>
            </div>
          )}
          {calResult && (
            <div className={`text-xs px-4 py-1.5 text-center font-medium flex-shrink-0 ${calResult.error ? "bg-red-500 text-white" : "bg-emerald-600 text-white"}`}>
              {calResult.error || `LBOX ${calResult.total}건 동기화 완료 (기일 ${calResult.hearings}건${calResult.officials ? `, 회의와 공적 일정 ${calResult.officials}건` : ""}${calResult.consults ? `, 상담 ${calResult.consults}건` : ""}${calResult.newCases ? `, 신규사건 ${calResult.newCases}건` : ""}${calResult.memos ? `, 업무메모 ${calResult.memos}건` : ""}${calResult.manual ? `, 수동확인 ${calResult.manual}건` : ""})`}
            </div>
          )}
          {taskResult && (
            <div className={`text-xs px-4 py-1.5 text-center font-medium flex-shrink-0 ${taskResult.error ? "bg-red-500 text-white" : "bg-indigo-600 text-white"}`}>
              {taskResult.error || `구글 할 일 ${taskResult.total}건 동기화 (추가 ${taskResult.added}건${taskResult.updated ? `, 업데이트 ${taskResult.updated}건` : ""}${taskResult.unmatched ? `, 미매칭 ${taskResult.unmatched}건` : ""})`}
            </div>
          )}

          {/* 메인 화면 라우팅 */}
          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {activeView === "dashboard" && (
              <div className="flex-1 overflow-y-auto">
                <DashboardView
                  cases={cases}
                  standaloneTodos={standaloneTodos}
                  journalTasks={journalTasks}
                  officialSchedules={officialSchedules}
                  consultations={consultations}
                  todayDateStr={todayStr}
                  userName={user?.displayName || "김명진 변호사"}
                  onSelectCase={openCase}
                  onOpenNewCase={() => { setEditCase(null); setShowForm(true); }}
                  onNavigate={navigateView}
                  onQuickAddTodo={quickAddDashboardTodo}
                  onToggleTodoDone={toggleDashboardTodoDone}
                  onQuickSubmitBrief={quickSubmitBrief}
                  onConfirmDeadline={confirmDeadlineMemo}
                  onOpenClientNotice={(c, h) => setClientNoticeTarget({ caseObj: c, hearing: h, kind: "hearing_scheduled" })}
                />
              </div>
            )}

            {activeView === "cases" && caseListMode === "table" && (
              <div className="flex-1 overflow-y-auto">
                <CaseListView
                  filtered={filtered}
                  statusFilter={statusFilter}
                  onlyStarred={onlyStarred}
                  typeFilter={typeFilter}
                  caseSort={caseSort}
                  onlyActionable={onlyActionable}
                  onlyCollaboration={onlyCollaboration}
                  search={search}
                  statusCounts={statusCounts}
                  starredCount={starredCount}
                  viewMode={caseListMode}
                  onChangeStatusFilter={setStatusFilter}
                  onToggleOnlyStarred={setOnlyStarred}
                  onChangeTypeFilter={setTypeFilter}
                  onChangeCaseSort={changeCaseSort}
                  onToggleOnlyActionable={() => setOnlyActionable((v) => !v)}
                  onToggleOnlyCollaboration={() => setOnlyCollaboration((v) => !v)}
                  onChangeSearch={setSearch}
                  onChangeViewMode={changeCaseListMode}
                  onSelectCase={openCase}
                  onToggleStar={(c) => saveCase({ ...c, starred: !c.starred }, { base: c, select: false })}
                  onOpenNewCase={() => { setEditCase(null); setShowForm(true); }}
                />
              </div>
            )}

            {activeView === "cases" && caseListMode === "split" && (
              <div className="flex flex-1 min-h-0">
                {/* 분할 보기 좌측 목록 */}
                <div className={`${mobileView === "list" ? "flex" : "hidden"} md:flex w-full md:w-80 flex-shrink-0 bg-white border-r border-slate-200 flex-col`}>
                  <div className="p-3 border-b border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">사건 분할 보기 ({filtered.length})</span>
                      <button
                        type="button"
                        onClick={() => changeCaseListMode("table")}
                        className="text-[11px] px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                      >
                        표 보기로 전환
                      </button>
                    </div>
                    <input
                      className="input"
                      placeholder="사건명, 의뢰인, 사건번호 검색"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="flex gap-1 items-center flex-wrap">
                      <button
                        type="button"
                        onClick={() => { setOnlyStarred(false); setStatusFilter("진행중"); }}
                        className={`text-[11px] px-2 py-0.5 rounded border ${!onlyStarred && statusFilter === "진행중" ? "bg-slate-900 text-white border-slate-900" : "text-slate-500 border-slate-200"}`}
                      >
                        진행중 {statusCounts["진행중"] ?? 0}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setStatusFilter("진행중"); setOnlyStarred(true); }}
                        className={`text-[11px] px-2 py-0.5 rounded border ${onlyStarred ? "bg-amber-500 text-white border-amber-500" : "text-slate-500 border-slate-200"}`}
                      >
                        ★ {starredCount}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setOnlyStarred(false); setStatusFilter("종결"); }}
                        className={`text-[11px] px-2 py-0.5 rounded border ${!onlyStarred && statusFilter === "종결" ? "bg-slate-900 text-white border-slate-900" : "text-slate-500 border-slate-200"}`}
                      >
                        종결 {statusCounts["종결"] ?? 0}
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <select
                        className="input-sm flex-1"
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                      >
                        {TYPES.map((t) => <option key={t} value={t}>{t === "전체" ? "구분 전체" : t}</option>)}
                      </select>
                      <select
                        className="input-sm"
                        style={{ width: "86px" }}
                        value={caseSort}
                        onChange={(e) => changeCaseSort(e.target.value)}
                      >
                        {CASE_SORT_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    {filtered.length === 0 ? (
                      <div className="text-center text-slate-400 text-xs py-10">표시할 사건이 없습니다</div>
                    ) : (
                      filtered.map((c) => (
                        <CaseItem
                          key={c.id}
                          c={c}
                          selected={selectedId === c.id}
                          onClick={() => { setSelectedId(c.id); setActiveTab("overview"); setMobileView("detail"); }}
                        />
                      ))
                    )}
                  </div>
                </div>

                {/* 분할 보기 우측 상세 */}
                <div className={`${mobileView === "detail" ? "flex" : "hidden"} md:flex flex-1 min-w-0 flex-col overflow-hidden`}>
                  <CaseDetailPanel
                    selected={selected}
                    activeTab={activeTab}
                    onChangeTab={setActiveTab}
                    showBackButton={mobileView === "detail"}
                    onBack={() => setMobileView("list")}
                    copiedCaseNo={copiedCaseNo}
                    onCopyCaseNumber={copyCaseNumber}
                    bindingNotice={bindingNotice}
                    onCloseBindingNotice={() => setBindingNotice(null)}
                    onCopyBindingCode={copyBindingCode}
                    onUpdateCase={(next) => saveCase(next, { base: selected })}
                    onEditCase={() => { setEditCase(selected); setShowForm(true); }}
                    onDeleteCase={deleteCase}
                    onOpenCourtSync={() => setShowCourtSync(true)}
                    onOpenClientNotice={(c, h, kind) => setClientNoticeTarget({ caseObj: c, hearing: h, kind: kind || "hearing_scheduled" })}
                    onPushTodo={pushTaskToCalendar}
                  />
                </div>
              </div>
            )}

            {activeView === "caseDetail" && (
              <CaseDetailPanel
                selected={selected}
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                showBackButton
                onBack={() => setActiveView("cases")}
                copiedCaseNo={copiedCaseNo}
                onCopyCaseNumber={copyCaseNumber}
                bindingNotice={bindingNotice}
                onCloseBindingNotice={() => setBindingNotice(null)}
                onCopyBindingCode={copyBindingCode}
                onUpdateCase={(next) => saveCase(next, { base: selected })}
                onEditCase={() => { setEditCase(selected); setShowForm(true); }}
                onDeleteCase={deleteCase}
                onOpenCourtSync={() => setShowCourtSync(true)}
                onOpenClientNotice={(c, h, kind) => setClientNoticeTarget({ caseObj: c, hearing: h, kind: kind || "hearing_scheduled" })}
                onPushTodo={pushTaskToCalendar}
              />
            )}

            {activeView === "calendar" && (
              <div className="flex-1 overflow-y-auto">
                <CalendarView
                  cases={cases}
                  officialSchedules={officialSchedules}
                  consultations={consultations}
                  todayDateStr={todayStr}
                  onSelectCase={openCase}
                  onNavigateJournal={() => navigateView("journal")}
                  onUpdateOfficial={updateOfficialFields}
                  onDismissOfficial={dismissOfficialSchedule}
                />
              </div>
            )}

            {activeView === "finance" && (
              <div className="flex-1 overflow-y-auto">
                <FinanceView
                  cases={cases}
                  todayDateStr={todayStr}
                  onSelectCase={openCase}
                  onUpdateCase={(next, base) => saveCase(next, { base, select: false })}
                />
              </div>
            )}

            {activeView === "journal" && (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
                {demoMode ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-slate-500 p-8 text-center">
                    업무일지는 실제 Google 로그인 모드에서 Firestore와 실시간 동기화됩니다.
                  </div>
                ) : (
                  <JournalApp
                    user={user}
                    cases={cases}
                    onPushTask={pushTaskToCalendar}
                    onUpdateCase={saveCaseFromJournal}
                    onDirtyChange={onJournalDirtyChange}
                    consultations={consultations}
                    officialSchedules={officialSchedules}
                    onSaveConsultMemo={saveConsultMemo}
                    onCreateCaseFromConsult={createCaseFromConsult}
                  />
                )}
              </div>
            )}
          </main>

          {/* 모바일 전용 하단 고정 탭 바 (한 손 조작) */}
          <nav
            aria-label="모바일 하단 메뉴"
            className="lg:hidden flex-shrink-0 bg-white border-t border-slate-200 grid grid-cols-5"
            style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          >
            {[
              { key: "dashboard", label: "홈", icon: "◫", badge: unconfirmedDeadlineCount > 0 ? { text: String(unconfirmedDeadlineCount), tone: "amber" } : null },
              { key: "cases", label: "사건", icon: "▤", badge: null },
              { key: "calendar", label: "캘린더", icon: "▦", badge: null },
              { key: "finance", label: "회계", icon: "₩", badge: financeSummary.pendingReceiptCount > 0 ? { text: String(financeSummary.pendingReceiptCount), tone: "red" } : null },
              { key: "journal", label: "일지", icon: "✎", badge: null },
            ].map((item) => {
              const active = navHighlight === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateView(item.key)}
                  className={`relative flex flex-col items-center justify-center py-2 text-[11px] transition-colors ${
                    active ? "text-slate-900 font-bold" : "text-slate-400 hover:text-slate-700 font-medium"
                  }`}
                >
                  {active && <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full" style={{ background: "#182B49" }} />}
                  <span className="relative text-base leading-none mb-1">
                    {item.icon}
                    {item.badge && (
                      <span
                        className={`absolute -top-1.5 -right-3 text-[9px] font-bold px-1 py-0.2 rounded-full leading-tight ${
                          item.badge.tone === "red" ? "bg-rose-500 text-white" : "bg-amber-400 text-slate-900"
                        }`}
                      >
                        {item.badge.text}
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* 모달들 */}
      {showCourtSync && selected && (
        <CourtSyncModal
          caseObj={selected}
          onApply={(nextCase) => saveCase(nextCase, { base: selected })}
          onClose={() => setShowCourtSync(false)}
        />
      )}
      {clientNoticeTarget && (
        <ClientNoticeModal
          caseObj={clientNoticeTarget.caseObj}
          hearing={clientNoticeTarget.hearing}
          initialKind={clientNoticeTarget.kind}
          onClose={() => setClientNoticeTarget(null)}
        />
      )}
      {showSearch && (
        <GlobalSearch
          cases={cases}
          standaloneTodos={standaloneTodos}
          onClose={() => setShowSearch(false)}
          onOpenStandaloneTodos={() => {
            setShowSearch(false);
            setShowStandaloneTodos(true);
          }}
          onOpen={(caseId, tab) => {
            openCase(caseId, tab);
            setShowSearch(false);
          }}
        />
      )}
      {showAI && <AiParseModal cases={cases} onClose={() => setShowAI(false)} onApply={applyAI} />}
      {showClaudeInbox && (
        <ClaudeInboxModal
          cases={cases}
          ledger={claudeLedger?.data || null}
          journalEntries={journalEntries}
          ready={casesSynced && !!claudeLedger?.serverSeen}
          notReadyText={!casesSynced ? "서버 데이터를 확인하는 중이라 아직 반영할 수 없습니다." : "반영 기록을 서버에서 받는 중이라 아직 반영할 수 없습니다."}
          queuedBatches={bridgeBatches}
          onAckQueuedFile={handleAckBridgeBatch}
          onApply={applyClaudeBatch}
          onClose={() => setShowClaudeInbox(false)}
        />
      )}
      {showStandaloneTodos && (
        <StandaloneTodosModal
          todos={standaloneTodos}
          onUpdate={saveStandaloneTodos}
          onPushTodo={pushTaskToCalendar}
          onClose={() => setShowStandaloneTodos(false)}
        />
      )}
      {unmatchedTasks && (
        <UnmatchedTasksModal
          tasks={unmatchedTasks}
          cases={cases}
          onAddToCase={addUnmatchedTaskToCase}
          onAddStandalone={addUnmatchedTaskToStandalone}
          onIgnore={ignoreUnmatchedTask}
          onClose={() => setUnmatchedTasks(null)}
        />
      )}
      {unmatchedCalendarEvents && (
        <UnmatchedCalendarEventsModal
          events={unmatchedCalendarEvents}
          cases={cases}
          onAddToCase={addUnmatchedCalendarEventToCase}
          onIgnore={ignoreUnmatchedCalendarEvent}
          onMarkConsult={markCalendarEventAsConsult}
          onMarkOfficial={markCalendarEventAsOfficial}
          onClose={() => setUnmatchedCalendarEvents(null)}
        />
      )}
      {showRestore && (
        <RestoreModal
          defaultInput={restoreDefaultInput}
          onAnalyze={analyzeRestore}
          onAnalyzeAt={analyzeRestoreAt}
          onApply={applyRestore}
          loadLastRestore={loadLastRestore}
          loadRecentSources={loadRecentSources}
          onUndo={undoLastRestore}
          onClose={() => setShowRestore(false)}
        />
      )}
      {showForm && (
        <CaseFormModal
          initial={editCase}
          onSave={(form) => {
            const { _fromConsultId, ...clean } = form;
            saveCase(clean, { base: editCase && editCase.id && !editCase._isNew ? editCase : null });
            if (_fromConsultId) {
              updateConsultFields(_fromConsultId, { caseId: clean.id, caseTitle: clean.title || "", linkedAt: new Date().toISOString() })
                .catch((e) => console.warn("상담 일정에 사건 연결 실패", e));
            }
          }}
          onClose={() => { setShowForm(false); setEditCase(null); }}
        />
      )}
    </>
  );
}
