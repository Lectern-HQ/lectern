# The website (Lectern-HQ/Lectern_web, served by GitHub Pages from its main branch) as the
# release scripts change it: scripts/publish-update.sh and scripts/update-test.sh source this
# file and define `fail` and `root`.

site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}
site_dir=${LECTERN_SITE_DIR:-$root/../Lectern_web}
# GitHub Pages deploys in a minute or two and caches for ten.
wait_tries=60
wait_seconds=15

# Checks that the website's folder is clean and on main, then brings it up to date.
check_site() {
  [[ -d $site_dir/.git ]] || fail "no website at $site_dir; set LECTERN_SITE_DIR"
  [[ -z $(git -C $site_dir status --porcelain) ]] || fail "$site_dir has changes not committed"
  [[ $(git -C $site_dir branch --show-current) == main ]] || fail "$site_dir is not on main"
  git -C $site_dir pull --ff-only -q
}

# Waits until the feed at $1 names version $2. The query only skips GitHub's cache for this check.
wait_live() {
  for try in {1..$wait_tries}; do
    if curl -sf "$1?check=$try$RANDOM" | grep -q "\"version\": \"$2\""; then
      print "The feed names $2: $1"
      return
    fi
    sleep $wait_seconds
  done
  fail "the feed does not name $2 yet; look at the website's deploy on GitHub"
}
