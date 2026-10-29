#!/bin/bash
# Double-click on a Mac to start Just Visual News.
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
npm run app
