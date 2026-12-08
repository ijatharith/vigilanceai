from __future__ import annotations

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.database.models import Alert


def save_alerts(db: Session, alerts: list[dict]) -> dict[str, int]:
    """Insert a Wazuh page in one statement and ignore concurrent duplicates."""
    rows: list[dict] = []
    invalid = 0
    for item in alerts:
        alert_id = item.get("id")
        if not alert_id:
            invalid += 1
            continue
        rule = item.get("rule") if isinstance(item.get("rule"), dict) else {}
        agent = item.get("agent") if isinstance(item.get("agent"), dict) else {}
        rows.append({
            "alert_id": str(alert_id),
            "timestamp": item.get("timestamp"),
            "rule_id": str(rule.get("id")) if rule.get("id") is not None else None,
            "rule_description": rule.get("description"),
            "severity": rule.get("level"),
            "agent_id": str(agent.get("id")) if agent.get("id") is not None else None,
            "agent_name": agent.get("name"),
            "full_event": item,
        })
    if not rows:
        return {"inserted": 0, "skipped": invalid}

    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        # psycopg3 returns rowcount=-1 on ON CONFLICT DO NOTHING without RETURNING.
        statement = pg_insert(Alert).values(rows).on_conflict_do_nothing(index_elements=[Alert.alert_id]).returning(Alert.alert_id)
        inserted = len(db.execute(statement).scalars().all())
        db.commit()
        return {"inserted": inserted, "skipped": invalid + len(rows) - inserted}
    if dialect == "sqlite":
        statement = sqlite_insert(Alert).values(rows).on_conflict_do_nothing(index_elements=[Alert.alert_id])
    else:
        existing = {value for (value,) in db.query(Alert.alert_id).filter(Alert.alert_id.in_([row["alert_id"] for row in rows])).all()}
        rows = [row for row in rows if row["alert_id"] not in existing]
        statement = Alert.__table__.insert().values(rows)
    result = db.execute(statement)
    db.commit()
    inserted = max(0, result.rowcount or 0)
    return {"inserted": inserted, "skipped": invalid + len(rows) - inserted}
