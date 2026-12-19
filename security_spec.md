# Dialwise Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every domain document (`agents`, `knowledge_docs`, `contacts`, `suppression_list`, `campaigns`, `calls`, `orders`, `site_visits`, `vendors`, `purchase_orders`, `approvals`, `followup_tasks`, `compliance_events`, `audit_logs`, `org_settings`) MUST carry an immutable `ownerId` matching `request.auth.uid` on creation.
2. Users cannot self-assign the `admin` role in `/users/{userId}` unless their verified email is the bootstrapped admin (`devstar4611@gcplab.me` with `request.auth.token.email_verified == true`).
3. PII collections (`contacts`, `users`, `vendors`) are never globally readable; `get` and `list` are strictly restricted to `resource.data.ownerId == request.auth.uid || isAdmin()`.
4. `audit_logs` and `compliance_events` are strictly append-only (`allow update, delete: if false`).
5. `approvals` lock once `status` transitions to `approved` or `rejected` (only `isAdmin()` can override).
6. All `createdAt` and `updatedAt` fields MUST equal `request.time` (server timestamps).
7. Every string and array field is bounded by strict `.size()` limits to prevent payload exhaustion.

## 2. The Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /contacts/c1` with `auth == null`.
2. **Cross-Tenant PII Read**: User B executes `GET /contacts/c1` owned by User A.
3. **Cross-Tenant List Scraping**: User B executes `LIST /contacts` without matching `ownerId == User B`.
4. **Role Escalation on Create**: Non-admin User B creates `/users/uidB` with `role: "admin"`.
5. **Role Escalation on Update**: Non-admin User B updates `/users/uidB` modifying `role` to `"admin"`.
6. **Shadow Field Injection**: User A creates `/agents/a1` with extra ghost key `bypassCompliance: true`.
7. **Email Spoofing**: Caller with `email: "devstar4611@gcplab.me"` and `email_verified: false` attempts admin read.
8. **Audit Log Tampering**: User A attempts `UPDATE` or `DELETE` on `/audit_logs/log1`.
9. **Approval Terminal Lock Bypass**: Non-admin User A modifies an already `approved` approval back to `pending`.
10. **Owner Hijack on Update**: User A updates `/campaigns/camp1` attempting to change `ownerId` to User B.
11. **Backdated Timestamp Forgery**: User A creates `/calls/call1` with client-forged `createdAt` != `request.time`.
12. **Resource Exhaustion / ID Poisoning**: User A writes `/agents/<200-char-invalid-id>` or a 100KB `name` string.
