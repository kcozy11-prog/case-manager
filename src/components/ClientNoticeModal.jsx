import { useEffect, useState } from "react";
import { NOTICE_KINDS, buildClientNotice, detectClientEntityType } from "../clientNotice";

export default function ClientNoticeModal({ caseObj, hearing = null, initialKind = "hearing_scheduled", onClose }) {
  const [kind, setKind] = useState(initialKind);
  const [channel, setChannel] = useState("kakao"); // kakao | email
  const [clientAttend, setClientAttend] = useState(null); // null = auto
  const [clientEntityType, setClientEntityType] = useState(() => detectClientEntityType(caseObj));
  const [feeAmount, setFeeAmount] = useState(() => (caseObj?.retainer?.amount ? String(caseObj.retainer.amount) : ""));
  const [copied, setCopied] = useState(false);

  const generated = buildClientNotice({
    kind,
    caseObj,
    hearing,
    clientAttend,
    clientEntityType,
    feeAmount,
  });

  const [kakaoDraft, setKakaoDraft] = useState(generated.kakaoText);
  const [emailSubject, setEmailSubject] = useState(generated.emailSubject);
  const [emailBody, setEmailBody] = useState(generated.emailBody);

  useEffect(() => {
    setClientEntityType(detectClientEntityType(caseObj));
    setFeeAmount(caseObj?.retainer?.amount ? String(caseObj.retainer.amount) : "");
  }, [caseObj]);

  useEffect(() => {
    const next = buildClientNotice({ kind, caseObj, hearing, clientAttend, clientEntityType, feeAmount });
    setKakaoDraft(next.kakaoText);
    setEmailSubject(next.emailSubject);
    setEmailBody(next.emailBody);
    setCopied(false);
  }, [kind, caseObj, hearing, clientAttend, clientEntityType, feeAmount]);

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("아래 문안을 복사하세요 (Ctrl+C):", text);
    }
  };

  const openMailClient = () => {
    const to = encodeURIComponent(caseObj?.clientEmail || "");
    const url = `mailto:${to}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
    window.location.href = url;
  };

  return (
    <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 overflow-auto" onClick={onClose}>
      <div
        className="bg-white rounded-2xl w-full max-w-xl shadow-2xl my-auto overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">의뢰인 안내 초안</h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {caseObj?.client || "의뢰인"} / {caseObj?.caseNumber ? `${caseObj.caseNumber} ` : ""}{caseObj?.title || ""}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl px-1">✕</button>
        </div>

        <div className="p-5 space-y-4">
          {/* 전송 방식 탭 */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setChannel("kakao")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  channel === "kakao" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                카톡 / 문자용
              </button>
              <button
                type="button"
                onClick={() => setChannel("email")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  channel === "email" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                이메일용
              </button>
            </div>

            <select
              className="input-sm"
              style={{ width: "165px" }}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              aria-label="안내 유형"
            >
              {NOTICE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>{k.label}</option>
              ))}
            </select>
          </div>

          {(kind === "hearing_scheduled" || kind === "hearing_changed") && (
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span>출석 안내:</span>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="client-attend"
                  checked={clientAttend === false || (clientAttend === null && !kakaoDraft.includes("함께 출석"))}
                  onChange={() => setClientAttend(false)}
                />
                <span>변호사 단독 출석</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="client-attend"
                  checked={clientAttend === true || (clientAttend === null && kakaoDraft.includes("함께 출석"))}
                  onChange={() => setClientAttend(true)}
                />
                <span>의뢰인 함께 출석</span>
              </label>
            </div>
          )}

          {kind === "fee_deposit" && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <div className="flex items-center gap-3">
                <span className="font-medium text-slate-700">증빙 구분</span>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="client-entity"
                    checked={clientEntityType === "corp"}
                    onChange={() => setClientEntityType("corp")}
                  />
                  <span>법인 (세금계산서)</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="client-entity"
                    checked={clientEntityType === "individual"}
                    onChange={() => setClientEntityType("individual")}
                  />
                  <span>개인 (현금영수증)</span>
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">착수금</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input-sm text-right"
                  style={{ width: "120px" }}
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="예 4400000"
                />
                <span className="text-slate-500">원</span>
              </div>
            </div>
          )}

          {channel === "kakao" ? (
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-400">
                문구 확인 후 복사해 카카오톡이나 문자 창에 바로 붙여넣으세요.
              </div>
              <textarea
                className="input min-h-[160px] leading-relaxed"
                value={kakaoDraft}
                onChange={(e) => setKakaoDraft(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-500">
                수신 이메일: <strong className="text-slate-800">{caseObj?.clientEmail || "미등록 (사건 수정에서 입력 가능)"}</strong>
              </div>
              <input
                className="input font-medium"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="메일 제목"
              />
              <textarea
                className="input min-h-[160px] leading-relaxed"
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
          <span className="text-xs text-emerald-600 font-medium">{copied ? "✓ 클립보드에 복사되었습니다" : ""}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost text-xs">닫기</button>
            {channel === "kakao" ? (
              <button
                type="button"
                onClick={() => copyText(kakaoDraft)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                style={{ background: "#182B49" }}
              >
                카톡/문자 문안 복사
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => copyText(`${emailSubject}\n\n${emailBody}`)}
                  className="btn-ghost text-xs"
                >
                  본문 복사
                </button>
                <button
                  type="button"
                  onClick={openMailClient}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ background: "#182B49" }}
                >
                  메일 프로그램으로 열기
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
