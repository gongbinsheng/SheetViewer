"""FastAPI app: JSON API plus the static single-page UI."""

from __future__ import annotations

import io
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Query, UploadFile
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import __version__, store
from .cache import WorkbookCache
from .layout import ALL_COLUMNS, Layout, ViewResult, apply_layout, default_layout
from .reader import SUPPORTED_SUFFIXES, ReadError, Workbook, column_letter, open_workbook

STATIC_DIR = Path(__file__).parent / "static"
MAX_UPLOAD_BYTES = 200 * 1024 * 1024


class FileInfo(BaseModel):
    file_id: str
    filename: str
    sheets: list[str]


class OpenPath(BaseModel):
    path: str


class ViewRequest(BaseModel):
    layout_name: str | None = None
    layout: Layout | None = None


class ViewResponse(ViewResult):
    layout: Layout


class RawResponse(BaseModel):
    rows: list[list[str]]
    letters: list[str]
    total_rows: int


class PageFiles(StaticFiles):
    """The page's scripts and styles; the browser checks for a newer copy on every load."""

    def file_response(self, *args, **kwargs) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


def _check_suffix(name: str) -> None:
    if Path(name).suffix.lower() not in SUPPORTED_SUFFIXES:
        allowed = ", ".join(sorted(SUPPORTED_SUFFIXES))
        raise HTTPException(400, f"Unsupported file type: {name}. Supported: {allowed}")


def create_app(initial_path: str | None = None) -> FastAPI:
    app = FastAPI(title="SheetViewer", version=__version__)
    # Only answer to local host names (guards against DNS rebinding).
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
    cache = WorkbookCache()
    state: dict[str, FileInfo | None] = {"initial": None}

    def info(file_id: str, wb: Workbook) -> FileInfo:
        return FileInfo(file_id=file_id, filename=wb.filename, sheets=wb.sheet_names)

    def open_path(path_str: str) -> FileInfo:
        path = Path(path_str).expanduser()
        if not path.is_file():
            raise HTTPException(404, f"File not found: {path}")
        _check_suffix(path.name)
        try:
            wb = open_workbook(path)
        except ReadError as exc:
            raise HTTPException(400, str(exc)) from exc
        return info(cache.add(wb), wb)

    def workbook(file_id: str) -> Workbook:
        try:
            return cache.get(file_id)
        except KeyError:
            raise HTTPException(404, "This file is no longer open. Please open it again.") from None

    def sheet_of(file_id: str, sheet: str):
        wb = workbook(file_id)
        try:
            return wb.sheet(sheet)
        except KeyError:
            raise HTTPException(404, f"Sheet not found: {sheet}") from None
        except ReadError as exc:
            raise HTTPException(400, str(exc)) from exc

    if initial_path:
        state["initial"] = open_path(initial_path)

    @app.get("/api/session")
    def session() -> dict:
        return {"version": __version__, "initial": state["initial"], "all_columns": ALL_COLUMNS}

    @app.post("/api/files")
    async def upload(file: UploadFile) -> FileInfo:
        name = file.filename or "upload.xlsx"
        _check_suffix(name)
        data = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "File is too large (limit 200 MB).")
        try:
            wb = open_workbook(io.BytesIO(data), filename=name)
        except ReadError as exc:
            raise HTTPException(400, str(exc)) from exc
        return info(cache.add(wb), wb)

    @app.post("/api/files/open")
    def open_local(body: OpenPath) -> FileInfo:
        return open_path(body.path)

    @app.get("/api/files/{file_id}")
    def file_info(file_id: str) -> FileInfo:
        return info(file_id, workbook(file_id))

    @app.get("/api/files/{file_id}/sheets/{sheet}/raw")
    def raw(file_id: str, sheet: str, limit: int = Query(200, ge=1, le=5000)) -> RawResponse:
        s = sheet_of(file_id, sheet)
        width = s.width
        rows = [list(r) + [""] * (width - len(r)) for r in s.rows[:limit]]
        return RawResponse(rows=rows, letters=[column_letter(i) for i in range(width)], total_rows=len(s.rows))

    @app.post("/api/files/{file_id}/sheets/{sheet}/view")
    def view(file_id: str, sheet: str, body: ViewRequest) -> ViewResponse:
        s = sheet_of(file_id, sheet)
        if body.layout is not None:
            layout = body.layout
        elif body.layout_name and body.layout_name != ALL_COLUMNS:
            try:
                layout = store.get_layout(body.layout_name)
            except store.LayoutNotFound:
                raise HTTPException(404, f"Layout not found: {body.layout_name}") from None
        else:
            layout = default_layout()
        result = apply_layout(s, layout)
        return ViewResponse(**result.model_dump(), layout=layout)

    @app.get("/api/layouts")
    def layouts() -> dict:
        return {"layouts": store.list_layouts(), "all_columns": ALL_COLUMNS}

    @app.get("/api/layouts/{name:path}")
    def get_layout(name: str) -> Layout:
        if name == ALL_COLUMNS:
            return default_layout()
        try:
            return store.get_layout(name)
        except store.LayoutNotFound:
            raise HTTPException(404, f"Layout not found: {name}") from None

    @app.put("/api/layouts/{name:path}")
    def put_layout(name: str, layout: Layout = Body(...), overwrite: bool = False) -> Layout:
        layout = layout.model_copy(update={"name": name.strip()})
        try:
            store.save_layout(Layout.model_validate(layout.model_dump()), overwrite=overwrite)
        except store.LayoutExists:
            raise HTTPException(409, f"A layout named “{name}” already exists.") from None
        except store.ReservedName:
            raise HTTPException(400, f"“{name}” is reserved; please choose another name.") from None
        return layout

    @app.delete("/api/layouts/{name:path}")
    def delete_layout(name: str) -> dict:
        try:
            store.delete_layout(name)
        except store.LayoutNotFound:
            raise HTTPException(404, f"Layout not found: {name}") from None
        return {"deleted": name}

    @app.get("/")
    def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-store"})

    # Not "/static": browsers may still hold copies from there, cached by versions
    # before 0.5.1, which sent no Cache-Control.
    app.mount("/ui", PageFiles(directory=STATIC_DIR), name="ui")
    return app
