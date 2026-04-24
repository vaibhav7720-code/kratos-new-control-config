import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()


def get_backend_conn():
    return psycopg2.connect(
        host=os.getenv("BACKEND_DB_HOST", "localhost"),
        port=int(os.getenv("BACKEND_DB_PORT", "5432")),
        dbname=os.getenv("BACKEND_DB_NAME"),
        user=os.getenv("BACKEND_DB_USER"),
        password=os.getenv("BACKEND_DB_PASSWORD"),
        sslmode="require",
    )
