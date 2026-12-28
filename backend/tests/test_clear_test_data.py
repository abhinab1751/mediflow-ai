"""Clearing the test data must never touch a website that is online, or miss a new table."""

import pytest

from backend.app.core.config import Settings
from backend.app.models import Base
from scripts import clear_test_data as script


def settings(**changes) -> Settings:
    return Settings(_env_file=None, **{
        "app_env": "development", "postgres_host": "127.0.0.1", "postgres_port": 5433,
        "postgres_db": "mediflow", "web_app_url": "http://127.0.0.1:5173",
        "oidc_issuer": "http://127.0.0.1:8080/realms/mediflow", **changes})


def test_every_table_is_decided():
    decided = [*script.GOES, *script.STAYS, script.WITHOUT_ACCOUNT]
    assert sorted(decided) == sorted(Base.metadata.tables)


def test_no_table_that_stays_points_at_one_that_goes():
    for name in (*script.STAYS, script.WITHOUT_ACCOUNT):
        for key in Base.metadata.tables[name].foreign_keys:
            assert key.column.table.name not in script.GOES


def test_own_computer_is_allowed():
    assert script.why_not(settings()) is None


@pytest.mark.parametrize("changes", [
    {"app_env": "production"},
    {"web_app_url": "https://clinic.example"},
    {"oidc_issuer": "https://login.example/realms/mediflow"},
    {"postgres_host": "db.example"},
    {"postgres_port": 5432},
    {"postgres_db": "other"},
])
def test_anything_else_stops_before_the_database(monkeypatch, changes):
    monkeypatch.setattr(script, "get_settings", lambda: settings(**changes))
    monkeypatch.setattr(script, "create_engine", lambda *a, **k: pytest.fail("opened"))
    monkeypatch.setattr("sys.argv", ["clear_test_data", "--delete"])
    with pytest.raises(SystemExit, match="nothing was deleted"):
        script.main()


def test_no_backup_means_no_deleting(monkeypatch, tmp_path):
    def no_docker(*_args, **_kwargs):
        raise FileNotFoundError

    monkeypatch.setattr(script, "BACKUPS", tmp_path / "backups")
    monkeypatch.setattr(script.subprocess, "run", no_docker)
    with pytest.raises(SystemExit, match="nothing was deleted"):
        script.back_up()
    assert list((tmp_path / "backups").iterdir()) == []
