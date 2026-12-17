#!/usr/bin/env bash
# Deploy Itinera to Cloud Run (project itinera-514907, us-west1).
#
# WRITTEN, NOT RUN. Decision #35: no agent causes any cost without Kamal's
# explicit go-ahead. This script creates Google Cloud resources, so it refuses
# to start unless Kamal sets I_HAVE_KAMALS_GO_AHEAD=yes himself.
#
# What it sets up (each step is idempotent):
#   1. APIs: Cloud Run, Artifact Registry, Cloud Build, Firestore, Secret Manager (free to enable)
#   2. Firestore (Native mode, us-west1): runs, traces and cost counters (free tier)
#   3. Secret Manager secrets for the four keys (empty until Kamal adds values)
#   4. Artifact Registry repo + image built by Cloud Build
#   5. Cloud Run service: created private (no public access); a redeploy keeps
#      its access as set (decision #90: open URL, sign-in page), min 0 / max 1 instance,
#      300 s request timeout (a search may run 4 minutes, round 5), concurrency 10, 1 vCPU / 512 MiB. On first creation
#      paid calls are OFF (ITINERA_SEARCH_ENABLED=false); the app runs on
#      sample data until the separate step 6 flips that switch. A redeploy
#      keeps the switches Kamal set (ITINERA_SEARCH_ENABLED,
#      ITINERA_FLIGHT_SOURCE, ITINERA_ALLOW_UNLINKED_STAYS) and prints them.
#
# Step 6 (separate approval): turn paid calls on:
#   gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_SEARCH_ENABLED=true
# Kill switch (instant, no redeploy of code):
#   gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_SEARCH_ENABLED=false
set -euo pipefail

: "${I_HAVE_KAMALS_GO_AHEAD:?Refusing to run: this creates Google Cloud resources. Only Kamal sets I_HAVE_KAMALS_GO_AHEAD=yes (decision #35).}"
[ "$I_HAVE_KAMALS_GO_AHEAD" = "yes" ] || { echo "Refusing to run."; exit 1; }

PROJECT=itinera-514907
REGION=us-west1
SERVICE=itinera
REPO=itinera
IMAGE="$REGION-docker.pkg.dev/$PROJECT/$REPO/web:$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)"
SECRETS=(ANTHROPIC_API_KEY TRAVELPAYOUTS_TOKEN IGNAV_API_KEY LITEAPI_KEY)
# Sign-in (decision #90): ENV_NAME=secret-name. Kamal adds itinera-logins himself
# (scripts/add-login.mjs); itinera-session-key holds a random 32-byte key. Without
# both the app refuses everything but /api/health (fails closed).
AUTH_SECRETS=(ITINERA_LOGINS=itinera-logins ITINERA_SESSION_KEY=itinera-session-key)

gcloud config set project "$PROJECT"

echo "1/5 Enabling APIs"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com firestore.googleapis.com secretmanager.googleapis.com

echo "2/5 Firestore (Native, $REGION)"
gcloud firestore databases describe --database='(default)' >/dev/null 2>&1 || \
  gcloud firestore databases create --location="$REGION" --type=firestore-native

echo "3/5 Secrets (values are added by Kamal: gcloud secrets versions add NAME --data-file=-)"
for s in "${SECRETS[@]}"; do
  gcloud secrets describe "$s" >/dev/null 2>&1 || gcloud secrets create "$s" --replication-policy=user-managed --locations="$REGION"
done

echo "4/5 Image"
gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION"
gcloud builds submit --config deploy/cloudbuild.yaml --substitutions=_IMAGE="$IMAGE" .

echo "5/5 Cloud Run (private, max 1 instance, paid calls off)"
# A dedicated service account with only what the app needs: Firestore and the four secrets.
SA="itinera-run@$PROJECT.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || \
  gcloud iam service-accounts create itinera-run --display-name="Itinera Cloud Run"
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role=roles/datastore.user --condition=None >/dev/null
for s in "${SECRETS[@]}"; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
for pair in "${AUTH_SECRETS[@]}"; do
  s="${pair#*=}"
  if gcloud secrets describe "$s" >/dev/null 2>&1; then
    gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null
  fi
done

# Mount only the secrets that have a value; a missing key just means sample data.
MOUNTS=()
for s in "${SECRETS[@]}"; do
  if [ -n "$(gcloud secrets versions list "$s" --filter=state=enabled --limit=1 --format='value(name)')" ]; then MOUNTS+=("$s=$s:latest"); fi
done
for pair in "${AUTH_SECRETS[@]}"; do
  env_name="${pair%%=*}"; s="${pair#*=}"
  if [ -n "$(gcloud secrets versions list "$s" --filter=state=enabled --limit=1 --format='value(name)' 2>/dev/null)" ]; then
    MOUNTS+=("$env_name=$s:latest")
  else
    echo "  Note: secret $s has no version yet: the app will refuse everything but /api/health until it does."
  fi
done
# Env vars. Two kinds:
#   - image-level, always (re)set by this script: store, project, telemetry;
#   - Kamal's switches, set by him with `gcloud run services update`:
#     ITINERA_SEARCH_ENABLED, ITINERA_FLIGHT_SOURCE, ITINERA_ALLOW_UNLINKED_STAYS.
# `--set-env-vars` would replace ALL env vars (wiping his switches), so it is
# used only when the service is first created. A redeploy uses
# `--update-env-vars`, which changes only the keys it names and keeps the rest.
# ITINERA_MULTI_CITY is now one of Kamal's switches (on since 2026-11-20): a redeploy keeps it as set.
IMAGE_ENV="ITINERA_STORE=firestore,GOOGLE_CLOUD_PROJECT=$PROJECT,NEXT_TELEMETRY_DISABLED=1"
# One page (decision #92, Kamal 2026-11-22): the AI chat version is the main implementation, so
# every deploy sets ITINERA_ONE_PAGE=true. Env vars are carried from the service's template, so it is
# set explicitly each time. CLASSIC=1 builds the old step-page flow (false) for a rollback fix only.
# NEXT=1 deploys a NEW revision with no traffic, tagged `next` (traffic and other tags not changed).
#   NEXT=1 I_HAVE_KAMALS_GO_AHEAD=yes bash deploy/deploy.sh
TRAFFIC_FLAG=()
if [ "${CLASSIC:-}" = "1" ]; then
  IMAGE_ENV="$IMAGE_ENV,ITINERA_ONE_PAGE=false"
  echo "CLASSIC=1: the old step-page flow (ITINERA_ONE_PAGE=false)."
else
  IMAGE_ENV="$IMAGE_ENV,ITINERA_ONE_PAGE=true"
fi
if [ "${NEXT:-}" = "1" ]; then
  TRAFFIC_FLAG=(--no-traffic --tag next)
  echo "NEXT=1: a new revision tagged next, no traffic."
fi
# ITINERA_RATING_OPEN (roadmap #7): rating from the page without the admin token; must be off before gate #2.
# ITINERA_PUBLIC_URL / ITINERA_REDIRECT_TO_PUBLIC (docs/domain.md): the own domain and its run.app redirect. Set once on
# the service like the others; never named in IMAGE_ENV, so --update-env-vars carries them over on every redeploy.
SWITCHES=(ITINERA_SEARCH_ENABLED ITINERA_FLIGHT_SOURCE ITINERA_ALLOW_UNLINKED_STAYS ITINERA_AI_LAYOUT ITINERA_MULTI_CITY ITINERA_RATING_OPEN ITINERA_PUBLIC_URL ITINERA_REDIRECT_TO_PUBLIC)

# Value of one env var on the live service, or empty if not set.
env_value() {
  # Portable awk (macOS BSD awk and GNU/mawk): quotes are passed in as variables.
  printf '%s\n' "$CURRENT_ENV" | awk -v k="$1" -v sq="'" -v dq='"' '
    $0 ~ "name: " k "$" { getline; if ($1 == "value:") { sub(/^[^:]*: */, ""); gsub(sq, ""); gsub(dq, ""); print }; exit }'
}
read_env() {
  CURRENT_ENV="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='yaml(spec.template.spec.containers[0].env)' 2>/dev/null || true)"
}

if gcloud run services describe "$SERVICE" --region "$REGION" >/dev/null 2>&1; then
  echo "Updating the existing service: Kamal's switches are kept as they are."
  read_env
  ENV_FLAG=(--update-env-vars "$IMAGE_ENV")
  # Fail closed: if the kill switch was never set, set it to off (never turn it on here).
  if [ -z "$(env_value ITINERA_SEARCH_ENABLED)" ]; then
    ENV_FLAG=(--update-env-vars "$IMAGE_ENV,ITINERA_SEARCH_ENABLED=false")
  fi
  SECRET_MODE=--update-secrets
  # Who may open the URL is set once with IAM (decision #90: allUsers, behind the
  # sign-in page) and a redeploy leaves it as it is.
  ACCESS_FLAG=()
else
  echo "Creating the service: paid calls OFF (ITINERA_SEARCH_ENABLED=false)."
  ENV_FLAG=(--set-env-vars "$IMAGE_ENV,ITINERA_SEARCH_ENABLED=false")
  SECRET_MODE=--set-secrets
  ACCESS_FLAG=(--no-allow-unauthenticated)
fi
SECRET_FLAG=()
[ ${#MOUNTS[@]} -gt 0 ] && SECRET_FLAG=("$SECRET_MODE" "$(IFS=,; echo "${MOUNTS[*]}")")

gcloud run deploy "$SERVICE" \
  --image "$IMAGE" --region "$REGION" --service-account "$SA" \
  ${ACCESS_FLAG[@]+"${ACCESS_FLAG[@]}"} \
  --min-instances 0 --max-instances 1 --concurrency 10 \
  --cpu 1 --memory 512Mi --timeout 300 \
  ${TRAFFIC_FLAG[@]+"${TRAFFIC_FLAG[@]}"} \
  "${ENV_FLAG[@]}" \
  ${SECRET_FLAG[@]+"${SECRET_FLAG[@]}"}

echo "Done. Open it privately with: gcloud run services proxy $SERVICE --region $REGION --port 8080"
echo "Switches on the service now:"
read_env
for k in "${SWITCHES[@]}"; do
  v="$(env_value "$k")"
  echo "  $k=${v:-(not set; the app treats it as off / default)}"
done
