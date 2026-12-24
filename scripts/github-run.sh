# Finds, starts and waits for runs of the app's GitHub workflows, for scripts/release-macos.sh
# (the macOS universal build) and scripts/release.sh (the Windows build), which source this
# file after release-common.sh, which gives `fail` and `app_repo`.

# How long to wait for a run started here to show up: tries, seconds apart.
run_tries=60
run_seconds=5

# How many of a commit's newest successful runs successful_run looks through for its name.
run_list_limit=50

# The id of the newest successful run of workflow $1 for commit $2, or nothing. With $3, only
# a run of that name counts (a workflow's run-name tells a release build from a test run).
successful_run() {
  gh run list -R $app_repo --workflow $1 --commit $2 --status success --limit $run_list_limit \
    --json databaseId,displayTitle --jq "map(select(\"$3\" == \"\" or .displayTitle == \"$3\")) | .[0].databaseId // \"\""
}

# The id of the newest run of workflow $1 started by hand for commit $2, or 0.
newest_run() {
  gh run list -R $app_repo --workflow $1 --commit $2 --event workflow_dispatch --limit 1 \
    --json databaseId --jq '.[0].databaseId // 0'
}

# Starts workflow $1 on branch $3, with the rest of the arguments (its inputs, as `-f name=value`)
# given to `gh workflow run`, and waits until its run for commit $2 ends, which sets run_id.
# Fails if the run does not start or fails.
start_run() {
  local workflow=$1 commit=$2 branch=$3 before=$(newest_run $1 $2)
  gh workflow run $workflow -R $app_repo --ref $branch "${@[4,-1]}"
  repeat $run_tries; do
    run_id=$(newest_run $workflow $commit)
    (( run_id != before )) && break
    sleep $run_seconds
  done
  (( run_id != before )) || fail "no run of $workflow started for $commit"
  print "Building on GitHub: https://github.com/$app_repo/actions/runs/$run_id"
  gh run watch $run_id -R $app_repo --exit-status >/dev/null ||
    fail "run $run_id failed: gh run view $run_id -R $app_repo --log-failed"
}
