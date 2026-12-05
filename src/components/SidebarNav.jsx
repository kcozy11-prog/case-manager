import { useState } from "react";
import AppLogo from "./AppLogo";
import { backupAgeLabel, formatBackupDate } from "../backupStatus";

export default function SidebarNav({
  activeView,
  onNavigate,
  activeCaseCount = 0,
  unconfirmedDeadlineCount = 0,
  pendingReceiptCount = 0,
  standaloneTodoCount = 0,
  bridgeBatchCount = 0,
  calSyncing = false,
  taskSyncing = false,
  casesSynced = true,
  backupInfo = {},
  user = null,
  demoMode = false,
  mobileOpen = false,
  onCloseMobile,
  onOpenSearch,
  onOpenStandaloneTodos,
  onSyncCalendar,
  onSyncTasks,
  onOpenAI,
  onOpenClaudeInbox,
  onRunMigration,
  onRunExport,
  onOpenRestore,
  onDownloadBindings,
  onBulkMarkPaid,
  onLogout,
}) {
  const [showTools, setShowTools] = useState(false);

  const navItems = [
    {
      key: "dashboard",
      label: "대시보드",
      icon: "◫",
      badge: unconfirmedDeadlineCount > 0 ? { text: String(unconfirmedDeadlineCount), tone: "amber" } : null,
    },
    {
      key: "cases",
      label: "사건 목록",
      icon: "▤",
      badge: activeCaseCount > 0 ? { text: String(activeCaseCount), tone: "muted" } : null,
    },
    {
      key: "calendar",
      label: "캘린더",
      icon: "▦",
      badge: null,
    },
    {
      key: "finance",
      label: "수임과 회계",
      icon: "₩",
      badge: pendingReceiptCount > 0 ? { text: String(pendingReceiptCount), tone: "red" } : null,
    },
    {
      key: "journal",
      label: "업무일지",
      icon: "✎",
      badge: null,
    },
  ];

  const handleNav = (key) => {
    onNavigate(key);
    if (onCloseMobile) onCloseMobile();
  };

  const sidebarContent = (
    <aside
      className="flex flex-col h-full w-56 text-slate-200 select-none"
      style={{ background: "#182B49" }}
    >
      {/* 브랜드 헤더 */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between border-b border-white/10">
        <button
          type="button"
          onClick={() => handleNav("dashboard")}
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          <AppLogo size={32} />
          <div className="min-w-0">
            <div className="text-white font-bold text-sm leading-tight truncate">법률 업무 통합</div>
            <div className="text-[11px] text-slate-400 leading-tight mt-0.5 truncate">
              {demoMode ? "로컬 미리보기 모드" : casesSynced ? "실시간 동기화" : "서버 확인 중..."}
            </div>
          </div>
        </button>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden text-slate-400 hover:text-white text-lg px-1"
            aria-label="메뉴 닫기"
          >
            ✕
          </button>
        )}
      </div>

      {/* 주요 메뉴 */}
      <nav className="px-2.5 py-3 space-y-1">
        {navItems.map((item) => {
          const active = activeView === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNav(item.key)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-white/15 text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="w-4 text-center text-xs opacity-80">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full leading-none ${
                    item.badge.tone === "red"
                      ? "bg-rose-500 text-white"
                      : item.badge.tone === "amber"
                        ? "bg-amber-400 text-slate-900"
                        : "bg-white/10 text-slate-300"
                  }`}
                >
                  {item.badge.text}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 빠른 작업과 동기화 */}
      <div className="px-2.5 py-3 border-t border-white/10 space-y-1 flex-1 overflow-y-auto">
        <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
          연동과 도구
        </div>

        <button
          type="button"
          onClick={() => { onOpenSearch(); if (onCloseMobile) onCloseMobile(); }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-4 text-center">🔍</span>
            <span>전체 검색</span>
          </span>
          <span className="text-[10px] text-slate-500">Ctrl+K</span>
        </button>

        <button
          type="button"
          onClick={() => { onOpenStandaloneTodos(); if (onCloseMobile) onCloseMobile(); }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-4 text-center">📝</span>
            <span>일반 할 일</span>
          </span>
          {standaloneTodoCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-slate-300">
              {standaloneTodoCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => { onOpenClaudeInbox(); if (onCloseMobile) onCloseMobile(); }}
          disabled={!casesSynced}
          title="Claude와 에이전트 반영 블록 확인 (Alt+I)"
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors disabled:opacity-50 ${
            bridgeBatchCount > 0
              ? "bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              : "text-slate-300 hover:bg-white/5 hover:text-white"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <span className="w-4 text-center">📨</span>
            <span>Claude 반영</span>
          </span>
          {bridgeBatchCount > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white text-emerald-700">
              {bridgeBatchCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => { onSyncCalendar(); if (onCloseMobile) onCloseMobile(); }}
          disabled={calSyncing || !casesSynced}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors disabled:opacity-50"
        >
          <span className="w-4 text-center">📅</span>
          <span>{calSyncing ? "캘린더 동기화 중..." : "LBOX 캘린더 동기화"}</span>
        </button>

        <button
          type="button"
          onClick={() => { onSyncTasks(); if (onCloseMobile) onCloseMobile(); }}
          disabled={taskSyncing || !casesSynced}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors disabled:opacity-50"
        >
          <span className="w-4 text-center">☑</span>
          <span>{taskSyncing ? "할 일 동기화 중..." : "구글 할 일 동기화"}</span>
        </button>

        <button
          type="button"
          onClick={() => { onOpenAI(); if (onCloseMobile) onCloseMobile(); }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <span className="w-4 text-center">✨</span>
          <span>AI 텍스트 파싱</span>
        </button>

        {/* 백업 및 고급 도구 접기/펼치기 */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <span className="w-4 text-center">⚙</span>
              <span>백업과 데이터 관리</span>
              {backupInfo?.stale && (
                <span className="w-2 h-2 rounded-full bg-rose-500" title="백업이 7일 넘게 없음" />
              )}
            </span>
            <span className="text-[10px] text-slate-400">{showTools ? "▲" : "▼"}</span>
          </button>

          {showTools && (
            <div className="mt-1 ml-2 pl-2 border-l border-white/10 space-y-0.5">
              <button
                type="button"
                onClick={() => { onRunExport(); if (onCloseMobile) onCloseMobile(); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-xs text-slate-300 hover:bg-white/10 hover:text-white"
              >
                구글시트 백업 내보내기
              </button>
              <div className={`px-2.5 pb-1 text-[10px] ${backupInfo?.stale ? "text-rose-300 font-semibold" : "text-slate-400"}`}>
                {backupAgeLabel(backupInfo)}{backupInfo?.at ? ` (${formatBackupDate(backupInfo.at)})` : ""}
              </div>
              <button
                type="button"
                onClick={() => { onOpenRestore(); if (onCloseMobile) onCloseMobile(); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-xs text-slate-300 hover:bg-white/10 hover:text-white"
              >
                데이터 복원(시점 비교)
              </button>
              <button
                type="button"
                onClick={() => { onRunMigration(); if (onCloseMobile) onCloseMobile(); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-xs text-slate-300 hover:bg-white/10 hover:text-white"
              >
                사건진행부 가져오기
              </button>
              <button
                type="button"
                onClick={() => { onDownloadBindings(); if (onCloseMobile) onCloseMobile(); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-xs text-slate-300 hover:bg-white/10 hover:text-white"
              >
                전체 사건 연결목록 저장
              </button>
              <button
                type="button"
                onClick={() => { onBulkMarkPaid(); if (onCloseMobile) onCloseMobile(); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-xs text-slate-300 hover:bg-white/10 hover:text-white"
              >
                착수금 일괄 완납처리
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 하단 사용자 정보 */}
      <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-white truncate">
            {user?.displayName || "김명진 변호사"}
          </div>
          <div className="text-[10px] text-slate-400 truncate" title={`빌드: ${__BUILD_TIME__}`}>
            v{String(__BUILD_TIME__).slice(0, 16)}
          </div>
        </div>
        {!demoMode && (
          <button
            type="button"
            onClick={onLogout}
            className="text-[11px] text-slate-300 hover:text-white border border-white/20 hover:border-white/40 rounded-md px-2 py-1 flex-shrink-0 transition-colors"
          >
            로그아웃
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* 데스크톱 고정 사이드바 */}
      <div className="hidden lg:flex flex-shrink-0 h-full">{sidebarContent}</div>

      {/* 모바일 슬라이드 드로어 */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={onCloseMobile} />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
