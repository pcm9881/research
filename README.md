# Automation

개인 자동화 플랫폼. **잡을 추가하면 스케줄링·발송·발행·관측이 따라옵니다.**

판단이 필요한 단계는 Claude API 가 아니라 **Claude Code 헤드리스 모드(`claude -p`)** 로
처리합니다. 구독 인증을 그대로 쓰므로 API 비용이 들지 않습니다.

```
launchd 에이전트 1개  →  5분마다 디스패처  →  cron 에 맞는 잡만 서브프로세스로
```

잡이 몇 개가 되든 launchd 에 등록하는 건 이것 하나뿐입니다.

## 왜 이 구조인가

잡 하나를 만들 때 실제로 반복되는 건 이런 것들이었습니다:

- launchd 가 nvm 의 node 를 못 찾음 · macOS TCC 가 파일을 막음
- 맥이 자면 예정 시각을 건너뜀 · 실패해도 조용함 · 같은 날 두 번 실행
- Slack 앱·토큰·채널 라우팅 · `claude -p` 호출과 출력 검증

**잡 고유한 건 "무엇을 수집하고 어떻게 판단할지" 하나뿐입니다.** 나머지를 전부
`core/` 로 내린 것이 이 저장소입니다.

| core/ 가 담당 | 잡이 담당 |
|---|---|
| 스케줄링(cron·catchup), 락, 타임아웃 | 무엇을 수집할지 |
| Claude Code 호출·스키마검증·전역직렬화 | 무엇을 기준으로 고를지 |
| Slack 전송·멱등성·주제라우팅 | 어떻게 보여줄지 |
| 발행 파일배치·인덱스·대시보드 | |
| 상태기록·실패알림·정체감지 | |

## 잡

| 잡 | 일정 | 내용 |
|---|---|---|
| `daily-research` | 08:30 KST (09:00 발송) | AI·웹개발·트렌드 수집 → 큐레이션 → 한국어 요약 → HTML + Slack |

발행: **https://pcm9881.github.io/automation/**

## 사용

```bash
./auto status                   # 모든 잡: 마지막 실행 / 상태 / 다음 예정
./auto doctor                   # 환경 진단 (TCC, PATH, claude, Slack, 잡, 스킬)
./auto run <job> --dry-run      # 전송 없이 전체 경로 실행
./auto run <job>                # 실제 실행
./auto history <job>            # 최근 실행 이력
./auto logs <job> --date …      # 그날 로그
./auto publish [job]            # 아카이브 → HTML 재생성
./auto new <name>               # 잡 스캐폴딩
```

## 잡 추가하기

```bash
./auto new weekly-rollup
```

`jobs/weekly-rollup/job.js` 와 `.claude/skills/weekly-rollup/SKILL.md` 가 생깁니다.
`meta` 와 `run(ctx)` 만 채우면 됩니다:

```js
export const meta = {
  description: '주간 롤업',
  schedule: '0 10 * * 1',                       // 월요일 10:00 KST
  notify: [{ workspace: 'personal', channel: '#daily-research' }],
  publish: { path: 'weekly' },
  skill: 'weekly-rollup',
  enabled: true,
};

export async function run(ctx) {
  ctx.stage('수집');
  const raw = await ctx.http('https://…').then((r) => r.json());

  ctx.stage('판단');
  return await ctx.claude('weekly-rollup', { raw }, { schema: MY_SCHEMA });
}
```

**등록 절차는 없습니다.** `jobs/` 를 스캔하므로 디렉토리가 생기면 `auto status`
와 스케줄러에 바로 나타납니다. launchd 는 다시 건드리지 않습니다.

`enabled: false` 로 시작해 `./auto run <job> --dry-run` 으로 검증한 뒤 켜세요.

## 설치

```bash
npm install
cp .env.example .env      # 토큰과 SITE_BASE_URL 채우기
./auto doctor             # 여기서 오류가 없어야 합니다
./scripts/install.sh      # launchd 에이전트 등록 (최초 1회)
```

### Slack 앱

**앱 하나로 모든 잡을 처리합니다** (채널만 다르게). 워크스페이스를 추가할 때만
앱을 하나 더 만듭니다.

1. 받을 채널을 먼저 만듭니다
2. https://api.slack.com/apps → **Create New App** → **From a manifest**
3. 워크스페이스 선택 → **YAML** 탭 → `scripts/slack-app-manifest.yaml` 붙여넣기
4. **OAuth & Permissions** → **Install to Workspace** → Allow
5. **Bot User OAuth Token**(`xoxb-`) 을 `.env` 에 — `xoxp-` 가 아닙니다
6. `config/workspaces.js` 에서 `enabled: true`
7. `./auto doctor --deep` 로 확인

### GitHub Pages

Settings → Pages → `main` 브랜치 **`/docs`** 폴더.
(`docs/` 가 발행 루트로 고정된 이유: Pages 는 브랜치 소스로 `/` 와 `/docs` 만 지원합니다.)

로컬 확인은 `npm run serve` 로 하세요. `file://` 로 열면 검색 페이지가
CORS 때문에 색인을 못 불러옵니다.

## 알아둘 환경 제약

실제로 겪고 고친 것들입니다. `./auto doctor` 가 전부 검사합니다.

- **`~/Documents`·`~/Desktop`·`~/Downloads` 에 두면 안 됩니다.** macOS TCC 가
  launchd 로 띄운 프로세스의 파일 읽기를 막아 `exit 126` 으로 죽습니다.
- **launchd 는 `.zshrc` 를 안 읽습니다.** `scripts/tick.sh` 가 PATH 를 직접 잡습니다.
- **맥이 자면 예정 시각을 건너뜁니다.** `catchup` 이 깨어날 때 복구하지만,
  정시 실행을 원하면: `sudo pmset repeat wakeorpoweron MTWRFSU 08:25:00`
- **Anthropic 공개 RSS 없음** (`rss.xml`, `news/feed.xml` 모두 404).
  HN + Simon Willison + 워치리스트가 커버합니다.
- **Reddit JSON API 는 인증 없이 403.** `.rss` 로 우회했고 score 지표는 못 받습니다.
- **web.dev / Chrome Developers** 는 2026-08 기준 피드가 5~6월에 멈춰 있습니다.

## 로드맵

- [x] 얇은 코어 + `daily-research` 이사
- [ ] 잡 #2 — 인터페이스가 실제로 맞는지 검증
- [ ] 통합 대시보드 페이지 (잡 상태 + 실행 이력)
- [ ] 외부 워치독 — 맥이 오래 꺼져 있으면 로컬 dead-man's switch 도 같이 죽습니다.
      실행 기록을 커밋하고 GitHub Actions 가 하루 한 번 staleness 를 검사하면
      맥 밖에서 감시가 됩니다
- [ ] Slack 이모지 리액션(👍/👎/🔖)으로 `interests.js` 자동 튜닝
