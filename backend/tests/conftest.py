import os
import sys
from pathlib import Path

# Tests always use an isolated in-memory database, never a real .env database.
os.environ["DATABASE_URL"] = "sqlite+pysqlite:///:memory:"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
