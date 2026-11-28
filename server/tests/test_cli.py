from __future__ import annotations

import json
import os
import re
import shlex
import signal
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from subprocess import Popen

import pytest

from tilie_server.app import create_app
from tilie_server.cli import (
    DEFAULT_PORT,
    HOST,
    choose_port,
    editor_url,
    free_port,
    parse_args,
    public_notice,
    settings_for,
    uvicorn_config,
)
from tilie_server.settings import ServerSettings

SHUTDOWN_TIMEOUT = 5
NOTICE = (
    "tilie: port {default} is in use, so the server runs on port {port}; "
    "the browser remembers the editor's settings, your identity among them, "
    "for each port apart"
)
# Windows cannot send SIGINT to another process nor start one with SIGINT
# ignored, and ends one at SIGTERM without a graceful shutdown.
posix_signals = pytest.mark.skipif(
    sys.platform == "win32", reason="the shutdown signals are POSIX signals"
)


def run_tilie(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(Path(sys.executable).with_name("tilie")), "--no-browser", *args],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def test_check_succeeds_with_a_built_app(
    tmp_path: Path, installed_health: dict[str, str | bool | None]
) -> None:
    (tmp_path / "index.html").write_text("<!doctype html><title>TimeLineEditor</title>")
    port = free_port()
    result = run_tilie("--check", "--port", str(port), "--static-dir", str(tmp_path))
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == installed_health
    assert result.stderr == ""


def test_check_fails_without_a_built_app(tmp_path: Path) -> None:
    port = free_port()
    result = run_tilie("--check", "--port", str(port), "--static-dir", str(tmp_path))
    assert result.returncode == 1
    assert result.stdout == ""
    assert result.stderr == (
        'tilie --check failed: GET / answered 503: {"detail":"app not built"}\n'
    )


def bindable(port: int) -> bool:
    """Whether the test can bind ``port`` on the loopback interface now."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((HOST, port))
        except OSError:
            return False
    return True


def test_the_default_port_is_8000() -> None:
    assert DEFAULT_PORT == 8000


def test_a_free_default_port_is_chosen_as_it_is() -> None:
    port = free_port()
    assert choose_port(None, default=port) == (port, None)


def test_a_default_port_in_use_gives_a_free_port_and_a_notice() -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((HOST, 0))
        sock.listen()
        held = sock.getsockname()[1]
        port, notice = choose_port(None, default=held)
        assert notice == NOTICE.format(default=held, port=port)
        assert port != held
    assert bindable(port)


def test_a_requested_port_is_kept_even_while_it_is_in_use() -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((HOST, 0))
        sock.listen()
        held = sock.getsockname()[1]
        assert choose_port(held, default=free_port()) == (held, None)


def test_without_a_port_the_command_falls_back_while_8000_is_in_use(
    tmp_path: Path, installed_health: dict[str, str | bool | None]
) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((HOST, DEFAULT_PORT))
            sock.listen()
        except OSError:
            pass  # another process holds the port: it is in use either way
        result = run_tilie("--check", "--static-dir", str(tmp_path))
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == installed_health
    before, after = (re.escape(part) for part in NOTICE.split("{port}"))
    pattern = before.replace(re.escape("{default}"), str(DEFAULT_PORT))
    match = re.fullmatch(rf"{pattern}(?P<port>\d+){after}\n", result.stderr)
    assert match is not None, result.stderr
    assert int(match["port"]) != DEFAULT_PORT


def test_check_fails_when_the_port_is_taken(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((HOST, 0))
        sock.listen()
        port = sock.getsockname()[1]
        result = run_tilie(
            "--check", "--port", str(port), "--static-dir", str(tmp_path)
        )
    assert result.returncode == 1
    assert result.stdout == ""
    assert result.stderr.endswith(
        f"tilie: could not start the server on {HOST}:{port}\n"
    )


def start_tilie(static_dir: Path, port: int, *, background: bool = False) -> Popen[str]:
    """Start the long-running command; as a background job, SIGINT is ignored.

    A non-interactive shell starts every background job with SIGINT ignored,
    and the job's children inherit that disposition.
    """

    def ignore_sigint() -> None:
        signal.signal(signal.SIGINT, signal.SIG_IGN)

    return subprocess.Popen(
        [
            str(Path(sys.executable).with_name("tilie")),
            "--no-browser",
            "--port",
            str(port),
            "--static-dir",
            str(static_dir),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        preexec_fn=ignore_sigint if background else None,
    )


def stop(process: Popen[str], shutdown_signal: signal.Signals) -> tuple[str, str]:
    """Send ``shutdown_signal`` and collect the remaining output.

    The process never outlives this call: one still running after
    ``SHUTDOWN_TIMEOUT`` seconds, or one the signal could not be sent to, is
    killed and the error re-raised, so a defective server can neither stall
    the suite nor stay running after it.
    """
    try:
        process.send_signal(shutdown_signal)
        return process.communicate(timeout=SHUTDOWN_TIMEOUT)
    finally:
        if process.poll() is None:
            process.kill()
            process.communicate()


@posix_signals
def test_the_token_never_reaches_the_access_log(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    port = free_port()
    process = start_tilie(tmp_path, port)
    try:
        assert process.stdout is not None
        url = process.stdout.readline().removesuffix("\n")
        match = re.fullmatch(
            rf"http://127\.0\.0\.1:{port}/#token=(?P<token>[A-Za-z0-9_-]{{43}})", url
        )
        assert match is not None, url
        token = match["token"]
        # Requested as printed: like a browser, urllib sends no fragment.
        with urllib.request.urlopen(url, timeout=60) as response:
            assert response.status == 200
        health = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/health",
            headers={"Authorization": f"Bearer {token}"},
        )
        with urllib.request.urlopen(health, timeout=60) as response:
            assert response.status == 200
    finally:
        rest, stderr = stop(process, signal.SIGINT)
    assert process.returncode == 0, stderr
    output = url + "\n" + rest + stderr
    requests = re.findall(r'"([A-Z]+ \S+ HTTP/1\.1)" (\d{3})', output)
    assert requests == [
        ("GET / HTTP/1.1", "200"),
        ("GET /api/health HTTP/1.1", "200"),
    ]
    assert output.count(token) == 1


@posix_signals
@pytest.mark.parametrize(
    ("shutdown_signal", "background"),
    [
        pytest.param(signal.SIGINT, False, id="SIGINT"),
        pytest.param(signal.SIGINT, True, id="SIGINT-to-a-background-job"),
        pytest.param(signal.SIGTERM, False, id="SIGTERM"),
    ],
)
def test_a_shutdown_signal_stops_the_server_gracefully(
    tmp_path: Path, shutdown_signal: signal.Signals, background: bool
) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    port = free_port()
    process = start_tilie(tmp_path, port, background=background)
    try:
        assert process.stdout is not None
        url = process.stdout.readline()
    finally:
        rest, stderr = stop(process, shutdown_signal)
    assert url.startswith(f"http://127.0.0.1:{port}/#token=")
    assert rest == ""
    assert process.returncode == 0, stderr
    pid = process.pid
    assert stderr == (
        f"INFO:     Started server process [{pid}]\n"
        "INFO:     Waiting for application startup.\n"
        "INFO:     Application startup complete.\n"
        f"INFO:     Uvicorn running on http://127.0.0.1:{port}"
        " (Press CTRL+C to quit)\n"
        "INFO:     Shutting down\n"
        "INFO:     Waiting for application shutdown.\n"
        "INFO:     Application shutdown complete.\n"
        f"INFO:     Finished server process [{pid}]\n"
    )


PUBLIC_REFUSAL = (
    "tilie: error: argument {option}: not allowed with argument --public-host\n"
)


@pytest.mark.parametrize("option", ["--check", "--root", "--no-browser"])
def test_public_mode_refuses_the_local_options(
    tmp_path: Path, option: str, capsys: pytest.CaptureFixture[str]
) -> None:
    given = [option, str(tmp_path)] if option == "--root" else [option]
    with pytest.raises(SystemExit) as stopped:
        parse_args(["--public-host", "tilie.example.org", *given])
    assert stopped.value.code == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err.endswith(PUBLIC_REFUSAL.format(option=option))


def test_an_empty_public_host_is_refused(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as stopped:
        parse_args(["--public-host", ""])
    assert stopped.value.code == 2
    assert capsys.readouterr().err.endswith(
        "tilie: error: argument --public-host: a host name is not empty\n"
    )


def test_a_public_command_line_builds_the_public_settings() -> None:
    args = parse_args(
        [
            "--public-host",
            "tilie.example.org",
            "--public-host",
            "localhost:8000",
            "--port",
            "8001",
        ]
    )
    settings = settings_for(args, 8001)
    assert settings == ServerSettings(
        host="0.0.0.0",
        port=8001,
        token=None,
        static_dir=None,
        root=Path.home(),
        public_hosts=("tilie.example.org", "localhost:8000"),
        files=False,
        body_limit=16 * 1024 * 1024,
        table_rows=1_000_000,
        table_bytes=128 * 1024 * 1024,
        computations=2,
        connections=32,
    )
    assert public_notice(settings) == (
        "tilie: public mode on port 8001, answering as "
        "tilie.example.org, localhost:8000; no token, no file access"
    )


def test_a_local_command_line_builds_the_local_settings() -> None:
    settings = settings_for(parse_args(["--port", "8001"]), 8001)
    assert settings.token is not None
    assert re.fullmatch(r"[A-Za-z0-9_-]{43}", settings.token)
    assert settings == ServerSettings(
        host="127.0.0.1",
        port=8001,
        token=settings.token,
        static_dir=None,
        root=Path.home(),
        public_hosts=(),
        files=True,
        body_limit=None,
        table_rows=None,
        table_bytes=None,
        computations=None,
        connections=None,
    )


@pytest.mark.parametrize(
    ("argv", "limit"), [(["--public-host", "tilie.example.org"], 32), ([], None)]
)
def test_uvicorn_keeps_the_runs_limit_of_connections(
    argv: list[str], limit: int | None
) -> None:
    settings = settings_for(parse_args(argv), 8001)
    config = uvicorn_config(create_app(settings), settings, check=False)
    assert (config.host, config.port, config.limit_concurrency) == (
        settings.host,
        8001,
        limit,
    )


OPENER_TIMEOUT = 60.0
"""A safety net only: how long the local control may take to open its
browser before the test gives up. No duration is measured."""


def browser_writing(marker: Path) -> dict[str, str]:
    """An environment whose ``BROWSER`` writes the URL it opens into ``marker``."""
    write = "import pathlib, sys; pathlib.Path(sys.argv[1]).write_text(sys.argv[2])"
    command = shlex.join([sys.executable, "-c", write, str(marker)]) + " %s"
    return {**os.environ, "BROWSER": command}


@posix_signals
def test_public_mode_serves_without_a_token_and_opens_no_browser(
    tmp_path: Path, installed_health: dict[str, str | bool | None]
) -> None:
    editor = tmp_path / "editor"
    editor.mkdir()
    (editor / "index.html").write_text("<!doctype html>")
    marker = tmp_path / "opened"
    port = free_port()
    host = f"localhost:{port}"
    notice = (
        f"tilie: public mode on port {port}, answering as {host}; "
        "no token, no file access\n"
    )
    process = subprocess.Popen(
        [
            str(Path(sys.executable).with_name("tilie")),
            "--public-host",
            host,
            "--port",
            str(port),
            "--static-dir",
            str(editor),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=browser_writing(marker),
    )
    try:
        assert process.stderr is not None
        startup = []
        while (line := process.stderr.readline()) not in (notice, ""):
            startup.append(line)
        assert line == notice, "".join(startup)
        health = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/health", headers={"Host": host}
        )
        with urllib.request.urlopen(health, timeout=60) as response:
            assert response.status == 200
            assert json.loads(response.read()) == {**installed_health, "files": False}
    finally:
        rest, stderr = stop(process, signal.SIGTERM)
    assert process.returncode == 0, stderr
    pid = process.pid
    assert "".join(startup) + line + stderr == (
        f"INFO:     Started server process [{pid}]\n"
        "INFO:     Waiting for application startup.\n"
        "INFO:     Application startup complete.\n"
        f"INFO:     Uvicorn running on http://0.0.0.0:{port}"
        " (Press CTRL+C to quit)\n"
        f"{notice}"
        "INFO:     Shutting down\n"
        "INFO:     Waiting for application shutdown.\n"
        "INFO:     Application shutdown complete.\n"
        f"INFO:     Finished server process [{pid}]\n"
    )
    requests = re.findall(r'"([A-Z]+ \S+ HTTP/1\.1)" (\d{3})', rest)
    assert requests == [("GET /api/health HTTP/1.1", "200")]
    assert len(rest.splitlines()) == 1
    assert not marker.exists()


@posix_signals
def test_a_local_run_opens_the_browser_the_environment_names(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    marker = tmp_path / "opened"
    port = free_port()
    process = subprocess.Popen(
        [
            str(Path(sys.executable).with_name("tilie")),
            "--port",
            str(port),
            "--static-dir",
            str(tmp_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=browser_writing(marker),
    )
    try:
        assert process.stdout is not None
        url = process.stdout.readline().removesuffix("\n")
        deadline = time.monotonic() + OPENER_TIMEOUT
        while time.monotonic() < deadline and (
            not marker.exists() or marker.read_text() != url
        ):
            time.sleep(0.02)
    finally:
        stop(process, signal.SIGTERM)
    assert url.startswith(f"http://127.0.0.1:{port}/#token=")
    assert marker.read_text() == url


# What to open: `tilie PATH`.

BASE = "http://127.0.0.1:8000"
links = pytest.mark.skipif(
    sys.platform == "win32", reason="symbolic links need a privilege on Windows"
)


@pytest.fixture
def opened(tmp_path: Path) -> Path:
    """The folder ``T`` of the README's cases."""
    scores = tmp_path / "scores"
    scores.mkdir()
    for name in ("a.tts.yaml", "w.tle.json", "package.yaml", "notes.txt"):
        (scores / name).write_text("x: 1\n")
    (tmp_path / "sub dir" / "ä").mkdir(parents=True)
    (tmp_path / "sub dir" / "ä" / "m.yaml").write_text("x: 1\n")
    if sys.platform != "win32":
        (tmp_path / "link.yaml").symlink_to(scores / "a.tts.yaml")
    return tmp_path


def url_of(argv: list[str]) -> tuple[Path, str]:
    """The root and the editor's address a command line gives, token ``tok``."""
    args = parse_args(argv)
    return args.root, editor_url(BASE, "tok", args.root, args.opened)


def test_without_a_path_the_address_holds_the_token_alone() -> None:
    assert url_of([]) == (Path.home(), f"{BASE}/#token=tok")


@pytest.mark.parametrize(
    ("given", "root", "fragment"),
    [
        ("scores", "scores", "token=tok&folder=scores"),
        ("scores/a.tts.yaml", "scores", "token=tok&folder=scores&open=a.tts.yaml"),
        ("scores/package.yaml", "scores", "token=tok&folder=scores&open=package.yaml"),
        ("scores/w.tle.json", "scores", "token=tok&folder=scores&open=w.tle.json"),
        ("sub dir/ä/m.yaml", "sub dir/ä", "token=tok&folder=%C3%A4&open=m.yaml"),
        pytest.param(
            "link.yaml",
            "scores",
            "token=tok&folder=scores&open=a.tts.yaml",
            marks=links,
        ),
    ],
)
def test_a_path_gives_the_root_and_what_to_open(
    opened: Path, given: str, root: str, fragment: str
) -> None:
    assert url_of([str(opened / given)]) == (
        (opened / root).resolve(),
        f"{BASE}/#{fragment}",
    )


@pytest.mark.parametrize(
    ("root", "given", "fragment"),
    [
        ("", "sub dir/ä/m.yaml", "&open=sub%20dir/%C3%A4/m.yaml"),
        ("", "", ""),
        pytest.param("scores", "link.yaml", "&open=a.tts.yaml", marks=links),
    ],
)
def test_a_path_in_the_root_given_is_opened_relative_to_it(
    opened: Path, root: str, given: str, fragment: str
) -> None:
    folder = (opened / root).resolve()
    argv = ["--root", str(opened / root), str(opened / given)]
    assert url_of(argv) == (
        opened / root,
        f"{BASE}/#token=tok&folder={urllib.parse.quote(folder.name)}{fragment}",
    )


def refusal_of(argv: list[str], capsys: pytest.CaptureFixture[str]) -> str:
    """The last line of stderr of a command line the parser refuses with 2."""
    with pytest.raises(SystemExit) as stopped:
        parse_args(argv)
    assert stopped.value.code == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err.startswith("usage: tilie")
    return captured.err.splitlines()[-1]


def test_a_missing_path_is_refused(
    opened: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    given = str(opened / "missing.yaml")
    assert refusal_of([given], capsys) == (
        f"tilie: error: argument PATH: {given!r} is no existing folder or file"
    )


def test_a_file_of_another_kind_is_refused(
    opened: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    given = str(opened / "scores" / "notes.txt")
    assert refusal_of([given], capsys) == (
        f"tilie: error: argument PATH: {given!r} is no folder, package.yaml, "
        "manifest (.yaml, .yml, .json) or workspace file (.tle.json)"
    )


@pytest.mark.parametrize("given", ["sub dir/ä/m.yaml", "scores/.."])
def test_a_path_outside_the_root_given_is_refused(
    opened: Path, given: str, capsys: pytest.CaptureFixture[str]
) -> None:
    root = str(opened / "scores")
    path = str(opened / given)
    assert refusal_of(["--root", root, path], capsys) == (
        f"tilie: error: argument PATH: {path!r} does not lie in the root {root!r}"
    )


def test_public_mode_refuses_a_path(
    opened: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    argv = ["--public-host", "tilie.example.org", str(opened / "scores")]
    assert refusal_of(argv, capsys) == PUBLIC_REFUSAL.format(option="PATH").rstrip()


@pytest.mark.parametrize("root", [False, True])
def test_a_root_without_a_name_is_refused(
    opened: Path, root: bool, capsys: pytest.CaptureFixture[str]
) -> None:
    system_root = Path(opened.anchor)
    argv = (
        ["--root", str(system_root), str(opened / "scores")]
        if root
        else [str(system_root)]
    )
    assert refusal_of(argv, capsys) == (
        "tilie: error: argument PATH: the root has no name"
    )


@pytest.fixture
def packaged(tmp_path: Path) -> Path:
    """The folder ``P`` of the README's cases of a manifest's package."""
    files = {
        "pkg/package.yaml": "manifests:\n"
        "  - url: bach/m.tts.yaml\n"
        '  - url: "st%C3%BCcke/n.tts.yaml"\n'
        "  - url: inner/x.tts.yaml\n",
        "pkg/inner/package.yaml": "manifests:\n  - url: x.tts.yaml\n",
        "pkg/bach/m.tts.yaml": "x: 1\n",
        "pkg/bach/unlisted.tts.yaml": "x: 1\n",
        "pkg/bach/w.tle.json": "{}\n",
        "pkg/stücke/n.tts.yaml": "x: 1\n",
        "pkg/inner/x.tts.yaml": "x: 1\n",
        "broken/package.yaml": "manifests: [\n",
        "broken/b.tts.yaml": "x: 1\n",
    }
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text, encoding="utf-8")
    if sys.platform != "win32":
        (tmp_path / "linked.tts.yaml").symlink_to(tmp_path / "pkg/bach/m.tts.yaml")
    return tmp_path


@pytest.mark.parametrize(
    ("given", "root", "fragment"),
    [
        ("pkg/bach/m.tts.yaml", "pkg", "&folder=pkg&open=bach/m.tts.yaml"),
        ("pkg/stücke/n.tts.yaml", "pkg", "&folder=pkg&open=st%C3%BCcke/n.tts.yaml"),
        ("pkg/inner/x.tts.yaml", "pkg/inner", "&folder=inner&open=x.tts.yaml"),
        (
            "pkg/bach/unlisted.tts.yaml",
            "pkg/bach",
            "&folder=bach&open=unlisted.tts.yaml",
        ),
        ("pkg/bach/w.tle.json", "pkg/bach", "&folder=bach&open=w.tle.json"),
        ("pkg/package.yaml", "pkg", "&folder=pkg&open=package.yaml"),
        ("broken/b.tts.yaml", "broken", "&folder=broken&open=b.tts.yaml"),
        pytest.param(
            "linked.tts.yaml",
            "pkg",
            "&folder=pkg&open=bach/m.tts.yaml",
            marks=links,
        ),
    ],
)
def test_a_manifest_opens_in_the_package_that_lists_it(
    packaged: Path, given: str, root: str, fragment: str
) -> None:
    assert url_of([str(packaged / given)]) == (
        (packaged / root).resolve(),
        f"{BASE}/#token=tok{fragment}",
    )


def test_a_root_given_is_kept_for_a_listed_manifest(packaged: Path) -> None:
    argv = ["--root", str(packaged / "pkg/bach"), str(packaged / "pkg/bach/m.tts.yaml")]
    assert url_of(argv) == (
        packaged / "pkg/bach",
        f"{BASE}/#token=tok&folder=bach&open=m.tts.yaml",
    )


def test_the_settings_of_a_path_hold_its_resolved_root(opened: Path) -> None:
    args = parse_args(["--port", "8001", str(opened / "scores" / "a.tts.yaml")])
    settings = settings_for(args, 8001)
    assert settings.root == (opened / "scores").resolve()


@posix_signals
def test_the_command_opens_the_folder_of_the_file_it_is_given(
    tmp_path: Path, opened: Path
) -> None:
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<!doctype html>")
    port = free_port()
    process = subprocess.Popen(
        [
            str(Path(sys.executable).with_name("tilie")),
            "--no-browser",
            "--port",
            str(port),
            "--static-dir",
            str(static),
            str(opened / "scores" / "a.tts.yaml"),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        assert process.stdout is not None
        url = process.stdout.readline().removesuffix("\n")
        match = re.fullmatch(
            rf"http://127\.0\.0\.1:{port}/#token=(?P<token>[A-Za-z0-9_-]{{43}})"
            "&folder=scores&open=a\\.tts\\.yaml",
            url,
        )
        assert match is not None, url
        read = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/files?path=a.tts.yaml",
            headers={"Authorization": f"Bearer {match['token']}"},
        )
        with urllib.request.urlopen(read, timeout=60) as response:
            assert (response.status, response.read()) == (200, b"x: 1\n")
    finally:
        _, stderr = stop(process, signal.SIGTERM)
    assert process.returncode == 0, stderr
