#!/usr/bin/env bash
set -euo pipefail
root=$(node test/prepare-host.cjs)
probe="$PWD/probe.vsix"
vsix=("$PWD"/vscode-edit-replay-*.vsix)
[[ ${#vsix[@]} == 1 && -f ${vsix[0]} ]]
cd "$root"

case "$1" in
  cursor)
    curl -fsSL --retry 3 https://downloads.cursor.com/production/5bc9968f8fd296fb222e9752a5194c9ae05aa76c/linux/x64/deb/amd64/deb/cursor_3.36.4_amd64.deb -o cursor.deb
    echo 'd2a02b428b7b0ec73a6b3910dd07a67d884ed2a0837e8b4816ddbce8478e63b3  cursor.deb' | sha256sum -c -
    dpkg-deb -x cursor.deb cursor
    unzip -q "${vsix[0]}" 'extension/*'
    timeout 120 xvfb-run -a cursor/usr/share/cursor/cursor --no-sandbox --disable-gpu \
      --user-data-dir="$root/user" --extensions-dir="$root/extensions" --disable-extensions \
      --disable-workspace-trust --skip-welcome --skip-release-notes \
      --extensionDevelopmentPath="$root/extension" --extensionTestsPath="$root/probe/host.cjs" "$root/project" | tee cursor.log
    grep -F ' PASS ' cursor.log
    ;;
  code-server)
    curl -fsSL --retry 3 https://github.com/coder/code-server/releases/download/v4.151.0/code-server-4.151.0-linux-amd64.tar.gz -o server.tar.gz
    echo '91df6a8166151ff511b353a9e6b55eb07ac510c72f22d1ec2b6283e97a3bdd1a  server.tar.gz' | sha256sum -c -
    tar -xzf server.tar.gz
    server=("$root"/code-server-*/bin/code-server --user-data-dir "$root/user" --extensions-dir "$root/extensions")
    "${server[@]}" --install-extension "${vsix[0]}"
    "${server[@]}" --install-extension "$probe"
    "${server[@]}" --auth none --bind-addr 127.0.0.1:8080 --disable-workspace-trust "$root/project" >server.log 2>&1 &
    server_pid=$!
    trap 'kill "$server_pid" 2>/dev/null || true' EXIT
    curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:8080/healthz
    google-chrome --headless --disable-gpu --user-data-dir="$root/browser" "http://127.0.0.1:8080/?folder=$root/project" >chrome.log 2>&1 &
    browser_pid=$!
    trap 'kill "$browser_pid" "$server_pid" 2>/dev/null || true' EXIT
    for attempt in {1..90}; do
      if [[ -s result.log ]]; then cat result.log; grep -q ' PASS ' result.log; exit; fi
      sleep 1
    done
    tail -40 server.log chrome.log
    find user -name exthost.log -exec tail -40 {} \;
    exit 1
    ;;
  *) exit 2 ;;
esac
