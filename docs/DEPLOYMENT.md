# Dialwise — Google Cloud Deployment & Operations

## One-Time Bootstrap (`asia-south1`, $5/month cap)
```bash
export GCP_PROJECT_ID=geminisprint26del-4611
export GCP_REGION=asia-south1
bash infra/setup.sh
```

## Populate Secrets
```bash
printf '%s' 'YOUR_GEMINI_API_KEY' | gcloud secrets versions add GEMINI_API_KEY --data-file=-
# Optional for Real Twilio Calling Mode:
printf '%s' 'AC...' | gcloud secrets versions add TWILIO_ACCOUNT_SID --data-file=-
printf '%s' 'AUTH...' | gcloud secrets versions add TWILIO_AUTH_TOKEN --data-file=-
printf '%s' '+1...' | gcloud secrets versions add TWILIO_PHONE_NUMBER --data-file=-
```

## Build & Deploy via Cloud Build
```bash
gcloud builds submit --config cloudbuild.yaml .
```

## Monitoring & Alerts
- View structured Cloud Run logs: `gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=dialwise" --limit=30`
- Budget alerts fire at 50% ($2.50), 90% ($4.50), and 100% ($5.00).
- Teardown all billable resources anytime: `bash infra/teardown.sh`
