#!/usr/bin/env bash
# Installs the app on a running emulator, opens it, and fails if it crashes or does not reach the site.
set -euo pipefail
APK=$1; APP=com.procohort.app; mkdir -p shots
adb shell dumpsys package com.android.chrome | grep -m1 versionName || { echo "This emulator has no Chrome"; exit 1; }
# Emulator only: skip Chrome's welcome screens, and trust the site link, because this build is not signed with the real key.
adb shell "echo 'chrome --disable-fre --no-default-browser-check --no-first-run --disable-digital-asset-link-verification-for-url=\"https://procohort.com\"' > /data/local/tmp/chrome-command-line"
adb shell am set-debug-app --persistent com.android.chrome
adb shell pm grant com.android.chrome android.permission.POST_NOTIFICATIONS || true
adb install -r "$APK"
adb logcat -c
shot() { adb exec-out screencap -p > "shots/$1.png"; }
visible() { adb exec-out uiautomator dump /dev/tty 2>/dev/null || true; }

adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1
sleep 2; shot 01-opening
for _ in $(seq 1 45); do sleep 3; visible | grep -q "Join free" && break; done
shot 02-welcome
visible > shots/02-welcome.xml
grep -q "Join free" shots/02-welcome.xml || { adb logcat -d > shots/log.txt; echo "The site did not open in the app"; exit 1; }
if grep -q "com.android.chrome:id/url_bar" shots/02-welcome.xml; then echo "The address bar is showing"; exit 1; fi
adb shell am start -W -a android.intent.action.VIEW -d "https://procohort.com/jobs" $APP
sleep 8; shot 03-link-to-jobs
adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | tee shots/activity.txt
adb logcat -d > shots/log.txt
if grep -A3 "FATAL EXCEPTION" shots/log.txt | grep -q "$APP"; then echo "The app crashed"; exit 1; fi
