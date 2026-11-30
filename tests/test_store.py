import json

import pytest

from sheetviewer import store
from sheetviewer.layout import FieldSpec, Layout


def make(name="Weekly Sales"):
    return Layout(name=name, header_row=4, fields=[FieldSpec(source="Notes", span="full")])


def test_save_and_load_round_trip(isolated_home):
    path = store.save_layout(make())
    assert path == isolated_home / "layouts" / "weekly-sales.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["name"] == "Weekly Sales"
    assert store.get_layout("Weekly Sales") == make()
    assert store.list_layouts() == ["Weekly Sales"]


def test_overwrite_requires_flag():
    store.save_layout(make())
    with pytest.raises(store.LayoutExists):
        store.save_layout(make())
    store.save_layout(make().model_copy(update={"header_row": 2}), overwrite=True)
    assert store.get_layout("Weekly Sales").header_row == 2


def test_reserved_name():
    with pytest.raises(store.ReservedName):
        store.save_layout(make("all columns"))


def test_delete_and_missing():
    store.save_layout(make())
    store.delete_layout("Weekly Sales")
    assert store.list_layouts() == []
    with pytest.raises(store.LayoutNotFound):
        store.get_layout("Weekly Sales")
    with pytest.raises(store.LayoutNotFound):
        store.delete_layout("Weekly Sales")


def test_list_skips_broken_files(isolated_home):
    store.save_layout(make("B"))
    store.save_layout(make("a"))
    (store.layouts_dir() / "broken.json").write_text("{nope", encoding="utf-8")
    assert store.list_layouts() == ["a", "B"]


@pytest.mark.parametrize(
    "name,slug",
    [("Weekly Sales", "weekly-sales"), ("a/b\\c:d", "a-b-c-d"), ("销售 周报", "销售-周报"), ("CON", "con_"), ("***", "layout")],
)
def test_slugify(name, slug):
    assert store.slugify(name) == slug
