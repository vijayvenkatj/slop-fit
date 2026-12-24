#!/bin/sh
# The exit condition. Exits 0 only when the app is done The agent works until it does.
cd "$(dirname "$0")/.." || exit 1
[ -f PROGRESS.md ] || { echo "PROGRESS.md missing"; exit 1; }
ids="$(grep -ohE '\*\*[A-Z][0-9]+\.' design/requirements.md design/v2-coach.md design/v3-training.md design/v4-strength.md | tr -d '*.') $(grep -oE '^\| H[0-9]+ ' AGENTS.md | tr -d '| ')"
missing=""
for id in $ids; do grep -qE "^- \[x\] $id[ .:]" PROGRESS.md || missing="$missing $id"; done
[ -z "$missing" ] || { echo "not ticked in PROGRESS.md:$missing"; exit 1; }
! grep -qE '^- \[ \]' PROGRESS.md || { echo "PROGRESS.md still has open items"; exit 1; }
npx tsc --noEmit || exit 1
npx jest --ci --silent || exit 1
[ -d android ] || npx expo prebuild --platform android --no-install >/dev/null || exit 1
(cd android && ./gradlew -q assembleRelease) || exit 1
echo "DONE"
