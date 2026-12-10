#!/usr/bin/env bash
# Asks a real nginx for the crawler pages: a robot must get the prerendered files (the home page, a
# language's home page, a song, robots.txt), a person the app, and a song that does not exist a 404.
# On 2026-12-10 the image tag we build on moved to nginx 1.31.11, which read "root /;" another way:
# every crawler page answered 404 for five hours and nothing said so. Needs Docker. From Git Bash,
# anywhere:
#   tools/crawler-list/pages.sh            this checkout's nginx.conf on nginx:alpine-slim (the
#                                          Dockerfile's last stage, so the nginx the next image gets)
#   tools/crawler-list/pages.sh <image>    a built image as it is (ghcr.io/jan-be/singspree-fe:<sha>)
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dir() { cygpath -m "$1" 2>/dev/null || echo "$1"; }
image=${1:-}
mounts=(-v "$(dir "$here/ask.sh"):/ask.sh:ro")
if [ -z "$image" ]; then
  image=nginx:alpine-slim
  mounts+=(-v "$(dir "$here/../../nginx.conf"):/etc/nginx/conf.d/default.conf:ro")
fi
out=$(MSYS_NO_PATHCONV=1 docker run --rm "${mounts[@]}" --entrypoint sh "$image" /ask.sh)
echo "$out" | grep -v '^asked' || true
if echo "$out" | grep -q WRONG; then echo "crawler pages: FAILED on $image"; exit 1; fi
if ! echo "$out" | grep -q '^asked'; then echo "crawler pages: the check did not run"; exit 2; fi
echo "crawler pages: $(echo "$out" | grep '^asked') on $image, all as they should be"
