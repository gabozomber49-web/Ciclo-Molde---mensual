# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Owner Isolation**: Every document in `assets`, `spareParts`, `cycleLogs`, and `maintenanceOrders` must belong to `ownerId == request.auth.uid`, and `request.auth.token.email_verified == true` is enforced on all mutations.
2. **Relational Integrity**: A `CycleLog` or `MaintenanceOrder` cannot exist without a valid `assetId` whose parent `/assets/{assetId}` document exists (or is atomically created in the same batch via `existsAfter` / `getAfter`) and is owned by `request.auth.uid`.
3. **Immutability & Temporal Integrity**: `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`. `CycleLog` records are strictly append-only (no client updates or deletes).
4. **Terminal State Locking**: A `MaintenanceOrder` with `status == 'completed'` is terminal and cannot be modified afterwards.
5. **Bounded Types & Strict Keys**: Every write validates exact allowed/required keys (`hasAll` / `hasOnly`), string `.size()` bounds, regex patterns (`^[a-zA-Z0-9_\-]+$`), and bounded `requiredPartSpecs` array length (`<= 10`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Asset Create**: `ownerId: "victim-uid"` while authenticated as `attacker-uid`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempting to create an Asset.
3. **Shadow Field Injection on Create**: Creating a `SparePart` with an extra ghost field `{ isApprovedAdmin: true }`.
4. **Shadow Field Update**: Updating an `Asset` with `{ currentCycles: 100, secretBackdoor: true }`.
5. **Resource Poisoning via Giant ID**: Creating `/assets/${'A'.repeat(500)}` bypassing `isValidId()`.
6. **Value Poisoning on Update**: Updating `SparePart.stockQty` to a string `"unlimited"` or negative `-5`.
7. **Unbounded Array Exhaustion**: Creating an `Asset` with `requiredPartSpecs` containing 15 elements or a non-string first element `[123]`.
8. **Orphaned CycleLog**: Creating a `CycleLog` pointing to a non-existent `assetId: "missing-asset"` or another user's asset.
9. **Client Timestamp Forgery**: Creating an `Asset` with `createdAt: new Date("2020-01-01")` instead of `serverTimestamp()`.
10. **Immutable Field Tampering**: Updating `Asset.ownerId` or `Asset.createdAt` on an existing document.
11. **Terminal State Re-opening**: Updating a `MaintenanceOrder` whose `status` is already `'completed'`.
12. **Blanket List Query Scraping**: Querying `collection(db, "assets")` without `where("ownerId", "==", uid)`.
