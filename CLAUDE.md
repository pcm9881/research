# Automation — 프로젝트 규칙

개인 자동화 플랫폼. 잡을 추가하면 스케줄링·발송·발행·관측이 따라옵니다.

## 이 저장소의 핵심 명제

**잡마다 반복되던 것을 전부 core/ 로 내렸습니다.**
잡을 하나 더 만들 때 다시 짜야 하는 건 "무엇을 수집하고 어떻게 판단할지"뿐입니다.

| core/ 가 담당 (건드릴 일 거의 없음) | 잡이 담당 |
|---|---|
| 스케줄링(cron·catchup), 중복실행 방지, 타임아웃 | 무엇을 수집할지 |
| Claude Code 호출·스키마검증·전역직렬화 | 무엇을 기준으로 고를지 |
| Slack 전송·멱등성·주제라우팅 | 어떻게 보여줄지 |
| 발행 파일배치·인덱스·대시보드 | |
| 상태기록·실패알림·정체감지 | |

## 절대 흔들리면 안 되는 것

**1. 결정론적인 것은 코드로, 판단이 필요한 것만 LLM 으로.**
수집·중복제거·스코어링·렌더링·전송은 전부 코드입니다. Claude Code 는
`ctx.claude()` 로 호출하는 판단 단계에만 개입합니다. "이건 LLM 이 하면 편할
텐데" 싶어도 결정론적으로 짤 수 있으면 코드로 짜세요.

**2. LLM 이 HTML 을 생성하지 않습니다.**
LLM 은 JSON 만 만들고 렌더링은 `jobs/<job>/render.js` 가 합니다.
같은 이유로 잡도 파일 경로를 직접 정하지 않습니다 — `render()` 는 상대경로와
내용만 돌려주고 배치는 `core/publish.js` 가 합니다. 그래야 사이트 구조를
한 번에 바꿀 수 있습니다.

**3. LLM 출력은 두 겹으로 검증합니다.**
`core/validate.js` 가 형식(스키마)을, 잡의 `reconcile()` 이 사실관계를 봅니다.
특히 **`id`/`url` 은 입력값을 신뢰**하고 LLM 출력으로 덮어쓰지 않습니다.
링크를 그럴듯하게 바꿔 쓰는 사고가 실제로 발생합니다.

**4. 무엇이든 독립 실패해야 합니다.**
소스 하나가 죽어도 다이제스트는 나가고, 잡 하나가 죽어도 디스패처와 다른 잡은
멀쩡해야 합니다. `try/catch` 를 걷어내거나 `Promise.all` 로 바꾸지 마세요.

**5. 단계별 산출물은 디스크에 남깁니다.**
`var/work/<job>/<date>/` 에 입출력이 남아야 중간부터 재실행할 수 있습니다.
`data/<job>/<date>.json` 은 **커밋합니다** — 렌더링 원본이자 진짜 아카이브입니다.

## 잡 추가하기

```bash
./auto new weekly-rollup      # jobs/weekly-rollup/ + .claude/skills/weekly-rollup/
```

`job.js` 에서 `meta` 와 `run(ctx)` 만 채우면 끝입니다. 등록 절차는 없습니다 —
`jobs/` 스캔이므로 디렉토리가 생기면 `auto status` 와 스케줄러에 바로 나타납니다.
launchd 는 다시 건드리지 않아도 됩니다 (에이전트는 영원히 1개).

`meta.enabled: false` 로 시작해서 `./auto run <job> --dry-run` 으로 검증한 뒤 켜세요.

## 자주 건드릴 파일

| 하고 싶은 것 | 파일 |
|---|---|
| 소스 추가/제거 | `jobs/daily-research/sources.js` |
| 관심사 튜닝 | `jobs/daily-research/interests.js` |
| 요약/번역 품질 | `.claude/skills/daily-digest/SKILL.md` |
| Slack 워크스페이스 | `config/workspaces.js` |
| 잡별 채널·주제 라우팅 | 해당 `job.js` 의 `meta.notify` |
| 사이트 디자인 | `docs/assets/style.css`, `core/publish.js`(레이아웃) |

## 개발 시 주의

- **Slack 이 실제로 나갑니다.** 개발 중엔 반드시 `--dry-run`.
- 같은 날 두 번 돌려도 Slack 은 한 번만 갑니다(`delivered` 테이블). 이 멱등성을 깨지 마세요.
- 프롬프트를 수정하면 `SKILL.md` 상단의 프롬프트 버전을 올리세요.
- `docs/` 는 **생성물**입니다. 직접 고치지 말고 `./auto publish` 로 재생성하세요.
- `var/` 는 전부 재생성 가능합니다. 문제가 꼬이면 지워도 됩니다
  (`data/` 아카이브에서 중복억제 상태를 다시 시딩할 수 있습니다).
- 상태 DB 스키마를 바꾸면 `core/state.js` 의 `SCHEMA_VERSION` 을 올리세요.
  안 올리면 `no such column` 같은 알기 힘든 오류로 나타납니다.

## 환경 제약 (실제로 겪은 것들)

- **`~/Documents`·`~/Desktop`·`~/Downloads` 안에 두면 안 됩니다.** macOS TCC 가
  launchd 로 띄운 프로세스의 파일 읽기를 막아 exit 126 으로 죽습니다.
- **launchd 는 `.zshrc` 를 읽지 않습니다.** nvm 의 node 를 못 찾습니다.
  `scripts/tick.sh` 가 PATH 를 직접 잡습니다.
- **배치 프로세스는 명시적으로 종료해야 합니다.** keep-alive 소켓과 파일 스트림이
  이벤트 루프를 붙들어 launchd 가 무한정 기다립니다. `auto` 끝의 `process.exit`
  와 `log.close()` 가 그래서 있습니다.
- **GitHub Pages 는 브랜치 소스로 `/` 와 `/docs` 만 지원합니다.** 발행 루트가
  `docs/` 로 고정된 이유입니다.

`./auto doctor` 가 위 항목들을 전부 검사합니다. 이상하면 여기부터 보세요.

## 검증

```bash
./auto doctor                          # 환경
./auto status                          # 잡 상태 / 다음 예정
./auto run <job> --dry-run             # 전송 없이 전체 경로
./auto publish <job> && npm run serve  # http://localhost:4000
```
