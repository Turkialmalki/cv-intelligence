#!/usr/bin/env bash
#
# Creates the career.turkialmalki.com Vercel project and loads its production
# environment, without printing a single secret value.
#
# It exists because the launch needs one authenticated step that cannot be
# automated from a non-interactive session: `vercel login` opens a browser.
# Everything after that login is deterministic, so it lives here rather than
# in a list of instructions somebody has to retype correctly at 1am.
#
# This project is deliberately SEPARATE from anything else in the account.
# turkialmalki.com is served by GitHub Pages from a different repository and
# is not touched by any command below. No apex or www DNS is read or written.
#
#   ./scripts/deploy/vercel-setup.sh            # create, configure, deploy
#   ./scripts/deploy/vercel-setup.sh --env-only # just (re)push env vars
#
set -euo pipefail

PROJECT="career-turkialmalki"
DOMAIN="career.turkialmalki.com"
ENV_FILE=".env.local"

cd "$(dirname "$0")/../.."

# Time-boxed, and stdin closed.
#
# An unauthenticated Vercel CLI does not exit non-zero — it waits on an
# interactive login that will never come, so a plain `if ! vercel whoami`
# guard hangs forever in CI or an agent session instead of failing. `perl`
# provides the alarm because macOS ships no coreutils `timeout`.
if ! perl -e 'alarm 20; exec @ARGV' npx vercel whoami </dev/null >/dev/null 2>&1; then
  echo "Vercel CLI is not authenticated (or timed out)."
  echo "Run:  npx vercel login     then re-run this script."
  exit 1
fi

# ---------------------------------------------------------------------------
# Environment
#
# Values are piped straight from the local env file into the Vercel API. They
# are never echoed, never written to a log, and never passed as an argv
# element — which would put them in this machine's process list.
# ---------------------------------------------------------------------------

RUNTIME_VARS=(
  NEXT_PUBLIC_SUPABASE_URL
  NEXT_PUBLIC_SUPABASE_ANON_KEY
  SUPABASE_SERVICE_ROLE_KEY
  ADMIN_EMAIL
  CV_AI_PROVIDER
  CV_FILE_RETENTION_MODE
  PAYMENT_PROVIDER
  RATE_LIMIT_MAX
  RATE_LIMIT_WINDOW_MS
  RESEND_API_KEY
  RESEND_FROM_EMAIL
  NEXT_PUBLIC_CV_SERVICE_CHECKOUT_URL
  # Added after the first deploy attempt: each of these is read by production
  # code and was silently absent, which is the worst shape for a config bug
  # because every one of them degrades quietly rather than failing.
  #
  #   CRON_SECRET          — the follow-up endpoint fails closed without it, so
  #                          scheduled nudges simply never send and nothing
  #                          anywhere says so.
  #   CAREER_AI_PROVIDER   — unset means the CV rewrite runs deterministically.
  #   ANTHROPIC_API_KEY      The output is still a real CV, just a more
  #                          conservative one, so the absence is invisible.
  #   CAREER_AI_MODEL      — optional; defaults in code.
  #   OUTREACH_SENDER_NAME — unset means outreach goes out unsigned.
  CRON_SECRET
  CAREER_AI_PROVIDER
  ANTHROPIC_API_KEY
  CAREER_AI_MODEL
  OUTREACH_SENDER_NAME
)

read_var() {
  # Last definition wins, matching dotenv semantics.
  grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true
}

push_var() {
  local name="$1" value="$2"
  if [ -z "$value" ]; then
    echo "  - $name (empty locally; skipped)"
    return
  fi
  npx vercel env rm "$name" production --yes >/dev/null 2>&1 || true
  printf '%s' "$value" | npx vercel env add "$name" production >/dev/null 2>&1
  echo "  ok $name"
}

echo "Linking project '$PROJECT'..."
npx vercel link --yes --project "$PROJECT" >/dev/null

echo "Pushing production environment:"
for name in "${RUNTIME_VARS[@]}"; do
  push_var "$name" "$(read_var "$name")"
done

# The public origin must be the career domain, not localhost. It is baked into
# the client bundle at build time and is what every outreach link is built
# from, so it has to be right before the first deploy rather than after.
push_var NEXT_PUBLIC_APP_URL "https://$DOMAIN"

# Generated here rather than copied: there is no local value, and the webhook
# fails closed without one. Nothing is printed — read it back from the Vercel
# dashboard when configuring the payment provider.
if ! npx vercel env ls production 2>/dev/null | grep -q PAYMENT_WEBHOOK_SECRET; then
  node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))' \
    | npx vercel env add PAYMENT_WEBHOOK_SECRET production >/dev/null 2>&1
  echo "  ok PAYMENT_WEBHOOK_SECRET (generated; read it from the dashboard)"
fi

if [ "${1:-}" = "--env-only" ]; then
  echo "Environment updated. Redeploy with: npx vercel --prod"
  exit 0
fi

echo
echo "Deploying to production..."
npx vercel --prod --yes

echo
echo "Attaching $DOMAIN..."
npx vercel domains add "$DOMAIN" "$PROJECT" || true
echo
echo "Vercel prints the CNAME target for $DOMAIN above."
echo "Add it at Bluehost (this zone's nameservers are ns1/ns2.bluehost.com)."
echo "Do not touch the apex or www records - they serve the GitHub Pages site."
