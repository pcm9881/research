# Daily Research — 프로젝트 규칙

매일 아침 리서치를 수집·큐레이션·번역해서 HTML 로 기록하고 Slack 으로 알리는 파이프라인.

## 아키텍처에서 절대 흔들리면 안 되는 것

**1. 결정론적인 것은 코드로, 판단이 필요한 것만 LLM 으로.**
수집·중복제거·스코어링·렌더링·전송은 전부 `src/` 의 스크립트입니다.
Claude Code 는 4단계(큐레이션·요약·번역)에만 개입합니다.
"이건 LLM 이 하면 편할 텐데" 싶어도 결정론적으로 짤 수 있으면 코드로 짜세요.

**2. LLM 이 HTML 을 생성하지 않습니다.**
`digest.json` 만 만들고 렌더링은 `src/render/template.js` 가 합니다.
템플릿을 고치면 과거 기록 전체가 같이 갱신되는 게 이 구조의 핵심 이득입니다.

**3. LLM 출력은 항상 코드로 검증합니다.**
`validateDigest()` 를 우회하지 마세요. 특히 `id` 와 `url` 은 **입력값을 신뢰**하고
LLM 출력으로 덮어쓰지 않습니다 (환각으로 URL 이 바뀌는 사고 방지).

**4. 소스는 독립 실패합니다.**
어댑터 하나가 죽어도 나머지로 다이제스트가 나가야 합니다.
`try/catch` 를 걷어내거나 `Promise.all` 로 바꾸지 마세요.

**5. 단계별 산출물은 디스크에 남깁니다.**
`raw.json → candidates.enriched.json → digest.json` 각각이 파일로 남아야
중간부터 재실행할 수 있습니다. 메모리로만 흘려보내지 마세요.

## 자주 건드리게 될 파일

| 하고 싶은 것 | 파일 |
|---|---|
| 소스 추가/제거 | `config/sources.js` |
| 관심사 튜닝 | `config/interests.js` |
| Slack 채널·라우팅 | `config/slack.js` |
| 요약/번역 품질 | `.claude/skills/daily-digest/SKILL.md` |
| HTML 디자인 | `src/render/template.js`, `docs/assets/style.css` |

## 새 소스 어댑터 추가하기

`src/collect/<name>.js` 에 `export async function collect(cfg)` 를 만들고
`src/pipeline/collect.js` 의 `ADAPTERS` 에 등록합니다.
반환값은 정규화 전 형태입니다 — `normalize()` 가 나머지를 채웁니다:

```js
{ title, url, author, published_at, signals: {points, comments}, discussion_url, raw_summary }
```

## 개발 시 주의

- **Slack 이 실제로 나갑니다.** 개발 중엔 반드시 `npm run dry` 를 쓰세요.
- 같은 날 두 번 돌려도 Slack 은 한 번만 갑니다 (`delivered` 테이블). 이 멱등성을 깨지 마세요.
- 번역 프롬프트를 수정하면 `SKILL.md` 상단의 프롬프트 버전을 올리세요.
- `docs/` 는 **생성물**입니다. 직접 수정하지 말고 템플릿을 고친 뒤 `npm run render`.
- `work/`, `cache/`, `runs/`, `data/state.db` 는 gitignore 대상입니다.
  단 `data/digests/*.json` 은 **커밋합니다** — 렌더링 원본이라 이게 진짜 아카이브입니다.

## 테스트

파이프라인 전체는 네트워크에 의존하므로 단계별로 확인하세요:

```bash
npm run collect                  # 소스가 살아있는지 (몇 건씩 들어오는지 로그로 확인)
npm run curate                   # Claude Code 큐레이션 품질
npm run render && open docs/index.html
npm run notify -- --dry-run      # 어느 채널에 몇 건 갈지만 출력
```
