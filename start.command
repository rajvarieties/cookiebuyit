#!/bin/bash
# Double-click to start Retail Manager on a Mac (first time it installs everything by itself)
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
[ -f dist/index.html ] || npm run build
npm start
