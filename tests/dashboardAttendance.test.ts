import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getAttendanceByLevel,
  getAttendanceChartDisplayData,
  summarizeDashboardAttendance,
} from '../src/lib/dashboardAttendance';
import type { DashboardAttendanceRecord } from '../src/types';

function makeRecord(overrides: Partial<DashboardAttendanceRecord> = {}): DashboardAttendanceRecord {
  return {
    status: 'present',
    startsAt: '2026-12-04T10:00:00.000Z',
    studentId: 'student-1',
    gender: 'male',
    year: 'Level 100',
    program: null,
    department: null,
    ...overrides,
  };
}

describe('dashboard attendance summaries', () => {
  it('displays a zero line for all seven days when the database has no attendance', () => {
    const emptyWeek = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day, index) => ({
      date: new Date(Date.UTC(2026, 10, 28 + index)).toISOString().slice(0, 10),
      day,
      attendance: null,
    }));

    assert.deepEqual(
      getAttendanceChartDisplayData(emptyWeek).map((point) => point.attendance),
      [0, 0, 0, 0, 0, 0, 0],
    );
    assert.deepEqual(getAttendanceChartDisplayData(emptyWeek).map((point) => point.day), [
      'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri',
    ]);
    assert.deepEqual(
      getAttendanceChartDisplayData(emptyWeek.map((point, index) => (
        index === 2 ? { ...point, attendance: 65 } : point
      ))).map((point) => point.attendance),
      [null, null, 65, null, null, null, null],
    );
  });

  it('returns zero totals when no attendance has been marked', () => {
    assert.deepEqual(summarizeDashboardAttendance([]), {
      markedRecordCount: 0,
      presentStudentCount: 0,
      maleStudentCount: 0,
      femaleStudentCount: 0,
      absentStudentCount: 0,
      studentsWithoutGenderCount: 0,
    });
  });

  it('counts unique present students, absences, and missing gender without double-counting sessions', () => {
    const records = [
      makeRecord(),
      makeRecord({ status: 'late' }),
      makeRecord({ studentId: 'student-2', gender: 'female', year: 'Year 2' }),
      makeRecord({ studentId: 'student-3', status: 'absent', gender: 'male' }),
      makeRecord({ studentId: 'student-4', status: 'late', gender: null, department: 'FESAC' }),
      makeRecord({ studentId: 'student-5', status: 'pending' }),
      makeRecord({ studentId: 'student-6', status: 'excused' }),
    ];

    assert.deepEqual(summarizeDashboardAttendance(records), {
      markedRecordCount: 6,
      presentStudentCount: 3,
      maleStudentCount: 1,
      femaleStudentCount: 1,
      absentStudentCount: 1,
      studentsWithoutGenderCount: 1,
    });
    assert.deepEqual(getAttendanceByLevel(records), [
      { level: 'Level 100', count: 1 },
      { level: 'Level 200', count: 1 },
      { level: 'Level 300', count: 0 },
      { level: 'Level 400', count: 0 },
      { level: 'FESAC', count: 1 },
      { level: 'Others', count: 0 },
    ]);
  });
});
