# Daily Research

매일 아침 AI · 웹개발 · 트렌드를 수집해서 **큐레이션 → 한국어 요약 → HTML 기록 → Slack 알림**까지
자동으로 처리하는 파이프라인.

번역·요약은 Claude API 가 아니라 **Claude Code 헤드리스 모드(`claude -p`)** 로 처리합니다.
구독 인증을 그대로 쓰므로 API 비용이 들지 않습니다.

```
08:30  수집 → 중복제거 → 본문추출 → Claude Code 큐레이션 → HTML 생성
09:00  Slack 발송 (여러 워크스페이스, 주제별 라우팅)
```

## 설계 원칙

**결정론적인 것은 전부 코드로.**
RSS 파싱, 중복 제거, 스코어링, HTML 렌더링, Slack 전송은 전부 스크립트입니다.
Claude Code 는 **판단이 필요한 지점(큐레이션·요약·번역)에만** 투입합니다.

**LLM 에게 HTML 을 직접 쓰게 하지 않습니다.**
매일 레이아웃이 미묘하게 달라지고 태그가 깨집니다. LLM 은 `digest.json` 만 생성하고
렌더링은 고정 템플릿이 합니다. 덕분에 디자인을 고치면 과거 기록 **전체**가 같이 갱신됩니다.

**2단계 필터링.**
123건을 전부 LLM 에 넣으면 토큰 낭비에 품질도 떨어집니다.
룰 기반으로 60건까지 줄이고 → Claude Code 가 읽고 최종 12건 선별 → 그것만 깊게 요약합니다.

## 파이프라인

| 단계 | 담당 | 산출물 |
|---|---|---|
| 1. 수집 | `src/collect/*` — 소스별 어댑터 | `work/<date>/raw.json` |
| 2. 중복제거·스코어링 | `src/pipeline/score.js` — 룰 기반 | 후보 60건 |
| 3. 본문 추출 | Readability → jina.ai 폴백 | `cache/content/*.md` |
| 4. **큐레이션·번역** | **Claude Code** (`.claude/skills/daily-digest/`) | `work/<date>/digest.json` |
| 5. 렌더링 | 고정 템플릿 | `docs/YYYY/MM/DD.html` |
| 6. 알림 | Slack Block Kit | 부모 5건 + 스레드 |

각 단계 산출물이 디스크에 남으므로 **중간부터 재실행**할 수 있습니다.
요약만 다시 돌리고 싶으면 4단계부터 하면 됩니다.

## 설치

```bash
npm install
cp .env.example .env    # 토큰과 SITE_BASE_URL 채우기
```

### Slack 앱 만들기 (워크스페이스마다)

**매니페스트로 만드세요.** 스코프를 하나씩 클릭할 필요가 없고, 나중에 스코프를
추가하느라 재설치·재발급하는 일을 막아줍니다.

1. Slack 에서 받을 채널을 먼저 만듭니다 (예: `#daily-research`)
2. https://api.slack.com/apps → **Create New App** → **From a manifest**
3. 워크스페이스 선택 → **YAML** 탭 → `scripts/slack-app-manifest.yaml` 내용 붙여넣기 → Next → Create
4. 좌측 **OAuth & Permissions** → **Install to Workspace** → Allow
5. **Bot User OAuth Token** (`xoxb-` 로 시작) 복사 → `.env` 의 `SLACK_TOKEN_PERSONAL`
   - 바로 위의 `xoxp-` (User OAuth Token) 가 아닙니다. 헷갈리기 쉬운 지점입니다
6. private 채널이면 해당 채널에서 `/invite @Daily Research`
   (public 채널은 `chat:write.public` 덕분에 초대 없이도 됩니다)
7. `config/slack.js` 에서 해당 워크스페이스 `enabled: true`

확인:

```bash
npm run slack:check            # 토큰·워크스페이스·채널·스코프 진단 (전송 안 함)
npm run slack:check -- --send  # 실제로 테스트 메시지 1건 전송
```

회사 워크스페이스를 추가할 때는 같은 매니페스트로 앱을 **하나 더** 만들고
`SLACK_TOKEN_COMPANY` 에 넣은 뒤 `config/slack.js` 의 `company` 를 켜면 됩니다.

### GitHub Pages

Settings → Pages → Source: `main` 브랜치 `/docs` 폴더.
`.env` 의 `SITE_BASE_URL` 을 발행된 URL 로 맞추세요 (Slack "전체 보기" 링크에 쓰입니다).

## 실행

```bash
npm run dry          # 전체 실행하되 Slack 은 안 보냄 ← 개발 중엔 항상 이것부터
npm run daily        # 실제 실행
npm run collect      # 수집~본문추출까지만
npm run curate       # Claude Code 큐레이션만 (collect 이후)
npm run render       # digest → HTML 만 다시 생성
node src/cli.js status
```

날짜 지정: `npm run render -- --date 2026-08-18`

생성된 사이트 확인:

```bash
npm run serve   # http://localhost:4000
```

> `docs/index.html` 을 파일로 바로 열어도(`file://`) 대부분 잘 보이지만
> **검색 페이지만은 동작하지 않습니다.** `search-index.json` 을 `fetch` 하는데
> 브라우저가 `file://` 에서의 fetch 를 CORS 로 막기 때문입니다.
> `npm run serve` 로 띄우면 정상 동작하고, GitHub Pages 에서도 문제 없습니다.

큐레이션 프롬프트를 튜닝할 때는 대화형으로 똑같이 돌려볼 수 있습니다:

```
claude
> /daily-digest 2026-08-18
```

자동 실행과 수동 실행이 **완전히 같은 경로**(`.claude/skills/daily-digest/SKILL.md`)를 탑니다.

## 자동 실행 (launchd)

```bash
./scripts/install-launchd.sh
launchctl kickstart -p gui/$(id -u)/com.276.daily-research   # 즉시 테스트
tail -f runs/launchd.err.log
```

**맥이 자고 있으면 `StartCalendarInterval` 은 그냥 건너뜁니다.** 보완책 두 가지:

- `RunAtLoad` + `--catchup` — 깨어날 때 오늘 실행이 없으면 자동으로 돌립니다 (기본 설정됨)
- 아예 깨워서 실행: `sudo pmset repeat wakeorpoweron MTWRFSU 08:25:00`

`run-daily.sh` 가 PATH 를 직접 잡습니다. launchd 는 `.zshrc` 를 읽지 않아서
nvm 의 node 와 `~/.local/bin/claude` 를 못 찾는 게 이 프로젝트에서 **가장 흔한 사고**입니다.

## 개인화

`config/interests.js` 가 이 프로젝트의 심장입니다.

```js
boost: [{ pattern: 'agent|MCP|tool use', weight: 2.0 }]
mute:  [{ pattern: 'crypto|web3|NFT',    weight: 0.05 }]
watchlist: ['claude code']   // 인기와 무관하게 무조건 통과
```

2주쯤 돌려보고 "이건 왜 왔지?" 는 `mute` 에, "이건 놓치기 싫다" 는 `boost` 에 넣으세요.

`config/sources.js` 는 의도적으로 좁게 시작합니다. `enabled: false` 인 것들이 확장 후보입니다.

## 알려진 제약

- **Anthropic 공식 RSS 없음** — `rss.xml`, `news/feed.xml` 모두 404. 릴리스는 Hacker News +
  Simon Willison + `watchlist` 가 잡아줍니다.
- **Reddit JSON API 403** — 인증 없이는 막힙니다. `.rss` 엔드포인트로 우회했으나
  score/댓글수 지표를 못 받습니다. 정확한 지표가 필요하면 Reddit OAuth 앱이 필요합니다.
- **web.dev / Chrome Developers** — 2026-08 기준 static feed 가 5~6월에 멈춰 있습니다.
  발행이 재개되면 자동으로 잡히지만, 2주 뒤에도 0건이면 끄세요.
- 페이월/봇차단 사이트는 본문 추출이 실패합니다. 요약문으로 폴백하며 파이프라인은 계속됩니다.

## 로드맵

- [x] **Phase 1** — 수집 → 큐레이션 → HTML → Slack 1채널
- [ ] **Phase 2** — 멀티 워크스페이스 라우팅, 소스 확대, Reddit OAuth
- [ ] **Phase 3** — 주간 롤업, 태그별 페이지
- [ ] **Phase 4** — Slack 이모지 리액션(👍/👎/🔖)으로 `interests.js` 자동 튜닝.
      **이게 남의 뉴스레터와 차별화되는 유일한 기능입니다.**
- [ ] 🔖 북마크 → 주말 딥다이브 리포트
- [ ] NotebookLM(`nlm`) 연동 — 출근길 한국어 오디오 브리핑
