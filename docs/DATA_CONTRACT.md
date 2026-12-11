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

## 4. 수집 방식 (mfds-collector)

- **출처:** 식약처 건강기능식품 종합정보 서비스(data.mfds.go.kr/hid) — 기존 데이터와 같은 곳. 목록 API(`prdtSrchLstSelect.do`, 100건/페이지, 최신순)와 상세 페이지(`prdtDtlInfo.do`). 인증키 불필요.
- **실행:** pg_cron 작업 `mfds-collector`가 5분마다 호출. 실제 일은
  1. 백필: `collector_state.backfill_from`(2026-03-01) 이후 빠진 제품을 3페이지씩 이어서 채움. 페이지마다 진행 위치 저장.
  2. 백필 후: 11시간마다 최근 10일 목록을 다시 훑어 늦게 올라온 제품까지 채움.
  3. 그 외 호출은 바로 끝남. 4분 안 재실행은 `collector_claim`이 거절.
- **쓰기 규칙:** 신고번호가 이미 있으면 건너뛰고, 없는 제품만 추가(`ON CONFLICT DO NOTHING`). 기존 행은 수정하지 않는다.
- **필드:** `functionality`는 목록의 기능성 분류(`ftnltClsfCdNm`, 중복 제거), `ingredient_dosages`는 `parse.ts`가 기준규격에서 추출, 나머지는 상세 페이지 표 그대로.
- **기록:** `collector_runs`(실행마다 페이지·추가·이미 있음·실패 건수, 메모), `collector_state`(백필 위치, 마지막 스캔 시각). 둘 다 RLS로 service_role 전용.

### 4-1. 앞으로의 계획: 식약처 Open API(I0030)로 교체 (보류)

- 결정(2026-12-11): 지금은 포털 수집기(mfds-collector)로 운영한다.
- 식약처 인증키는 발급됐지만 시장 조사 쪽(식품 신고 데이터베이스 대화)의 일반식품 수집기와 같은 키를 쓴다. 그쪽이 과거 데이터 적재를 끝내 호출량이 줄면, 건기식도 I0030 증분 조회로 바꾼다.
- 바꿀 때 얻는 것: 생산종료여부(PRODUCTION)·최종수정일자(LAST_UPDT_DTM)로 기존 행의 변경 반영. 증분(CHNG_DT)은 호출일 기준 7일 전까지만 되므로 매일 빠짐없이 돌려야 한다.
- 예상 호출량: 건기식 신고는 하루 20건 안팎이라 증분 조회는 하루 1~2회(1회 최대 1,000건)면 충분하다.
- 시장 조사 쪽이 과거 적재를 마치면 이 문서나 사용자에게 알려 주면 된다.

## 5. 보안 (2026-12-11 적용)

`health_foods`에 RLS를 켜고 읽기 전용 정책을 걸었다. `anon` 키로는 읽기만 되고, 추가·수정·삭제는 막힌다(확인 완료). 수집기는 반드시 `service_role` 키로 써야 한다. `service_role`은 RLS를 우회하므로 별도 쓰기 정책은 필요 없다.

```sql
ALTER TABLE public.health_foods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read" ON public.health_foods FOR SELECT USING (true);
```

## 6. 분석기 쪽 반영 시점

메인 동향 보드는 ISR로 1시간마다 다시 집계한다. 수집기가 DB를 갱신하면 늦어도 1시간 뒤 화면에 반영된다. 덜 채워진 달은 자동으로 "집계 중"으로 빠진다.
