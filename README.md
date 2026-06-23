# DigiCatalog — Firebase IAM Layer

Custom Identity & Access Management server built on Node.js/Express with Firestore as the database.

## Prerequisites

- Node.js 18+
- A Firebase project with **Firestore** enabled (not Firebase Auth)

## Setup

**1. Install dependencies**
```bash
npm install
```

**2. Add your Firebase service account key**

Go to Firebase Console → Project Settings → Service Accounts → Generate new private key. Save the downloaded file as `serviceAccountKey.json` in the project root.

> `serviceAccountKey.json` is gitignored — never commit it.

**3. Set the JWT secret**
```bash
export JWT_SECRET=your-strong-secret-here
```

**4. Start the server**
```bash
npm start
```

Server runs at `http://localhost:8700`.

## First-time Bootstrap

Run these once to set up an application and seed roles:

```bash
# 1. Create the application
curl -X POST http://localhost:8700/api/applications \
  -H "Content-Type: application/json" \
  -d '{ "name": "DigiCatalog", "slug": "digicatalog" }'

# 2. Seed the default role
curl -X POST http://localhost:8700/api/roles \
  -H "Content-Type: application/json" \
  -d '{ "name": "minimal", "scope": "application", "authority_level": 0, "is_default": true }'

# 3. Register the first admin user
curl -X POST http://localhost:8700/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{ "name": "Admin", "email": "admin@example.com", "password": "secret123", "application_id": "digicatalog" }'

# 4. Login and get a JWT
curl -X POST http://localhost:8700/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "email": "admin@example.com", "password": "secret123" }'
```

For a full end-to-end test walkthrough see [`TEST.md`](./TEST.md).  
For all available endpoints with curl examples see [`API_REFERENCE.md`](./API_REFERENCE.md).

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `JWT_SECRET` | `change-this-secret-in-production` | Secret used to sign JWTs |
| `PORT` | `8700` | Server port (hardcoded — change in `server.js` if needed) |
