# Security Specification & Payload-First TDD (`firestore.rules`)

## 1. Data Invariants

1. **Strict Ownership Isolation (`users/{userId}`)**:
   - Only `request.auth != null && request.auth.uid == userId` may `get`, `create`, `update`, or `delete` `/users/{userId}`.
   - Listing `/users` (`allow list`) is strictly forbidden (`false`) to prevent account enumeration or PII leakage (`email`, `displayName`).
   - `uid` and `createdAt` are immutable once created.

2. **Sub-Resource Master Gate & Relational Sync**:
   - Memory (`/users/{userId}/memory/{memoryId}`) and Conversations (`/users/{userId}/conversations/{conversationId}`) require `existsAfter(/databases/$(database)/documents/users/$(userId))` on `create` and strictly bind `ownerId == request.auth.uid`.
   - Messages (`/users/{userId}/conversations/{conversationId}/messages/{messageId}`) require `getAfter(/databases/$(database)/documents/users/$(userId)/conversations/$(conversationId)).data.ownerId == request.auth.uid` on `create` and bind `ownerId == userId` and `conversationId`.

3. **Zero Shadow Fields & Bounded Sizes**:
   - Every collection uses `keys().hasAll(...)` + `keys().hasOnly(...)` on create and `diff(existing()).affectedKeys().hasOnly(...)` + `isValid[Entity](incoming())` on update.
   - Every string field has explicit `.size() <= MAX` bounds; every array (`preferences`, `attachmentNames`) has bounded `.size() <= MAX` and validates element 0 when non-empty.
   - All path IDs (`userId`, `memoryId`, `conversationId`, `messageId`) must pass `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars) on single-document operations.

4. **Temporal Integrity**:
   - `createdAt == request.time` on `create`, `updatedAt == request.time` on `create` and `update`. Client-forged server timestamps are rejected.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Expected Result |
|---|-------------------|---------------|-----------------|
| 1 | `/users/{victimId}` | Cross-user `get` / `update` by signed-in attacker `uid != victimId` | `PERMISSION_DENIED` |
| 2 | `/users` | Unauthenticated or signed-in `list` query to enumerate user emails | `PERMISSION_DENIED` |
| 3 | `/users/{uid}` | Unauthenticated `create` / `read` (`request.auth == null`) | `PERMISSION_DENIED` |
| 4 | `/users/{uid}` | Shadow field injection (`{ ..., isAdmin: true, role: "admin" }`) | `PERMISSION_DENIED` |
| 5 | `/users/{uid}` | Identity spoofing (`uid: "other-user-uid"` inside document body) | `PERMISSION_DENIED` |
| 6 | `/users/{uid}` | Immutable field tampering (`createdAt` or `uid` altered on update) | `PERMISSION_DENIED` |
| 7 | `/users/{uid}` | Forged timestamp (`createdAt` or `updatedAt != request.time`) | `PERMISSION_DENIED` |
| 8 | `/users/{uid}` | Value poisoning (`speechRate: 99`, `theme: "hacked"`, `customInstruction` > 2000 chars) | `PERMISSION_DENIED` |
| 9 | `/users/{uid}/conversations/{badId}` | Path ID poisoning (`badId` with spaces, dots, or > 128 chars) | `PERMISSION_DENIED` |
| 10 | `/users/{uid}/memory/current` | Array exhaustion (`preferences` with > 12 items or non-string item `[123]`) | `PERMISSION_DENIED` |
| 11 | `/users/{victimId}/conversations` | Cross-user `list` query by signed-in attacker | `PERMISSION_DENIED` |
| 12 | `/users/{uid}/conversations/{missingConv}/messages/{msgId}` | Orphaned message `create` when parent conversation does not exist | `PERMISSION_DENIED` |
