from sqlalchemy import inspect, text

from app.database.connection import engine, Base
from app.database import models


def initialize_database():
    Base.metadata.create_all(bind=engine)
    # Small additive migration for databases created before the analyst
    # lifecycle was introduced. Destructive changes belong in Alembic.
    columns = {item["name"] for item in inspect(engine).get_columns("investigation_cases")}
    additions = {
        "lifecycle_status": "VARCHAR DEFAULT 'new' NOT NULL",
        "assigned_to": "VARCHAR",
        "disposition": "VARCHAR",
        "resolution_summary": "TEXT",
        "resolved_at": "TIMESTAMP WITH TIME ZONE" if engine.dialect.name == "postgresql" else "DATETIME",
        "closed_at": "TIMESTAMP WITH TIME ZONE" if engine.dialect.name == "postgresql" else "DATETIME",
    }
    with engine.begin() as connection:
        for name, sql_type in additions.items():
            if name not in columns:
                connection.execute(text(f"ALTER TABLE investigation_cases ADD COLUMN {name} {sql_type}"))

    response_columns = {item["name"] for item in inspect(engine).get_columns("response_requests")}
    response_additions = {
        "agent_id": "VARCHAR",
        "parent_request_id": "VARCHAR",
        "execution_mode": "VARCHAR DEFAULT 'dry_run' NOT NULL",
    }
    with engine.begin() as connection:
        for name, sql_type in response_additions.items():
            if name not in response_columns:
                connection.execute(text(f"ALTER TABLE response_requests ADD COLUMN {name} {sql_type}"))


if __name__ == "__main__":
    initialize_database()
