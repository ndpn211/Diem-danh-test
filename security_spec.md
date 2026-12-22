# Security Specification — Điểm Danh Tân Phú

## Data Invariants
1. All workspace documents and subcollections deny access by default unless the caller is authenticated with a verified Google email (`request.auth.token.email_verified == true`).
2. Workspace `tan-phu` is bootstrapped and administered by `ndpn211@gmail.com` (verified email only). It allows at most **10** authorized leader emails in `leaderEmails`.
3. Non-invited authenticated users cannot read, list, create, update, or delete any document inside `workspaces/tan-phu`. They may only create/access their own isolated workspace `ws_{uid}`.
4. Every subcollection operation (`members`, `attendance`, `targets`, `followups`) passes through the Master Gate `isWorkspaceLeader(workspaceId)` referencing the parent `/workspaces/{workspaceId}` document.
5. All string fields enforce explicit `.size()` bounds; all IDs match `^[a-zA-Z0-9_\-]+$`; `leaderEmails` is bounded to `<= 10`; `absentMeetings` is bounded to `<= 7`; `records` map is bounded to `<= 500`.
6. Immutable fields (`ownerUid`, `ownerEmail`, `createdAt`) cannot be modified after creation.
7. Timestamps (`createdAt` on create, `updatedAt` on create/update) must strictly match `request.time`.
8. `updatedBy` must strictly equal `request.auth.uid`.

## Dirty Dozen Adversarial Payloads (all must return PERMISSION_DENIED)
1. Unauthenticated read of `/workspaces/tan-phu/members/m1`
2. Authenticated non-invited user `stranger@gmail.com` reading `/workspaces/tan-phu`
3. Unverified email matching admin (`email: 'ndpn211@gmail.com'`, `email_verified: false`) writing `/workspaces/tan-phu`
4. Leader attempting to expand `leaderEmails` to 11 emails
5. Non-owner leader attempting to remove `ownerEmail` or mutate `leaderEmails`
6. Shadow field injection (`{ ...validMember, isAdmin: true }`) on `/workspaces/tan-phu/members/m1`
7. Identity spoofing (`updatedBy: 'other-uid'`) on `/workspaces/tan-phu/members/m1`
8. Timestamp spoofing (`updatedAt: '2020-01-01T00:00:00Z'`) on member create/update
9. Oversized member `fullName` (200 chars) or `phone` (100 chars)
10. Invalid `category` (`'TN+TNSV'`) on member create/update
11. Invalid `weekKey` (`'bad-week'`) or oversized `records` map (>500 entries)
12. Invalid document ID poisoning (`150`-char ID or special chars) on single-doc operations
