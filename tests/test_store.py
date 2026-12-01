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


def test_keywords_round_trip():
    layout = Layout.model_validate(
        {
            **make().model_dump(),
            "highlight_columns": ["Notes"],
            "keywords": [{"text": "urgent", "color": "#ffe066"}, {"text": "late fee", "color": "#a5d8ff"}],
        }
    )
    store.save_layout(layout)
    loaded = store.get_layout("Weekly Sales")
    assert loaded.highlight_columns == ["Notes"]
    assert [(k.text, k.color) for k in loaded.keywords] == [("urgent", "#ffe066"), ("late fee", "#a5d8ff")]


def test_layout_file_without_keywords_still_loads(isolated_home):
    path = isolated_home / "layouts" / "old.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"name": "Old", "header_row": 2, "fields": [{"source": "Notes"}]}), encoding="utf-8")
    old = store.get_layout("Old")
    assert old.highlight_columns == [] and old.keywords == []
