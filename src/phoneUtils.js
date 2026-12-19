// 한국 전화번호 추출 및 표준 표시 유틸리티
// 재판부/담당 수사관 칸(division), 의뢰인·담당자 연락처, 상대방 대리인, 메모 등에서
// 전화번호를 안전하게 감지해 원터치 발신(tel:)과 복사에 사용한다.

const AREA_OR_MOBILE_RE =
  /(?<!\d)(?:\(?0(?:2|1[016789]|3[1-3]|4[1-4]|5[1-5]|6[1-4]|70|80|50\d)\)?[\s.\-)]*\d{3,4}[\s.\-]*\d{4}|(?:15|16|18)\d{2}[\s.\-]+\d{4})(?!\d)/g;

const COMPACT_PHONE_RE =
  /(?<!\d)(?:02\d{7,8}|01[016789]\d{7,8}|0(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70|80)\d{7,8}|050\d\d{7,8})(?!\d)/g;

function normalizeDigits(raw) {
  return String(raw || "").replace(/\D/g, "");
}

function isValidKoreanPhoneDigits(digits) {
  if (!digits) return false;
  if (digits.startsWith("02")) return digits.length === 9 || digits.length === 10;
  if (/^050\d/.test(digits)) return digits.length === 11 || digits.length === 12;
  if (/^01[016789]/.test(digits)) return digits.length === 10 || digits.length === 11;
  if (/^0(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70|80)/.test(digits)) {
    return digits.length === 10 || digits.length === 11;
  }
  if (/^(?:15|16|18)\d{2}/.test(digits)) return digits.length === 8;
  return false;
}

export function formatPhoneDisplay(rawOrDigits) {
  const d = normalizeDigits(rawOrDigits);
  if (!d) return "";
  if (d.startsWith("02")) {
    if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
    if (d.length === 10) return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`;
  }
  if (/^050\d/.test(d)) {
    if (d.length === 11) return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
    if (d.length === 12) return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}`;
  }
  if (/^0(?:1[016789]|3[1-3]|4[1-4]|5[1-5]|6[1-4]|70|80)/.test(d)) {
    if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
    if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  }
  if (/^(?:15|16|18)\d{2}/.test(d) && d.length === 8) {
    return `${d.slice(0, 4)}-${d.slice(4)}`;
  }
  return String(rawOrDigits || "").trim();
}

export function extractPhoneNumbers(text) {
  const src = String(text || "");
  if (!src.trim()) return [];

  const matches = [];
  const collect = (re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      const raw = m[0];
      const digits = normalizeDigits(raw);
      if (!isValidKoreanPhoneDigits(digits)) continue;
      matches.push({ start: m.index, end: m.index + raw.length, raw, digits });
    }
  };

  collect(AREA_OR_MOBILE_RE);
  collect(COMPACT_PHONE_RE);

  matches.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));

  const seen = new Set();
  const out = [];
  let lastEnd = -1;
  for (const item of matches) {
    if (item.start < lastEnd) continue;
    lastEnd = item.end;
    if (seen.has(item.digits)) continue;
    seen.add(item.digits);
    out.push({
      raw: item.raw,
      tel: item.digits,
      display: formatPhoneDisplay(item.digits),
    });
  }
  return out;
}
