import os, sys
import bcrypt
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()
email, password = sys.argv[1], sys.argv[2]
db = MongoClient(os.environ["MONGO_URI"]).get_default_database()
db.users.update_one({"email": email.lower()}, {"$set": {"name": "Admin", "role": "admin",
    "isVerified": True,
    "passwordHash": bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()}}, upsert=True)
print("Admin ready")

