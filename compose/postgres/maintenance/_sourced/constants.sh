#!/usr/bin/env bash

# Defaults only when unset (e.g. docker compose). K8s/Helm can set BACKUP_DIR_PATH / BACKUP_FILE_PREFIX via env.
BACKUP_DIR_PATH="${BACKUP_DIR_PATH:-/backups}"
BACKUP_FILE_PREFIX="${BACKUP_FILE_PREFIX:-backup}"
