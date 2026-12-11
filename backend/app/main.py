from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database.database import async_session, init_db
from api.routes import providers, projects, conversations, context, storage
from api.routes import settings as settings_routes
from api.routes.ai import ai_router
from config.settings import settings
from services.runtime_settings_service import load_runtime_settings


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize the database tables
    await init_db()
    async with async_session() as db:
        await load_runtime_settings(db)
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
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routes
app.include_router(providers.router, prefix="/api")
app.include_router(projects.router, prefix="/api")
app.include_router(conversations.router, prefix="/api")
app.include_router(context.router, prefix="/api")
app.include_router(settings_routes.router, prefix="/api")
app.include_router(storage.router, prefix="/api")
app.include_router(ai_router)


@app.get("/api/hello")
async def hello():
    return {"message": "Backend is running"}


@app.get("/health")
@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "version": app.version,
        "environment": settings.environment,
    }
