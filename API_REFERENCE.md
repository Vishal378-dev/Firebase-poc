# DigiCatalog IAM — API Reference

**Base URL:** `http://localhost:8700`

**Auth header (user):** `Authorization: Bearer <access_token>`

---

## Auth

### Register User
`POST /api/auth/register`

Creates a user, links them to an application, and auto-grants the `minimal` role.

```bash
curl -X POST http://localhost:8700/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Asha Sharma",
    "email": "asha@example.com",
    "password": "secret123",
    "phone": "+919999999999",
    "application_id": "<applicationId>"
  }'
```

**Response `201`**
```json
{ "message": "User registered successfully", "userId": "abc123" }
```

---

### Login
`POST /api/auth/login`

Returns a short-lived JWT (`access_token`, 15 min) and a rotating refresh token (30 days).

```bash
curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "email": "asha@example.com", "password": "secret123" }'
```

**Response `200`**
```json
{
  "access_token": "<jwt>",
  "refresh_token": "<opaque-token>",
  "token_type": "Bearer",
  "expires_in": 900
}
```

---

### Refresh Token
`POST /api/auth/refresh`

Exchanges a valid refresh token for a new access token + new refresh token. Presenting a revoked token revokes the entire session family (reuse detection).

```bash
curl -X POST http://localhost:8700/api/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{ "refresh_token": "<opaque-token>" }'
```

**Response `200`** — same shape as Login.

---

### Logout
`POST /api/auth/logout`

Revokes the refresh token.

```bash
curl -X POST http://localhost:8700/api/auth/logout \
  -H "Content-Type: application/json" \
  -d '{ "refresh_token": "<opaque-token>" }'
```

**Response `200`**
```json
{ "message": "Logged out successfully" }
```

---

### Application Token (Client Credentials Grant)
`POST /api/auth/token`

Issues an application-scoped JWT for machine-to-machine calls (approve/reject flows).

```bash
curl -X POST http://localhost:8700/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{
    "grant_type": "client_credentials",
    "client_id": "<client_id>",
    "client_secret": "<client_secret>"
  }'
```

**Response `200`**
```json
{ "access_token": "<jwt>", "token_type": "Bearer", "expires_in": 3600 }
```

---

### Forgot Password
`POST /api/auth/forgot-password`

Always returns success (prevents account enumeration). In dev, the reset token is logged to the console.

```bash
curl -X POST http://localhost:8700/api/auth/forgot-password \
  -H "Content-Type: application/json" \
  -d '{ "email": "asha@example.com" }'
```

**Response `200`**
```json
{ "message": "If that email exists, a reset link has been sent" }
```

---

### Reset Password
`POST /api/auth/reset-password`

Consumes the reset token, sets a new password, and revokes all active sessions.

```bash
curl -X POST http://localhost:8700/api/auth/reset-password \
  -H "Content-Type: application/json" \
  -d '{ "token": "<reset-token>", "new_password": "newSecret123" }'
```

**Response `200`**
```json
{ "message": "Password reset successfully. Please log in again." }
```

---

## Applications

> All endpoints require `Authorization: Bearer <access_token>`.

### Register Application
`POST /api/applications`

```bash
curl -X POST http://localhost:8700/api/applications \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "DigiCatalog",
    "slug": "digicatalog",
    "description": "Product catalog platform"
  }'
```

**Response `201`**
```json
{ "message": "Application registered", "applicationId": "xyz789" }
```

---

### List Applications
`GET /api/applications`

```bash
curl http://localhost:8700/api/applications \
  -H "Authorization: Bearer <access_token>"
```

---

### Get Application
`GET /api/applications/:id`

```bash
curl http://localhost:8700/api/applications/<applicationId> \
  -H "Authorization: Bearer <access_token>"
```

---

### Update Application
`PUT /api/applications/:id`

```bash
curl -X PUT http://localhost:8700/api/applications/<applicationId> \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{ "description": "Updated description", "status": "active" }'
```

---

### Delete Application (Soft)
`DELETE /api/applications/:id`

```bash
curl -X DELETE http://localhost:8700/api/applications/<applicationId> \
  -H "Authorization: Bearer <access_token>"
```

---

## Application Credentials

### Issue Credentials
`POST /api/applications/:id/credentials`

The `client_secret` is shown **once** and never stored. Save it immediately.

```bash
curl -X POST http://localhost:8700/api/applications/<applicationId>/credentials \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{ "label": "prod", "expires_at": "2027-01-01T00:00:00Z" }'
```

**Response `201`**
```json
{
  "message": "Credentials issued. Store the client_secret — it will not be shown again.",
  "credential_id": "...",
  "client_id": "...",
  "client_secret": "..."
}
```

---

### List Credentials
`GET /api/applications/:id/credentials`

```bash
curl http://localhost:8700/api/applications/<applicationId>/credentials \
  -H "Authorization: Bearer <access_token>"
```

---

### Revoke Credential
`DELETE /api/applications/:id/credentials/:credId`

```bash
curl -X DELETE http://localhost:8700/api/applications/<applicationId>/credentials/<credId> \
  -H "Authorization: Bearer <access_token>"
```

---

## Roles

### Create Role
`POST /api/roles`

Seeded roles (`minimal`, `brand_owner`, etc.) should be created once at setup.

```bash
curl -X POST http://localhost:8700/api/roles \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "minimal",
    "scope": "application",
    "authority_level": 0,
    "is_default": true,
    "is_assignable_on_register": true
  }'
```

```bash
curl -X POST http://localhost:8700/api/roles \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "brand_owner",
    "scope": "brand",
    "authority_level": 80,
    "is_default": false,
    "is_assignable_on_register": false
  }'
```

---

### List Roles
`GET /api/roles`

```bash
curl http://localhost:8700/api/roles
```

---

### Get Role
`GET /api/roles/:id`

```bash
curl http://localhost:8700/api/roles/<roleId>
```

---

### Update Role
`PUT /api/roles/:id`

```bash
curl -X PUT http://localhost:8700/api/roles/<roleId> \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{ "authority_level": 90 }'
```

---

### Delete Role
`DELETE /api/roles/:id`

```bash
curl -X DELETE http://localhost:8700/api/roles/<roleId> \
  -H "Authorization: Bearer <access_token>"
```

---

## Permissions

### Add Permission to Role
`POST /api/roles/:roleId/permissions`

`permission` follows dot-notation: `{resource}.{action}`

```bash
curl -X POST http://localhost:8700/api/roles/<roleId>/permissions \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "permission": "product.publish",
    "resource": "product",
    "action": "publish",
    "description": "Can publish products"
  }'
```

---

### List Permissions for Role
`GET /api/roles/:roleId/permissions`

```bash
curl http://localhost:8700/api/roles/<roleId>/permissions
```

---

### Remove Permission
`DELETE /api/roles/:roleId/permissions/:permId`

```bash
curl -X DELETE http://localhost:8700/api/roles/<roleId>/permissions/<permId> \
  -H "Authorization: Bearer <access_token>"
```

---

## User Roles

### Grant Role to User
`POST /api/users/:userId/roles`

`scope_type` must match the role's `scope`. `scope_id` is required for `brand`/`seller` scope.

```bash
# Grant brand_owner on brand BRD_A
curl -X POST http://localhost:8700/api/users/<userId>/roles \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "role_id": "<brand_owner_role_id>",
    "scope_type": "brand",
    "scope_id": "BRD_A"
  }'
```

```bash
# Grant minimal (application scope, no scope_id)
curl -X POST http://localhost:8700/api/users/<userId>/roles \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "role_id": "<minimal_role_id>",
    "scope_type": "application"
  }'
```

---

### Get User's Roles
`GET /api/users/:userId/roles`

```bash
curl http://localhost:8700/api/users/<userId>/roles \
  -H "Authorization: Bearer <access_token>"
```

**Response** — includes expanded `role` object per grant:
```json
[
  {
    "id": "grant123",
    "user_id": "...",
    "role_id": "...",
    "scope_type": "brand",
    "scope_id": "BRD_A",
    "role": { "name": "brand_owner", "scope": "brand", "authority_level": 80 }
  }
]
```

---

### Revoke Role from User
`DELETE /api/users/:userId/roles/:grantId`

```bash
curl -X DELETE http://localhost:8700/api/users/<userId>/roles/<grantId> \
  -H "Authorization: Bearer <access_token>"
```

---

## Role Upgrade Requests

### Submit Upgrade Request (User)
`POST /api/role-upgrade-requests`

User requests elevation to a higher role. Cannot self-approve.

```bash
curl -X POST http://localhost:8700/api/role-upgrade-requests \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "requested_role_id": "<brand_owner_role_id>",
    "scope_type": "brand",
    "scope_id": "BRD_A",
    "reason": "Onboarding as brand owner for BRD_A"
  }'
```

**Response `201`**
```json
{ "message": "Upgrade request submitted", "requestId": "req456" }
```

---

### List Upgrade Requests (App Admin)
`GET /api/role-upgrade-requests?status=pending`

Requires user JWT. Returns requests scoped to the caller's application.

```bash
curl "http://localhost:8700/api/role-upgrade-requests?status=pending" \
  -H "Authorization: Bearer <access_token>"
```

---

### Approve Request (App Admin via Client Credentials)
`POST /api/role-upgrade-requests/:id/approve`

Must be called with the owning application's `client_id` + `client_secret`. Atomically approves the request and inserts the `user_roles` grant.

```bash
curl -X POST http://localhost:8700/api/role-upgrade-requests/<requestId>/approve \
  -H "Content-Type: application/json" \
  -d '{
    "client_id": "<client_id>",
    "client_secret": "<client_secret>",
    "decision_note": "Verified brand ownership documents"
  }'
```

---

### Reject Request (App Admin via Client Credentials)
`POST /api/role-upgrade-requests/:id/reject`

```bash
curl -X POST http://localhost:8700/api/role-upgrade-requests/<requestId>/reject \
  -H "Content-Type: application/json" \
  -d '{
    "client_id": "<client_id>",
    "client_secret": "<client_secret>",
    "decision_note": "Insufficient documentation"
  }'
```

---

## JWT Payload

```json
{
  "user_id": "abc123",
  "application_id": "xyz789",
  "roles": ["brand_owner", "seller_viewer"],
  "perm_version": "1.0",
  "iat": 1750200000,
  "exp": 1750200900
}
```

Application token payload:
```json
{
  "application_id": "xyz789",
  "client_id": "...",
  "type": "application",
  "iat": 1750200000,
  "exp": 1750203600
}
```

---

## Error Responses

| Status | Meaning |
|--------|---------|
| 400 | Validation error — check request body |
| 401 | Missing or invalid token / credentials |
| 403 | Account/application suspended or insufficient access |
| 404 | Resource not found |
| 409 | Conflict — duplicate email, role name, etc. |
| 500 | Internal server error |

---

## Setup Sequence

1. **Register the first application** — `POST /api/applications` (bootstrap: create a user first, then use their JWT)
2. **Issue credentials** — `POST /api/applications/:id/credentials` → save `client_id` + `client_secret`
3. **Seed roles** — `POST /api/roles` for `minimal`, `brand_owner`, `seller_owner`, etc.
4. **Register users** — `POST /api/auth/register` with `application_id`
5. **Users request role upgrades** — `POST /api/role-upgrade-requests`
6. **App approves** — `POST /api/role-upgrade-requests/:id/approve` using client credentials
