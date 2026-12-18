"""Initial enterprise PostgreSQL schema for FinRecon AI."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001_initial_enterprise"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "organizations",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False, server_default="INR"),
        sa.Column("tier1_limit", sa.Numeric(18, 2), nullable=False, server_default="10000.00"),
        sa.Column("tier2_limit", sa.Numeric(18, 2), nullable=False, server_default="100000.00"),
        sa.Column("retention_days", sa.Integer(), nullable=False, server_default="2555"),
        sa.Column("gmail_connected", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("gmail_email", sa.String(254)),
        sa.Column("gmail_history_id", sa.String(64)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "org_members",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("org_id", sa.String(64), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_email", sa.String(254), nullable=False),
        sa.Column("display_name", sa.String(120), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("department", sa.String(80), nullable=False),
        sa.Column("branch", sa.String(80), nullable=False),
        sa.UniqueConstraint("org_id", "user_email", name="uq_org_member_email"),
    )

    op.create_table(
        "counterparties",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("org_id", sa.String(64), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("party_type", sa.String(16), nullable=False),
        sa.Column("gstin", sa.String(32)),
        sa.Column("email", sa.String(254)),
        sa.Column("department", sa.String(80), nullable=False),
        sa.Column("payment_terms_days", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("credit_limit", sa.Numeric(18, 2), nullable=False, server_default="0.00"),
    )

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("org_id", sa.String(64), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("invoice_number", sa.String(64), nullable=False),
        sa.Column("party_name", sa.String(160), nullable=False),
        sa.Column("party_type", sa.String(16), nullable=False),
        sa.Column("department", sa.String(80), nullable=False),
        sa.Column("total_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("paid_amount", sa.Numeric(18, 2), nullable=False, server_default="0.00"),
        sa.Column("outstanding_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("due_date", sa.String(32), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.UniqueConstraint("org_id", "invoice_number", name="uq_org_invoice_number"),
    )

    op.create_table(
        "payments",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("org_id", sa.String(64), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("document_id", sa.String(128), nullable=False),
        sa.Column("invoice_id", sa.String(64), sa.ForeignKey("invoices.id")),
        sa.Column("email_id", sa.String(128)),
        sa.Column("payer_name", sa.String(160), nullable=False),
        sa.Column("payee_name", sa.String(160), nullable=False),
        sa.Column("transaction_id", sa.String(128), nullable=False),
        sa.Column("utr_number", sa.String(128), nullable=False),
        sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("allocated_amount", sa.Numeric(18, 2), nullable=False, server_default="0.00"),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("approval_status", sa.String(24), nullable=False),
        sa.Column("provenance", postgresql.JSONB()),
        sa.Column("corrections", postgresql.JSONB()),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "payment_allocations",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("payment_id", sa.String(64), sa.ForeignKey("payments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("invoice_id", sa.String(64), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("allocated_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("payment_allocations")
    op.drop_table("payments")
    op.drop_table("invoices")
    op.drop_table("counterparties")
    op.drop_table("org_members")
    op.drop_table("organizations")
