#!/bin/zsh
# Every check the project's rules ask for, run on this computer (CI does not run for this
# repository). Git runs it before each push once `git config core.hooksPath .githooks` is set.
#
# The interface tests include the rules on doc comments, function length and arguments,
# and duplicated code; clippy checks the same limits for Rust (clippy.toml). The end-to-end
# tests (app/e2e) click through the interface in headless Chromium, and some of it in
# WebKit, with Rust faked.
# Words that must never appear can be listed, one per line, in a file outside the
# repository named by `git config lectern.wordsFile`.
set -e
root=${0:A:h}/..
# The licence service is a separate private repository, in a folder next to the main checkout
# (also when this runs in a worktree) or LECTERN_SERVICE_DIR. Without it there is nothing to
# compare the app's copies of its files with.
service=${LECTERN_SERVICE_DIR:-$(git -C $root rev-parse --path-format=absolute --git-common-dir)/../../licence-worker}
if [[ -d $service ]]; then
  cmp $service/contract/licence-contract.json $root/app/src-tauri/src/licence/contract.json
  cmp $service/licence-key.public.txt $root/app/src-tauri/licence-key.public.txt
fi
cd $root/app
npm run check
npx vitest run --coverage
npx playwright test
npm run build
cd $root/app/src-tauri
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
cd $root
node --test scripts/latest-json.test.mjs scripts/site-plans.test.mjs scripts/release-version.test.mjs scripts/release.test.mjs scripts/update-test.test.mjs scripts/whisper-bench.test.mjs app/sidecars/build.test.mjs
dash=$(printf '\xe2\x80\x94')
if git grep -n $dash -- . ':!*.lock'; then
  print -u2 "No em dashes: replace the ones above."
  exit 1
fi
words=$(git config --get lectern.wordsFile || true)
if [[ -n $words && -f $words ]]; then
  if git grep -n -i -f $words -- . || git log --format=%B origin/dev..HEAD | grep -n -i -f $words; then
    print -u2 "Words that must not appear are in the files or commit messages above."
    exit 1
  fi
fi
print "All checks passed."
