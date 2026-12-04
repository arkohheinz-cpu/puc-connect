# PU Circle

PU Circle is a React, TypeScript, and Vite application hosted as a static site on Firebase Hosting. Supabase provides authentication, PostgreSQL data, and private storage for study resources.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A Supabase project configured for this application

## Local development

1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to your Supabase project URL and publishable/anon key.
3. Run `npm install`, then `npm run dev`.
4. Open the Vite URL printed in the terminal.

Run `npm run build` to type-check and create the production site in `dist/`. Run `npm run preview` to preview that build locally. Firebase Hosting serves the `dist/` directory; deploy it with `firebase deploy --only hosting` after building.

Only the Supabase publishable/anon key belongs in frontend configuration. Never use a Supabase service-role key in the browser or commit credentials.

## Supabase setup

The browser app connects to Supabase through `src/supabase.ts`. Its database must provide the `students` and `study_resources` tables and the columns used by `src/api.ts`. Authentication, row-level security, and storage policies must permit each operation only for the signed-in user and resources they are authorized to access.

Create a private Storage bucket named `study-resources`. Configure its maximum object size to at least 500 MB if the Supabase plan supports that size. The app creates short-lived signed URLs for viewing and downloading files. Profile photos are stored in the `students` table.

The profile ownership migration links each profile to one verified Supabase account, backfills unambiguous matches by verified email, and enforces one profile per account. If an account already owns multiple profiles, it keeps the most recently updated one linked and leaves the other profile rows intact but unlinked; resolve any orphaned auth-user references before applying migrations. Users can edit or delete only their own profile; deleting a profile does not delete the login account, so the user can create a new profile later.

The study-resource access migration gives signed-in users access to all-student resources and students access to resources for their own program. Only Admins and Super Admins can publish or manage resources; database and Storage policies enforce that boundary. It creates or secures the private `study-resources` bucket and sets the upload limit to 500 MB, subject to the project plan's limits.

Firebase Hosting only serves the frontend and does not provide the app's database or file storage. Review and apply all Supabase migrations and policies before deploying the app.

### Application roles

The browser app uses Supabase Auth and Postgres; Firebase is only the static-site host, so Firebase Owner/Editor/Viewer IAM roles are not available to the app. Map equivalent access in `public.attendance_roles`:

- `platform_admin` maps to **Super Admin** (Owner). Only this role can switch views, assign roles, manage roster/user records, and change class setup.
- `attendance_admin` maps to **Admin** (Editor). Admins can publish and manage study content and school-wide announcements, and use permitted class and attendance controls, but cannot manage roles or settings.
- `course_rep` maps to **Course Rep** and must have a non-empty `class_assigned` value such as `Level 200`. Database policies scope class controls to that assignment.
- Users with no elevated role map to **Student** (Viewer). Students can read content and use attendance; self-service profile management remains available.

Role rows are stored in `attendance_roles(user_id, role, class_assigned)` rather than a client-writable `users/{userId}` document. Assign roles only through trusted administrator tooling or the role-assignment UI; never accept role values from user-editable auth metadata. The `20261204130000_role_mapping_and_super_admin.sql` and `20261204140000_admin_content_permissions.sql` migrations enforce the distinction in RLS and RPC permissions.

### Attendance setup

Attendance is implemented on Supabase and is not part of the legacy SQLite API. Before using it:

1. Link the Supabase CLI to the intended project and apply the migrations in `supabase/migrations/`:

   ```powershell
   supabase link --project-ref <project-ref>
   supabase db push
   ```

   Review them in a staging project first; this repository cannot apply or validate them against your remote database.
2. In the Supabase SQL editor, identify the verified account that will bootstrap Super Admin access and grant it the `platform_admin` role:

   ```sql
   insert into public.attendance_roles (user_id, role)
   values ('<verified-auth-user-uuid>', 'platform_admin');
   ```

   Keep this as a trusted operator action. There is deliberately no public role-bootstrap endpoint.
3. Use the Attendance page to import a Registrar CSV. Required headers are `student_number`, `student_name`, `course_code`, `section_code`, and `term_code`. Optional headers include `student_email`, `course_title`, `term_title`, `term_start`, `term_end`, `program`, `department`, `year`, and `external_section_id`. A complete-snapshot option withdraws missing enrolments only for sections represented in that file; leave it unchecked for partial files.
4. Assign lecturers from the page using their verified PU Circle account email. Students can optionally add their student number in their profile; it is checked against an active Registrar roster record matching their verified PU Circle email and is not shown in public profiles or the directory. Students can also link their own attendance record from the Attendance page under the same verification rules.
5. The academic calendar migration adds class, examination, registration, holiday, and academic events. Super Admins can create terms/courses/sections; Admins can manage university-wide calendar content; lecturers can add events only for sections they manage; linked students can view only their enrolled sections and public events. Calendar times are stored and displayed in Africa/Accra time. Apply the migration before using Classes or Timetable & calendar.
6. To receive signed external events, set one or more comma-separated, high-entropy webhook secrets in Supabase Function secrets as `ATTENDANCE_WEBHOOK_SECRETS`, then deploy `supabase/functions/attendance-ingest`:

   ```powershell
   supabase secrets set ATTENDANCE_WEBHOOK_SECRETS="<new-random-secret>"
   supabase functions deploy attendance-ingest
   ```

   Never put these secrets in `.env`, frontend variables, or source control. Rotate secrets by temporarily configuring both old and new secrets, switching the sender, then removing the old one. The endpoint requires:

   - `x-attendance-timestamp`: Unix seconds, within five minutes of server time.
   - `x-attendance-signature`: `sha256=` followed by the lowercase hex HMAC-SHA256 of `<timestamp>.<exact raw request body>`.
   - JSON with `sourceSystem`, `batchId`, and 1–5,000 `events`. Each event has `externalEventId`, `studentNumber`, `externalSessionId`, `eventType` (`check_in` or `check_out`), and an ISO `occurredAt` timestamp with an explicit timezone.

   For example, a body has this shape (use real IDs only in the authorized sender):

   ```json
   {
     "sourceSystem": "campus-reader",
     "batchId": "batch-unique-to-this-payload",
     "events": [{
       "externalEventId": "event-unique-within-source",
       "studentNumber": "PU000000",
       "externalSessionId": "source-session-id",
       "eventType": "check_in",
       "occurredAt": "2026-11-26T09:05:00Z"
     }]
   }
   ```

   The signed body is limited to 2 MB. Reuse the same batch ID only for byte-identical retries; event IDs are also idempotent per source. Reuse of a batch/event ID with different data is rejected. External session IDs must be mapped on an open PU Circle session and must match the source system exactly. Events outside the 30-minute session window, from inactive/unmatched roster records, or for non-enrolled students are not applied. Attendance administrators can review exceptions and retry unresolved events after correcting roster or session mappings; events that still fail the session or enrolment checks remain rejected.
6. Only an authorized lecturer or attendance administrator can finalize an open session. Lecturers can finalize after its scheduled end; administrators can close early. The database creates absences only at finalization and records manual changes in an audit log. Students see only their own records; lecturers are limited to assigned sections; auditors have read-only attendance access.

The connector is vendor-neutral; it does not claim compatibility with any particular device or attendance vendor. Confirm that the vendor can supply the documented student number, event ID, session ID, and timestamp fields, and test with anonymized data in staging before production. Verify the migration against the actual Supabase schema, obtain university privacy/security approval, and load-test expected peak traffic before importing real student data. The 5,000-student target has not been performance-certified by a production load test.

## Legacy local API

`server/` contains an older Express/SQLite implementation. The current Firebase/Supabase frontend does not call it, and its SQLite data is separate from Supabase. It is not started by the normal `npm run dev` command. To run it intentionally for legacy work, use `npm run legacy:api`; do not treat it as the backend for the hosted app.
