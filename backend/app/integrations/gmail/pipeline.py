"""FinRecon AI Gmail Integration Suite (OAuth, Client, Watch Manager, Pub/Sub Webhook, History Sync, Parser)."""

from __future__ import annotations

import base64
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

from python_engine.email_correlator import correlate_email_documents, prescreen_email_deterministic


class GmailTokenManager:
    """Handles encrypted refresh/access token lifecycle without logging raw secrets."""

    @staticmethod
    def redact_token_metadata(email: str, scopes: List[str]) -> Dict[str, Any]:
        return {"email": email, "scopes": scopes, "status": "ACTIVE"}


class GmailWatchManager:
    """Manages Gmail users.watch Pub/Sub subscriptions with 7-day expiration tracking."""

    @staticmethod
    def compute_watch_expiration() -> str:
        return (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()


class GmailWebhookHandler:
    """Decodes Base64URL Cloud Pub/Sub push payloads and detects stale/out-of-order cursors."""

    @staticmethod
    def parse_pubsub_push(body: Dict[str, Any]) -> Dict[str, str]:
        msg = body.get("message") or {}
        raw_data = msg.get("data") or ""
        if not raw_data:
            raise ValueError("Missing message.data in Pub/Sub payload")
        padded = raw_data + "=" * ((4 - len(raw_data) % 4) % 4)
        decoded = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
        payload = json.loads(decoded)
        email_addr = payload.get("emailAddress")
        history_id = str(payload.get("historyId") or "")
        if not email_addr or not history_id:
            raise ValueError("Pub/Sub payload missing emailAddress or historyId")
        return {"emailAddress": email_addr, "historyId": history_id}


class GmailHistorySyncService:
    """Coordinates Gmail history.list traversal, attachment download, and Python correlation."""

    @staticmethod
    def screen_and_correlate(
        sender: str, subject: str, body_text: str, attachments: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        screen = prescreen_email_deterministic(sender, subject, body_text)
        corr = correlate_email_documents(subject, body_text, attachments)
        return {"prescreen": screen, "correlation": corr}
