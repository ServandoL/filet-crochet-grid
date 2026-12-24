#!/usr/bin/env bash
# Runs the whole app locally for end-to-end testing: a throwaway MongoDB, household-api and the
# filet crochet API in their `local` profile (no Cloudflare Access; every request is
# dev@example.com), a household for that member, and `ng serve` with the normal proxy config.
#
#   scripts/e2e-local.sh up       start everything, then open http://localhost:4200/
#   scripts/e2e-local.sh status   what's running
#   scripts/e2e-local.sh down     stop everything; the database goes with it
#
# Only ever touches localhost: MongoDB runs in a container bound to 127.0.0.1 with no volume, so
# each `up` starts empty. It never connects to Atlas. If a port is already taken, it stops rather
# than attach to whatever is there.
#
# Override the API checkouts with CROCHET_API_DIR and HOUSEHOLD_API_DIR, and the member with
# E2E_EMAIL. Logs and pid files are in $E2E_DIR (default: $TMPDIR/filet-crochet-e2e).

set -euo pipefail

UI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CROCHET_API_DIR="${CROCHET_API_DIR:-$HOME/IdeaProjects/filet-crochet}"
HOUSEHOLD_API_DIR="${HOUSEHOLD_API_DIR:-$HOME/IdeaProjects/household-api-sb}"
E2E_EMAIL="${E2E_EMAIL:-dev@example.com}"
tmp="${TMPDIR:-/tmp}"
E2E_DIR="${E2E_DIR:-${tmp%/}/filet-crochet-e2e}"
MONGO_CONTAINER="e2e-filet-crochet-mongo"
MONGO_URL="mongodb://localhost:27017/?directConnection=true"
HOUSEHOLD_NAME="E2E home"

# name port health-url
SERVICES=(
  "household-api 9020 http://localhost:9021/actuator/health"
  "crochet-api 9010 http://localhost:9010/actuator/health"
  "ui 4200 http://localhost:4200/"
)

log() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

port_open() { nc -z 127.0.0.1 "$1" >/dev/null 2>&1; }

# Waits up to $2 seconds for a URL to answer 200.
wait_for() {
  local url=$1 seconds=$2 i
  for ((i = 0; i < seconds; i++)); do
    [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$url")" == 200 ]] && return 0
    sleep 1
  done
  return 1
}

pid_of() { [[ -f "$E2E_DIR/$1.pid" ]] && cat "$E2E_DIR/$1.pid"; }

running() { local pid; pid=$(pid_of "$1") && kill -0 "$pid" 2>/dev/null; }

# The Spring Boot jar a Gradle build leaves in build/libs (not the -plain one).
boot_jar() {
  find "$1/build/libs" -name '*.jar' ! -name '*-plain.jar' -print 2>/dev/null | head -1
}

start_mongo() {
  log "MongoDB: throwaway container $MONGO_CONTAINER on 127.0.0.1:27017 (replica set rs0)"
  docker run -d --rm --name "$MONGO_CONTAINER" -p 127.0.0.1:27017:27017 mongo:8.0 --replSet rs0 >/dev/null
  local i
  for ((i = 0; i < 30; i++)); do
    docker exec "$MONGO_CONTAINER" mongosh --quiet --eval 'db.runCommand({ping:1}).ok' 2>/dev/null | grep -q 1 && break
    sleep 1
  done
  # household-api needs a replica set: accepting an invitation uses a transaction.
  docker exec "$MONGO_CONTAINER" mongosh --quiet \
    --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})' >/dev/null
  for ((i = 0; i < 30; i++)); do
    docker exec "$MONGO_CONTAINER" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -q true && return 0
    sleep 1
  done
  die "MongoDB didn't become primary; see: docker logs $MONGO_CONTAINER"
}

# start_api name dir database
start_api() {
  local name=$1 dir=$2 database=$3 jar
  [[ -d "$dir" ]] || die "$name checkout not found at $dir"
  log "$name: building $(basename "$dir") (tests skipped; run them with ./gradlew test)"
  (cd "$dir" && ./gradlew bootJar -q) >"$E2E_DIR/$name-build.log" 2>&1 ||
    die "$name build failed; see $E2E_DIR/$name-build.log"
  jar=$(boot_jar "$dir")
  [[ -n "$jar" ]] || die "$name: no jar in $dir/build/libs"
  log "$name: starting as $E2E_EMAIL"
  SPRING_PROFILES_ACTIVE=local LOCAL_MEMBER_EMAIL="$E2E_EMAIL" \
    MONGO_APP_URL="$MONGO_URL" MONGO_DATABASE="$database" \
    nohup java -jar "$jar" </dev/null >"$E2E_DIR/$name.log" 2>&1 &
  echo $! >"$E2E_DIR/$name.pid"
}

start_ui() {
  log "ui: ng serve with proxy.conf.json"
  # cd on its own: with `cd && nohup … &` the & backgrounds both, leaving a copy of this script
  # that holds the terminal open and owns the pid file instead of node.
  (
    cd "$UI_DIR" || exit 1
    nohup node node_modules/@angular/cli/bin/ng.js serve --port 4200 </dev/null >"$E2E_DIR/ui.log" 2>&1 &
    echo $! >"$E2E_DIR/ui.pid"
  )
}

# Creates the member's household through household-api, unless they already have one.
seed_household() {
  local me
  me=$(curl -s http://localhost:9020/api/v1/me)
  if [[ "$me" == *'"households":[]'* ]]; then
    log "Creating household \"$HOUSEHOLD_NAME\" for $E2E_EMAIL"
    curl -s -o /dev/null -X POST http://localhost:9020/api/v1/households \
      -H 'Content-Type: application/json' -H 'Sec-Fetch-Site: same-origin' \
      -d "{\"name\":\"$HOUSEHOLD_NAME\"}"
  fi
}

up() {
  command -v docker >/dev/null || die "docker is needed for the throwaway MongoDB"
  command -v java >/dev/null || die "java is needed to run the APIs"
  for port in 27017 9010 9020 9021 4200; do
    port_open "$port" && die "port $port is already in use; stop what's on it (or run: $0 down) first"
  done
  mkdir -p "$E2E_DIR"

  start_mongo
  start_api household-api "$HOUSEHOLD_API_DIR" HOUSEHOLD
  start_api crochet-api "$CROCHET_API_DIR" CROCHET
  start_ui

  local entry name port url
  for entry in "${SERVICES[@]}"; do
    read -r name port url <<<"$entry"
    wait_for "$url" 120 || die "$name didn't come up; see $E2E_DIR/$name.log"
    log "$name: up on port $port"
  done
  seed_household

  cat <<EOF

Ready. Open http://localhost:4200/ (signed in as $E2E_EMAIL, household "$HOUSEHOLD_NAME").

  Look at the data:  docker exec -it $MONGO_CONTAINER mongosh CROCHET --eval 'db.COUNTERS.find()'
  Logs:              $E2E_DIR/{household-api,crochet-api,ui}.log
  Stop everything:   $0 down
EOF
}

down() {
  local name pid i
  for name in ui crochet-api household-api; do
    if running "$name"; then
      pid=$(pid_of "$name")
      log "Stopping $name (pid $pid)"
      pkill -P "$pid" 2>/dev/null || true
      kill "$pid" 2>/dev/null || true
      # The APIs shut down gracefully; wait, so an `up` straight after finds the ports free.
      for ((i = 0; i < 30; i++)); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    fi
    rm -f "$E2E_DIR/$name.pid"
  done
  if docker ps -q --filter "name=^${MONGO_CONTAINER}$" | grep -q .; then
    log "Stopping MongoDB container $MONGO_CONTAINER (its data goes with it)"
    docker stop "$MONGO_CONTAINER" >/dev/null
  fi
  log "Stopped."
}

status() {
  local entry name port url state
  if docker ps -q --filter "name=^${MONGO_CONTAINER}$" | grep -q .; then
    echo "mongodb        running ($MONGO_CONTAINER)"
  else
    echo "mongodb        stopped"
  fi
  for entry in "${SERVICES[@]}"; do
    read -r name port url <<<"$entry"
    if running "$name"; then state="running (pid $(pid_of "$name"), port $port)"; else state="stopped"; fi
    printf '%-14s %s\n' "$name" "$state"
  done
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  *) echo "usage: $0 up|down|status" >&2; exit 2 ;;
esac
