#!/bin/bash
# Production deployment script for DigitalOcean Droplet
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
ENV_FILE="${ENV_FILE:-.env}"

echo "▶ CMS Deployment — $(date)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ ! -f "$ENV_FILE" ]; then
  echo "❌ .env file not found. Copy .env.example → .env and fill in all values."
  exit 1
fi

echo "1/5  Pulling latest Docker images..."
docker compose -f "$COMPOSE_FILE" pull

echo "2/5  Building web-app image..."
docker compose -f "$COMPOSE_FILE" build web-app

echo "3/5  Starting database..."
docker compose -f "$COMPOSE_FILE" up -d db
echo "     Waiting for database to be healthy..."
timeout 60 bash -c 'until docker compose exec db pg_isready -U $POSTGRES_USER; do sleep 2; done'

echo "4/5  Running Prisma migrations..."
docker compose -f "$COMPOSE_FILE" run --rm web-app npx prisma migrate deploy

echo "5/5  Deploying all containers..."
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

echo ""
echo "✅ Deployment complete!"
echo ""
docker compose -f "$COMPOSE_FILE" ps

echo ""
echo "Cleaning up dangling images..."
docker image prune -f

echo "Done. Visit https://cms.yourdomain.com"
