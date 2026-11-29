const REQUIRED_ROSTER_HEADERS = ['student_number', 'student_name', 'course_code', 'section_code', 'term_code'];

export function parseAttendanceRosterCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let quoteClosed = false;

  const pushRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    cell = '';
    quoteClosed = false;
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        quoteClosed = true;
      } else {
        cell += character;
      }
    } else if (quoteClosed) {
      if (character === ',') {
        row.push(cell);
        cell = '';
        quoteClosed = false;
      } else if (character === '\n' || character === '\r') {
        pushRow();
        if (character === '\r' && text[index + 1] === '\n') index += 1;
      } else if (character !== ' ' && character !== '\t') {
        throw new Error('The CSV has unexpected text after a quoted field.');
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === '"') {
      throw new Error('The CSV has an unexpected quote in an unquoted field.');
    } else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n' || character === '\r') {
      pushRow();
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error('The CSV has an unclosed quoted field.');
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('The CSV must include a header row and at least one student.');

  const headers = rows[0].map((header, index) =>
    header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, '_') || `column_${index}`,
  );
  if (new Set(headers).size !== headers.length) throw new Error('The CSV contains duplicate column headers.');
  const missing = REQUIRED_ROSTER_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`Missing required CSV columns: ${missing.join(', ')}.`);

  return rows.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error(`CSV row ${rowIndex + 2} has more cells than the header.`);
    return Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? '']));
  });
}
