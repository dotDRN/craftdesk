from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database.database import init_db
from api.routes import projects, documents, providers

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize the database tables
    await init_db()
    yield
    # Shutdown

app = FastAPI(
    title="Local AI Writing Studio",
    version="0.1.0",
    lifespan=lifespan,
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routes
app.include_router(projects.router, prefix="/api")
app.include_router(documents.router, prefix="/api")
app.include_router(providers.router, prefix="/api")

@app.get("/api/hello")
async def hello():
    return {"message": "Backend is running"}