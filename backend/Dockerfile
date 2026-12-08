FROM python:3.13-slim AS translations

WORKDIR /catalogs
RUN apt-get update \
    && apt-get install -y --no-install-recommends gettext \
    && rm -rf /var/lib/apt/lists/*
COPY locale/ ./
RUN for catalog in */LC_MESSAGES/django.po; do \
        msgfmt --check --output-file="${catalog%.po}.mo" "$catalog" || exit 1; \
    done

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
COPY --from=translations /catalogs/ ./locale/
# Build-time collection uses only development defaults, no DB or secrets.
RUN DJANGO_DEBUG=true python manage.py collectstatic --noinput \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid app --no-create-home app \
    && mkdir -p /app/media && chown app:app /app/media
USER app
EXPOSE 8000
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "2", "--timeout", "60", "--no-control-socket", "--forwarded-allow-ips", "", "config.wsgi:application"]
