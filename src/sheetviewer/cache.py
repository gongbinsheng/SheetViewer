"""In-memory cache of opened workbooks, keyed by a random id."""

from __future__ import annotations

import secrets
import threading
from collections import OrderedDict

from .reader import Workbook

MAX_OPEN = 8


class WorkbookCache:
    def __init__(self, max_open: int = MAX_OPEN) -> None:
        self._items: OrderedDict[str, Workbook] = OrderedDict()
        self._lock = threading.Lock()
        self._max = max_open

    def add(self, wb: Workbook) -> str:
        file_id = secrets.token_urlsafe(8)
        with self._lock:
            self._items[file_id] = wb
            while len(self._items) > self._max:
                self._items.popitem(last=False)
        return file_id

    def get(self, file_id: str) -> Workbook:
        with self._lock:
            wb = self._items[file_id]
            self._items.move_to_end(file_id)
            return wb
