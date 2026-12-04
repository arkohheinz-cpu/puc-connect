import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPortalRoleRows } from '../src/lib/portalRole';

test('maps platform administrators to Super Admin ahead of lower roles', () => {
  assert.deepEqual(
    mapPortalRoleRows([
      { role: 'attendance_admin' },
      { role: 'platform_admin' },
    ]),
    { role: 'super_admin', classAssigned: null },
  );
});

test('maps attendance administrators to Admin', () => {
  assert.deepEqual(
    mapPortalRoleRows([{ role: 'attendance_admin' }]),
    { role: 'admin', classAssigned: null },
  );
});

test('preserves a Course Rep class assignment and defaults other users to Student', () => {
  assert.deepEqual(
    mapPortalRoleRows([{ role: 'course_rep', class_assigned: 'Level 200' }]),
    { role: 'course_rep', classAssigned: 'Level 200' },
  );
  assert.deepEqual(mapPortalRoleRows([]), { role: 'student', classAssigned: null });
});
