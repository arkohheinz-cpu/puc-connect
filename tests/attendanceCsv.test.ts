import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseAttendanceRosterCsv } from '../src/lib/attendanceCsv';

const headers = 'student_number,student_name,course_code,section_code,term_code';

describe('parseAttendanceRosterCsv', () => {
  it('handles a BOM, Windows line endings, commas, and escaped quotes', () => {
    const csv = `\uFEFF${headers},course_title\r\nPU001,"Ama, ""AJ"" Mensah",CS101,A,2026S,"Systems, Design"\r\n`;
    const [row] = parseAttendanceRosterCsv(csv);

    assert.equal(row.student_number, 'PU001');
    assert.equal(row.student_name, 'Ama, "AJ" Mensah');
    assert.equal(row.course_title, 'Systems, Design');
  });

  it('preserves newlines inside quoted fields and fills omitted optional cells', () => {
    const csv = `${headers},student_email\r\nPU002,"Ama\nMensah",CS101,A,2026S\r\n`;
    const [row] = parseAttendanceRosterCsv(csv);

    assert.equal(row.student_name, 'Ama\nMensah');
    assert.equal(row.student_email, '');
  });

  it('rejects missing required headers, malformed quoting, duplicate headers, and extra cells', () => {
    assert.throws(() => parseAttendanceRosterCsv('student_number,student_name\nPU001,Ama'), /Missing required/);
    assert.throws(() => parseAttendanceRosterCsv(`${headers}\nPU001,"Ama,CS101,A,2026S`), /unclosed quoted/);
    assert.throws(() => parseAttendanceRosterCsv(`${headers},course_code\nPU001,Ama,CS101,A,2026S,CS101`), /duplicate column/);
    assert.throws(() => parseAttendanceRosterCsv(`${headers}\nPU001,Ama,CS101,A,2026S,extra`), /more cells/);
  });
});
