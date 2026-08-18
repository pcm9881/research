#!/bin/bash
# launchd 에서 호출되는 진입점.
#
# launchd 는 셸 프로필(.zshrc)을 읽지 않습니다. nvm 으로 설치한 node 와
# ~/.local/bin 의 claude 를 못 찾아서 실패하는 게 이 프로젝트에서 가장 흔한
# 사고입니다. PATH 를 여기서 명시적으로 잡습니다.

set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR" || exit 1

# --- PATH 구성 -------------------------------------------------------------
export PATH="$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

# nvm 으로 설치한 node 경로를 추가 (버전이 바뀌어도 따라가도록)
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh" --no-use >/dev/null 2>&1
  nvm use --silent default >/dev/null 2>&1 || true
fi

command -v node >/dev/null 2>&1   || { echo "node 를 찾을 수 없습니다. PATH: $PATH"; exit 127; }
command -v claude >/dev/null 2>&1 || { echo "claude 를 찾을 수 없습니다. PATH: $PATH"; exit 127; }

DATE="$(TZ=Asia/Seoul date +%F)"
mkdir -p "runs/$DATE"

echo "=== $(date) 시작 (node $(node -v), claude $(claude --version 2>/dev/null)) ==="

# --catchup: 오늘 것이 이미 성공했으면 즉시 종료.
# 맥이 자고 있어서 09:00 을 놓쳤다가 깨어날 때 RunAtLoad 로 복구되는 경로입니다.
node src/cli.js run --catchup "$@"
STATUS=$?

echo "=== $(date) 종료 (exit $STATUS) ==="
exit $STATUS
