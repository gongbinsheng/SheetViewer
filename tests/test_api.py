import re

import pytest
from fastapi.testclient import TestClient

from make_fixtures import N_ROWS
from sheetviewer.app import create_app

LAYOUT = {
    "name": "ignored",
    "header_row": 4,
    "filter_columns": ["Customer", "Status"],
    "fields": [
        {"source": "Order ID", "label": "Order"},
        {"source": "Customer"},
        {"source": "Notes", "span": "full"},
    ],
}


@pytest.fixture
def client():
    return TestClient(create_app())


def upload(client, path):
    with open(path, "rb") as fh:
        r = client.post("/api/files", files={"file": (path.name, fh, "application/octet-stream")})
    assert r.status_code == 200, r.text
    return r.json()


def test_index_and_session(client):
    assert client.get("/").status_code == 200
    s = client.get("/api/session").json()
    assert s["initial"] is None
    assert s["all_columns"] == "All columns"


def test_upload_raw_and_default_view(client, messy_xlsx):
    info = upload(client, messy_xlsx)
    assert info["sheets"] == ["Data", "Notes"]
    fid = info["file_id"]

    raw = client.get(f"/api/files/{fid}/sheets/Data/raw", params={"limit": 5}).json()
    assert len(raw["rows"]) == 5
    assert raw["letters"][-1] == "AN"
    assert raw["rows"][3][0] == "Order ID"

    view = client.post(f"/api/files/{fid}/sheets/Data/view", json={}).json()
    assert view["layout"]["name"] == "All columns"
    assert len(view["fields"]) == 40


def test_layout_crud_and_view(client, messy_xlsx):
    fid = upload(client, messy_xlsx)["file_id"]

    r = client.put("/api/layouts/Messy", json=LAYOUT)
    assert r.status_code == 200
    assert r.json()["name"] == "Messy"
    assert client.put("/api/layouts/Messy", json=LAYOUT).status_code == 409
    assert client.put("/api/layouts/Messy", params={"overwrite": "true"}, json=LAYOUT).status_code == 200
    assert client.get("/api/layouts").json()["layouts"] == ["Messy"]
    assert client.get("/api/layouts/Messy").json()["header_row"] == 4

    view = client.post(f"/api/files/{fid}/sheets/Data/view", json={"layout_name": "Messy"}).json()
    assert [f["label"] for f in view["fields"]] == ["Order", "Customer", "Notes"]
    assert len(view["rows"]) == N_ROWS
    assert view["row_numbers"][0] == 5
    assert view["filter_columns"] == ["Customer", "Status"]

    assert client.delete("/api/layouts/Messy").status_code == 200
    assert client.get("/api/layouts/Messy").status_code == 404


def test_inline_layout_preview(client, messy_xlsx):
    fid = upload(client, messy_xlsx)["file_id"]
    view = client.post(f"/api/files/{fid}/sheets/Data/view", json={"layout": LAYOUT}).json()
    assert len(view["fields"]) == 3


def test_open_local_path(client, simple_xls):
    r = client.post("/api/files/open", json={"path": str(simple_xls)})
    assert r.status_code == 200
    assert r.json()["filename"] == "simple.xls"
    assert client.post("/api/files/open", json={"path": "/nope/missing.xlsx"}).status_code == 404


def test_initial_path(messy_xlsx):
    client = TestClient(create_app(initial_path=str(messy_xlsx)))
    assert client.get("/api/session").json()["initial"]["filename"] == "messy.xlsx"


def test_errors(client, messy_xlsx, tmp_path):
    bad = tmp_path / "notes.txt"
    bad.write_text("hi")
    with open(bad, "rb") as fh:
        assert client.post("/api/files", files={"file": ("notes.txt", fh)}).status_code == 400
    fid = upload(client, messy_xlsx)["file_id"]
    assert client.get(f"/api/files/{fid}/sheets/Nope/raw").status_code == 404
    assert client.get("/api/files/unknown").status_code == 404
    assert client.post(f"/api/files/{fid}/sheets/Data/view", json={"layout_name": "Gone"}).status_code == 404
    assert client.put("/api/layouts/All columns", json=LAYOUT).status_code == 400


def test_rejects_foreign_host(messy_xlsx):
    client = TestClient(create_app(), base_url="http://evil.example")
    assert client.get("/api/session").status_code == 400


def test_page_scripts_are_revalidated_after_an_upgrade(client):
    """A browser must never pair a new page with scripts cached from an older version."""
    page = client.get("/")
    assert page.headers["cache-control"] == "no-store"
    urls = re.findall(r'(?:src|href)="(/[^"]+)"', page.text)
    assert len(urls) == 2  # style.css and viewer.js
    for url in urls:
        res = client.get(url)
        assert res.status_code == 200
        assert res.headers["cache-control"] == "no-cache"
        again = client.get(url, headers={"If-None-Match": res.headers["etag"]})
        assert again.status_code == 304
        assert again.headers["cache-control"] == "no-cache"
