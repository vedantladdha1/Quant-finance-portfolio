"""
Project 02 SQL dashboard API.

Run from the dashboard folder:

    uvicorn app:app --host 127.0.0.1 --port 8000

Then open http://127.0.0.1:8000 in a browser.

SECURITY: /api/query runs arbitrary SQL with no restrictions, against an
in-memory database that is rebuilt from the CSVs on startup. Keep the server
bound to 127.0.0.1. Do not expose it on a public interface without adding
authentication and read-only enforcement.
"""

import os
import threading
from contextlib import asynccontextmanager

import duckdb
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from db import build_database, list_tables

STATE: dict = {}

# A DuckDB connection is not safe to use from several threads at once, and the
# page sends several requests in parallel. Every database call goes through this lock.
DB_LOCK = threading.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    con, sources = build_database()
    STATE["con"] = con
    STATE["sources"] = sources
    yield
    con.close()


app = FastAPI(title="Project 02 SQL Dashboard", lifespan=lifespan)

HERE = os.path.dirname(os.path.abspath(__file__))
app.mount("/static", StaticFiles(directory=os.path.join(HERE, "static")), name="static")


class QueryRequest(BaseModel):
    sql: str
    max_rows: int = 1000


@app.get("/")
def index():
    return FileResponse(os.path.join(HERE, "static", "index.html"))


@app.get("/api/tables")
def tables():
    with DB_LOCK:
        return list_tables(STATE["con"], STATE["sources"])


@app.post("/api/query")
def query(req: QueryRequest):
    con: duckdb.DuckDBPyConnection = STATE["con"]
    sql = req.sql.strip()
    if not sql:
        raise HTTPException(status_code=400, detail="Empty query.")
    try:
        with DB_LOCK:
            cur = con.execute(sql)
            if cur.description is None:
                return {"columns": [], "rows": [], "row_count": 0, "truncated": False}
            columns = [d[0] for d in cur.description]
            fetched = cur.fetchmany(req.max_rows + 1)
    except duckdb.Error as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    truncated = len(fetched) > req.max_rows
    rows = [list(r) for r in fetched[: req.max_rows]]
    return {
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
        "truncated": truncated,
    }
