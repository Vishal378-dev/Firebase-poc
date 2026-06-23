# DigiCatalog IAM — Test Scenarios

**Base URL:** `http://localhost:8700`

> Replace placeholder values like `ADMIN_JWT`, `CLIENT_ID`, `BRAND_OWNER_ROLE_ID` etc. with actual values returned from previous steps.

---

## Setup

### 1. Create Application
```bash
curl -X POST http://localhost:8700/api/applications \
  -H "Content-Type: application/json" \
  -d '{ "name": "DigiCatalog", "slug": "digicatalog" }'
```
**Expected:** `201 { "message": "Application registered", "applicationId": "digicatalog" }`

---

### 2. Seed Roles

```bash
# minimal — auto-granted on register
curl -X POST http://localhost:8700/api/roles \
  -H "Content-Type: application/json" \
  -d '{
    "name": "minimal",
    "scope": "application",
    "authority_level": 0,
    "is_default": true,
    "is_assignable_on_register": true
  }'
```
**Expected:** `201 { "message": "Role created", "roleId": "..." }` → save as `MINIMAL_ROLE_ID`

```bash
# brand_owner — target for upgrade request
curl -X POST http://localhost:8700/api/roles \
  -H "Content-Type: application/json" \
  -d '{
    "name": "brand_owner",
    "scope": "brand",
    "authority_level": 80,
    "is_default": false,
    "is_assignable_on_register": false
  }'
```
**Expected:** `201 { "message": "Role created", "roleId": "..." }` → save as `BRAND_OWNER_ROLE_ID`

---

## Admin Flow

### 3. Register Admin User
```bash
curl -X POST http://localhost:8700/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Admin",
    "email": "admin@digicatalog.com",
    "password": "secret123",
    "application_id": "digicatalog"
  }'
```
**Expected:** `201 { "message": "User registered successfully", "userId": "..." }`

---

### 4. Login as Admin
```bash
curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@digicatalog.com",
    "password": "secret123"
  }'
```
**Expected:** `200 { "access_token": "...", "refresh_token": "..." }` → save as `ADMIN_JWT`, `ADMIN_REFRESH_TOKEN`

---

### 5. Generate Client Credentials
```bash
curl -X POST http://localhost:8700/api/applications/digicatalog/credentials \
  -H "Authorization: Bearer ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{ "label": "admin-prod" }'
```
**Expected:** `201 { "client_id": "...", "client_secret": "..." }` → save as `CLIENT_ID`, `CLIENT_SECRET`

> Store `client_secret` immediately — it will not be shown again.

---

## User Flow

### 6. Register Regular User
```bash
curl -X POST http://localhost:8700/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Asha Sharma",
    "email": "asha@digicatalog.com",
    "password": "user123",
    "application_id": "digicatalog"
  }'
```
**Expected:** `201 { "message": "User registered successfully", "userId": "..." }` → save as `ASHA_USER_ID`

---

### 7. Login as Asha
```bash
curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "asha@digicatalog.com",
    "password": "user123"
  }'
```
**Expected:** `200 { "access_token": "...", "refresh_token": "..." }` → save as `ASHA_JWT`, `ASHA_REFRESH_TOKEN`

---

## Application-Scoped User Management

### 8. Admin Lists All Users (should only see digicatalog users)
```bash
curl http://localhost:8700/api/users \
  -H "Authorization: Bearer ADMIN_JWT"
```
**Expected:** `200` — array containing only users registered under `digicatalog`

---

### 9. Admin Views Asha's Roles
```bash
curl http://localhost:8700/api/users/ASHA_USER_ID/roles \
  -H "Authorization: Bearer ADMIN_JWT"
```
**Expected:** `200` — Asha has `minimal` role with `scope_type: application`

---

## Role Upgrade Flow

### 10. Asha Submits Role Upgrade Request
```bash
curl -X POST http://localhost:8700/api/role-upgrade-requests \
  -H "Authorization: Bearer ASHA_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "requested_role_id": "BRAND_OWNER_ROLE_ID",
    "scope_type": "brand",
    "scope_id": "BRD_A",
    "reason": "I am the owner of brand BRD_A"
  }'
```
**Expected:** `201 { "message": "Upgrade request submitted", "requestId": "..." }` → save as `REQUEST_ID`

---

### 11. Admin Lists Pending Requests
```bash
curl "http://localhost:8700/api/role-upgrade-requests?status=pending" \
  -H "Authorization: Bearer ADMIN_JWT"
```
**Expected:** `200` — array containing Asha's pending request

---

### 12. Admin Approves the Request (via client credentials)
```bash
curl -X POST http://localhost:8700/api/role-upgrade-requests/REQUEST_ID/approve \
  -H "Content-Type: application/json" \
  -d '{
    "client_id": "CLIENT_ID",
    "client_secret": "CLIENT_SECRET",
    "decision_note": "Verified brand ownership"
  }'
```
**Expected:** `200 { "message": "Request approved and role granted" }`

---

### 13. Verify Asha Now Has brand_owner Role
```bash
curl http://localhost:8700/api/users/ASHA_USER_ID/roles \
  -H "Authorization: Bearer ADMIN_JWT"
```
**Expected:** `200` — Asha has both `minimal` and `brand_owner` (scope: brand, scope_id: BRD_A)

---

### 14. Asha Refreshes Token (JWT now includes new role)
```bash
curl -X POST http://localhost:8700/api/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{ "refresh_token": "ASHA_REFRESH_TOKEN" }'
```
**Expected:** `200 { "access_token": "..." }` → save as `NEW_ASHA_JWT`

---

## Cross-Application Block Test

### 15. Create a Second Application
```bash
curl -X POST http://localhost:8700/api/applications \
  -H "Content-Type: application/json" \
  -d '{ "name": "PayPortal", "slug": "payportal" }'
```
**Expected:** `201 { "applicationId": "payportal" }`

---

### 16. Register + Login as Rogue Admin (PayPortal)
```bash
curl -X POST http://localhost:8700/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Rogue Admin",
    "email": "rogue@payportal.com",
    "password": "secret123",
    "application_id": "payportal"
  }'

curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "email": "rogue@payportal.com", "password": "secret123" }'
```
**Expected:** `200 { "access_token": "..." }` → save as `ROGUE_JWT`

---

### 17. Rogue Admin Tries to View Asha's Roles (cross-app — should fail)
```bash
curl http://localhost:8700/api/users/ASHA_USER_ID/roles \
  -H "Authorization: Bearer ROGUE_JWT"
```
**Expected:** `403 { "error": "You can only manage users within your own application" }`

---

### 18. Rogue Admin Tries to Grant Role to Asha (cross-app — should fail)
```bash
curl -X POST http://localhost:8700/api/users/ASHA_USER_ID/roles \
  -H "Authorization: Bearer ROGUE_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "role_id": "BRAND_OWNER_ROLE_ID",
    "scope_type": "brand",
    "scope_id": "BRD_X"
  }'
```
**Expected:** `403 { "error": "You can only manage users within your own application" }`

---

## Token Revocation

### 19. Admin Revokes Asha's Tokens
```bash
curl -X POST http://localhost:8700/api/users/ASHA_USER_ID/revoke-tokens \
  -H "Authorization: Bearer ADMIN_JWT"
```
**Expected:** `200 { "message": "All tokens revoked. User must log in again.", "refresh_tokens_revoked": 1 }`

---

### 20. Asha's Old JWT is Now Invalid
```bash
curl http://localhost:8700/api/users/ASHA_USER_ID/roles \
  -H "Authorization: Bearer ASHA_JWT"
```
**Expected:** `401 { "error": "Token has been revoked. Please log in again." }`

---

### 21. Asha's Old Refresh Token is Also Invalid
```bash
curl -X POST http://localhost:8700/api/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{ "refresh_token": "ASHA_REFRESH_TOKEN" }'
```
**Expected:** `401 { "error": "Invalid refresh token" }`

---

### 22. Asha Logs in Again to Get Fresh Tokens
```bash
curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "email": "asha@digicatalog.com", "password": "user123" }'
```
**Expected:** `200 { "access_token": "...", "refresh_token": "..." }` — new tokens issued with updated `perm_version`

---

## Expected Results Summary

| Step | What is tested | Expected |
|------|---------------|----------|
| 8 | App-scoped user list | Only digicatalog users |
| 9 | Admin views user roles | Asha has `minimal` |
| 12 | Approve via client credentials | Role granted atomically |
| 13 | Verify role granted | Asha has `brand_owner` on BRD_A |
| 17 | Cross-app role view blocked | `403` |
| 18 | Cross-app role grant blocked | `403` |
| 19 | Admin revokes all tokens | `200` |
| 20 | Old JWT rejected | `401` |
| 21 | Old refresh token rejected | `401` |
| 22 | Re-login works | `200` new tokens |
