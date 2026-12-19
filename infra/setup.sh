#!/usr/bin/env bash
# Dialwise — Idempotent Google Cloud Infrastructure Bootstrap Script
# Region: asia-south1 (Mumbai) | Gemini Live Endpoint: us-central1 | Monthly Cap: $5 USD
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-geminisprint26del-4611}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-dialwise}"
AR_REPO="${AR_REPO:-dialwise-images}"
RUNTIME_SA_NAME="dialwise-runtime"
RUNTIME_SA_EMAIL="${RUNTIME_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
BUCKET_NAME="${PROJECT_ID}-dialwise-assets"
BUDGET_AMOUNT_USD="${BUDGET_AMOUNT_USD:-5}"

echo "==> Configuring gcloud project (${PROJECT_ID}) and region (${REGION})"
# Set active GCP project and default Cloud Run region
gcloud config set project "${PROJECT_ID}"
gcloud config set run/region "${REGION}"

echo "==> Enabling required Google Cloud APIs"
# Enable Cloud Run, Artifact Registry, Cloud Build, Firestore, Secret Manager, Storage, Logging, Monitoring, Billing Budgets, Vertex AI
gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  firestore.googleapis.com \
  secretmanager.googleapis.com \
  storage.googleapis.com \
  logging.googleapis.com \
  monitoring.googleapis.com \
  billingbudgets.googleapis.com \
  aiplatform.googleapis.com \
  --quiet

echo "==> Creating dedicated least-privilege runtime service account (${RUNTIME_SA_EMAIL})"
# Create dedicated runtime service account if it does not already exist (never uses default Compute SA)
if ! gcloud iam service-accounts describe "${RUNTIME_SA_EMAIL}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${RUNTIME_SA_NAME}" \
    --display-name="Dialwise Cloud Run Runtime SA" \
    --description="Least-privilege runtime identity for Dialwise voice calling service"
fi

echo "==> Binding least-privilege IAM roles to runtime service account"
# Grant Vertex AI User, Storage Object Admin (scoped to bucket below), Secret Accessor, and Log Writer
for ROLE in \
  roles/aiplatform.user \
  roles/secretmanager.secretAccessor \
  roles/logging.logWriter \
  roles/monitoring.metricWriter; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
    --role="${ROLE}" \
    --condition=None \
    --quiet
done

echo "==> Creating Artifact Registry Docker repository (${AR_REPO} in ${REGION})"
# Create Artifact Registry repository if absent
if ! gcloud artifacts repositories describe "${AR_REPO}" --location="${REGION}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${AR_REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Dialwise container images"
fi

echo "==> Creating Cloud Storage bucket (${BUCKET_NAME} in ${REGION})"
# Create GCS bucket with uniform bucket-level access for knowledge docs & permitted recordings
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention
fi

# Grant bucket-scoped object access to the runtime service account
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
  --role="roles/storage.objectAdmin" \
  --quiet

echo "==> Creating Secret Manager placeholders (no plaintext secrets stored in code)"
# Create Secret Manager entries for Gemini and optional Telephony credentials
for SECRET_NAME in GEMINI_API_KEY TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_PHONE_NUMBER; do
  if ! gcloud secrets describe "${SECRET_NAME}" >/dev/null 2>&1; then
    gcloud secrets create "${SECRET_NAME}" --replication-policy="automatic"
  fi
done

echo "==> Configuring $${BUDGET_AMOUNT_USD} USD monthly budget alert (50%, 90%, 100%)"
# Lookup linked billing account and create budget alert if missing
BILLING_ACCOUNT="$(gcloud billing projects describe "${PROJECT_ID}" --format='value(billingAccountName)' | sed 's|billingAccounts/||')"
if [[ -n "${BILLING_ACCOUNT}" ]]; then
  if ! gcloud billing budgets list --billing-account="${BILLING_ACCOUNT}" --format="value(displayName)" | grep -qx "Dialwise Monthly ${BUDGET_AMOUNT_USD} USD Cap"; then
    gcloud billing budgets create \
      --billing-account="${BILLING_ACCOUNT}" \
      --display-name="Dialwise Monthly ${BUDGET_AMOUNT_USD} USD Cap" \
      --budget-amount="${BUDGET_AMOUNT_USD}USD" \
      --filter-projects="projects/${PROJECT_ID}" \
      --threshold-rule=percent=0.5 \
      --threshold-rule=percent=0.9 \
      --threshold-rule=percent=1.0
  fi
else
  echo "WARNING: No billing account detected for ${PROJECT_ID}; configure budget alert manually."
fi

echo "==> Bootstrap complete. Add secret versions before deploying:"
echo "    printf '%s' 'YOUR_GEMINI_KEY' | gcloud secrets versions add GEMINI_API_KEY --data-file=-"
echo "    gcloud builds submit --config cloudbuild.yaml ."
