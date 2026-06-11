-- Run once on first PostgreSQL startup.
-- Creates a separate database for DocuSeal so its schema is isolated
-- from the CMS application schema.

\c postgres

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_database WHERE datname = 'docuseal_db') THEN
    CREATE DATABASE docuseal_db;
  END IF;
END
$$;

GRANT ALL PRIVILEGES ON DATABASE docuseal_db TO cms_user;

-- Enable UUID extension in the main CMS DB
\c cms_db
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
