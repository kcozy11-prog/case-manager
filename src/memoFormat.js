// 메모와 상세 텍스트를 읽기 쉽게 문장 단위로 줄바꿈해 표시하는 유틸
// - 기존 줄바꿈(\n)은 그대로 유지한다.
// - 날짜(2026. 12. 9.), 숫자 항목(1. ), 한글 목차(가. ), 괄호 안 문장은 끊지 않는다.
// - 문장 끝(. ? !)과 나열 번호((2), (3) 등) 앞에서 자연스럽게 줄을 바꾼다.

const OPEN_BRACKETS = new Set(["(", "[", "{", "「", "『"]);
const CLOSE_BRACKETS = new Set([")", "]", "}", "」", "』"]);
const VALID_BEFORE_PERIOD = /[가-힣)\]"'”’」』%]/;
const VALID_BEFORE_END = /[가-힣0-9)\]"'”’」』%]/;
const NEXT_SKIP_CHARS = new Set([")", "]", "}", ",", ".", "」", "』", "\"", "'", "”", "’"]);
const KOREAN_ITEM_MARKER_RE = /(?:^|[\s(])[가-하]$/;

function formatSingleLine(line) {
  if (!line) return "";
  const len = line.length;
  let out = "";
  let depth = 0;
  let i = 0;

  while (i < len) {
    const ch = line[i];

    // 괄호 밖에서 앞 문장/항목 뒤에 나오는 "(2) ", "(3) " 등 나열 번호 앞 줄바꿈
    if (depth === 0 && (ch === " " || ch === "\t")) {
      const rest = line.slice(i);
      const listMatch = rest.match(/^[ \t]+(\(\d{1,2}\)[ \t]+)/);
      if (listMatch && out.trim().length > 0 && !out.endsWith("\n")) {
        out += "\n" + listMatch[1];
        i += listMatch[0].length;
        continue;
      }
    }

    if (OPEN_BRACKETS.has(ch)) depth += 1;
    else if (CLOSE_BRACKETS.has(ch)) depth = Math.max(0, depth - 1);

    out += ch;

    if (depth === 0 && (ch === "." || ch === "?" || ch === "!")) {
      const prev = i > 0 ? line[i - 1] : "";
      const beforeSlice = line.slice(0, i);
      const isPeriodOk = ch === "."
        && VALID_BEFORE_PERIOD.test(prev)
        && !KOREAN_ITEM_MARKER_RE.test(beforeSlice);
      const isOtherEndOk = (ch === "?" || ch === "!") && VALID_BEFORE_END.test(prev);

      if (isPeriodOk || isOtherEndOk) {
        let j = i + 1;
        while (j < len && (line[j] === " " || line[j] === "\t")) j += 1;
        if (j > i + 1 && j < len && !NEXT_SKIP_CHARS.has(line[j])) {
          out += "\n";
          i = j;
          continue;
        }
      }
    }

    i += 1;
  }

  return out;
}

export function formatMemoSentences(text) {
  if (text === null || text === undefined) return "";
  const str = String(text);
  if (!str) return "";
  return str
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(formatSingleLine)
    .join("\n");
}
