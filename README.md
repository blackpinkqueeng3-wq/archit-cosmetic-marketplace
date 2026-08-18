# Archit Cosmetic Marketplace — Online Backend

## Run locally
1. Install Node.js 18+.
2. Open this folder in PyCharm/VS Code.
3. Terminal:
   npm start
4. Open http://localhost:3000

## Admin
Email: admin@architcosmetic.local
Password: Admin@12345

Change the admin password implementation before public production use.

## What is server-backed
- Customer and seller accounts
- Hashed passwords (Node crypto/scrypt)
- Server sessions with HTTP-only cookies
- Seller product submission
- Admin product approval/rejection
- Orders, addresses and payment method
- Stock decrement on successful order
- 10% example marketplace commission calculation
- Admin order/product APIs
- WhatsApp notification link remains available in the frontend

## Database
This starter uses `database.json` so it can run with only Node.js and no external database package.
For real production traffic, replace this persistence layer with PostgreSQL/MySQL/Supabase/Firebase and use HTTPS, secure cookies, CSRF protection, rate limiting, backups and a real payment gateway.

## Deploy
Deploy the project on a Node.js hosting provider that supports a persistent filesystem, or migrate database.json to a managed database before using multiple server instances.
