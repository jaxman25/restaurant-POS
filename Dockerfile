# Restaurant POS application image.
#
# The database schema is NOT baked into this image. After the database is up,
# run the migrations once against it:
#
#   docker compose run --rm migrate
#
# (or, inside a running app container: python tools/manage_db.py migrate)

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Every requirement ships a manylinux wheel for this platform (psycopg2-binary
# bundles libpq), so no system build tools are needed.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 5000

# run.py calls eventlet.monkey_patch() as its first statement, before it
# imports the app. Gunicorn imports run:app after the eventlet worker patches
# the process, so the patch lands before any networking library is imported.
# Keep this the only entry point: do not run `python -m app` or wsgi:app here,
# or the patch will be too late.
CMD ["gunicorn", "-w", "4", "-k", "eventlet", "-b", "0.0.0.0:5000", "run:app"]
