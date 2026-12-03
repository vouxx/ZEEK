# Implementation Plan: ZEEK

## Summary

Next.js App Router 기반 풀스택 앱으로, Claude API(웹 검색)로 뉴스를 수집하고
Neon PostgreSQL에 저장한 뒤 웹 UI와 Resend 이메일로 전달한다.

## Requirements

1. Claude API + 웹 검색으로 일일 뉴스 수집 (8개 카테고리, 30~40개)
2. 웹 UI: 아이폰 목업 + 다크모드 + 아카이브
3. 이메일 구독/발송 (평일 자동, 환영 이메일)
4. Vercel Cron 자동화 (생성 KST 00:00, 발송 KST 08:00)

## Critical Files

### Core Logic

- `src/lib/claude.ts` — Claude API 호출(웹 검색), 뉴스 수집, 출처 URL 검증, 월간 요약
- `src/lib/digest.ts` — 다이제스트 생성/조회, 이메일 발송, 아카이브 데이터
- `src/lib/constants.ts` — 카테고리 8개 정의
- `src/types/digest.ts` — TypeScript 타입/인터페이스

### API Routes

- `src/app/api/cron/generate/route.ts` — 다이제스트 생성 크론
- `src/app/api/cron/send/route.ts` — 이메일 발송 크론
- `src/app/api/cron/monthly-summary/route.ts` — 월간 요약 수동 생성
- `src/app/api/subscribe/route.ts` — 구독 등록
- `src/app/api/unsubscribe/route.ts` — 구독 해지

### UI Components

- `src/app/layout.tsx` — 아이폰 목업 프레임 + 반응형
- `src/app/template.tsx` — 페이지 전환 애니메이션
- `src/components/DigestList.tsx` — 뉴스 목록 + 카테고리 드롭다운
- `src/components/DigestCard.tsx` — 뉴스 카드
- `src/components/MonthSection.tsx` — 아카이브 월별 섹션
- `src/components/Header.tsx` — 스크롤 감지 헤더
- `src/components/StatusBar.tsx` — 아이폰 상태바
- `src/components/ThemeProvider.tsx` — 다크모드 컨텍스트

### Email

- `src/emails/DigestEmail.tsx` — 다이제스트 이메일 템플릿
- `src/emails/WelcomeEmail.tsx` — 환영 이메일 템플릿

### Database

- `prisma/schema.prisma` — Digest, DigestItem, MonthlySummary, Subscriber

## Architecture

### Data Flow

```text
Claude API (web_search 서버 도구)
       ↓
  [뉴스 JSON + 웹 검색 결과 URL 목록]
       ↓
  claude.ts: 출처 URL 검증 (검색 결과에 있는 URL만 / !ducky fallback)
       ↓
  digest.ts: DB 저장 (Prisma → Neon PostgreSQL)
       ↓
  ┌─────────┐     ┌────────────┐
  │ Web UI  │     │ Email Send │
  │ (SSR)   │     │ (Resend)   │
  └─────────┘     └────────────┘
```

### Cron Schedule

```text
UTC 15:00 (KST 00:00) ─→ /api/cron/generate
                              ├─ 다이제스트 생성
                              └─ 이번 달 월간 요약 갱신

UTC 23:00 (KST 08:00) ─→ /api/cron/send
                              └─ 평일만 이메일 발송
```

### Domain Model

```text
Digest
├── id (CUID)
├── date (unique)
├── createdAt
└── items[]
    └── DigestItem
        ├── id, digestId (FK)
        ├── category, title, summary
        ├── whyItMatters, sourceUrl
        └── order

MonthlySummary
├── id (CUID)
├── year, month (unique pair)
└── content (AI 요약 텍스트)

Subscriber
├── id (CUID)
├── email (unique), active
├── token (unique, 해지용)
└── createdAt, unsubscribedAt?
```

### 출처 URL 검증 Flow

```text
모델이 아이템마다 적은 sourceUrl
       ↓
  1. 응답의 web_search_result / 인용(web_search_result_location) URL을 모두 수집
  2. 정규화(해시·끝 슬래시 제거) 후 일치하는 URL이 있으면 그대로 사용
  3. 없으면 → DuckDuckGo !ducky fallback (지어낸 URL 차단)
       ↓
  실제 기사 URL
```

## Verification

### Build

```bash
npm run build
```

### Lint

```bash
npm run lint
```

### Manual Test

1. `npm run dev` → 홈페이지에서 다이제스트 표시 확인
2. `/api/cron/generate` 호출 → DB에 다이제스트 생성 확인
3. `/api/cron/send` 호출 → 이메일 수신 확인
4. `/subscribe` → 구독 후 환영 이메일 수신 확인

## Considerations

### Claude API 비용

유료(선불 크레딧). 토큰 요금 + 웹 검색 1,000회당 $10.
생성 1회당 검색 횟수를 `ANTHROPIC_MAX_SEARCHES`(기본 15)로 제한하고, 일 2회(다이제스트 + 월간 요약)만 호출.
생성마다 토큰 수와 검색 횟수를 `[claude]` 로그로 남겨 실제 비용을 추적.

### Vercel Hobby 타임아웃

maxDuration 300초 설정. Claude API 웹 검색 응답이 수 분 소요 가능 (스트리밍으로 수신, 재시도 1회).

### 공식 SDK 사용

`@anthropic-ai/sdk`로 호출. 키는 `ANTHROPIC_API_KEY`, 모델은 `ANTHROPIC_MODEL`(기본 `claude-sonnet-5-5`).

---

## 구현 계획

> 새로운 기능의 구현 계획은 여기에 추가

### Gemini → Claude API 전환 (2026-12-03)

**배경**: Gemini 무료 티어에서 Google Search grounding을 쓸 수 없게 되어(전 모델 429) 12/2부터 다이제스트 생성 중단.

**변경**:

1. `src/lib/gemini.ts` → `src/lib/claude.ts`. 외부에 노출하는 함수(`fetchAllNews`, `generateMonthlySummary`)와 반환 형태는 그대로.
2. 뉴스 수집: `client.messages.stream(...).finalMessage()` + `web_search_20260209` 서버 도구(`max_uses`로 검색 상한), adaptive thinking.
3. `stop_reason` 처리: `pause_turn`은 응답을 그대로 붙여 최대 3회 이어받기, `refusal`은 오류, `max_tokens`는 경고 로그.
4. 출처 URL: 모델이 적은 `sourceUrl`이 응답 안의 검색 결과 URL과 일치할 때만 사용, 아니면 !ducky.
5. 구조화 출력(`output_config.format`)은 쓰지 않음 — 웹 검색은 인용이 항상 켜지고 인용은 구조화 출력과 함께 쓸 수 없어, 텍스트에서 JSON 배열을 파싱.
6. 월간 요약: 도구 없는 `client.messages.create` 1회.
7. 실패 로그: API 오류는 `상태코드 + 메시지`(크레딧 부족·인증 실패 구분 가능), 결과 0개면 다이제스트 저장 안 함.

**환경 변수**: `ANTHROPIC_API_KEY`(필수), `ANTHROPIC_MODEL`(선택), `ANTHROPIC_MAX_SEARCHES`(선택). `GEMINI_API_KEY`, `GEMINI_MODEL`은 더 이상 쓰지 않음.
