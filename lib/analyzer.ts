import type { ScoredProduct } from "./matcher";
import { canonicalIngredient } from "./ingredient-names";

export type IngredientStat = {
  ingredient: string;
  count: number;
  frequency: number; // 0~1
  dosageSamples: Array<{ amount: string; per_serving?: string }>;
  medianAmount?: string;
};

/**
 * 매칭된 제품들의 functional_ingredients 배열을 flatten 해서
 * 가장 자주 쓰이는 원료 Top N 과 대표 함량 샘플을 돌려준다.
 */
export function analyzeIngredients(
  products: ScoredProduct[],
  topN = 15
): IngredientStat[] {
  if (products.length === 0) return [];

  // 이름 표준화 (간단): 공백 제거, 특수문자 축약
  const counter = new Map<string, number>();
  const samples = new Map<
    string,
    Array<{ amount: string; per_serving?: string }>
  >();

  for (const p of products) {
    const seenInProduct = new Set<string>();
    for (const raw of p.functional_ingredients ?? []) {
      if (!raw) continue;
      const norm = normalize(raw);
      if (!norm) continue;
      if (seenInProduct.has(norm)) continue; // 같은 제품에서 중복 카운트 방지
      seenInProduct.add(norm);
      counter.set(norm, (counter.get(norm) ?? 0) + 1);
    }

    for (const dose of p.ingredient_dosages ?? []) {
      if (!dose?.ingredient || !dose?.amount) continue;
      const norm = normalize(dose.ingredient);
      const list = samples.get(norm) ?? [];
      if (list.length < 5) {
        list.push({
          amount: dose.amount,
          per_serving: dose.per_serving,
        });
      }
      samples.set(norm, list);
    }
  }

  const total = products.length;
  const stats: IngredientStat[] = [];
  for (const [name, count] of counter.entries()) {
    stats.push({
      ingredient: name,
      count,
      frequency: count / total,
      dosageSamples: samples.get(name) ?? [],
    });
  }
  stats.sort((a, b) => b.count - a.count);
  return stats.slice(0, topN);
}

/** 같은 원료의 다른 표기를 하나로 묶는다 (예: dα토코페롤·D-알파-토코페롤 → 비타민E). */
function normalize(s: string): string {
  return canonicalIngredient(s);
}
