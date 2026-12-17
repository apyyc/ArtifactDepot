# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""Desktop browse and connection regression tests (require a Tk display)."""

from collections import deque
import threading
from types import SimpleNamespace

import pytest

tk = pytest.importorskip("tkinter")
import artifactdepot_gui as gui  # noqa: E402


@pytest.fixture
def desktop(tmp_path, monkeypatch):
    try:
        root = tk.Tk()
    except tk.TclError as error:
        pytest.skip(f"Tk display unavailable: {error}")
    root.withdraw()
    workers = deque()
    callback_errors = []
    root.report_callback_exception = lambda _kind, error, _traceback: callback_errors.append(error)

    def defer_worker(target, daemon):
        return SimpleNamespace(start=lambda: workers.append(target))

    monkeypatch.setattr(gui, "threading", SimpleNamespace(
        Thread=defer_worker, Event=threading.Event, Lock=threading.Lock))
    monkeypatch.setattr(gui, "HAS_DND", False)
    monkeypatch.setattr(gui.tk, "Tk", lambda: root)
    monkeypatch.setattr(gui.core, "UI_STATE_PATH", tmp_path / "client.json")
    monkeypatch.setenv("ARTIFACTDEPOT_SERVER", "http://depot.test")
    monkeypatch.setattr(gui.core.ArtifactDepotClient, "list_buckets", lambda _client: [])
    monkeypatch.setattr(gui.core.ArtifactDepotClient, "permissions", lambda _client: {})

    app = gui.App()

    def run_worker():
        workers.popleft()()
        root.update()

    try:
        while workers:
            run_worker()
        yield app, workers, run_worker
        assert callback_errors == []
    finally:
        root.destroy()


@pytest.mark.parametrize("old_request_fails", [False, True])
def test_latest_directory_wins_and_load_more_runs_once(desktop, monkeypatch, old_request_fails):
    app, workers, run_worker = desktop
    browse = app.browse
    calls = []
    errors = []
    monkeypatch.setattr(app, "show_error", errors.append)

    def list_objects(_client, bucket, prefix, *, limit, offset):
        calls.append((bucket, prefix, offset))
        if prefix == "old" and old_request_fails:
            raise OSError("obsolete request failed")
        name = f"file-{offset}.txt"
        return {"items": [{"key": f"{prefix}/{name}", "name": name}],
                "prefix": prefix, "total": 2, "truncated": offset == 0}

    monkeypatch.setattr(gui.core.ArtifactDepotClient, "list_objects", list_objects)
    browse.bucket_var.set("demo")
    browse.enter_dir("old/")
    browse.enter_dir("current/")
    workers.rotate(-1)  # Complete the current directory before the old one.
    run_worker()
    run_worker()

    assert errors == []
    assert browse.path_var.get() == "demo / current/"
    assert browse.tree.get_children() == ("f:current/file-0.txt",)
    assert browse.load_more_btn.instate(["!disabled"])

    browse.load_more()
    browse.load_more()
    assert len(workers) == 1
    assert browse.load_more_btn.instate(["disabled"])
    run_worker()
    assert calls == [("demo", "current", 0), ("demo", "old", 0), ("demo", "current", 1)]
    assert browse.tree.get_children() == ("f:current/file-0.txt", "f:current/file-1.txt")

    browse.refresh()
    browse.bucket_var.set("other")
    run_worker()
    assert browse.path_var.get() == "other /"
    assert browse.tree.get_children() == ()
    assert browse.load_more_btn.instate(["disabled"])


def test_connection_and_bucket_failures_show_feedback(desktop, monkeypatch):
    app, _, run_worker = desktop

    def unavailable(_client):
        raise OSError("offline")

    monkeypatch.setattr(gui.core.ArtifactDepotClient, "check", unavailable)
    app.verify()
    app.token_var.set("new-token")
    run_worker()
    assert app.conn_info.cget("text") == ""

    app.verify()
    run_worker()
    assert app.conn_info.cget("text") == "连接失败"
    assert "offline" in app.status_var.get()

    monkeypatch.setattr(gui.core.ArtifactDepotClient, "list_buckets", unavailable)
    app.browse.load_buckets()
    run_worker()
    assert app.status_var.get() == "加载存储桶失败：offline"


def test_opens_and_switches_between_allowed_prefixes(desktop, monkeypatch):
    app, workers, run_worker = desktop
    browse = app.browse
    calls = []
    errors = []
    monkeypatch.setattr(app, "show_error", errors.append)
    api = gui.core.ArtifactDepotClient
    monkeypatch.setattr(api, "check", lambda _client: {
        "valid": True, "allow_prefixes": {"demo": ["department/team", "other"]},
    })

    def list_objects(_client, bucket, prefix, *, limit, offset=0):
        calls.append(prefix)
        if not prefix:
            raise gui.core.ApiError(403, "root not allowed")
        return {"prefix": prefix, "items": []}

    monkeypatch.setattr(api, "list_objects", list_objects)
    app.token_var.set("scoped-token")
    browse.bucket_var.set("demo")
    browse.open_bucket()
    run_worker()
    assert calls == ["", "department/team"]
    assert browse.path_var.get() == "demo / department/team/"
    assert browse.path_combo["values"] == ("demo / department/team/", "demo / other/")
    browse.go_up()
    assert not workers

    browse.path_combo.current(1)
    browse._select_allowed_prefix(None)
    run_worker()
    assert calls[-1] == "other"
    assert browse.path_var.get() == "demo / other/"
    assert not errors
    app.token_var.set("another-token")
    assert not browse.path_combo["values"]


def test_transfer_defaults_follow_current_server(desktop, monkeypatch):
    app, _, run_worker = desktop
    browse = app.browse
    monkeypatch.setattr(gui.core.ArtifactDepotClient, "permissions", lambda client: {
        "upload": {"file_concurrency": 2},
        "download": {"chunk_concurrency": 6 if client.server.endswith("new.test") else 8},
    })
    browse.load_upload_config()
    app.server_var.set("http://new.test")
    run_worker()
    assert browse.download_concurrency_var.get() != "8"

    browse.load_buckets()
    run_worker()
    run_worker()
    assert browse.concurrency_var.get() == "2"
    assert browse.chunk_concurrency_var.get() == "自动"
    assert browse.download_concurrency_var.get() == "6"


def test_transfer_layout_tracks_available_space(desktop, tmp_path):
    app, _, _ = desktop
    browse = app.browse
    paths = [tmp_path / f"sample-{i}.bin" for i in range(4)]
    for path in paths:
        path.write_bytes(b"sample")
    browse.add_files([str(path) for path in paths])
    app.root.deiconify()
    app.root.update()
    assert int(browse.queue_tree.cget("height")) == 3
    app.root.geometry("1000x680")
    app.root.update()
    assert int(browse.queue_tree.cget("height")) == 1
    assert browse.tree.winfo_height() >= browse.queue_tree.winfo_height()
    assert browse.tree.xview() == (0.0, 1.0)
    assert app.token_entry.cget("show") == "*"
