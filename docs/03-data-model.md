# Data Model

The canonical schema is `supabase/migrations/0001_schema.sql`. The TypeScript types in `src/lib/types.ts` mirror it (camelCase in code, snake_case in Postgres).

```mermaid
erDiagram
    PROFILES ||--o{ TICKETS : "assigned to"
    PROFILES ||--o{ TICKET_COMMENTS : writes
    PROFILES ||--o{ KB_ARTICLES : authors
    PROFILES ||--o{ WORKFLOW_RUNS : requests
    PROFILES ||--o{ AUDIT_LOG : performs
    PROFILES ||--o{ NOTIFICATIONS : receives

    TICKETS ||--o{ TICKET_COMMENTS : has
    TICKETS ||--o{ TICKET_EVENTS : "timeline"
    TICKETS }o--o{ KB_ARTICLES : "ticket_kb_links"
    TICKETS }o--|| ASSETS : "concerns (optional)"

    ASSETS ||--o{ ASSET_SOFTWARE : "has installed"
    ASSETS ||--o{ MAINTENANCE_RECORDS : has
    ASSETS ||--o{ DIAGNOSTIC_REPORTS : has
    ASSETS ||--o{ ALERTS : raises

    WORKFLOWS ||--o{ WORKFLOW_RUNS : executes
    WORKFLOW_RUNS ||--o{ WORKFLOW_RUN_LOGS : logs

    PROFILES {
        uuid id PK "= auth.users.id"
        text email
        text full_name
        role role "admin | technician | viewer"
    }
    TICKETS {
        uuid id PK
        int number "human-friendly, unique"
        text title
        text description
        ticket_status status
        ticket_priority priority
        ticket_category category
        text requester_name
        text requester_email
        uuid assignee_id FK
        uuid asset_id FK
        timestamptz sla_due_at
        timestamptz first_response_at
        timestamptz resolved_at
        text resolution_notes
        jsonb ai_triage "last AI classification"
        text ai_summary
        timestamptz created_at
        timestamptz updated_at
    }
    TICKET_COMMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid author_id FK
        text body
        bool internal
        timestamptz created_at
    }
    TICKET_EVENTS {
        uuid id PK
        uuid ticket_id FK
        uuid actor_id FK "null = system/automation"
        text type
        jsonb data
        timestamptz created_at
    }
    KB_ARTICLES {
        uuid id PK
        text slug UK
        text title
        text category
        text_array tags
        text summary
        text body "Markdown"
        uuid author_id FK
        timestamptz updated_at
    }
    ASSETS {
        uuid id PK
        text name UK "hostname"
        asset_type type
        text manufacturer
        text model
        text serial_number
        text os
        text cpu
        numeric ram_gb
        numeric storage_gb
        numeric storage_free_gb
        text owner_name
        text owner_email
        text location
        asset_status status
        asset_health health
        date warranty_expires
        timestamptz last_seen_at
    }
    DIAGNOSTIC_REPORTS {
        uuid id PK
        uuid asset_id FK
        text hostname
        timestamptz collected_at
        int health_score
        jsonb findings
        jsonb report "raw, validated payload"
        uuid imported_by FK
    }
    ALERTS {
        uuid id PK
        uuid asset_id FK
        alert_severity severity
        text kind
        text message
        timestamptz resolved_at
    }
    WORKFLOWS {
        uuid id PK
        text key UK
        text name
        jsonb trigger
        jsonb conditions
        jsonb steps
        jsonb input_schema
        bool requires_approval
        bool enabled
        timestamptz last_scheduled_at
    }
    WORKFLOW_RUNS {
        uuid id PK
        uuid workflow_id FK
        run_status status
        bool dry_run
        jsonb context
        jsonb output
        int attempt
        uuid retry_of FK
        uuid requested_by FK
        uuid approved_by FK
        text error
        timestamptz started_at
        timestamptz finished_at
    }
    WORKFLOW_RUN_LOGS {
        uuid id PK
        uuid run_id FK
        int step_index
        text step_key
        log_level level
        text message
        bool simulated
        jsonb data
    }
    AUDIT_LOG {
        uuid id PK
        uuid actor_id FK
        text actor_email
        text action
        text entity_type
        text entity_id
        jsonb metadata
        timestamptz created_at
    }
```

## SLA policy

| Priority | First response | Resolution |
|---|---|---|
| Critical | 15 min | 4 h |
| High | 1 h | 8 h |
| Medium | 4 h | 24 h |
| Low | 8 h | 72 h |

`sla_due_at = created_at + resolution target`. A ticket is **breached** when it is unresolved past `sla_due_at`, or was resolved after it. SLA compliance = resolved within target ÷ all resolved, over the reporting window. Hours are wall-clock (no business calendar) — a documented simplification.

## Enumerations

- `ticket_status`: new, open, in_progress, pending, resolved, closed
- `ticket_priority`: low, medium, high, critical
- `ticket_category`: network, account_access, email_collaboration, hardware, software, printing, security, other
- `asset_type`: laptop, desktop, server, printer, network_device, mobile
- `asset_status`: active, in_repair, in_storage, retired
- `asset_health`: healthy, warning, critical, unknown
- `run_status`: pending_approval, running, succeeded, failed, rejected, cancelled
