import type { Analysis, Concept } from "./competition";

/** AI 서술에 넘길 사실만 추린다 (브라우저·서버 공용, 순수 함수) */
const r = (x: { n: number; of: number }) => `${x.n}/${x.of}`;

export function conceptFacts(c: Concept) {
  return {
    id: c.id,
    label: c.label,
    signature: c.signature,
    variant: c.variant,
    size: r(c.size),
    companions: c.companions.map((x) => `${x.name} ${r(x.used)}`),
    forms: c.forms.map((x) => `${x.name} ${r(x.used)}`),
    function_tags: c.functionTags.map((x) => `${x.name} ${r(x.used)}`),
    supply: `최근 12개월 ${c.supply.last12}건, 그 전 12개월 ${c.supply.prev12}건 (${c.supply.trend})`,
    demand: c.demand
      ? `${c.demand.kind === "concept" ? "콘셉트 검색어" : "원료 일반 검색어(고객 수요 아님)"} ${c.demand.keywords.join(", ")}: ${
          c.demand.pct == null ? "관측 부족" : `${c.demand.pct}%`
        }`
      : "검색 자료 없음",
    representative: `${c.representative.name} (${c.representative.manufacturer ?? "제조사 미상"}, ${c.representative.registeredAt ?? ""})`,
    competitor: {
      name: c.competitor.product.name,
      manufacturer: c.competitor.product.manufacturer,
      shape: c.competitor.product.shape,
      ingredients: c.competitor.product.ingredients.slice(0, 8),
      function_tags: c.competitor.product.functionTags,
      same_customer_why: c.competitor.sameCustomerWhy,
      strengths: c.competitor.strengths,
      retail: c.competitor.retail.length ? c.competitor.retail : "판매 확인 자료 없음",
    },
    spec: c.spec.slice(0, 8).map((s) => `${s.name} ${r(s.used)} 표시량 ${s.dosage ?? "미상"}${s.standard ? ` / 기준 ${s.standard}` : ""}${s.position ? ` (${s.position})` : ""}`),
    differentiation_candidates: c.differentiation,
    evidence: c.evidence,
  };
}

export function narrativeFacts(a: Analysis) {
  const top = a.decisions[0];
  const second = a.decisions[1];
  return {
    idea: a.scope.idea,
    target: a.scope.target,
    user_phrase: a.scope.need.userPhrase,
    official_claims: a.officialClaims.map((c) => `${c.text} (${c.n}/${c.of})`),
    direct_competitors: a.counts.direct,
    characteristic_ingredients: a.characteristic.map((x) => `${x.name} ${r(x.inGroup)} (시장 대비 ${x.lift.toFixed(1)}배)`),
    concepts: a.concepts.map(conceptFacts),
    decision: top
      ? {
          first: { id: top.conceptId, next: top.next, facts: top.facts },
          second: second ? { id: second.conceptId, next: second.next, facts: second.facts } : null,
          purchase_data: "없음 (판매·리뷰 미연결)",
        }
      : null,
  };
}
