# AnishaKart

## Run it
1. Install Node.js (LTS, 20 or newer) and MongoDB Community Server (or make a free MongoDB Atlas cluster).
2. Unzip, then open a terminal in the `anishakart` folder.
3. Copy `.env.example` to `.env`. Set `ADMIN_KEY`, and `MONGO_URI` if you use Atlas.
4. `npm install`
5. `npm run build`
6. `npm start`
7. Open http://localhost:5000

## Payments
With no Razorpay keys, checkout is a demo and no money moves. For test payments, put your
Razorpay test keys in `.env` and restart. Never put the demo mode online for real customers.

## Before taking real orders
Add customer login, sizes and colours, Razorpay webhooks (in case the browser closes after
payment), rate limiting, HTTPS, and privacy, refund and contact pages.
