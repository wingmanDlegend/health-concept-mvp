# 건기식분 — 건강기능식품 분석 플랫폼

식약처 건강기능식품 공개자료(약 44,000건)를 저장한 Supabase DB를 활용해, 사용자가 입력한 **제품 컨셉**에 대해 두 가지를 돌려주는 웹 서비스입니다.

1. **컨셉에 맞는 기존 건기식 추천** — DB를 키워드+LLM 으로 검색해 유사 컨셉 상위 제품 리스트를 제시합니다.
2. **상품성 높은 성분 제안** — 매칭된 제품들의 `functional_ingredients` 를 집계해 주력 성분 Top N 을 뽑고, LLM 이 차별화 성분까지 함께 큐레이션합니다.

스택은 **Next.js 14 (App Router) + TypeScript + Tailwind + Supabase JS + Anthropic SDK** 이고, Vercel 에서 바로 배포할 수 있습니다.

---

## 1. 로컬 실행

```bash
# 1) 의존성 설치
npm install

# 2) 환경변수 세팅
cp .env.example .env.local
# .env.local 을 열어서 아래 값을 채워줍니다:
#   NEXT_PUBLIC_SUPABASE_URL  (기본값 그대로 OK)
#   NEXT_PUBLIC_SUPABASE_ANON_KEY
#   ANTHROPIC_API_KEY  (선택 - 비워두면 키워드 전용 모드로 동작)

# 3) 개발 서버
npm run dev
# http://localhost:3000
```

### 환경변수

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | `https://oxoinfbfxmjvrblsutpl.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Supabase 프로젝트의 anon 키 |
| `ANTHROPIC_API_KEY` | ⭕ | 키가 있으면 LLM 키워드 추출/큐레이션이 활성화됩니다. 없으면 fallback 로직으로 동작합니다. |
| `ANTHROPIC_MODEL` | ⭕ | 기본 `claude-sonnet-4-6` |

## 2. 프로젝트 구조

```
app/
  layout.tsx            # 루트 레이아웃
  page.tsx              # 메인 UI (입력 → 결과)
  api/analyze/route.ts  # 분석 API 엔드포인트 (POST /api/analyze)
  globals.css           # Tailwind 진입점

lib/
  supabase.ts   # Supabase 클라이언트 + HealthFood 타입
  keywords.ts   # 컨셉 → 검색 키워드 (LLM + fallback)
  matcher.ts    # Supabase 쿼리 + 점수 기반 랭킹
  analyzer.ts   # functional_ingredients 빈도 분석
  curator.ts    # LLM 큐레이션 (요약 + 성분 추천)
```

## 3. 매칭/분석 파이프라인

```
[concept 입력]
   │
   ▼  lib/keywords.ts  (LLM: 한국어 컨셉 → 기능/원료 키워드 배열)
[keywords]
   │
   ▼  lib/matcher.ts   (Supabase: ILIKE + array overlap, score 계산)
[ScoredProduct[]]
   │
   ▼  lib/analyzer.ts  (functional_ingredients flatten → 빈도 Top N)
[IngredientStat[]]
   │
   ▼  lib/curator.ts   (LLM: 컨셉 포지션 요약 + 주력/차별화 성분 제안)
[CurationResult]
   │
   ▼  app/api/analyze/route.ts → JSON 응답
```

## 4. Vercel 배포

1. 이 레포를 GitHub에 push (아래 섹션 참고)
2. https://vercel.com/new 에서 GitHub 연동 → 이 레포 선택
3. Framework: **Next.js** 자동 감지됨
4. Environment Variables 섹션에 `.env.example` 기준으로 값 입력
5. Deploy

## 5. GitHub 에 처음 올리는 법

GitHub 저장소 만들기가 익숙하지 않다면 아래 순서를 그대로 따라하면 됩니다.

### a. github.com 에서 빈 저장소 만들기

1. https://github.com/new 접속
2. Repository name: 원하는 이름 (예: `health-concept-mvp`)
3. Public/Private 선택 → **Create repository** (초기화 옵션은 아무 것도 체크하지 않기)

### b. 로컬에서 push

저장소 루트에서 (이 폴더에서):

```bash
git init
git add .
git commit -m "feat: 건기식 컨셉 분석기 MVP 초기 커밋"
git branch -M main

# 방금 만든 repo 주소로 교체
git remote add origin https://github.com/<your-username>/health-concept-mvp.git

git push -u origin main
```

> GitHub 인증이 필요하면 Personal Access Token 또는 SSH 키를 사용합니다.
> macOS 의 경우 `brew install gh && gh auth login` 으로 `gh` CLI 로그인을 해두면 push 시 자동 인증됩니다.

### c. (선택) `gh` CLI 한 줄로 올리기

```bash
gh repo create health-concept-mvp --public --source=. --remote=origin --push
```

## 6. DB 스키마 (참고)

`public.health_foods` 테이블 주요 컬럼:

- `product_name`, `manufacturer`, `registered_at`
- `functionality`, `functionality_details` (기능성 설명)
- `functional_ingredients` (text[])
- `other_ingredients` (text[])
- `ingredient_dosages` (jsonb, 원료별 함량/% 범위)
- `detail_url` (원본 상세 페이지)

## 7. 한계 및 다음 단계

- **정확도**: 지금은 ILIKE + 배열 overlap 기반이라 동의어 처리가 약합니다. 추후 pgvector 임베딩 검색으로 업그레이드 가능.
- **함량 가이드**: `ingredient_dosages` 의 단위(mg/㎍/DFE)가 섞여 있어 자동 평균이 불안정 — LLM 프롬프트에 원자료 샘플만 노출하고 있습니다.
- **면책**: 본 서비스는 제품 개발 리서치용이며 의학적/규제적 판단을 대체하지 않습니다.
