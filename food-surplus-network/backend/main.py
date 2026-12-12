import asyncio, json, os, secrets
import urllib.parse, urllib.request
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

import bcrypt, jwt, socketio
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import AwareDatetime, BaseModel, Field
from pymongo import AsyncMongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError

load_dotenv()
ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "*").split(",")]
SECRET = os.environ["JWT_SECRET"]
db = AsyncMongoClient(os.environ["MONGO_URI"], tz_aware=True).get_default_database()
sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*" if ORIGINS == ["*"] else ORIGINS)
now = lambda: datetime.now(timezone.utc)

async def changed():
    await sio.emit("listings:changed")

async def expire_old():
    while True:
        r = await db.listings.update_many(
            {"status": "available", "expiresAt": {"$lte": now()}}, {"$set": {"status": "expired"}})
        if r.modified_count:
            await changed()
        await asyncio.sleep(60)

@asynccontextmanager
async def lifespan(app):
    await db.users.create_index("email", unique=True)
    await db.listings.create_index([("location", "2dsphere")])
    task = asyncio.create_task(expire_old())
    yield
    task.cancel()

app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["*"], allow_headers=["*"])

@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return JSONResponse({"message": exc.detail}, exc.status_code)

@app.exception_handler(RequestValidationError)
async def bad_input(request, exc):
    return JSONResponse({"message": "Please check the details entered"}, 400)

def fail(code, message):
    raise HTTPException(code, message)

def oid(value):
    return ObjectId(value) if ObjectId.is_valid(value) else fail(400, "Invalid id")

def clean(doc):
    out = {k: str(v) if isinstance(v, ObjectId) else v for k, v in doc.items()}
    if doc.get("location"):
        lng, lat = doc["location"]["coordinates"]
        out["navigateUrl"] = f"https://www.google.com/maps/dir/?api=1&destination={lat},{lng}&travelmode=driving"
    return out

def ask(url):
    req = urllib.request.Request(url, headers={"User-Agent": "food-surplus-network/1.0"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)

def lookup(query):
    q = urllib.parse.quote(query)
    try:  # OpenStreetMap Nominatim first
        found = ask(f"https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q={q}")
        if found:
            return float(found[0]["lat"]), float(found[0]["lon"])
    except Exception:
        pass
    try:  # backup service (also OpenStreetMap data)
        found = ask(f"https://photon.komoot.io/api/?limit=1&q={q}")["features"]
        if found:
            lng, lat = found[0]["geometry"]["coordinates"]
            return lat, lng
    except Exception:
        pass
    return None

async def find_place(address):
    # full address first, then drop the first part each time (building names are often missing)
    parts = [p.strip() for p in address.split(",") if p.strip()]
    for i in range(max(len(parts) - 1, 1)):
        place = await asyncio.to_thread(lookup, ", ".join(parts[i:]))
        if place:
            return place
        await asyncio.sleep(1)
    return None

def auth(*roles):
    async def check(authorization: str = Header("")):
        try:
            data = jwt.decode(authorization.removeprefix("Bearer "), SECRET, algorithms=["HS256"])
        except jwt.PyJWTError:
            fail(401, "Please log in")
        user = await db.users.find_one({"_id": ObjectId(data["id"])})
        if not user or user["role"] not in roles:
            fail(403, "Not allowed")
        if not user.get("isVerified"):
            fail(403, "Waiting for admin approval")
        return user
    return check

class Register(BaseModel):
    name: str = Field(min_length=1)
    email: str = Field(min_length=3)
    password: str = Field(min_length=6, max_length=64)
    role: str = Field(pattern="^(donor|ngo)$")

class Login(BaseModel):
    email: str
    password: str

class NewListing(BaseModel):
    title: str = Field(min_length=1)
    servings: int = Field(ge=1)
    pickupAddress: str = Field(min_length=1)
    preparedAt: AwareDatetime
    expiresAt: AwareDatetime
    lat: float | None = Field(None, ge=-90, le=90)  # no longer needed: found from the address
    lng: float | None = Field(None, ge=-180, le=180)

class Code(BaseModel):
    code: str

@app.post("/api/auth/register", status_code=201)
async def register(body: Register):
    hashed = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    try:
        await db.users.insert_one({"name": body.name, "email": body.email.lower(),
            "role": body.role, "passwordHash": hashed, "isVerified": False})
    except DuplicateKeyError:
        fail(400, "Email already registered")
    return {"message": "Registered. Wait for admin approval."}

@app.post("/api/auth/login")
async def login(body: Login):
    user = await db.users.find_one({"email": body.email.lower()})
    if not user or not bcrypt.checkpw(body.password.encode()[:72], user["passwordHash"].encode()):
        fail(401, "Wrong email or password")
    if not user.get("isVerified"):
        fail(403, "Waiting for admin approval")
    token = jwt.encode({"id": str(user["_id"]), "exp": now() + timedelta(days=1)}, SECRET, "HS256")
    return {"token": token, "name": user["name"], "role": user["role"]}

@app.post("/api/listings", status_code=201)
async def create(body: NewListing, user=Depends(auth("donor"))):
    if body.expiresAt <= now():
        fail(400, "Expiry must be in the future")
    place = await find_place(body.pickupAddress)
    if not place:
        fail(400, "Could not find that address. Add the area and city")
    lat, lng = place
    item = body.model_dump(exclude={"lat", "lng"})
    item |= {"donorId": user["_id"], "status": "available",
             "location": {"type": "Point", "coordinates": [lng, lat]}}
    await db.listings.insert_one(item)
    await changed()
    return clean(item)

@app.get("/api/geocode")
async def geocode(q: str, user=Depends(auth("donor"))):
    place = await find_place(q)
    if not place:
        fail(404, "Address not found. Add the area and city")
    return {"lat": place[0], "lng": place[1]}

@app.get("/api/listings/nearby")
async def nearby(lat: float, lng: float, km: float = 10, user=Depends(auth("ngo"))):
    query = {"status": "available", "expiresAt": {"$gt": now()}, "location": {"$near": {
        "$geometry": {"type": "Point", "coordinates": [lng, lat]}, "$maxDistance": km * 1000}}}
    return [clean(d) for d in await db.listings.find(query, {"pickupCode": 0}).to_list(None)]

@app.get("/api/listings/mine")
async def mine(user=Depends(auth("donor", "ngo"))):
    donor = user["role"] == "donor"
    query = {"donorId" if donor else "claimedBy": user["_id"]}
    hide = {"pickupCode": 0} if donor else None
    return [clean(d) for d in await db.listings.find(query, hide).to_list(None)]

@app.patch("/api/listings/{item_id}/claim")
async def claim(item_id: str, user=Depends(auth("ngo"))):
    # atomic: only one NGO can match status "available"
    item = await db.listings.find_one_and_update(
        {"_id": oid(item_id), "status": "available", "expiresAt": {"$gt": now()}},
        {"$set": {"status": "claimed", "claimedBy": user["_id"],
                  "pickupCode": str(secrets.randbelow(9000) + 1000)}},
        return_document=ReturnDocument.AFTER)
    if not item:
        fail(409, "Already claimed or expired")
    await changed()
    return clean(item)

@app.patch("/api/listings/{item_id}/collect")
async def collect(item_id: str, body: Code, user=Depends(auth("donor"))):
    item = await db.listings.find_one_and_update(
        {"_id": oid(item_id), "donorId": user["_id"], "status": "claimed", "pickupCode": body.code},
        {"$set": {"status": "collected"}}, return_document=ReturnDocument.AFTER)
    if not item:
        fail(400, "Wrong pickup code")
    await changed()
    item.pop("pickupCode")
    return clean(item)

@app.get("/api/admin/pending")
async def pending(user=Depends(auth("admin"))):
    found = db.users.find({"isVerified": False}, {"name": 1, "email": 1, "role": 1})
    return [clean(d) for d in await found.to_list(None)]

@app.patch("/api/admin/users/{user_id}/verify")
async def verify(user_id: str, user=Depends(auth("admin"))):
    await db.users.update_one({"_id": oid(user_id)}, {"$set": {"isVerified": True}})
    return {"message": "Approved"}

@app.get("/api/health")
async def health():
    return {"status": "ok"}

@app.get("/api/stats")
async def stats():
    done = await db.listings.find({"status": "collected"}).to_list(None)
    return {"mealsSaved": sum(d["servings"] for d in done)}

asgi = socketio.ASGIApp(sio, app)
