#!/usr/bin/env bash
# Dialwise — Clean Teardown Script for Google Cloud Resources
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-geminisprint26del-4611}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-dialwise}"
AR_REPO="${AR_REPO:-dialwise-images}"
RUNTIME_SA_EMAIL="dialwise-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
BUCKET_NAME="${PROJECT_ID}-dialwise-assets"

echo "==> Setting project to ${PROJECT_ID}"
gcloud config set project "${PROJECT_ID}"

echo "==> Deleting Cloud Run service (${SERVICE_NAME})"
gcloud run services delete "${SERVICE_NAME}" --region="${REGION}" --quiet || true

echo "==> Deleting Artifact Registry repository (${AR_REPO})"
gcloud artifacts repositories delete "${AR_REPO}" --location="${REGION}" --quiet || true

echo "==> Deleting Cloud Storage bucket (gs://${BUCKET_NAME})"
gcloud storage rm --recursive "gs://${BUCKET_NAME}" || true

echo "==> Deleting dedicated runtime service account (${RUNTIME_SA_EMAIL})"
gcloud iam service-accounts delete "${RUNTIME_SA_EMAIL}" --quiet || true

echo "==> Teardown finished. Secret Manager entries and Firestore database were preserved for safety; delete manually if desired."
