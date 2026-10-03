import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from app.main import app
from database.database import init_db

@pytest_asyncio.fixture(autouse=True)
async def setup_db():
    await init_db()

@pytest.mark.asyncio
async def test_create_and_fetch_project():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create a project
        response = await client.post("/api/projects", json={"name": "Test Project"})
        assert response.status_code == 200
        project = response.json()
        assert project["name"] == "Test Project"
        project_id = project["id"]

        # Fetch projects
        response = await client.get("/api/projects")
        assert response.status_code == 200
        projects = response.json()
        assert len(projects) >= 1
        assert any(p["id"] == project_id for p in projects)

        # Create a document
        response = await client.post(f"/api/projects/{project_id}/documents", json={"title": "Chapter 1", "content": "It was a dark and stormy night."})
        assert response.status_code == 200
        document = response.json()
        assert document["title"] == "Chapter 1"
        assert document["content"] == "It was a dark and stormy night."
        doc_id = document["id"]

        # Fetch document
        response = await client.get(f"/api/documents/{doc_id}")
        assert response.status_code == 200
        assert response.json()["title"] == "Chapter 1"

        # Update document
        response = await client.put(f"/api/documents/{doc_id}", json={"content": "It was a bright and sunny day."})
        assert response.status_code == 200
        assert response.json()["content"] == "It was a bright and sunny day."

        # Fetch project with documents
        response = await client.get(f"/api/projects/{project_id}")
        assert response.status_code == 200
        project_data = response.json()
        assert len(project_data["documents"]) == 1
        assert project_data["documents"][0]["id"] == doc_id
