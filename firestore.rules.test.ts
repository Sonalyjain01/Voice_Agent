/**
 * Dialwise Firestore Security Rules Static & Invariant Verification Suite
 * Verifies the "Dirty Dozen" adversarial security invariants documented in security_spec.md
 * against the production firestore.rules file.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rules = fs.readFileSync(rulesPath, 'utf8');

test('Global safety net denies all unmatched paths by default', () => {
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('Email spoofing guard requires email_verified == true before admin email check', () => {
  assert.match(rules, /function isVerified\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/);
  assert.match(rules, /function isAdmin\(\)\s*\{\s*return isVerified\(\)/);
});

test('PII collections (contacts, users, vendors) forbid blanket isSignedIn reads', () => {
  assert.doesNotMatch(rules, /allow (read|list): if isSignedIn\(\);/);
  assert.match(rules, /match \/contacts\/\{contactId\}[\s\S]*?allow list: if isVerified\(\) && \(resource\.data\.ownerId == request\.auth\.uid \|\| isAdmin\(\)\);/);
  assert.match(rules, /match \/users\/\{userId\}[\s\S]*?allow list: if isVerified\(\) && \(resource\.data\.uid == request\.auth\.uid \|\| isAdmin\(\)\);/);
  assert.match(rules, /match \/vendors\/\{vendorId\}[\s\S]*?allow list: if isVerified\(\) && \(resource\.data\.ownerId == request\.auth\.uid \|\| isAdmin\(\)\);/);
});

test('Audit logs and compliance events are strictly immutable append-only', () => {
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /match \/compliance_events\/\{eventId\}[\s\S]*?allow update, delete: if false;/);
});

test('Approvals enforce pending initial state and terminal state locking', () => {
  assert.match(rules, /match \/approvals\/\{approvalId\}[\s\S]*?incoming\(\)\.status == 'pending'/);
  assert.match(rules, /match \/approvals\/\{approvalId\}[\s\S]*?existing\(\)\.status == 'pending'/);
});

test('All 16 Dialwise collections are explicitly matched in firestore.rules', () => {
  const collections = [
    'users', 'org_settings', 'agents', 'knowledge_docs', 'contacts',
    'suppression_list', 'campaigns', 'calls', 'orders', 'site_visits',
    'vendors', 'purchase_orders', 'approvals', 'followup_tasks',
    'compliance_events', 'audit_logs',
  ];
  for (const col of collections) {
    assert.match(rules, new RegExp(`match \\/${col}\\/\\{`), `Missing match block for ${col}`);
  }
});

test('Path variable hardening and temporal integrity are enforced', () => {
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});
