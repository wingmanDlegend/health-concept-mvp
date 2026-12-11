# health_foods 데이터 계약 (수집기 ↔ 건기식 컨셉 분석기)

이 문서는 **MFDS 매일 수집기**(별도 대화에서 설계 중)와 **건기식 컨셉 분석기**(이 레포, health-concept-mvp.vercel.app)가 같은 테이블을 나눠 쓰기 위한 약속이다. 한쪽이 바꾸면 다른 쪽이 깨질 수 있는 부분만 적었다.

## 1. 역할 분담

| | 수집기 | 분석기(이 레포) |
|---|---|---|
| 하는 일 | 식약처 건강기능식품 품목신고 자료를 매일 받아 `health_foods`에 **쓰기** | `health_foods`를 **읽기만** 해서 검색·동향 화면을 만든다 |
| 키 | `service_role` 키 (서버에서만, 절대 `NEXT_PUBLIC_` 금지) | `anon` 키 (공개돼도 읽기만 가능해야 함) |

일반식품(I1250 품목제조보고)·원재료(C002)는 이 테이블에 넣지 않는다. 그쪽 DB 위치는 수집기 대화에서 따로 정한다.

## 2. 대상

- Supabase 프로젝트: `mfds-health-foods` (`oxoinfbfxmjvrblsutpl`, ap-northeast-2)
- 테이블: `public.health_foods` (현재 44,243행, 2004-03-02 ~ 2026-06-12 신고분)
- 원본: 컬럼 구성(개별인정·기타·캡슐 원재료 3종 구분, 기준규격 원문 등)이 식품안전나라 **C003 건강기능식품 품목제조 신고사항**과 거의 같다. 기존 적재 스크립트가 있다면 그 매핑을 따른다.

## 3. 컬럼 약속

분석기가 읽는 컬럼은 **이름·타입·의미를 바꾸지 않는다.** 컬럼 추가는 자유.

| 컬럼 | 타입 | 의미 / 형식 | 분석기 사용처 |
|---|---|---|---|
| `report_number` | text, **UNIQUE** | 품목제조신고번호. **upsert 기준 키** | – |
| `product_name` | text | 제품명. "전량수출용"이 들어간 제품은 동향에서 제외됨 | 검색, 최근 신고 목록 |
| `manufacturer` | text | 업소명 원문 그대로 (공장 표기 정리는 분석기가 함) | 제조사 순위 |
| `registered_at` | date | 신고(허가)일자. 동향의 시간축 | 월별 건수, 최근 3개월 |
| `functionality` | text | **쉼표로 구분된 짧은 기능성 분류** (예: `눈, 혈행, 인지기능/기억력`) | 검색, 기능성 순위 |
| `functionality_details` | text | 기능성 문구 원문 | 검색 |
| `functional_ingredients` | text[] | 개별인정·고시 기능성 원재료명 | 검색(GIN 인덱스), 원료 빈도 |
| `ingredient_dosages` | jsonb | `[{ingredient, amount, per_serving?, range?}]` — **기준규격의 기능·지표성분**과 함량. 못 뽑으면 `[]` (null 말고) | 원료 동향, 함량 예 |
| `collected_at` | timestamptz | 이 행을 마지막으로 쓴 시각. **매 upsert마다 갱신** | "자료 기준" 표시 |
| `detail_url` | text | 상세 링크. 지금은 전부 공통 페이지라 분석기가 안 씀 | – |
| `search_text` | text, **자동 생성** | `product_name + functionality + functionality_details`. DB가 알아서 채우는 컬럼(GENERATED STORED)이라 **수집기는 쓰지 않는다.** trigram 인덱스 `idx_health_foods_search_text_trgm` | 검색 (2026-12-11 추가) |

`ingredient_dosages[].ingredient`는 기준규격에 적힌 성분명(예: `루테인`, `EPA와 DHA의 합`, `프로바이오틱스 수`)을 그대로 넣는다. 띄어쓰기·동의어 정리는 분석기(`lib/trends.ts`)가 한다.

## 4. 수집 규칙

1. **증분 수집:** 매일 새벽, 변경일자 인자(예: `CHNG_DT=어제`)로 바뀐 것만 받아 `report_number` 기준 upsert.
2. **밀린 구간 먼저 채우기:** 2026-04 이후 신고분이 거의 비어 있다(4월 273건, 5월 10건, 6월 5건 — 평소 월 500건 안팎). 첫 실행에서 **2026-03-01 이후 전체**를 다시 받아 upsert.
3. **삭제하지 않기:** 생산 종료·취하도 행을 지우지 말고, 필요하면 상태 컬럼을 새로 추가.
4. 실패 시 테이블을 비우거나 부분 덮어쓰기 하지 않는다 (분석기는 0건을 "DB 문제"가 아니라 "결과 없음"으로 보여 줄 수 있음).

## 5. 보안 (2026-12-11 적용)

`health_foods`에 RLS를 켜고 읽기 전용 정책을 걸었다. `anon` 키로는 읽기만 되고, 추가·수정·삭제는 막힌다(확인 완료). 수집기는 반드시 `service_role` 키로 써야 한다. `service_role`은 RLS를 우회하므로 별도 쓰기 정책은 필요 없다.

```sql
ALTER TABLE public.health_foods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read" ON public.health_foods FOR SELECT USING (true);
```

## 6. 분석기 쪽 반영 시점

메인 동향 보드는 ISR로 1시간마다 다시 집계한다. 수집기가 DB를 갱신하면 늦어도 1시간 뒤 화면에 반영된다. 덜 채워진 달은 자동으로 "집계 중"으로 빠진다.
