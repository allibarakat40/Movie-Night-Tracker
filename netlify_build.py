import os
import json
import sys

keys = [
    "TMDB_API_KEY",
    "FIREBASE_API_KEY",
    "FIREBASE_AUTH_DOMAIN",
    "FIREBASE_PROJECT_ID",
    "FIREBASE_STORAGE_BUCKET",
    "FIREBASE_MESSAGING_SENDER_ID",
    "FIREBASE_APP_ID",
]

missing = [key for key in keys if not os.environ.get(key)]

if missing:
    print("Missing Netlify environment variables:", ", ".join(missing))
    sys.exit(1)

config = {
    "tmdbApiKey": os.environ["TMDB_API_KEY"],
    "firebase": {
        "apiKey": os.environ["FIREBASE_API_KEY"],
        "authDomain": os.environ["FIREBASE_AUTH_DOMAIN"],
        "projectId": os.environ["FIREBASE_PROJECT_ID"],
        "storageBucket": os.environ["FIREBASE_STORAGE_BUCKET"],
        "messagingSenderId": os.environ["FIREBASE_MESSAGING_SENDER_ID"],
        "appId": os.environ["FIREBASE_APP_ID"],
    },
}

with open("config.js", "w") as file:
    file.write("window.APP_CONFIG = ")
    json.dump(config, file, indent=2)
    file.write(";\n")

print("Successfully generated config.js")
