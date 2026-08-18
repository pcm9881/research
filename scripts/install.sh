#!/bin/bash
# 단일 launchd 에이전트를 설치합니다. 잡을 추가해도 다시 실행할 필요 없습니다.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="com.276.automation"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_NUM="$(id -u)"

# TCC 사전 검사 — 여기서 걸리면 설치해도 exit 126 으로 죽습니다.
case "$PROJECT_DIR" in
  "$HOME/Documents"/*|"$HOME/Desktop"/*|"$HOME/Downloads"/*)
    echo "✗ $PROJECT_DIR 는 macOS 보호 디렉토리 안입니다."
    echo "  launchd 에서 띄운 프로세스는 이곳의 파일을 읽지 못합니다 (exit 126)."
    echo "  ~/automation 처럼 홈 바로 아래로 옮긴 뒤 다시 실행하세요."
    exit 1
    ;;
esac

mkdir -p "$HOME/Library/LaunchAgents" "$PROJECT_DIR/var"
sed "s|__PROJECT_DIR__|$PROJECT_DIR|g" "$PROJECT_DIR/scripts/$LABEL.plist" > "$DEST"
chmod +x "$PROJECT_DIR/scripts/tick.sh" "$PROJECT_DIR/auto"

launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$DEST"

echo "✓ 설치 완료: $DEST"
echo "  5분마다 디스패처가 깨어나 예정된 잡을 실행합니다."
echo
echo "  즉시 실행  :  launchctl kickstart -p gui/$UID_NUM/$LABEL"
echo "  상태       :  ./auto status"
echo "  진단       :  ./auto doctor"
echo "  로그       :  tail -f $PROJECT_DIR/var/dispatcher.log"
echo "  제거       :  launchctl bootout gui/$UID_NUM/$LABEL"
echo
echo "맥이 자고 있어도 실행되게 하려면 (선택):"
echo "  sudo pmset repeat wakeorpoweron MTWRFSU 08:25:00"
