# health_foods 데이터 계약 (수집기 ↔ 건기식분(건강기능식품 분석 플랫폼))

> **2026-12-11 업데이트:** 수집은 이제 Supabase Edge Function `mfds-collector`(이 레포 `supabase/functions/mfds-collector/`)가 맡는다. 예전 브라우저 예약 작업 "Mfds daily collector"는 그날 날짜 제품만 가져와서 6월 이후 거의 수집하지 못했고, 공개 키로 쓰던 방식이라 RLS 적용 후에는 쓰기가 막힌다. 아래 4절 참고.

이 문서는 **MFDS 매일 수집기**(별도 대화에서 설계 중)와 **건기식분(건강기능식품 분석 플랫폼, 구 건기식 컨셉 분석기)**(이 레포, health-concept-mvp.vercel.app)가 같은 테이블을 나눠 쓰기 위한 약속이다. 한쪽이 바꾸면 다른 쪽이 깨질 수 있는 부분만 적었다.

## 1. 역할 분담

| | 수집기 | 분석기(이 레포) |
|---|---|---|
| 하는 일 | 식약처 건강기능식품 품목신고 자료를 매일 받아 `health_foods`에 **쓰기** | `health_foods`를 **읽기만** 해서 검색·동향 화면을 만든다 |
| 키 | `service_role` 키 (서버에서만, 절대 `NEXT_PUBLIC_` 금지) | `anon` 키 (공개돼도 읽기만 가능해야 함) |

일반식품(I1250 품목제조보고)·원재료(C002)는 이 테이블에 넣지 않는다. 그쪽은 같은 DB의 `market` 스키마(시장 조사 대화가 2026-12-11 생성)를 쓴다.

**이름 충돌 방지:** 건기식 쪽이 이미 쓰는 이름 — Edge Function `mfds-collector`(`mfds-probe`는 빈 함수), pg_cron 작업 `mfds-collector`, 테이블 `public.collector_state`·`public.collector_runs`, 함수 `public.collector_claim`. 시장 조사 쪽은 다른 이름을 쓴다.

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

## 4. 수집 방식 (2026-12-14부터: 식약처 오픈API)

### 4-1. 건강기능식품 신고 — `mfds-api-sync` (I0030)

- **출처:** 식약처 오픈API I0030(건강기능식품 품목제조 신고사항 현황). 인증키는 Supabase 비밀값 `MFDS_API_KEY`(대화·코드에 남기지 않음).
- **실행:** pg_cron `mfds-api-sync`가 10분마다 호출. 전체 동기화(1,000건씩, 실행당 5회) 후에는 6시간마다 `CHNG_DT`(변경일자) 이후분만 받아 **신규와 수정분을 모두** 반영한다(3일 겹쳐 받음).
- **쓰기 규칙:** 원본은 `mfds_i0030`(raw jsonb)에, 분석용은 `health_foods`에 신고번호 기준 upsert. 기존 행도 최신 내용으로 덮어쓴다.
- **필드 매핑:** `functionality_details`=PRIMARY_FNCLTY, `quality_standards`=STDR_STND(→`ingredient_dosages`는 `parse.ts`), `functional_ingredients`/`other_ingredients`/`capsule_ingredients`=INDIV_/ETC_/CAP_RAWMTRL_NM(괄호 설명 제거), `recognition_nos`=개별인정형 인정번호(“제2025-70호”), `product_type`=PRDLST_CDNM, `mfds_updated_at`=LAST_UPDT_DTM.
- **`functionality`(짧은 기능성 태그):** API에는 없어서 `tags.ts`가 기능성 문구에서 규칙으로 만든다(예: 장 건강, 혈행, 기억력·인지). 전환 전 홈페이지 태그는 `functionality_portal`에 보존.
- **`api_listed`:** 최근 API 목록에 없으면 false(생산 중단·철회 추정, 2,118건). 지우지 않고 남긴다. `source`는 api | portal.
- **백업:** 전환 직전 전체를 `health_foods_backup_20261214`에 복사해 두었다.
- **예전 크롤링 수집기(`mfds-collector`):** cron 비활성. 코드는 비상용으로 남김.
- **주의:** API의 생산종료여부(PRODUCTION)는 전부 "아니오"라 쓸모가 없다.

### 4-2. 참고 자료 — `mfds-ref-sync` (주 1회)

- I2710 품목분류정보(고시형 원료의 1일 섭취량 상·하한) → 뷰 `ref_standards`
- I-0040 기능성 원료인정현황(개별인정형 인정번호·업체·기능성) → 뷰 `ref_recognitions`, 사용 현황은 테이블 `recognition_usage`(RLS 읽기 전용, `refresh_recognition_usage()`로 매일 갱신)
- 원본은 `mfds_reference`(service, row_key=해시, raw).

### 4-3. 수요·일반식품 — 관심 원료 목록 `ingredient_watchlist` 기준

- `naver-demand-sync`(주 1회): 네이버 검색어 트렌드(통합검색) 월간 추이 → `demand_trends`. 요청마다 기준어 '비타민'을 넣어 지수화. 비밀값 `NAVER_CLIENT_ID/SECRET`. 쇼핑 인사이트(식품 분야)는 2025년 7월 카테고리 개편 전후로 모든 원료가 약 1/10로 꺾이는 단절이 있어 쓰지 않는다.
- `refresh_general_food_month()`(매일): 다른 대화의 일반식품 수집 자료(market 스키마, 읽기만)에서 원료별 월간 신고 제품 수 → `general_food_monthly`. 첨가물 용도는 `exclude_patterns`로 일부 제외.
- `refresh_health_food_monthly()`(매일): 같은 기준의 건강기능식품 월간 신고 수 → `health_food_monthly`.
- 화면용 요약 뷰: `ingredient_signals`(최근 3개월 vs 그 전 12개월).

## 5. 보안 (2026-12-11 적용)

`health_foods`에 RLS를 켜고 읽기 전용 정책을 걸었다. `anon` 키로는 읽기만 되고, 추가·수정·삭제는 막힌다(확인 완료). 수집기는 반드시 `service_role` 키로 써야 한다. `service_role`은 RLS를 우회하므로 별도 쓰기 정책은 필요 없다.

```sql
ALTER TABLE public.health_foods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read" ON public.health_foods FOR SELECT USING (true);
```

## 6. 분석기 쪽 반영 시점

메인 페이지는 열릴 때마다 데이터 버전(행 수·마지막 수집 시각·최근 신고일)을 확인하고, 바뀌었을 때만 동향을 다시 집계한다. 수요·공급 신호와 개별인정 원료 목록은 1시간 캐시. 덜 채워진 달은 자동으로 "집계 중"으로 빠진다.

새로 만든 공개 읽기 테이블(`ingredient_watchlist`, `demand_trends`, `general_food_monthly`, `health_food_monthly`, `mfds_reference`, `recognition_usage`)은 모두 RLS + 읽기 전용 정책. `mfds_i0030`, `mfds_api_state`, `mfds_api_runs`, 백업 테이블은 정책 없음(서버 전용).
