#!/bin/bash
# launchd 에이전트를 설치합니다. 프로젝트 경로를 자동으로 치환합니다.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="com.276.daily-research"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"

mkdir -p "$HOME/Library/LaunchAgents"
sed "s|__PROJECT_DIR__|$PROJECT_DIR|g" "$PROJECT_DIR/scripts/$LABEL.plist" > "$DEST"
chmod +x "$PROJECT_DIR/scripts/run-daily.sh"

# 기존 것이 있으면 먼저 내립니다
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"

echo "설치 완료: $DEST"
echo
echo "  즉시 테스트 :  launchctl kickstart -p gui/$(id -u)/$LABEL"
echo "  상태 확인   :  launchctl print gui/$(id -u)/$LABEL | head -20"
echo "  로그        :  tail -f $PROJECT_DIR/runs/launchd.err.log"
echo "  제거        :  launchctl bootout gui/$(id -u)/$LABEL"
echo
echo "맥이 자고 있어도 실행되게 하려면 (선택):"
echo "  sudo pmset repeat wakeorpoweron MTWRFSU 08:25:00"
