// 기준규격(quality_standards) 원문에서 기능·지표성분 함량을 뽑는다.
// 결과 형식은 health_foods.ingredient_dosages 와 같다: [{ ingredient, amount, per_serving?, range? }]
// 의존성 없는 순수 TS (Deno·Node 공용).

export type Dosage = {
  ingredient: string;
  amount: string;
  per_serving?: string;
  range?: string;
};

// 함량 성분이 아닌 시험 항목
const SKIP =
  /성상|대장균|세균|납|카드뮴|수은|비소|붕해|헥산|초산에틸|아플라톡신|벤조피렌|중금속|용출|살모넬라|포도상|클로스트리디움|깅콜릭산|이소프로필|메탄올|잔류|산가|과산화물|수분|회분|표시량$/;

// 항목 번호: "1.", "2)", "(3)", "③", "- " 등. 소수점(2.55) 은 제외.
const MARKER = /(?:\(\d{1,2}\)|[①-⑳]|(?<![\d.,])\d{1,2}[.)](?!\d)|-\s)/g;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cleanRange = (s?: string) => {
  if (!s) return undefined;
  const r = clean(s).replace(/\s*(이상|이하)$/, "");
  return /\d/.test(r) ? r : undefined;
};

export function parseDosages(text: string | null | undefined): Dosage[] {
  if (!text) return [];
  const items = text.split(MARKER).map(clean).filter(Boolean);
  const out: Dosage[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const colon = item.search(/[:：]/);
    if (colon <= 0) continue;
    let name = clean(item.slice(0, colon))
      .replace(/^\[[^\]]*\]\s*/, "") // "[비타민B 정제] 비타민B1" 같은 구분 머리말
      .replace(/^<[^>]*>\s*/, "")
      .replace(/\((?:%|[a-zA-Zμ㎍]+\/[a-zA-Z]+)\)$/, "") // 끝의 단위 괄호 "(%)", "(mg/g)"
      .trim();
    const value = clean(item.slice(colon + 1));
    if (!name || name.length > 40 || SKIP.test(name)) continue;

    const d = parseValue(value);
    if (!d) continue;
    const key = `${name}|${d.amount}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ingredient: name, ...d });
  }
  return out;
}

function parseValue(v: string): Omit<Dosage, "ingredient"> | null {
  // 1) 표시량(a/b)의 80~120%  ·  표시량 [a/b]  ·  표시량 {a/b} 이상
  const open = v.match(/표시량\s*([(\[{])/);
  if (open && open.index !== undefined) {
    const closer = { "(": ")", "[": "]", "{": "}" }[open[1] as "(" | "[" | "{"];
    const start = open.index + open[0].length;
    // 괄호 안에 괄호가 또 있을 수 있음: "5,000,000,000(50억)CFU/510mg"
    let depth = 1;
    let end = start;
    for (; end < v.length && depth > 0; end++) {
      if (v[end] === open[1]) depth++;
      else if (v[end] === closer) depth--;
    }
    const inner = v.slice(start, end - 1);
    const slash = inner.lastIndexOf("/");
    if (slash > 0) {
      const amount = clean(inner.slice(0, slash));
      const per = clean(inner.slice(slash + 1));
      const rest = v.slice(end);
      const range = cleanRange(rest.match(/^\s*의?\s*([\d.]+\s*%?(?:\s*[~\-]\s*[\d.]+\s*%)?)/)?.[1]);
      if (amount && /\d/.test(amount)) return { amount, per_serving: per || undefined, range };
    }
  }

  // 2) 표시량의 80% 이상 (3mg /21,620mg)
  const m2 = v.match(/표시량의\s*([\d.]+\s*%[^(]*?)\(\s*([^/]+?)\s*\/\s*([^)]+)\)/);
  if (m2) return { amount: clean(m2[2]), per_serving: clean(m2[3]), range: cleanRange(m2[1]) };

  // 3) 900ug/20g (표시량의 80~180%)
  const m3 = v.match(/^([\d.,]+\s*[^\s/()]+(?:\s*[A-Za-zα-]+)?)\s*\/\s*([\d.,]+\s*[A-Za-z]+)\s*\(표시량의\s*([^)]+)\)/);
  if (m3) return { amount: clean(m3[1]), per_serving: clean(m3[2]), range: cleanRange(m3[3]) };

  // 4) 프로바이오틱스: "2.2 X 10^11 CFU/g 이상", "10,000,000,000 (100억) CFU/ 500mg"
  const m4 = v.match(/^([\d.,]+(?:\s*\([^)]*\))?\s*(?:[xX×]\s*10\^?\d+\s*)?CFU\s*\/\s*[\d.,]*\s*[A-Za-z]+)/i);
  if (m4) return { amount: clean(m4[1]) };

  return null;
}
