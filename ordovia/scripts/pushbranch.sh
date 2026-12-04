#!/bin/bash
# usage: scripts/pushbranch.sh "commit message"
# Copies this project into the ordovia/ folder of branch claude/efficiency-tool-sql-database-3rdchw (shorttrackmark-ai/markprinsen.io) and pushes it.
set -e
MSG="$1"
W=/c/Users/mark_/Projects/_mp_clone
rm -rf "$W"
git clone -q --branch claude/efficiency-tool-sql-database-3rdchw https://github.com/shorttrackmark-ai/markprinsen.io "$W"
cd "$W"
git config user.name shorttrackmark
git config user.email shorttrackmark@gmail.com
rm -rf ordovia && mkdir ordovia
(cd /c/Users/mark_/Projects/ordovia && tar --exclude=node_modules --exclude=.wrangler -cf - .) | tar -xf - -C ordovia
git add -A ordovia
if git diff --cached --quiet; then echo "nothing to commit"; else
  git commit -q -m "$MSG

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" 2>&1 | grep -v warning || true
  git push -q origin claude/efficiency-tool-sql-database-3rdchw 2>&1 | tail -2
  echo pushed
fi
