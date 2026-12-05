"""one unsaved draft per project (autosave); versions stay the only history

Revision ID: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "project_drafts",
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("base_version", sa.Integer(), nullable=False),
        sa.Column("model", sa.JSON(), nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        sa.PrimaryKeyConstraint("project_id", name="pk_project_drafts"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"],
                                name="fk_project_drafts_project_id_projects"),
    )


def downgrade() -> None:
    op.drop_table("project_drafts")
