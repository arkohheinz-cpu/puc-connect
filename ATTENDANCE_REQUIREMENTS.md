# PU Circle Attendance Requirements

## Purpose and current state

Provide reliable, auditable attendance for approximately 5,000 students, with attendance events coming from an external system. PU Circle currently has only an Attendance placeholder at `src/pages/Attendance.tsx`; student profiles do not contain an official student number, and the app has no course enrolments, class sessions, or attendance records.

The active app uses Firebase Hosting and Supabase. Attendance should use Supabase for app data and a trusted server-side integration for external-system credentials. The separate Express/SQLite implementation is not part of the hosted app.

## Recommended approach

1. Use the university’s existing student information/academic system as the source for student numbers, course sections, and enrolments whenever possible.
2. Keep the existing attendance device/system as the source of attendance events. Do not have a browser connect directly to that system.
3. Prefer a signed API/webhook integration. If the external system cannot provide one, use scheduled exports or a controlled CSV import as a first release.
4. Receive events in a server-side integration (for example, a Supabase Edge Function), validate them, and process them idempotently. Keep service-role credentials only in server-side secrets.
5. Match students using an immutable university student number or a managed external-ID mapping—not names. Never mark a student absent solely because no scan/event has arrived until the session is closed and its roster is known.

No particular attendance vendor is selected here. The vendor’s capabilities and the university’s existing systems must be confirmed before choosing the connector.

## Functional requirements

### Identity and academic data

- Each student must have a unique, stable university student number. It must be unique, normalized, and protected from unauthorized edits.
- Maintain a mapping from the external system’s student identifier to the PU Circle student record. Support aliases or identifier changes through an audited admin workflow.
- Maintain course, section, term, and student-enrolment records. A program alone is not enough to determine who was expected in a class.
- Maintain instructor-to-section assignments so lecturers only manage their own classes.
- Synchronize roster changes and withdrawals from the source system, or provide an authorized roster-import process.

### Sessions and attendance rules

- Every class meeting must have a unique session identifier, course/section, instructor, scheduled start/end, campus time zone (`Africa/Accra`), and status (scheduled, open, closed, or cancelled).
- Map each external event to one student and one session. Store the source system, its event ID, event time, and event type (for example, check-in or check-out).
- Make attendance rules configurable per institution or course: present/late cutoff, grace period, session close time, and treatment of excused absences.
- Support at least: present, late, absent, excused, and pending/review. Keep “no event received” distinct from “absent” until an authorized session-finalization step.
- Prevent duplicate events from creating duplicate attendance. Corrections and overrides must record who changed what, when, and why; do not silently overwrite source events.
- Allow an authorized lecturer or attendance administrator to review unmatched events, resolve exceptions, correct a result, and finalize a session.

### External integration

- Support the vendor’s documented API/webhook or scheduled export format. Require a representative, anonymized sample payload/file before implementation.
- Authenticate the external source using its supported secure mechanism (for example, signed webhooks or OAuth/API credentials). Verify signatures/timestamps, reject replays, rotate credentials, and keep secrets server-side.
- Accept retries safely. Use a unique `(source_system, external_event_id)` key where available; otherwise define and approve a deterministic deduplication key.
- Validate identifiers, session/course mappings, timestamps, time zones, event types, and required fields before applying attendance.
- Quarantine invalid, unknown, or unmatched records with a reason and a retry/review path. Show import totals: received, accepted, duplicate, rejected, and awaiting review.
- Provide operational visibility for last successful sync, delayed feeds, failed batches, retry state, and actionable error details without exposing credentials or unnecessary student data.
- Offer a CSV import/export fallback with a preview, column mapping, validation report, and confirmation step. Do not import by matching names.

### User experience and permissions

- **Integration administrator:** configure/test a connector, map external identifiers, inspect sync health, and resolve failed imports.
- **Attendance administrator:** manage academic data and rosters, review sessions, run reports, and make audited corrections.
- **Lecturer:** see assigned sections, open/close meetings, review the roster and arrivals, resolve exceptions, and finalize attendance.
- **Student:** view only their own attendance and submit a correction request; they cannot edit finalized records directly.
- **Auditor/read-only role:** access approved reports and change history without editing records.
- Show clear loading, empty, import-progress, partial-failure, and permission-denied states. Support keyboard use, mobile layouts, searchable filters, and server-side pagination.
- Provide reports by session, course/section, term, department/program, and student; include CSV export with role-based access and privacy controls.

## Suggested data model

These are logical entities; final table names and migration SQL should follow the confirmed Supabase schema.

- `students`: add `student_number` (unique) or an equivalent immutable institutional identifier.
- `courses`, `course_sections`, `terms`, and `enrollments`: define the expected roster for each meeting.
- `attendance_sessions`: course section, instructor, schedule, time zone, status, and external session mapping.
- `attendance_events`: source, external event ID, external student/session IDs, event type/time, processing status, and rejection/review reason.
- `attendance_records`: one current outcome per student/session, with status, source event references, and finalization data.
- `integration_runs`: feed/batch ID, timestamps, counts, status, and safe diagnostic details.
- `attendance_audit_log`: actor, action, affected record, timestamp, and reason for edits/finalization.

Add unique constraints and indexes for student number, source event identity, session/date, course section, enrolment lookup, and `(session_id, student_id)` attendance. Enforce access with Supabase Row Level Security and server-side validation; hiding controls in the UI is not authorization.

## Scale, reliability, and operations

Five thousand students is a reasonable data size for this design, but peak concurrent classes and event volume still need to be measured. Avoid downloading all students or events into the browser. Use paginated queries, database filters, bulk inserts/upserts, and indexes.

Provisional targets to approve and load-test:

- Normal live event is visible within 30 seconds at p95.
- A 5,000-record batch is processed within 5 minutes, with partial failures reported and retryable.
- Attendance roster and report views respond within 2 seconds at p95 for expected peak concurrency.
- Duplicate delivery, temporary vendor/Supabase outage, and worker restart do not lose or double-count attendance.

Define backup/restore, retention, incident response, monitoring alerts, support ownership, and recovery-time/recovery-point objectives before production rollout. Use HTTPS throughout; minimize stored payloads and restrict logs to necessary metadata.

## Privacy and governance

- Obtain approval from the university’s academic, IT/security, and data-protection owners before connecting production student data.
- Document purpose, data fields, access, retention/deletion, correction/appeal workflow, and any vendor data-sharing terms under applicable university policy and law.
- Do not add facial recognition, biometrics, or location tracking unless separately approved, necessary, and covered by a formal privacy/security assessment.
- Keep secrets out of the frontend and source control. Apply least-privilege roles, RLS, audit logging, and periodic access reviews.

## Acceptance criteria

1. A valid external event maps to exactly one known student and one scheduled session.
2. Replaying the same event does not create a second attendance record.
3. Unknown student/session IDs are reported for review and never silently assigned.
4. A student with no event is not marked absent until the session roster is valid and an authorized user finalizes the session.
5. A lecturer can only view/manage assigned sections; a student can only view their own results.
6. Every manual correction and finalization has an actor, timestamp, and reason.
7. Administrators can reconcile an imported batch against vendor totals and export an authorized report.
8. The agreed 5,000-record and live-event performance targets pass a representative load test.

## Decisions needed before implementation

1. What attendance product/vendor is already used at Pentecost University, if any? Obtain its API documentation or an anonymized sample export.
2. What is the authoritative source for student numbers, course sections, and enrolments?
3. Does the external system emit session IDs and student numbers, or only scans/timestamps/device IDs?
4. Who may open/finalize sessions, and what are the late/grace/absence rules?
5. What are the peak events per minute, sync outage tolerance, data retention period, and approved report access?

If no external product exists, first compare systems already supported by the university. A vendor should provide a stable student identifier, course/session context, secure API or reliable export, retryable delivery, audit history, and a way to reconcile records. A short-lived QR workflow can be a lower-cost fallback, but it does not prove identity by itself and needs anti-sharing controls and an approved policy.

## Confirmed first-release decisions and implementation

The initial implementation in this repository follows the confirmed scope:

- The Registrar/SIS is the authoritative roster source, initially imported by CSV.
- Student numbers are the matching key. The student directory remains separate from the Registrar attendance roster; students may link their account only with a verified email that matches the imported roster.
- The integration is vendor-neutral: a signed webhook is the live-event path, with roster CSV as the initial administrative fallback. The attendance vendor and its schema have not been supplied, so vendor-specific compatibility is not claimed.
- Only an assigned lecturer or attendance administrator can manage a section. A session must have an active Registrar roster, and only an authorized finalization step creates absences.

The Supabase migrations define a separate attendance roster, terms/courses/sections, enrolments, lecturer assignments, sessions, idempotent event/import records, attendance outcomes, role-based RLS, and audit history. The app provides roster import, lecturer assignment, section/session workflows, 50-row server-side attendance pages, exact student-number lookup, session CSV export, student self-view, import totals, and review/retry for unresolved external events. The Edge Function validates an HMAC-SHA256 signature, timestamp, payload shape, batch size, and explicit event time zone before calling a service-role-only ingestion RPC.

These are source-code changes only; migrations and the Edge Function have not been applied to the university's Supabase project. The project schema/policies, verified administrator bootstrap, vendor contract and signing method, peak event rate, privacy approval, and production load testing must be confirmed before real student data or production events are enabled. The provisional latency and batch targets in this document remain unverified.
