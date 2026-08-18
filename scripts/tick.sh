#!/bin/bash
# launchd 가 5분마다 호출하는 유일한 진입점.
#
# launchd 는 셸 프로필(.zshrc)을 읽지 않습니다. nvm 으로 설치한 node 를
# 못 찾아서 실패하는 게 이 구조에서 가장 흔한 사고이므로 PATH 를 명시합니다.
#
# 또 하나: 프로젝트가 ~/Documents, ~/Desktop, ~/Downloads 안에 있으면
# macOS TCC 가 파일 읽기를 막아 exit 126 으로 죽습니다. ~/automation 처럼
# 홈 바로 아래에 두세요. `auto doctor` 가 이걸 검사합니다.

set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR" || exit 1

export PATH="$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export TZ="Asia/Seoul"

# nvm 으로 설치한 node 경로 (버전이 바뀌어도 따라가도록)
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh" --no-use >/dev/null 2>&1
  nvm use --silent default >/dev/null 2>&1 || true
fi

if ! command -v node >/dev/null 2>&1; then
  echo "$(date) FATAL: node 를 찾을 수 없습니다. PATH=$PATH"
  exit 127
fi
if ! command -v claude >/dev/null 2>&1; then
  echo "$(date) FATAL: claude 를 찾을 수 없습니다. PATH=$PATH"
  exit 127
fi

exec node "$PROJECT_DIR/auto" tick --quiet "$@"
