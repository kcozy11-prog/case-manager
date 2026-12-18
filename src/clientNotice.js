// ─────────────────────────────────────────────────────────────────────────────
//  의뢰인 안내 메시지 자동 초안 생성기 (순수 헬퍼)
//  - 김명진 변호사 카톡/문자 문체 표준 반영:
//    * 가운뎃점, 낫표, 소제목, 대괄호 라벨, 불릿 목록 금지
//    * 짧은 문단 2~3개, 합니다체 기본 + 자연스러운 구어 연결
//    * 불필요한 맺음 안부 생략
//  - 카톡/문자 복사용과 이메일(mailto) 초안 모두 지원
// ─────────────────────────────────────────────────────────────────────────────

import { getWeekdayKo } from "./deadlineRules.js";

function formatKoDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (!m) return String(dateStr || "");
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const day = getWeekdayKo(dateStr);
  return `${y}년 ${mo}월 ${d}일(${day})`;
}

function formatKoTime(timeStr) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || "").trim());
  if (!m) return "";
  const h = Number(m[1]);
  const min = Number(m[2]);
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return min === 0 ? `${ampm} ${h12}시` : `${ampm} ${h12}시 ${min}분`;
}

function needsClientAttendance(caseObj, hearing) {
  const type = String(caseObj?.type || "");
  const hType = String(hearing?.type || "");
  if (/조사|공판|피의자신문|고소인신문|본인신문|당사자신문|조정/.test(hType)) return true;
  if (/형사\(피의\)|형사\(재판\)/.test(type) && !/준비기일/.test(hType)) return true;
  return false;
}

export const DEFAULT_FEE_ACCOUNT = "KEB하나은행 102-910063-57904 (예금주 법무법인 이신)";

export const NOTICE_KINDS = [
  { id: "hearing_scheduled", label: "기일 지정 안내" },
  { id: "hearing_changed", label: "기일 변경 안내" },
  { id: "hearing_result", label: "기일 결과 보고" },
  { id: "brief_submitted", label: "서면 제출 안내" },
  { id: "fee_deposit", label: "수임료 입금 안내" },
  { id: "progress_update", label: "진행 상황 안내" },
];

export function detectClientEntityType(caseObj = {}) {
  const receiptType = String(caseObj?.retainer?.receiptType || "");
  if (receiptType === "세금계산서") return "corp";
  if (receiptType === "현금영수증") return "individual";
  const name = String(caseObj?.client || "");
  if (/주식회사|\(주\)|유한회사|재단법인|사단법인|합자회사|입주자대표회의|관리단|종중|조합|협회/.test(name)) {
    return "corp";
  }
  return "individual";
}

function formatMoneyKo(amount) {
  const n = Number(String(amount ?? "").replace(/[^\d]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "";
  return `${n.toLocaleString("ko-KR")}원`;
}

/**
 * 의뢰인 카톡/문자용 및 이메일용 안내 초안을 생성한다.
 */
export function buildClientNotice({
  kind = "hearing_scheduled",
  caseObj = {},
  hearing = null,
  briefTitle = "",
  progressText = "",
  clientAttend = null,
  clientEntityType = null, // "corp" | "individual" | null(auto)
  feeAmount = null,
  feeLabel = "착수금",
  bankAccount = DEFAULT_FEE_ACCOUNT,
  greeting = "",
  firmName = "법무법인 이신",
} = {}) {
  const clientName = String(caseObj.client || "").trim();
  const salutation = greeting || (clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요,");
  const caseLabel = [caseObj.caseNumber && caseObj.caseNumber !== "—" ? caseObj.caseNumber : "", caseObj.title || ""]
    .filter(Boolean)
    .join(" ");
  const court = caseObj.court && caseObj.court !== "—" ? caseObj.court : "";
  const hType = hearing?.type || "기일";
  const hDate = hearing?.date ? formatKoDate(hearing.date) : "";
  const hTime = hearing?.time ? formatKoTime(hearing.time) : "";
  const whenText = [hDate, hTime].filter(Boolean).join(" ");
  const placeText = [court, hearing?.result || ""].filter(Boolean).join(" ");
  const mustAttend = clientAttend !== null ? Boolean(clientAttend) : needsClientAttendance(caseObj, hearing);

  let kakaoText = "";
  let emailSubject = "";
  let emailBody = "";

  if (kind === "hearing_scheduled") {
    const attendLine = mustAttend
      ? "이번 기일은 의뢰인께서 함께 출석하셔야 하는 자리라서 일정 미리 비워두시면 좋겠습니다. 출석 전에 뵙고 진행 순서를 안내드리겠습니다."
      : "변호사가 출석하여 진행하므로 의뢰인께서 직접 나오실 필요는 없구요, 기일 전에 따로 준비하실 사항이 있으면 미리 말씀드리겠습니다.";
    kakaoText = [
      `${salutation} ${caseLabel} 사건의 ${hType}이 ${whenText || "추후 지정일"}${placeText ? ` ${placeText}에서` : "으로"} 잡혔습니다.`,
      attendLine,
    ].join("\n\n");
    emailSubject = `[${firmName}] ${caseLabel} ${hType} 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName}입니다.`,
      `${caseLabel} 사건의 ${hType}이 아래와 같이 지정되어 안내드립니다.`,
      `일시: ${whenText || "확인 필요"}\n장소: ${placeText || "확인 필요"}`,
      attendLine,
    ].join("\n\n");
  } else if (kind === "hearing_changed") {
    kakaoText = [
      `${salutation} ${caseLabel} 사건의 ${hType} 일정이 ${whenText || "새 일정"}${placeText ? ` ${placeText}` : ""}으로 변경되었습니다.`,
      mustAttend
        ? "변경된 일정에 맞춰 출석 준비해주시면 되구요, 변동 사항이 생기면 바로 다시 연락드리겠습니다."
        : "변경된 기일에 맞춰 저희가 출석하여 진행하겠습니다.",
    ].join("\n\n");
    emailSubject = `[${firmName}] ${caseLabel} ${hType} 변경 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName}입니다.`,
      `${caseLabel} 사건의 ${hType}이 아래와 같이 변경되어 안내드립니다.`,
      `변경 일시: ${whenText || "확인 필요"}\n장소: ${placeText || "확인 필요"}`,
    ].join("\n\n");
  } else if (kind === "hearing_result") {
    const summary = hearing?.memo || hearing?.result || progressText || "오늘 기일 진행 내용을 정리해 말씀드립니다.";
    kakaoText = [
      "오늘 기일 다녀온 내용 보고드립니다.",
      summary,
    ].join("\n\n");
    emailSubject = `[${firmName}] ${caseLabel} ${hType} 결과 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName}입니다.`,
      `${caseLabel} 사건 ${hDate ? `${hDate} ` : ""}${hType} 진행 결과를 안내드립니다.`,
      summary,
    ].join("\n\n");
  } else if (kind === "brief_submitted") {
    const docName = briefTitle || "서면";
    kakaoText = [
      `${salutation} ${caseLabel} 사건의 ${docName}을 법원에 제출했습니다.`,
      "접수된 본문 파일도 확인하실 수 있게 함께 보내드리구요, 상대방 회신이나 법원 진행이 나오면 바로 공유드리겠습니다.",
    ].join("\n\n");
    emailSubject = `[${firmName}] ${caseLabel} ${docName} 제출 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName}입니다.`,
      `${caseLabel} 사건의 ${docName}을 제출 완료하여 안내드립니다.`,
      "추가 진행 사항이 확인되는 대로 다시 말씀드리겠습니다.",
    ].join("\n\n");
  } else if (kind === "fee_deposit") {
    const entity = clientEntityType || detectClientEntityType(caseObj);
    const rawAmount = feeAmount !== null && feeAmount !== "" ? feeAmount : caseObj?.retainer?.amount;
    const amountText = formatMoneyKo(rawAmount);
    const amountLine = amountText ? `${feeLabel} ${amountText}(부가가치세 포함)` : `${feeLabel} (금액 입력 필요)`;
    const receiptKakao =
      entity === "corp"
        ? "입금 후 전자세금계산서 발행을 위해 사업자등록증과 수령하실 이메일 주소를 함께 전달해 주시면 처리해 드리겠습니다."
        : "입금 후 현금영수증 발행이 필요하시면 받으실 휴대폰번호나 사업자등록번호를 함께 알려주시면 처리해 드리겠습니다.";
    const receiptEmail =
      entity === "corp"
        ? "입금 확인 후 전자세금계산서를 발행해 드릴 예정이오니, 사업자등록증과 계산서를 수령하실 이메일 주소를 회신해 주시면 감사하겠습니다."
        : "입금 확인 후 현금영수증 발행이 필요하시면 발행받으실 휴대폰번호(또는 사업자등록번호)를 회신해 주시면 감사하겠습니다.";

    kakaoText = [
      `${salutation} ${caseLabel ? `${caseLabel} ` : ""}사건위임약정서 저희 법인 날인본을 전달드립니다.`,
      `내용 확인하신 뒤 날인하신 사본(스캔본이나 사진)을 회신해 주시고, ${amountLine}은 아래 계좌로 입금해 주시면 됩니다.`,
      `입금계좌 ${bankAccount}`,
      receiptKakao,
    ].join("\n\n");

    emailSubject = `[${firmName}] ${caseLabel ? `${caseLabel} ` : ""}사건위임약정서 송부 및 ${feeLabel} 입금 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName} 김명진 변호사입니다.`,
      `${caseLabel ? `${caseLabel} ` : ""}사건위임약정서 법무법인 날인본을 첨부하여 전달드립니다.`,
      `약정서 내용을 확인하신 뒤 서명 또는 날인하신 사본을 메일이나 카카오톡으로 회신해 주시고, ${amountLine}을 아래 계좌로 입금해 주시면 확인 후 바로 업무를 진행하겠습니다.`,
      `입금계좌 ${bankAccount}\n입금금액 ${amountLine}`,
      receiptEmail,
      "감사합니다.\n김명진 드림",
    ].join("\n\n");
  } else {
    const body = progressText || `${caseLabel} 사건 진행 상황을 안내드립니다.`;
    kakaoText = [`${salutation} ${caseLabel} 사건 진행 상황 말씀드립니다.`, body].join("\n\n");
    emailSubject = `[${firmName}] ${caseLabel} 진행 상황 안내`;
    emailBody = [
      `${clientName ? `${clientName}님, 안녕하세요.` : "안녕하세요."} ${firmName}입니다.`,
      body,
    ].join("\n\n");
  }

  const emailTo = String(caseObj.clientEmail || "").trim();
  const mailtoUrl = `mailto:${encodeURIComponent(emailTo)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

  return {
    kakaoText,
    emailSubject,
    emailBody,
    emailTo,
    mailtoUrl,
  };
}
