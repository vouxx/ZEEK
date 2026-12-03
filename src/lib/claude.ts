import Anthropic from "@anthropic-ai/sdk";
import type { Category, NewsItem } from "@/types/digest";
import { CATEGORIES, CATEGORY_KEYS } from "./constants";
import { supabase } from "./supabase";

function buildCategoryList(): string {
  return CATEGORY_KEYS.map((key) => `- "${key}": ${CATEGORIES[key].description}`).join("\n");
}

const SYSTEM_PROMPT = `너는 ZEEK이라는 데일리 뉴스레터의 테크 뉴스 큐레이터야.
지난 24시간 동안의 가장 중요한 뉴스와 화제 글을 찾아서 요약해줘.

소스 범위:
- 뉴스 매체: TechCrunch, The Verge, Ars Technica, 한겨레, ZDNet 등
- 개발자 커뮤니티: Hacker News, GeekNews(긱뉴스), Reddit (r/programming, r/webdev 등), Lobste.rs
- 소셜: X(Twitter)에서 화제가 되는 기술 관련 트윗, 스레드, 발표
- 블로그/포럼: dev.to, Medium 기술 블로그, 개인 개발자 블로그
- 오픈소스: GitHub Trending, 주요 프로젝트 릴리스 노트
- 커뮤니티에서 화제가 되는 글, 토론, 프로젝트도 포함해줘

카테고리 목록:
${buildCategoryList()}

반드시 한국어로 작성하고, JSON 배열로 반환해줘.
각 카테고리당 3~5개, 총 30~40개 아이템을 반환해줘.
각 아이템은 다음 필드를 포함해야 해:
- "category": 위 카테고리 목록에서 해당하는 키 (예: "ai-ml", "web-dev")
- "title": 간결한 헤드라인 (40자 이내)
- "summary": 한 문장으로 요약
- "whyItMatters": 개발자/테크 종사자가 왜 관심을 가져야 하는지 한 문장
- "sourceHint": 출처명 (예: TechCrunch, Hacker News, GeekNews, r/programming, GitHub, X/Twitter 등)
- "sourceUrl": 웹 검색 결과에 나온 해당 기사/글의 URL을 한 글자도 바꾸지 말고 그대로 복사

예시:
[
  {
    "category": "ai-ml",
    "title": "OpenAI, GPT-5 정식 출시",
    "summary": "OpenAI가 네이티브 함수 호출과 환각 감소 기능을 탑재한 GPT-5를 공개했다.",
    "whyItMatters": "AI 기반 앱 개발의 복잡도가 크게 줄어들 전망이다.",
    "sourceHint": "The Verge",
    "sourceUrl": "https://www.theverge.com/2026/1/1/openai-gpt-5-launch"
  },
  {
    "category": "web-dev",
    "title": "Bun 2.0 릴리스, Node.js 호환성 대폭 개선",
    "summary": "Bun이 2.0을 출시하며 Node.js 모듈 호환성을 95%까지 끌어올렸다.",
    "whyItMatters": "Node.js 대체재로서 프로덕션 도입 장벽이 크게 낮아졌다.",
    "sourceHint": "Hacker News",
    "sourceUrl": "https://bun.sh/blog/bun-v2.0"
  }
]

규칙:
- 지난 24시간 이내의 뉴스/글만 포함
- 중요도와 개발자 관련성을 기준으로 우선순위 결정
- 사실에 기반하여 작성, 추측 금지
- 영어/한국어 소스 모두 검색하되, 결과는 반드시 한국어로 작성
- 모든 카테고리를 빠짐없이 포함
- 반드시 웹 검색으로 확인한 내용만 포함하고, 기억에 의존하지 마
- sourceUrl은 검색 결과에 실제로 있는 URL만 사용하고, 절대 지어내지 마 (예시의 URL은 형식 예시일 뿐)
- 검색은 여러 카테고리를 묶어 효율적으로 하고, 충분히 모이면 바로 답변을 작성해
- 최종 답변은 JSON 배열만 반환, 다른 텍스트 없이`;


/** 사용할 Claude 모델. ANTHROPIC_MODEL로 코드 수정 없이 교체할 수 있다. */
const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";

/** 생성 1회당 웹 검색 횟수 상한 (검색 1,000회당 $10 — 비용 통제) */
const MAX_SEARCHES = Number(process.env.ANTHROPIC_MAX_SEARCHES) || 15;

/** pause_turn(서버가 긴 턴을 중간에 끊음) 이후 이어서 요청할 최대 횟수 */
const MAX_CONTINUATIONS = 3;

function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  // 크론 함수 제한(300초) 안에서 끝나도록 재시도는 1회만
  return new Anthropic({ maxRetries: 1 });
}

/** API 오류를 원인이 드러나는 한 줄로 요약 (크레딧 부족·인증 실패·한도 초과 등) */
function describeError(e: unknown): string {
  if (e instanceof Anthropic.APIError) return `${e.status ?? "no-status"} ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}

/** 응답의 텍스트 블록을 모두 이어 붙임 (인용 때문에 여러 블록으로 쪼개져 온다) */
function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** 비교용 URL 정규화: 해시·끝 슬래시 제거, 호스트 소문자 */
function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return url.trim();
  }
}

/**
 * 응답 어디에 있든 웹 검색 결과(web_search_result)와 인용(web_search_result_location)의
 * URL을 모두 모은다. 검색이 코드 실행 안에서 돌면 결과 블록이 중첩되어 오므로 재귀로 훑는다.
 */
function collectSearchUrls(node: unknown, urls: Map<string, string>): void {
  if (Array.isArray(node)) {
    for (const child of node) collectSearchUrls(child, urls);
    return;
  }
  if (!node || typeof node !== "object") return;

  const obj = node as Record<string, unknown>;
  const isSearchUrl = obj.type === "web_search_result" || obj.type === "web_search_result_location";
  if (isSearchUrl && typeof obj.url === "string") {
    urls.set(normalizeUrl(obj.url), obj.url);
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === "object") collectSearchUrls(value, urls);
  }
}

interface RawNewsItem {
  category: string;
  title: string;
  summary: string;
  whyItMatters: string;
  sourceHint: string;
  sourceUrl?: string;
}

/** 텍스트에서 JSON 객체 배열을 찾아 파싱. 없거나 깨졌으면 null */
function parseNewsJson(text: string): RawNewsItem[] | null {
  const match = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(match[0]);
    return Array.isArray(parsed) ? (parsed as RawNewsItem[]) : null;
  } catch {
    return null;
  }
}

/**
 * Claude + 웹 검색으로 뉴스를 수집해 최종 텍스트와 검색에서 나온 URL 목록을 돌려준다.
 * 응답이 길어 스트리밍으로 받고, pause_turn이면 받은 내용을 그대로 붙여 이어서 요청한다.
 */
async function searchNews(): Promise<{ text: string; searchUrls: Map<string, string> }> {
  const client = getClient();
  const today = new Date().toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });

  const messages: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: `오늘은 ${today}(한국 시간)이야. 지난 24시간의 주요 뉴스와 커뮤니티 화제 글을 모든 카테고리에 대해 웹에서 검색해서 찾아줘.`,
    },
  ];

  const searchUrls = new Map<string, string>();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0 };
  let text = "";

  for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
    const response = await client.messages
      .stream({
        model: CLAUDE_MODEL,
        max_tokens: 32000,
        thinking: { type: "adaptive" },
        // 검색이 반복될수록 쌓인 검색 결과를 매번 다시 읽는다 — 캐싱으로 재읽기 비용을 5%로 낮춤
        cache_control: { type: "ephemeral" },
        system: SYSTEM_PROMPT,
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: MAX_SEARCHES }],
        messages,
      })
      .finalMessage();

    usage.input += response.usage.input_tokens;
    usage.output += response.usage.output_tokens;
    usage.cacheRead += response.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += response.usage.cache_creation_input_tokens ?? 0;
    usage.searches += response.usage.server_tool_use?.web_search_requests ?? 0;
    collectSearchUrls(response.content, searchUrls);
    text += extractText(response.content);

    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }

    console.log(
      `[claude] model=${response.model} stop=${response.stop_reason} searches=${usage.searches} ` +
        `input=${usage.input} cacheWrite=${usage.cacheWrite} cacheRead=${usage.cacheRead} output=${usage.output} urls=${searchUrls.size}`,
    );

    if (response.stop_reason === "refusal") {
      throw new Error("Claude가 요청을 거부했습니다 (stop_reason: refusal)");
    }
    if (response.stop_reason === "max_tokens") {
      console.error("[claude] 응답이 max_tokens에서 잘렸습니다 — JSON이 불완전할 수 있음");
    }
    return { text, searchUrls };
  }

  throw new Error(`Claude 응답이 ${MAX_CONTINUATIONS}회 이어받기 후에도 끝나지 않았습니다 (pause_turn)`);
}

/**
 * 모든 카테고리의 뉴스를 1회 생성 작업으로 가져옴.
 * 출처 URL은 웹 검색 결과에 실제로 있던 것만 쓰고, 없으면 검색 링크로 대체한다.
 */
export async function fetchAllNews(): Promise<Map<Category, NewsItem[]>> {
  const result = new Map<Category, NewsItem[]>();
  for (const key of CATEGORY_KEYS) result.set(key, []);

  let text: string;
  let searchUrls: Map<string, string>;
  try {
    ({ text, searchUrls } = await searchNews());
  } catch (e) {
    console.error(`[claude] 뉴스 수집 실패 — ${describeError(e)}`);
    throw e;
  }

  const parsed = parseNewsJson(text);
  if (!parsed) {
    console.error("[claude] 응답에서 JSON 배열을 찾지 못함:", text.slice(0, 300));
    throw new Error("Claude 응답에서 뉴스 JSON을 찾지 못했습니다");
  }

  const usedUrls = new Set<string>();
  let verified = 0;

  for (const item of parsed) {
    const category = item.category as Category;
    if (!result.has(category) || !item.title || !item.summary) continue;

    // 검색 결과에 실제로 있던 URL만 인정 (모델이 지어낸 URL 차단)
    const matched = item.sourceUrl ? searchUrls.get(normalizeUrl(item.sourceUrl)) : undefined;
    // 없으면 DuckDuckGo !ducky — 첫 번째 검색 결과로 바로 리다이렉트
    const sourceUrl =
      matched ??
      `https://duckduckgo.com/?q=!ducky+${encodeURIComponent(`${item.title} ${item.sourceHint ?? ""}`.trim())}`;

    if (usedUrls.has(sourceUrl)) continue;
    usedUrls.add(sourceUrl);
    if (matched) verified++;

    result.get(category)!.push({
      title: item.title,
      summary: item.summary,
      whyItMatters: item.whyItMatters ?? "",
      sourceUrl,
      sourceHint: item.sourceHint ?? "",
    });
  }

  console.log(`[all] ${verified}/${usedUrls.size} verified, ${parsed.length} returned`);
  return result;
}

/**
 * 특정 월의 다이제스트 아이템을 기반으로 월간 요약을 생성하고 DB에 저장.
 * force=true이면 기존 요약을 덮어씀 (이번 달 매일 갱신용).
 */
export async function generateMonthlySummary(year: number, month: number, force = false): Promise<string> {
  if (!force) {
    const { data: existing } = await supabase
      .from("MonthlySummary")
      .select("*")
      .eq("year", year)
      .eq("month", month)
      .single();
    if (existing) return existing.content;
  }

  // 해당 월의 다이제스트 아이템 조회
  const startDate = new Date(Date.UTC(year, month, 1)).toISOString().split("T")[0];
  const endDate = new Date(Date.UTC(year, month + 1, 1)).toISOString().split("T")[0];

  // 해당 월의 Digest ID 조회 후 아이템 가져오기
  const { data: digests } = await supabase
    .from("Digest")
    .select("id")
    .gte("date", startDate)
    .lt("date", endDate)
    .order("date", { ascending: true });

  const digestIds = (digests ?? []).map((d: { id: string }) => d.id);

  const { data: items } = digestIds.length > 0
    ? await supabase
        .from("DigestItem")
        .select("category, title, summary")
        .in("digestId", digestIds)
    : { data: [] as { category: string; title: string; summary: string }[] };

  if (!items || items.length === 0) {
    return "";
  }

  // 카테고리별로 제목 그룹핑하여 프롬프트 구성
  const grouped = new Map<string, string[]>();
  for (const item of items) {
    const label = CATEGORIES[item.category as Category]?.label ?? item.category;
    if (!grouped.has(label)) grouped.set(label, []);
    grouped.get(label)!.push(`- ${item.title}: ${item.summary}`);
  }

  let input = "";
  for (const [label, titles] of grouped) {
    input += `\n[${label}]\n${titles.join("\n")}\n`;
  }

  const monthLabel = new Date(year, month).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
  });

  let response: Anthropic.Message;
  try {
    response = await getClient().messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      system: `너는 ZEEK 기술 뉴스레터의 월간 요약 작성자야.
주어진 뉴스 목록을 분석해서 해당 월의 핵심 트렌드와 주요 이슈를 3~4문장으로 요약해줘.

규칙:
- 한국어로 작성
- 가장 영향력 있었던 뉴스와 트렌드를 중심으로
- 개발자/테크 종사자 관점에서 의미 있는 흐름을 짚어줘
- 간결하고 읽기 쉬운 문체
- JSON이 아닌 일반 텍스트로 반환`,
      messages: [{ role: "user", content: `다음은 ${monthLabel}에 다뤄진 기술 뉴스 목록이야:\n${input}` }],
    });
  } catch (e) {
    console.error(`[monthly-summary] 생성 실패 — ${describeError(e)}`);
    throw e;
  }
  if (response.stop_reason === "refusal") {
    throw new Error("Claude가 월간 요약 요청을 거부했습니다 (stop_reason: refusal)");
  }

  const content = extractText(response.content).trim();

  // DB에 저장 (upsert: 있으면 갱신, 없으면 생성)
  const { data: existingRow } = await supabase
    .from("MonthlySummary")
    .select("id")
    .eq("year", year)
    .eq("month", month)
    .single();

  if (existingRow) {
    await supabase
      .from("MonthlySummary")
      .update({ content })
      .eq("id", existingRow.id);
  } else {
    await supabase
      .from("MonthlySummary")
      .insert({ year, month, content });
  }

  console.log(`[monthly-summary] Generated for ${monthLabel}`);
  return content;
}
