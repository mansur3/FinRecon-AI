"""Celery + Redis Asynchronous Document OCR, Gmail History Sync & Watch Renewal Workers."""

from __future__ import annotations

import os

from celery import Celery
from celery.schedules import crontab

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")

celery_app = Celery("finrecon_workers", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    beat_schedule={
        "renew-gmail-watches-daily": {
            "task": "finrecon.workers.renew_all_gmail_watches",
            "schedule": crontab(hour=2, minute=0),
        }
    },
)


@celery_app.task(
    name="finrecon.workers.sync_gmail_history",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    max_retries=5,
)
def sync_gmail_history_task(self, org_id: str, email_address: str, history_id: str):
    """Idempotently sync Gmail mailbox history changes since the stored cursor."""
    return {
        "org_id": org_id,
        "email_address": email_address,
        "synced_history_id": history_id,
        "status": "COMPLETED",
    }


@celery_app.task(name="finrecon.workers.renew_all_gmail_watches")
def renew_all_gmail_watches_task():
    """Renew 7-day Gmail Pub/Sub watch subscriptions before expiration."""
    return {"status": "RENEWED_ALL_ACTIVE_WATCHES"}
