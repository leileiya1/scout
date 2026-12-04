import os


def database_url():
    """Where the database is; deployments set CLINIC_DB_URL."""
    return os.environ["CLINIC_DB_URL"]
