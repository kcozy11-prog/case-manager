import { useState } from "react";
import { extractPhoneNumbers } from "../phoneUtils";

// 텍스트 안의 전화번호를 자동 추출해 원터치 통화(tel:)와 복사 버튼으로 표시
export default function PhoneChips({ text, compact = false, align = "left", className = "" }) {
  const [copiedTel, setCopiedTel] = useState("");
  const phones = extractPhoneNumbers(text);
  if (phones.length === 0) return null;

  const copyPhone = async (e, phone) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(phone.display);
      setCopiedTel(phone.tel);
      setTimeout(() => setCopiedTel((cur) => (cur === phone.tel ? "" : cur)), 1500);
    } catch {
      /* 클립보드 권한 차단 시 무시 */
    }
  };

  const alignCls = align === "right" ? "justify-end" : "justify-start";

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${alignCls} ${className}`}>
      {phones.map((p) => (
        <span
          key={p.tel}
          className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50/80 overflow-hidden"
        >
          <a
            href={`tel:${p.tel}`}
            onClick={(e) => e.stopPropagation()}
            className={`inline-flex items-center gap-1 font-semibold text-sky-800 hover:bg-sky-100 active:bg-sky-200 transition-colors tabular-nums ${
              compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-xs"
            }`}
            title={`${p.display}로 전화 걸기`}
          >
            <span aria-hidden="true">📞</span>
            <span>{p.display}</span>
          </a>
          <button
            type="button"
            onClick={(e) => copyPhone(e, p)}
            className={`border-l border-sky-200 text-sky-600 hover:bg-sky-100 active:bg-sky-200 transition-colors ${
              compact ? "px-1.5 py-0.5 text-[10px]" : "px-1.5 py-1 text-[11px]"
            }`}
            title="전화번호 복사"
          >
            {copiedTel === p.tel ? "✓" : "복사"}
          </button>
        </span>
      ))}
    </div>
  );
}
