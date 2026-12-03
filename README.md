# ZEEK

AI 기반 한국어 데일리 기술 뉴스 큐레이션 서비스.

Claude AI가 웹 검색으로 매일 주요 기술 뉴스를 수집/요약하고, 웹과 이메일로 전달한다.

## Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript 5
- **Styling**: Tailwind CSS 4
- **Database**: PostgreSQL (Supabase)
- **AI**: Claude API (Sonnet 5.5) + 웹 검색
- **Email**: Resend + React Email
- **Deployment**: Vercel (Cron)

## Features

- 8개 기술 카테고리 뉴스 자동 수집 (AI/ML, Web Dev, Cloud/Infra, Security, Mobile, Startups, Open Source, Science/Tech)
- 웹 검색 결과 기반 출처 URL 검증 + DuckDuckGo fallback
- 카테고리별 필터링 웹 UI
- 월별 그룹 아카이브 (통계 + AI 요약)
- 이메일 구독/해지
- 아이폰 목업 UI (데스크톱) / 풀스크린 (모바일)
- 다크모드 지원
- About 페이지
- Vercel Cron 기반 일일 자동 생성 (UTC 15:00) + 평일 발송 (UTC 23:00)

## Getting Started

```bash
# 의존성 설치
npm install

# 개발 서버 실행
npm run dev
```

http://localhost:3000 에서 확인.

## Environment Variables

```bash
NEXT_PUBLIC_SUPABASE_URL=  # Supabase 프로젝트 URL
SUPABASE_SERVICE_ROLE_KEY= # Supabase service role 키
ANTHROPIC_API_KEY=         # Claude API 키 (유료, 선불 크레딧)
ANTHROPIC_MODEL=           # (선택) Claude 모델 ID (기본: claude-sonnet-5-5)
ANTHROPIC_MAX_SEARCHES=    # (선택) 생성 1회당 웹 검색 상한 (기본: 15)
RESEND_API_KEY=         # Resend API 키
RESEND_FROM_EMAIL=      # 발신 이메일 (예: "ZEEK <digest@zeek.dev>")
CRON_SECRET=            # 크론 인증 토큰
NEXT_PUBLIC_APP_URL=    # 앱 공개 URL
```

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── cron/            # 다이제스트 생성/발송 크론
│   │   ├── health/          # 헬스체크 API
│   │   ├── subscribe/       # 구독 API
│   │   └── unsubscribe/     # 구독 해지 API
│   ├── about/               # About 페이지
│   ├── archive/             # 아카이브 페이지
│   ├── digest/[date]/       # 날짜별 다이제스트 페이지
│   ├── subscribe/           # 구독 페이지
│   ├── unsubscribe/         # 구독 해지 페이지
│   └── page.tsx             # 홈 (최신 다이제스트)
├── components/              # React 컴포넌트
├── emails/                  # React Email 템플릿
├── lib/                     # 핵심 로직 (claude, digest, supabase, resend, constants)
└── types/                   # TypeScript 타입
prisma/                      # DB 스키마 (레거시, 참조용)
specs/                       # 스펙 및 계획 문서
scripts/                     # 유틸리티 스크립트
```

## Scripts

```bash
npm run dev              # 개발 서버
npm run build            # 프로덕션 빌드
npm run lint             # ESLint
node scripts/check-sources.mjs   # 수집된 출처 확인
node scripts/reset-digest.mjs    # 다이제스트 초기화
```

## Release

[commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) 기반 자동 버전 관리.

```bash
npm run ship          # 커밋 메시지 기반 자동 (feat→minor, fix→patch)
npm run ship:patch    # 강제 patch (0.0.X)
npm run ship:minor    # 강제 minor (0.X.0)
npm run ship:major    # 강제 major (X.0.0)
```

실행 시 자동 처리: 버전 bump → Footer 버전 업데이트 → CHANGELOG.md 갱신 → 릴리스 커밋 + 태그 → 푸시
