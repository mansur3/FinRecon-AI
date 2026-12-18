"""LangGraph Checkpointed Payment Reconciliation & Email Ingestion Graphs."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, TypedDict

from python_engine.decimal_recon import reconcile_payment
from python_engine.doc_validator import validate_and_preprocess_bytes
from python_engine.email_correlator import correlate_email_documents, prescreen_email_deterministic
from python_engine.pydantic_schema import validate_extracted_payload


class PaymentWorkflowState(TypedDict, total=False):
    workflow_id: str
    thread_id: str
    org_id: str
    document_id: str
    filename: str
    mime_type: str
    raw_bytes: bytes
    doc_sha256: str
    raw_text: str
    extracted: Dict[str, Any]
    reconciliation: Dict[str, Any]
    human_approval_status: str
    approver_email: Optional[str]
    confirmation_slip_number: Optional[str]
    current_node: str
    errors: List[str]


def node_ingest_and_preprocess(state: PaymentWorkflowState) -> PaymentWorkflowState:
    prep = validate_and_preprocess_bytes(
        state["raw_bytes"], state["filename"], state["mime_type"]
    )
    if not prep.get("valid"):
        return {
            **state,
            "current_node": "DocumentValidationFailed",
            "errors": [prep.get("error", "Unsupported or corrupted file")],
        }
    return {
        **state,
        "doc_sha256": prep["sha256"],
        "raw_text": prep.get("extracted_text", ""),
        "current_node": "StructuredExtraction",
    }


def node_validate_and_reconcile(
    state: PaymentWorkflowState,
    existing_payments: List[Dict[str, Any]],
    existing_hashes: List[str],
    invoices: List[Dict[str, Any]],
    bank_transactions: List[Dict[str, Any]],
    org_policy: Dict[str, Any],
) -> PaymentWorkflowState:
    validated = validate_extracted_payload(state.get("extracted") or {})
    recon = reconcile_payment(
        extracted=validated,
        doc_sha256=state.get("doc_sha256", ""),
        existing_payments=existing_payments,
        existing_hashes=existing_hashes,
        invoices=invoices,
        bank_transactions=bank_transactions,
        org_policy=org_policy,
    )
    return {
        **state,
        "extracted": validated,
        "reconciliation": recon,
        "human_approval_status": "PENDING",
        "current_node": "HumanApproval",
    }


def build_postgres_langgraph(postgres_dsn: str):
    """Build compiled LangGraph StateGraph backed by PostgresSaver checkpointer."""
    from langgraph.checkpoint.postgres import PostgresSaver
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import interrupt

    graph = StateGraph(PaymentWorkflowState)
    graph.add_node("ingest_preprocess", node_ingest_and_preprocess)
    graph.add_node(
        "human_approval",
        lambda s: {
            **s,
            "human_approval_status": interrupt(
                {
                    "workflow_id": s.get("workflow_id"),
                    "recommended_status": s.get("reconciliation", {}).get("recommendedStatus"),
                    "required_role": s.get("reconciliation", {}).get("requiredApprovalRole"),
                }
            ),
            "current_node": "AuditLogging",
        },
    )
    graph.add_edge(START, "ingest_preprocess")
    graph.add_edge("ingest_preprocess", "human_approval")
    graph.add_edge("human_approval", END)

    checkpointer = PostgresSaver.from_conn_string(postgres_dsn)
    checkpointer.setup()
    return graph.compile(checkpointer=checkpointer)


def run_email_correlation_step(email_payload: Dict[str, Any], attachments: List[Dict[str, Any]]) -> Dict[str, Any]:
    prescreen = prescreen_email_deterministic(
        email_payload.get("sender", ""),
        email_payload.get("subject", ""),
        email_payload.get("body", ""),
    )
    correlation = correlate_email_documents(
        email_subject=email_payload.get("subject", ""),
        email_body=email_payload.get("body", ""),
        attachments=attachments,
    )
    return {"prescreen": prescreen, "correlation": correlation}
