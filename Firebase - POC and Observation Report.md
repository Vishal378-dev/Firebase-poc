================================================================================
                  Concise Technical Report — ON POC And Other Observation
                  Exchange Rate: 1 USD = ₹95 (June 2026)
================================================================================

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. POC OBSERVATIONS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

* Integrated the Firebase to Backend using firebase admin sdk 
* Authentication is Handled smoothly
* Third Party tools integration is easy to integrate

* RBAC is Handled using custom logics at application level no native RBAC support
* Token Invalidation is handled manually using perm_version key on user DB and in JWT Payload so immediate revokation of token can occur
* Observing latency in apis (taking on average -  250-400ms) at early stage
* JWT Payload limitation upto 1KB only if we store the scopes there it can hit the ceiling if not then additional db call
* Client ID and Client Secrets are handled using the custom logic
        admin - > credentials api with its token - > code will generate the client id and client secret -> store in firestore collection -> admin can use those for further calls
* Auditing will be done manually - only System level logs are storing on google cloud 

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
2. CLOUD SQL vs FIRESTORE vs FIREBASE SQL CONNECT — OVERVIEW
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Cloud SQL           → Pay for infrastructure (vCPU + RAM) 24/7
  Firestore           → Pay per document operation (read/write/delete) + storage
  Firebase SQL Connect→ Pay per GraphQL/SQL operation + underlying Cloud SQL
                        instance; essentially Cloud SQL with a Firebase wrapper

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
3. STORAGE COSTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  ┌──────────────────────┬──────────────────┬──────────────┬────────────────────┐
  │ Type                 │ Cloud SQL        │ Firestore    │ Firebase SQL Connect│
  ├──────────────────────┼──────────────────┼──────────────┼────────────────────┤
  │ Storage (SSD)        │ ₹16.15/GB/mo     │ ₹17.10/GiB/mo│ ₹16.15/GB/mo      │
  │ Storage (HDD)        │ ₹8.55/GB/mo      │ N/A          │ ₹8.55/GB/mo       │
  │ HA Storage           │ ₹32.30/GB/mo     │ Auto-incl.   │ ₹32.30/GB/mo      │
  │ Backups              │ Included         │ ₹3.32/GiB/mo │ Included           │
  │ Free Tier            │ None             │ 1 GiB free   │ 10 GB (trial only) │
  └──────────────────────┴──────────────────┴──────────────┴────────────────────┘
  Note: Firestore index overhead can inflate storage 1.5–3× over raw data size.
  Firebase SQL Connect storage cost = Cloud SQL storage (same underlying infra).

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
4. COMPUTE / OPERATION COSTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  CLOUD SQL — Monthly instance cost (Enterprise, us-central1):
    1 vCPU,  3.75 GB RAM  →  ₹2,850 / mo
    4 vCPU,  26 GB RAM    →  ₹14,250 / mo
    8 vCPU,  52 GB RAM    →  ₹28,500 / mo
    HA configuration doubles the compute cost.

  FIRESTORE — Per operation:
    Reads   →  ₹2.85  per 1,00,000 docs
    Writes  →  ₹8.55  per 1,00,000 docs
    Deletes →  ₹0.95  per 1,00,000 docs
    Free tier: 50,000 reads/day · 20,000 writes/day · 20,000 deletes/day

  FIREBASE SQL CONNECT — Two-part billing:

    Part 1 — SQL Connect Service (GraphQL/SQL operations):
      Free tier  →  2,50,000 operations/month (Blaze plan)
      Beyond     →  ₹85.50 per 10 lakh operations ($0.90/million)
      Note: 1 operation = 1 query or mutation, regardless of rows/tables touched.
             A join across 8 tables still counts as 1 operation.

    Part 2 — Cloud SQL for PostgreSQL instance (mandatory, always running):
      Minimum (db-f1-micro, 1 vCPU, 628 MB RAM, 10 GB) →  ₹890 / mo
      Starter  (1 vCPU,  3.75 GB RAM)                   →  ₹2,850 / mo
      Mid-tier (4 vCPU,  26 GB RAM)                     →  ₹14,250 / mo
      Production (8 vCPU, 52 GB RAM)                    →  ₹28,500 / mo
      HA doubles compute; read replicas billed separately at same rate.

    Part 3 — Network Egress:
      First 10 GiB/month  →  Free
      Beyond 10 GiB/month →  Google Cloud Premium Tier egress rates

    FREE TRIAL:
      Spark plan  →  90-day trial, 1 instance, ~8,000 ops/day limit
      Blaze plan  →  3-month trial on default db-f1-micro instance

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
5. ESTIMATED MONTHLY COST AT SCALE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Assumptions: 20 reads + 5 writes per session, 100 GB to 1 TB storage

  ┌──────────────────────┬────────────────┬────────────────┬────────────────────┐
  │ Scenario             │ Cloud SQL      │ Firestore      │ Firebase SQL Connect│
  ├──────────────────────┼────────────────┼────────────────┼────────────────────┤
  │ 10 lakh users/day    │ ₹15,865/mo     │ ₹31,635/mo     │ ₹17,200–18,000/mo  │
  │ 1 crore users/day    │ ₹73,150/mo     │ ₹3,16,350/mo   │ ₹85,000–1,00,000/mo│
  └──────────────────────┴────────────────┴────────────────┴────────────────────┘

  Firebase SQL Connect breakdown at 1 crore users/day:
    Cloud SQL instance (4 vCPU)  →  ₹14,250/mo
    SQL Connect ops (25 ops/user × 30 crore sessions/mo = 750M ops)
      → 250K free, remaining 749.75M × ₹85.50/10L  →  ~₹64,000/mo
    Storage (1 TB SSD)           →  ₹16,150/mo
    Total                        →  ~₹94,400/mo

  KEY INSIGHT:
  Firebase SQL Connect costs more than raw Cloud SQL at scale due to the
  per-operation layer fee on top of the same underlying instance cost.
  However, it saves significant engineering effort vs. building your own
  connection management, SDK generation, and GraphQL/security layer.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
6. WHEN TO CHOOSE WHICH DATABASE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Cloud SQL           → Cost-optimal for sustained high traffic; full SQL control
  Firestore           → Real-time sync, mobile-first, spiky/unpredictable load
  Firebase SQL Connect→ Relational data + Firebase ecosystem (Auth, SDKs) without
                        managing your own API layer; best for early-to-mid stage
                        products that want PostgreSQL with Firebase DX

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
7. OTP / SMS AUTHENTICATION — PROVIDER COST COMPARISON (INDIA)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  PER OTP COST (India)
  ┌───────────────────┬──────────────┬──────────┬────────────────────────────┐
  │ Provider          │ Per OTP      │ Billing  │ Notes                      │
  ├───────────────────┼──────────────┼──────────┼────────────────────────────┤
  │ Firebase Auth     │ ₹0.95        │ USD      │ No DLT mgmt, no fraud ctrl │
  │ MSG91             │ ₹0.15        │ INR      │ Popular, startup-friendly  │
  │ Gupshup           │ ₹0.17        │ INR      │ WhatsApp fallback support  │
  │ Kaleyra           │ ₹0.18        │ INR      │ Enterprise-grade support   │
  │ MessageCentral    │ ₹0.10–0.20   │ INR      │ Cheapest at 1L+ volume/mo  │
  │ Twilio (India)    │ ₹0.45        │ USD+forex│ Expensive; forex surcharge │
  │ AWS SNS           │ ₹0.86        │ USD      │ Competitive if on AWS      │
  │ Plivo             │ ₹0.86        │ USD      │ Good API, raw SMS only     │
  └───────────────────┴──────────────┴──────────┴────────────────────────────┘

  COST AT 10 LAKH (1 MILLION) OTPs / MONTH
  ┌───────────────────┬──────────────────────┬────────────────────────────┐
  │ Provider          │ Monthly Cost (India) │ Notes                      │
  ├───────────────────┼──────────────────────┼────────────────────────────┤
  │ Firebase Auth     │ ₹9,50,000            │ Most expensive             │
  │ Twilio Verify     │ ₹42,75,000           │ Includes fraud detection   │
  │ Twilio (raw SMS)  │ ₹7,88,500            │ You manage retries         │
  │ AWS SNS           │ ₹85,500              │ Good if already on AWS     │
  │ Plivo             │ ₹85,500              │ Cheapest global option     │
  │ MSG91             │ ₹1,50,000            │ ~6× cheaper than Firebase  │
  │ Gupshup           │ ₹1,70,000            │ ~5.5× cheaper than Firebase│
  │ MessageCentral    │ ₹1,00,000            │ Cheapest at volume         │
  └───────────────────┴──────────────────────┴────────────────────────────┘

  KEY INDIA COMPLIANCE NOTE
  TRAI mandates DLT registration with Jio, Airtel, Vi, and BSNL for all
  transactional OTPs. Firebase does NOT handle DLT registration — the burden
  falls entirely on your team. Unregistered sends are silently blocked and
  can attract TRAI fines of ₹50,000 per template instance.
  Indian providers (MSG91, Gupshup, Kaleyra) are pre-registered on DLT routes.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
8. FIREBASE AUTHENTICATION — PROS & CONS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  PROS
  ✓ Easy to integrate — SDKs for Web, iOS, Android, Flutter, React Native
  ✓ Quick setup — phone/email/social auth working in under an hour
  ✓ Ready-made authentication flows — OTP, Google, Apple, GitHub out of the box
  ✓ Handles token lifecycle — issuance, refresh, and session management built-in
  ✓ Generous free tier — 50,000 MAUs free for standard sign-in methods
  ✓ Backed by Google infrastructure — strong uptime and global reliability

  CONS
  ✗ High OTP cost at scale — ₹0.95/OTP vs ₹0.15 (MSG91); 5–8× costlier for
      India-focused products with no volume discounts
  ✗ No built-in RBAC — custom role-based access control must be built on top
      (typically via Firestore custom claims or a separate service layer)
  ✗ No native audit logging — sign-in events, token usage, and admin actions
      require a custom pipeline (Cloud Logging + exports + dashboards)
  ✗ No built-in observability — no native dashboard for auth anomalies, failed
      OTP attempts, or geo-distribution; requires a custom monitoring stack
  ✗ No SMS fraud protection by default — SMS pumping attacks can spike OTP
      bills overnight; must be paired with App Check to mitigate
  ✗ DLT non-compliance in India — does not manage TRAI DLT registration;
      team must self-register with all four telcos before going live
  ✗ Vendor lock-in risk — migrating users off Firebase Auth is non-trivial;
      password hashes use a proprietary format and phone numbers need re-verify
  ✗ Limited enterprise SSO free tier — SAML/OIDC capped at 50 MAUs free;
      ₹1.43/MAU beyond that via Identity Platform upgrade


━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
9. QUICK DECISION GUIDE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Database
    Sustained high traffic, full SQL control            →  Cloud SQL
    Real-time sync, mobile-first, spiky traffic         →  Firestore
    PostgreSQL + Firebase DX, early-to-mid stage        →  Firebase SQL Connect

  OTP / Authentication
    Early-stage, global, low OTP volume                 →  Firebase Auth
    India-focused, high volume                          →  MSG91 / MessageCentral
    Enterprise, fraud protection, multi-channel         →  Twilio Verify / Infobip
    Already on AWS infrastructure                       →  AWS SNS
    Lowest cost with WhatsApp fallback                  →  Gupshup

================================================================================
  Report: June 2026 | Rate: 1 USD = ₹95 | Source: GCP/Firebase official docs
================================================================================