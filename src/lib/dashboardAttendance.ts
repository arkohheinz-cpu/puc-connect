import type { DashboardAttendanceRecord } from '../types';

const attendanceLevels = ['Level 100', 'Level 200', 'Level 300', 'Level 400', 'FESAC', 'Others'];

export type DashboardAttendanceChartPoint = {
  date: string;
  day: string;
  attendance: number | null;
};

export function getAttendanceChartDisplayData(
  points: DashboardAttendanceChartPoint[],
): DashboardAttendanceChartPoint[] {
  if (points.some((point) => point.attendance !== null)) return points;
  return points.map((point) => ({ ...point, attendance: 0 }));
}

export function summarizeDashboardAttendance(records: DashboardAttendanceRecord[]) {
  const markedRecords = records.filter((record) => record.status !== 'pending');
  const presentRecords = markedRecords.filter((record) => (
    record.status === 'present' || record.status === 'late'
  ));
  const uniqueStudentIds = (matches: DashboardAttendanceRecord[]) => (
    new Set(matches.map((record) => record.studentId))
  );
  const presentStudents = uniqueStudentIds(presentRecords);
  const maleStudents = uniqueStudentIds(presentRecords.filter((record) => record.gender === 'male'));
  const femaleStudents = uniqueStudentIds(presentRecords.filter((record) => record.gender === 'female'));
  const absentStudents = uniqueStudentIds(markedRecords.filter((record) => record.status === 'absent'));
  const studentsWithoutGender = uniqueStudentIds(presentRecords.filter((record) => (
    record.gender !== 'male' && record.gender !== 'female'
  )));

  return {
    markedRecordCount: markedRecords.length,
    presentStudentCount: presentStudents.size,
    maleStudentCount: maleStudents.size,
    femaleStudentCount: femaleStudents.size,
    absentStudentCount: absentStudents.size,
    studentsWithoutGenderCount: studentsWithoutGender.size,
  };
}

export function getAttendanceByLevel(records: DashboardAttendanceRecord[]) {
  const studentsByLevel = new Map(attendanceLevels.map((level) => [level, new Set<string>()]));
  for (const record of records) {
    if (record.status !== 'present' && record.status !== 'late') continue;
    studentsByLevel.get(getStudentAttendanceLevel(record))?.add(record.studentId);
  }

  return attendanceLevels.map((level) => ({
    level,
    count: studentsByLevel.get(level)?.size ?? 0,
  }));
}

function getStudentAttendanceLevel(record: DashboardAttendanceRecord): string {
  const programDetails = `${record.program ?? ''} ${record.department ?? ''}`.toUpperCase();
  if (/\bFESAC\b/.test(programDetails)) return 'FESAC';

  const year = record.year?.trim().toUpperCase() ?? '';
  const levelNumber = year.match(/(?:LEVEL\s*)?(100|200|300|400)\b/)?.[1]
    ?? year.match(/(?:LEVEL\s*|YEAR\s*)?([1-4])\b/)?.[1]?.concat('00');
  return levelNumber ? `Level ${levelNumber}` : 'Others';
}
