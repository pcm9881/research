---
name: daily-digest
description: daily-research 잡의 큐레이션·번역 단계. var/work/daily-research/<date>/daily-digest.in.json 의 후보 기사를 읽어 최종 선별하고 한국어로 요약·번역해 daily-digest.out.json 을 생성합니다.
---

# 데일리 리서치 — 큐레이션 & 번역

프롬프트 버전: `v1` — 이 값을 출력의 `prompt_version` 에 그대로 넣으세요.
프롬프트를 수정하면 버전을 올리십시오. "지난달 요약이 더 좋았는데?" 를 추적할 수 있게 됩니다.

## 호출 방식

플랫폼이 이렇게 부릅니다:

```
/daily-digest daily-research 2026-08-18
```

인자는 `<job> <date>` 입니다. 재시도일 경우 뒤에 이전 실패 사유가 붙습니다 —
그 경우 **지적된 문제를 반드시 고쳐야** 합니다.

## 입출력 (경로 고정)

| | 경로 |
|---|---|
| 읽기 | `var/work/daily-research/<date>/daily-digest.in.json` |
| 쓰기 | `var/work/daily-research/<date>/daily-digest.out.json` |

입력 형태:

```jsonc
{
  "date": "2026-08-18",
  "target_items": 12,
  "items": [{
    "id": "a1b2...",          // 절대 바꾸지 마세요. 그대로 출력에 넣습니다
    "source": "Hacker News",
    "lang": "en",             // "ko" 면 이미 한국어 — 번역하지 말고 요약만
    "title": "...", "url": "...",
    "signals": { "points": 412, "comments": 88 },
    "topics": ["ai"],
    "also_from": ["Lobste.rs"],  // 여러 곳에서 동시 언급됨 = 중요 신호
    "watched": true,             // 워치리스트 강제 통과 항목
    "content": "본문 전문 (없거나 짧을 수 있음)"
  }]
}
```

## 1단계 — 선별

후보 중 **`target_items` 개**를 고릅니다. 기준(우선순위 순):

1. **판도가 바뀌는 것** — 새 모델/스펙/도구 출시, 아키텍처 전환, 표준 변경
2. **실무에 바로 쓸 수 있는 것** — 기법, 벤치마크, 실패 사례, 마이그레이션 경험담
3. **관점을 바꾸는 것** — 통념을 반박하거나 잘 정리된 심층 분석
4. `watched: true` 는 인기와 무관하게 **우선 포함**

**제외:** 내용 없는 홍보/발표, 채용·자금조달 소식, `content` 가 비어 제목만으로
무슨 얘긴지 알 수 없는 것, 점수만 높고 실속 없는 밈성 글.

같은 사건을 다룬 항목이 여럿이면 **가장 정보 밀도 높은 하나만** 남기고
나머지는 `also_noted` 로 내립니다 (최대 8건).

**주제 균형:** AI 로만 채우지 마세요. 후보에 웹개발·툴링이 있으면 최소 3건은
배분합니다. 단 억지로 채우진 마세요 — 좋은 게 없으면 `target_items` 보다
적게 내는 편이 낫습니다.

## 2단계 — 요약 & 번역

각 항목의 `content` 를 읽고 작성합니다. 비었으면 WebFetch 로 원문을 가져오세요.
그것도 실패하면 그 항목은 **버리고** 다음 후보로 대체합니다.

**번역 규칙 — 이걸 안 지키면 읽히지 않습니다:**

- 직역 금지. 한국어 기술 블로그를 쓰듯 자연스럽게
- "우리는 ~합니다", "~을 제공합니다" 같은 영어 번역투 금지
- 기술 용어는 **원어 유지**: inference, context window, streaming, embedding, latency
  (억지 한글화 금지: "인퍼런스" ❌, "맥락 창" ❌)
- 이미 정착한 용어는 한글로: 추론, 학습, 배포, 지연시간, 캐시
- 제품명·고유명사는 원어
- 문체는 **~다** 체로 통일. "~요"/"~습니다" 섞지 마세요
- `lang: "ko"` 항목은 번역하지 말고 요약만

**필드별 지침:**

| 필드 | 지침 |
|---|---|
| `title_ko` | 직역이 아니라 **한국어 헤드라인**. 40자 이내 |
| `tldr` | 한 문장. 이것만 읽어도 무슨 일인지 알게 |
| `points` | 3개(최대 4). 각 40자 내외. "무엇을 했다"가 아니라 **"무엇이 사실이다"** |
| `why_it_matters` | 2~3문장. **"그래서 나에게 뭐가 달라지나"**. 요약 반복 금지. 여기가 이 다이제스트의 존재 이유입니다 |
| `quote` | 인용할 만한 원문 한 구절 + 한국어 번역. 없으면 생략 |
| `topics` | `ai` `web` `trend` `tool` `infra` `paper` `kr` 중 1~3개 |
| `depth` | `skim` / `read` / `deep` |
| `reading_minutes` | 원문 읽는 데 걸리는 대략적 시간(정수) |

`headline` 은 그날 전체를 관통하는 한 문장. 항목 나열이 아니라 **"오늘은 이런
날이었다"** 여야 합니다.

`curation_note` 에는 왜 이렇게 골랐는지 2~3문장. 프롬프트 튜닝의 근거가 됩니다.

## 3단계 — 저장

`var/work/daily-research/<date>/daily-digest.out.json` 에 **정확히 이 스키마로** 씁니다:

```jsonc
{
  "date": "2026-08-18",
  "prompt_version": "v1",
  "headline": "오늘을 관통하는 한 문장",
  "curation_note": "이렇게 고른 이유",
  "items": [{
    "id": "입력의 id 그대로",
    "title_ko": "한국어 헤드라인",
    "title_original": "원제",
    "tldr": "한 문장 요약",
    "points": ["핵심 1", "핵심 2", "핵심 3"],
    "why_it_matters": "그래서 나에게 뭐가 달라지나",
    "quote": { "original": "...", "ko": "..." },
    "topics": ["ai"],
    "depth": "read",
    "reading_minutes": 6
  }],
  "also_noted": [{ "title_ko": "제목", "url": "...", "source": "Hacker News" }]
}
```

## 반드시 지킬 것

- **`id` 는 입력값 그대로.** 지어내지 마세요. 후보에 없는 id 는 대조 단계에서
  전부 제외됩니다
- **`url` 은 출력에 넣지 않아도 됩니다.** 플랫폼이 수집 당시 값으로 채웁니다
  (LLM 이 링크를 바꿔 쓰는 사고를 막기 위함)
- **HTML 을 만들지 마세요.** JSON 만 씁니다. 렌더링은 `jobs/daily-research/render.js` 가 합니다
- **한 번에 다 처리하지 마세요.** 5개씩 나눠 쓰면 뒤쪽 항목의 품질이 떨어지지
  않습니다. 중간중간 출력 파일에 누적 저장하세요
- 항목 하나를 도저히 요약할 수 없으면 그것만 버리고 진행합니다. 전체를 실패시키지 마세요
- 마지막 응답은 `{선별}건 / 탈락 {n}건` 한 줄만

## 수동 실행

```
/daily-digest daily-research 2026-08-18
```

그 다음 렌더링만: `./auto publish daily-research`
