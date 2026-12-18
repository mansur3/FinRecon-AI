# FinRecon AI — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. Multi-tenant isolation: Every subcollection under `/orgs/{orgId}/...` belongs strictly to that organization and is accessible only to verified members of `/orgs/{orgId}/members/{request.auth.uid}` or the organization owner (`/orgs/{orgId}.ownerUid == request.auth.uid`).
2. Identity Integrity: `ownerUid` on document creation must equal `request.auth.uid`, and `request.auth.token.email_verified == true`.
3. Anti-Self-Escalation: Users cannot modify their own RBAC `role` in `/orgs/{orgId}/members/{memberUid}` unless they are the verified org owner (`ownerUid`) or an `ORG_ADMIN` / bootstrapped `SUPER_ADMIN` (`mansurdewan26@gmail.com`).
4. Immutable Audit Trail: `/orgs/{orgId}/auditLogs/{auditId}` is strictly append-only (`allow update, delete: if false;`).
5. Temporal Integrity: `createdAt` and `updatedAt` must strictly equal `request.time` on create and update respectively, and `createdAt` + `ownerUid` are immutable after creation.
6. Terminal State & Optimistic Concurrency: Confirmation slips are append-only; invoices and payments validate types, sizes, and positive/non-negative numeric bounds.

## 2. The Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write on `/orgs/org_1/payments/pay_1` -> `PERMISSION_DENIED`.
2. Unverified email (`email_verified: false`) attempting write on `/orgs/org_1/invoices/inv_1` -> `PERMISSION_DENIED`.
3. Spoofed `ownerUid` on create (`ownerUid: "victim_uid"` while signed in as `"attacker_uid"`) -> `PERMISSION_DENIED`.
4. Shadow update adding ghost field (`isVerified: true` or `adminOverride: true`) to `/orgs/org_1/payments/pay_1` -> `PERMISSION_DENIED`.
5. Non-member user querying `list` on `/orgs/org_1/documents` -> `PERMISSION_DENIED`.
6. Oversized document ID (`> 128` chars or invalid chars `../etc/passwd`) -> `PERMISSION_DENIED`.
7. Client-forged `createdAt` timestamp (`"2020-01-01T00:00:00Z"` instead of `request.time`) -> `PERMISSION_DENIED`.
8. Mutating `auditLogs` (`update` or `delete` on `/orgs/org_1/auditLogs/aud_1`) -> `PERMISSION_DENIED`.
9. Non-admin member attempting to self-promote `role` to `ORG_ADMIN` -> `PERMISSION_DENIED`.
10. Cross-tenant `get` on `/orgs/other_org/bankTransactions/tx_1` -> `PERMISSION_DENIED`.
11. Oversized string injection (`filename` > 255 chars or `rawText` > 60000 chars) -> `PERMISSION_DENIED`.
12. Mutating `ownerUid` or `createdAt` during an `update` on `/orgs/org_1/invoices/inv_1` -> `PERMISSION_DENIED`.
