# Food Surplus Network

A web application that connects food donors (hotels, caterers, hostels) with nearby NGOs so that surplus cooked food reaches people before it spoils.

**Stack:** React (Vite) frontend, FastAPI (Python) backend, MongoDB Atlas database, Socket.IO live updates, Leaflet and OpenStreetMap for the map.

## Features

- Admin approval of every new donor and NGO account
- Donors post food with servings, pickup address, location and best-before time
- NGOs see available food on a map within a chosen radius (2 to 20 km, default 10 km)
- Single-claim protection: the claim is one atomic database update, so two NGOs cannot claim the same food
- A random 4-digit pickup code is created on claim and checked when the donor confirms pickup
- Live updates over Socket.IO and automatic expiry of food past its best-before time
- Running count of servings saved

## Project layout

```
backend/    FastAPI app (main.py), admin script, smoke test, requirements.txt
frontend/   React app (Vite)
```

## Run it locally

You need Python 3.10+, Node.js 18+ and a free MongoDB Atlas cluster.

### 1. Database

1. Create a free cluster at https://www.mongodb.com/atlas and a database user.
2. Under Network Access, allow your IP address.
3. Copy the connection string and put the database name `foodsurplus` in its path (see `backend/.env.example`).

### 2. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # then edit MONGO_URI and JWT_SECRET
python make_admin.py admin@example.com "choose-a-strong-password"
uvicorn main:asgi --reload --port 8000
```

Check http://localhost:8000/api/health. It should return `{"status":"ok"}`. Note that the server is started as `main:asgi`, not `main:app`, so that Socket.IO works.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. In development the Vite proxy forwards `/api` and `/socket.io` to port 8000.

### 4. Try the full flow

1. Register one donor and one NGO from the Register tab.
2. Log in as the admin you created and approve both accounts.
3. As the donor, post food. As the NGO, claim it and note the pickup code.
4. As the donor, enter the code and confirm pickup. The servings are added to the counter.

To check the API automatically while the backend is running:

```bash
python backend/smoke_test.py http://localhost:8000 admin@example.com "choose-a-strong-password"
```

## API

| Method and path | Who | What it does |
|---|---|---|
| POST `/api/auth/register` | anyone | Create an account (waits for approval) |
| POST `/api/auth/login` | anyone | Returns a JWT, name and role |
| POST `/api/listings` | donor | Post food |
| GET `/api/listings/nearby?lat&lng&km` | NGO | Available food within a radius |
| GET `/api/listings/mine` | donor, NGO | Own posts or own claims |
| PATCH `/api/listings/{id}/claim` | NGO | Claim food and get the pickup code |
| PATCH `/api/listings/{id}/collect` | donor | Confirm pickup with the code |
| GET `/api/admin/pending` | admin | Accounts waiting for approval |
| PATCH `/api/admin/users/{id}/verify` | admin | Approve an account |
| GET `/api/stats` | anyone | Total servings collected |
| GET `/api/health` | anyone | Health check |

## Deploy

**Backend (for example Render or Railway)**

- Root directory `backend`, build command `pip install -r requirements.txt`
- Start command `uvicorn main:asgi --host 0.0.0.0 --port $PORT`
- Environment variables: `MONGO_URI`, `JWT_SECRET` (a long random value) and `CORS_ORIGINS` (your frontend URL, for example `https://food-surplus.vercel.app`)
- In Atlas Network Access, allow your host's outbound addresses (or `0.0.0.0/0` together with a strong database password)

**Frontend (for example Vercel or Netlify)**

- Root directory `frontend`, build command `npm run build`, output directory `dist`
- Environment variable `VITE_API_URL` set to the backend URL (no trailing slash)

Create the admin once with `python make_admin.py` using the production `MONGO_URI`.

## Before real-world use

This is a complete working application, but a few things are deliberately simple and worth hardening if real donors and NGOs will depend on it:

- Admin approval is the only identity check. Consider verifying NGO registration numbers outside the app.
- There is no rate limiting on login and registration. Add it (for example with `slowapi`) or put the API behind a gateway that does.
- Pickup addresses are typed text and the map position comes from latitude and longitude. Adding address search (geocoding) would make posting easier.
- There are no email or SMS notifications yet. NGOs only see new food while the page is open.
- Food safety is the donor's and NGO's responsibility. Show clear guidance on safe storage and timing in your deployment.
