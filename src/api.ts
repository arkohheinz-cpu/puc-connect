import supabase  from './supabase';
import type {
  AttendanceAccess,
  AttendanceException,
  AttendanceImportRun,
  AcademicCalendarEvent,
  AcademicCalendarEventType,
  AttendanceRole,
  AttendanceRosterEntry,
  AttendanceSection,
  AttendanceSession,
  AttendanceStudentIdentity,
  AuthSession,
  Student,
  StudentAttendanceRecord,
  StudentInput,
  StudentStats,
  StudyResource,
  StudyResourceInput,
  StudyResourceUploadInput,
} from './types';
export class ApiError extends Error {
  status: number;
  verificationUrl?: string;
  data?: any;
  constructor(message: string, status = 400, verificationUrl?: string) {
    super(message);
    this.status = status;
    this.verificationUrl = verificationUrl;
  }
}

function generateUUID(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof cryptoApi?.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sanitizeFileName(name: string): string {
  const extensionMatch = name.match(/(\.[a-zA-Z0-9]+)$/);
  const extension = extensionMatch?.[1].toLowerCase() ?? '';
  const nameWithoutExtension = extension
    ? name.slice(0, -extension.length)
    : name;
  const sanitizedName = nameWithoutExtension
    .replace(/[^\x00-\x7F]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .toLowerCase();

  return `${sanitizedName || 'resource'}${extension}`;
}

function mapStudent(row: any, currentUserId?: string | null): Student {
  return {
    id: row.id,
    name: row.full_name ?? row.name ?? '',
    email: row.email ?? '',
    phone: row.phone ?? null,
    whatsapp: row.whatsapp ?? null,
    linkedin: row.linkedin ?? null,
    program: row.program ?? '',
    department: row.department ?? '',
    year: row.year ?? '',
    bio: row.bio ?? null,
    photoUrl: row.photo_url ?? null,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
    isOwnedByCurrentUser: !!currentUserId && row.user_id === currentUserId,
  };
}

function toRow(data: StudentInput) {
  return {
    full_name: data.name,
    email: data.email,
    phone: data.phone || null,
    whatsapp: data.whatsapp || null,
    linkedin: data.linkedin || null,
    program: data.program,
    department: data.department,
    year: data.year,
    bio: data.bio || null,
    photo_url: data.photoUrl || null,
  };
}

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

async function verifiedCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new ApiError(error.message, 401);
  if (!data.user) throw new ApiError('Sign in before managing your profile.', 401);
  if (!data.user.email_confirmed_at) {
    throw new ApiError('Verify your account email before managing your profile.', 403);
  }
  return data.user;
}

// ---------- auth ----------
async function mapAuthSession(session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']): Promise<AuthSession> {
  const user = session?.user;
  if (!user) return { user: null, csrfToken: '' };

  const { data: student } = await supabase
    .from('students')
    .select('id')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    user: {
      id: user.id,
      email: user.email ?? '',
      studentId: typeof student?.id === 'string' || typeof student?.id === 'number'
        ? student.id
        : null,
    },
    csrfToken: session.access_token,
  };
}

export async function getAuthSession(_signal?: AbortSignal): Promise<AuthSession> {
  const { data } = await supabase.auth.getSession();
  return mapAuthSession(data.session);
}
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new ApiError(error.message);
}
export const logout = signOut;

export async function register(email: string, password: string, fullName?: string): Promise<AuthSession | { message: string }> {
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { full_name: fullName } },
  });
  if (error) throw new ApiError(error.message);
  if (data.session) return mapAuthSession(data.session);
  return { message: 'Check your email for a verification link.' };
}
export const signup = register;

export async function signIn(email: string, password: string): Promise<AuthSession> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new ApiError(error.message);
  return mapAuthSession(data.session);
}
export const login = signIn;

export async function verifyEmail(token: string): Promise<AuthSession & { message: string }> {
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: token, type: 'email' });
  if (error) throw new ApiError(error.message || 'Invalid or expired verification link');
  const session = await mapAuthSession(data.session);
  return { ...session, message: 'Email verified' };
}

export async function resendVerification(email: string) {
  const { error } = await supabase.auth.resend({ type: 'signup', email });
  if (error) throw new ApiError(error.message);
  return { message: 'Verification email sent. Check your inbox.' };
}

// ---------- students ----------
export async function listStudents(opts: { search?: string; department?: string; program?: string; year?: string; limit?: number; [key: string]: any } = {}): Promise<Student[]> {
  let q = supabase.from('students').select('*').order('created_at', { ascending: false });
  if (opts.department) q = q.eq('department', opts.department);
  if (opts.program) q = q.eq('program', opts.program);
  if (opts.year) q = q.eq('year', opts.year);
  if (opts.limit) q = q.limit(opts.limit);
  if (opts.search) {
    const s = opts.search.replace(/[%_,]/g, '');
    q = q.or(`full_name.ilike.%${s}%,email.ilike.%${s}%,program.ilike.%${s}%`);
  }
  const { data, error } = await q;
  if (error) throw new ApiError(error.message);
  const uid = await currentUserId();
  return (data || []).map((r: any) => mapStudent(r, uid));
}

export async function getStudent(id: string | number): Promise<Student> {
  const { data, error } = await supabase.from('students').select('*').eq('id', String(id)).single();
  if (error) throw new ApiError('Student not found', 404);
  const uid = await currentUserId();
  return mapStudent(data, uid);
}

export async function createStudent(data: StudentInput): Promise<Student> {
  const user = await verifiedCurrentUser();
  const { data: row, error } = await supabase
    .from('students')
    .insert({ ...toRow(data), user_id: user.id, email: user.email ?? data.email })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') {
      throw new ApiError('This account already has a profile. Edit your existing profile instead.', 409);
    }
    throw new ApiError(error.message);
  }
  return mapStudent(row, user.id);
}

export async function updateStudent(id: string | number, data: StudentInput): Promise<Student> {
  const user = await verifiedCurrentUser();
  const { data: row, error } = await supabase
    .from('students')
    .update({ ...toRow(data), updated_at: new Date().toISOString() })
    .eq('id', String(id))
    .eq('user_id', user.id)
    .select()
    .single();
  if (error) throw new ApiError(error.message);
  return mapStudent(row, user.id);
}

export async function deleteStudent(id: string | number) {
  const user = await verifiedCurrentUser();
  const { data, error } = await supabase
    .from('students')
    .delete()
    .eq('id', String(id))
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle();
  if (error) throw new ApiError(error.message);
  if (!data) throw new ApiError('Your profile was not found or is no longer available.', 404);
  return true;
}

export async function getStats(_opts?: any): Promise<StudentStats> {
  const { data, error } = await supabase.from('students').select('department, program, created_at');
  if (error) throw new ApiError(error.message);
  const rows = (data || []) as any[];
  const departments = new Set(rows.map((r) => r.department).filter(Boolean)).size;
  const programs = new Set(rows.map((r) => r.program).filter(Boolean)).size;
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentlyJoined = rows.filter((r) => new Date(r.created_at).getTime() > weekAgo).length;
  return { totalStudents: rows.length, departments, programs, recentlyJoined };
}

const FALLBACK_DEPARTMENTS = ['Computer Science', 'Engineering', 'Business', 'Medicine', 'Arts'];
const FALLBACK_PROGRAMS = ['BSc', 'BA', 'MSc', 'Diploma'];

export async function listDepartments(_opts?: any): Promise<string[]> {
  const { data, error } = await supabase.from('students').select('department');
  if (error || !data?.length) return FALLBACK_DEPARTMENTS;
  return [...new Set((data as any[]).map((r) => r.department).filter(Boolean))].sort();
}

export async function listPrograms(_opts?: any): Promise<string[]> {
  const { data, error } = await supabase.from('students').select('program');
  if (error || !data?.length) return FALLBACK_PROGRAMS;
  return [...new Set((data as any[]).map((r) => r.program).filter(Boolean))].sort();
}

// ---------- posts / resources ----------
export async function createPost(data: { title: string; content: string }) {
  const { data: row, error } = await supabase.from('posts').insert(data).select().single();
  if (error) throw new ApiError(error.message);
  return row;
}

export async function getPosts(_opts?: any) {
  const { data, error } = await supabase.from('posts').select('*').order('created_at', { ascending: false });
  if (error) throw new ApiError(error.message);
  return data || [];
}

// Study resources

type RawResourceRow = Record<string, any>;

function mapResource(row: RawResourceRow, currentUserId?: string | null): StudyResource {
  const ownerId = row.user_id ?? row.uploader_id ?? row.owner_id ?? null;
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    program: String(row.program ?? ''),
    subject: row.subject == null ? String(row.program ?? '') : String(row.subject),
    classLevel: row.class_level == null && row.classLevel == null && row.level == null
      ? null
      : String(row.class_level ?? row.classLevel ?? row.level),
    description: row.description == null && row.announcement_body == null && row.announcementBody == null
      ? null
      : String(row.description ?? row.announcement_body ?? row.announcementBody),
    kind: (row.kind ?? 'file') as StudyResource['kind'],
    fileName: row.file_name ?? row.fileName ?? null,
    filePath: row.file_path ?? row.filePath ?? null,
    mimeType: row.mime_type ?? row.mimeType ?? null,
    fileSize: Number(row.file_size ?? row.fileSize ?? 0),
    announcementBody: row.announcement_body ?? row.announcementBody ?? null,
    clipStartSeconds: row.clip_start_seconds ?? row.clipStartSeconds ?? null,
    clipEndSeconds: row.clip_end_seconds ?? row.clipEndSeconds ?? null,
    audience: (row.audience ?? 'all') as StudyResource['audience'],
    uploadedAt: String(row.uploaded_at ?? row.uploadedAt ?? row.created_at ?? ''),
    uploaderName: String(row.uploader_name ?? row.uploaderName ?? row.uploader?.full_name ?? 'Unknown'),
    isOwnedByCurrentUser: currentUserId ? ownerId === currentUserId : Boolean(row.is_owned_by_current_user ?? false),
  };
}

export async function listResourcePrograms(): Promise<string[]> {
  const { data, error } = await supabase.from('students').select('program').order('program');
  if (error) throw error;
  const programs: string[] = [];
  for (const row of data ?? []) {
    const program = String(row.program ?? '').trim();
    if (program && !programs.includes(program)) programs.push(program);
  }
  return programs;
}

export async function listStudyResources(program?: string): Promise<StudyResource[]> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new ApiError(authError.message, authError.status);
  if (!user) throw new ApiError('Sign in before browsing study resources.', 401);
  let query = supabase.from('study_resources').select('*').order('created_at', { ascending: false });
  if (program) query = query.eq('program', program);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).map((row: RawResourceRow) => mapResource(row, user?.id));
}

export async function getStudyResource(id: string): Promise<StudyResource> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new ApiError(authError.message, authError.status);
  if (!user) throw new ApiError('Sign in before viewing a study resource.', 401);
  const { data, error } = await supabase.from('study_resources').select('*').eq('id', id).single();
  if (error) throw error;
  return mapResource(data, user?.id);
}

export async function createStudyResource(input: StudyResourceInput): Promise<StudyResource> {
  const user = await requireStudentUser();
  const { data, error } = await supabase.from('study_resources').insert({
    title: input.title,
    program: input.program,
    audience: input.audience,
    kind: 'announcement',
    announcement_body: input.announcementBody ?? null,
    user_id: user.id,
    uploader_name: user.user_metadata?.full_name ?? user.email ?? 'Unknown',
  }).select('*').single();
  if (error) throw error;
  return mapResource(data, user?.id);
}

export async function uploadStudyResource(
  input: StudyResourceUploadInput,
  file: File,
): Promise<StudyResource> {
  const user = await requireStudentUser();
  const clipSeconds = (value: string | undefined): number | null => {
    if (!value) return null;
    const match = /^(\d{1,6}):([0-5]\d):([0-5]\d)$/.exec(value);
    if (!match) throw new ApiError('Video times must use HH:MM:SS format.');
    const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    if (!Number.isSafeInteger(seconds)) throw new ApiError('Video time is too large.');
    return seconds;
  };

  const clipStartSeconds = clipSeconds(input.clipStart);
  const clipEndSeconds = clipSeconds(input.clipEnd);
  if (clipEndSeconds !== null && clipStartSeconds !== null && clipEndSeconds <= clipStartSeconds) {
    throw new ApiError('Clip end time must be after the start time.');
  }

  const sanitizedName = `${Date.now()}-${generateUUID()}-${sanitizeFileName(input.fileName)}`;
  const path = `${user.id}/${sanitizedName}`;
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new ApiError(sessionError.message);
  if (!session) throw new ApiError('Sign in before uploading study resources.', 401);

  console.info('Study resource storage upload path:', path);
  const { error: uploadError } = await supabase.storage
    .from('study-resources')
    .upload(path, file, {
      cacheControl: '3600',
      contentType: input.mimeType,
      upsert: false,
    });
  if (uploadError) throw new ApiError(uploadError.message, 400);

  console.info('Study resource database file_path:', path);
  const { data, error } = await supabase.from('study_resources').insert({
    title: input.title,
    program: input.program,
    audience: input.audience,
    kind: input.mimeType.startsWith('video/') ? 'video' : 'file',
    file_name: input.fileName,
    mime_type: input.mimeType,
    file_size: file.size,
    file_path: path,
    clip_start_seconds: clipStartSeconds,
    clip_end_seconds: clipEndSeconds,
    user_id: user.id,
    uploader_name: user.user_metadata?.full_name ?? user.email ?? 'Unknown',
  }).select('*').single();
  if (error) {
    const { error: cleanupError } = await supabase.storage.from('study-resources').remove([path]);
    if (cleanupError) {
      throw new ApiError(`${error.message} The uploaded file could not be cleaned up: ${cleanupError.message}`);
    }
    throw new ApiError(error.message);
  }
  return mapResource(data, user?.id);
}

async function requireStudentUser() {
  const user = await verifiedCurrentUser();

  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('id')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (studentError) throw new ApiError(studentError.message);
  if (!student) throw new ApiError('Create your student profile before sharing study resources.', 403);
  return user;
}

export async function getStudyResourceDownloadUrl(filePath: string, download = false): Promise<string> {
  const { data, error } = await supabase.storage
    .from('study-resources')
    .createSignedUrl(filePath, 3600, download ? { download: true } : undefined);
  if (error) {
    console.error('Failed to create a signed URL for a study resource.', error);
    throw new ApiError(error.message);
  }
  return data.signedUrl;
}

export async function studyResourceFileExists(filePath: string): Promise<boolean> {
  const separator = filePath.lastIndexOf('/');
  const folderPath = separator === -1 ? '' : filePath.slice(0, separator);
  const fileName = separator === -1 ? filePath : filePath.slice(separator + 1);
  if (!fileName) throw new ApiError('The saved file path is invalid.');

  const { data, error } = await supabase.storage
    .from('study-resources')
    .list(folderPath, { limit: 100, search: fileName });
  if (error) {
    console.error('Failed to check whether a study resource file exists.', error);
    throw new ApiError(error.message);
  }
  return (data ?? []).some((file) => file.name === fileName);
}

async function deleteStudyResourceRow(id: string, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('study_resources')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle();
  if (error) throw new ApiError(error.message);
  return Boolean(data);
}

export async function deleteStudyResourceRecord(id: string): Promise<void> {
  const user = await verifiedCurrentUser();
  const deleted = await deleteStudyResourceRow(id, user.id);
  if (!deleted) throw new ApiError('You can only remove resources you shared.', 404);
}

export async function deleteStudyResource(id: string): Promise<void> {
  const user = await verifiedCurrentUser();
  const { data: resource, error: readError } = await supabase
    .from('study_resources')
    .select('file_path,user_id')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (readError) throw new ApiError(readError.message);
  if (!resource) throw new ApiError('You can only remove resources you shared.', 404);

  if (typeof resource.file_path === 'string' && resource.file_path) {
    const { error: storageError } = await supabase.storage
      .from('study-resources')
      .remove([resource.file_path]);
    if (storageError) {
      throw new ApiError(`The uploaded file could not be removed: ${storageError.message}`);
    }
  }

  const deleted = await deleteStudyResourceRow(id, user.id);
  if (!deleted) throw new ApiError('The resource was not deleted. Refresh and try again.', 409);
}

// ---------- attendance ----------

export async function getLinkedAttendanceStudent(): Promise<AttendanceStudentIdentity | null> {
  const user = await verifiedCurrentUser();
  const { data, error } = await supabase
    .from('attendance_students')
    .select('id,student_number,full_name')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (error) throw new ApiError(error.message);
  if (!data) return null;
  return {
    id: data.id,
    studentNumber: data.student_number,
    fullName: data.full_name,
  };
}

export async function getAttendanceAccess(): Promise<AttendanceAccess> {
const { data: { user }, error: authError } = await supabase.auth.getUser();
if (authError) throw new ApiError(authError.message, authError.status);
if (!user) throw new ApiError('Sign in to view attendance.', 401);

const [{ data: roleRows, error: roleError }, { data: student, error: studentError }] = await Promise.all([
  supabase.from('attendance_roles').select('role').eq('user_id', user.id),
  supabase.from('attendance_students')
    .select('id,student_number,full_name')
    .eq('auth_user_id', user.id)
    .maybeSingle(),
]);
if (roleError) throw new ApiError(roleError.message);
if (studentError) throw new ApiError(studentError.message);

const validRoles: AttendanceRole[] = ['platform_admin', 'attendance_admin', 'lecturer', 'auditor'];
return {
  roles: (roleRows ?? [])
    .map((row: { role: string }) => row.role)
    .filter((role: string): role is AttendanceRole => validRoles.includes(role as AttendanceRole)),
  student: student ? {
    id: student.id,
    studentNumber: student.student_number,
    fullName: student.full_name,
  } : null,
};
}

export async function linkAttendanceStudent(studentNumber: string): Promise<void> {
  const { error } = await supabase.rpc('link_attendance_student', {
    p_student_number: studentNumber.trim(),
  });
  if (error) throw new ApiError(error.message);
}

export async function listAttendanceSections(): Promise<AttendanceSection[]> {
  const { data, error } = await supabase
    .from('attendance_sections')
    .select('id,section_code,course:attendance_courses(course_code,title),term:attendance_terms(term_code,title)')
    .order('section_code');
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    sectionCode: row.section_code,
    courseCode: row.course?.course_code ?? '',
    courseTitle: row.course?.title ?? '',
    termCode: row.term?.term_code ?? '',
    termTitle: row.term?.title ?? '',
  }));
}

export async function createAttendanceClass(input: {
  termCode: string;
  termTitle: string;
  termStartsOn?: string;
  termEndsOn?: string;
  courseCode: string;
  courseTitle: string;
  sectionCode: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('create_attendance_class', {
    p_term_code: input.termCode.trim(),
    p_term_title: input.termTitle.trim(),
    p_term_starts_on: input.termStartsOn || null,
    p_term_ends_on: input.termEndsOn || null,
    p_course_code: input.courseCode.trim(),
    p_course_title: input.courseTitle.trim(),
    p_section_code: input.sectionCode.trim(),
  });
  if (error) throw new ApiError(error.message);
  if (typeof data !== 'string') throw new ApiError('The class was created without a valid section ID.');
  return data;
}

export async function listAcademicCalendarEvents(from: string, to: string): Promise<AcademicCalendarEvent[]> {
  const { data, error } = await supabase
    .from('academic_calendar_events')
    .select('id,title,event_type,description,section_id,starts_at,ends_at,location,created_by,section:attendance_sections(section_code,course:attendance_courses(course_code,title))')
    .gte('starts_at', from)
    .lt('starts_at', to)
    .order('starts_at')
    .limit(300);
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    title: row.title,
    eventType: row.event_type as AcademicCalendarEventType,
    description: row.description ?? null,
    sectionId: row.section_id ?? null,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    location: row.location ?? null,
    createdBy: row.created_by,
    sectionCode: row.section?.section_code ?? null,
    courseCode: row.section?.course?.course_code ?? null,
    courseTitle: row.section?.course?.title ?? null,
  }));
}

export async function createAcademicCalendarEvent(input: {
  title: string;
  eventType: AcademicCalendarEventType;
  description?: string;
  sectionId?: string;
  startsAt: string;
  endsAt: string;
  location?: string;
}): Promise<string> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new ApiError(authError.message, authError.status);
  if (!user) throw new ApiError('Sign in before adding an academic calendar event.', 401);
  const { data, error } = await supabase
    .from('academic_calendar_events')
    .insert({
      title: input.title.trim(),
      event_type: input.eventType,
      description: input.description?.trim() || null,
      section_id: input.sectionId || null,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      location: input.location?.trim() || null,
      created_by: user.id,
    })
    .select('id')
    .single();
  if (error) throw new ApiError(error.message);
  return data.id;
}

export async function deleteAcademicCalendarEvent(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('academic_calendar_events')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) throw new ApiError(error.message);
  if (!data) throw new ApiError('The event was not deleted; it may no longer be available.', 404);
}

export async function listAttendanceSessions(): Promise<AttendanceSession[]> {
  const { data, error } = await supabase
    .from('attendance_sessions')
    .select('id,section_id,title,starts_at,ends_at,status,source_system,external_session_id,section:attendance_sections(section_code,course:attendance_courses(course_code,title),term:attendance_terms(term_code))')
    .order('starts_at', { ascending: false })
    .limit(100);
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    sectionId: row.section_id,
    title: row.title,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
    sourceSystem: row.source_system,
    externalSessionId: row.external_session_id,
    sectionCode: row.section?.section_code ?? '',
    courseCode: row.section?.course?.course_code ?? '',
    courseTitle: row.section?.course?.title ?? '',
    termCode: row.section?.term?.term_code ?? '',
  }));
}

export async function createAttendanceSession(input: {
  sectionId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  lateAfterMinutes: number;
  sourceSystem?: string;
  externalSessionId?: string;
}): Promise<string> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new ApiError(authError.message, authError.status);
  if (!user) throw new ApiError('Sign in before creating a class session.', 401);

  const sourceSystem = input.sourceSystem?.trim() || null;
  const externalSessionId = input.externalSessionId?.trim() || null;
  if (Boolean(sourceSystem) !== Boolean(externalSessionId)) {
    throw new ApiError('Provide both the external system and its session ID, or leave both blank.');
  }
  const { data: session, error } = await supabase.from('attendance_sessions').insert({
    section_id: input.sectionId,
    title: input.title.trim(),
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    late_after_minutes: input.lateAfterMinutes,
    time_zone: 'Africa/Accra',
    status: 'open',
    source_system: sourceSystem,
    external_session_id: externalSessionId,
    created_by: user.id,
  }).select('id').single();
  if (error) throw new ApiError(error.message);
  return session.id;
}

export async function getAttendanceRosterPage(input: {
  sectionId: string;
  sessionId: string;
  offset: number;
  pageSize: number;
  studentNumber?: string;
}): Promise<{ rows: AttendanceRosterEntry[]; total: number }> {
  let query = supabase
    .from('attendance_enrollments')
    .select('student_id,student:attendance_students!inner(id,student_number,full_name,email)', { count: 'exact' })
    .eq('section_id', input.sectionId)
    .eq('status', 'active');
  if (input.studentNumber?.trim()) {
    const { data: matchingStudents, error: matchingError } = await supabase
      .from('attendance_students')
      .select('id')
      .eq('student_number', input.studentNumber.trim().toUpperCase())
      .limit(2);
    if (matchingError) throw new ApiError(matchingError.message);
    const matchingIds = (matchingStudents ?? []).map((student: { id: string }) => student.id);
    if (!matchingIds.length) return { rows: [], total: 0 };
    query = query.in('student_id', matchingIds);
  }
  const { data, error, count } = await query
    .order('student_id')
    .range(input.offset, input.offset + input.pageSize - 1);
  if (error) throw new ApiError(error.message);

  const studentIds = (data ?? []).map((row: any) => row.student_id);
  const recordsByStudent = new Map<string, any>();
  if (studentIds.length > 0) {
    const { data: records, error: recordError } = await supabase
      .from('attendance_records')
      .select('student_id,status,first_check_in_at,reason')
      .eq('session_id', input.sessionId)
      .in('student_id', studentIds);
    if (recordError) throw new ApiError(recordError.message);
    for (const record of records ?? []) recordsByStudent.set(record.student_id, record);
  }

  return {
    total: count ?? 0,
    rows: (data ?? []).map((row: any) => {
      const record = recordsByStudent.get(row.student_id);
      return {
        studentId: row.student.id,
        studentNumber: row.student.student_number,
        fullName: row.student.full_name,
        email: row.student.email,
        status: record?.status ?? 'pending',
        firstCheckInAt: record?.first_check_in_at ?? null,
        reason: record?.reason ?? null,
      };
    }),
  };
}

export async function markAttendance(input: {
  sessionId: string;
  studentId: string;
  status: 'present' | 'late' | 'excused';
  reason?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('mark_attendance', {
    p_session_id: input.sessionId,
    p_student_id: input.studentId,
    p_status: input.status,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throw new ApiError(error.message);
}

export async function finalizeAttendanceSession(sessionId: string): Promise<{ absencesCreated: number }> {
  const { data, error } = await supabase.rpc('finalize_attendance_session', {
    p_session_id: sessionId,
  });
  if (error) throw new ApiError(error.message);
  return { absencesCreated: Number(data?.absencesCreated ?? 0) };
}

export async function importAttendanceRoster(input: {
  rows: Record<string, string>[];
  replaceSections: boolean;
}): Promise<{ receivedCount: number; studentRowsUpserted: number; enrollmentsUpserted: number }> {
  const { data, error } = await supabase.rpc('import_attendance_roster', {
    p_rows: input.rows,
    p_replace_sections: input.replaceSections,
    p_source_system: 'registrar',
  });
  if (error) throw new ApiError(error.message);
  return {
    receivedCount: Number(data?.receivedCount ?? 0),
    studentRowsUpserted: Number(data?.studentRowsUpserted ?? 0),
    enrollmentsUpserted: Number(data?.enrollmentsUpserted ?? 0),
  };
}

export async function getStudentAttendanceRecords(studentId: string): Promise<StudentAttendanceRecord[]> {
  const { data, error } = await supabase
    .from('attendance_records')
    .select('id,status,first_check_in_at,reason,session:attendance_sessions(title,starts_at,ends_at,section:attendance_sections(section_code,course:attendance_courses(course_code,title),term:attendance_terms(term_code)))')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    status: row.status,
    firstCheckInAt: row.first_check_in_at,
    reason: row.reason,
    sessionTitle: row.session?.title ?? '',
    startsAt: row.session?.starts_at ?? '',
    endsAt: row.session?.ends_at ?? '',
    sectionCode: row.session?.section?.section_code ?? '',
    courseCode: row.session?.section?.course?.course_code ?? '',
    courseTitle: row.session?.section?.course?.title ?? '',
    termCode: row.session?.section?.term?.term_code ?? '',
  }));
}

export async function assignAttendanceInstructor(sectionId: string, email: string): Promise<void> {
  const { error } = await supabase.rpc('assign_attendance_instructor', {
    p_section_id: sectionId,
    p_email: email.trim(),
  });
  if (error) throw new ApiError(error.message);
}

export async function listAttendanceExceptions(): Promise<AttendanceException[]> {
  const { data, error } = await supabase
    .from('attendance_events')
    .select('id,source_system,external_event_id,student_number,external_session_id,event_type,occurred_at,processing_status,error_message')
    .in('processing_status', ['unmatched', 'rejected'])
    .order('received_at', { ascending: false })
    .limit(100);
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    sourceSystem: row.source_system,
    externalEventId: row.external_event_id,
    studentNumber: row.student_number,
    externalSessionId: row.external_session_id,
    eventType: row.event_type,
    occurredAt: row.occurred_at,
    processingStatus: row.processing_status,
    errorMessage: row.error_message,
  }));
}

export async function listAttendanceImportRuns(): Promise<AttendanceImportRun[]> {
  const { data, error } = await supabase
    .from('attendance_import_runs')
    .select('id,source_system,import_type,status,received_count,inserted_count,duplicate_count,processed_count,rejected_count,started_at')
    .order('started_at', { ascending: false })
    .limit(20);
  if (error) throw new ApiError(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    sourceSystem: row.source_system,
    importType: row.import_type,
    status: row.status,
    receivedCount: row.received_count,
    insertedCount: row.inserted_count,
    duplicateCount: row.duplicate_count,
    processedCount: row.processed_count,
    rejectedCount: row.rejected_count,
    startedAt: row.started_at,
  }));
}

export async function reprocessAttendanceExceptions(): Promise<{ processedCount: number; rejectedCount: number; unmatchedCount: number }> {
  const { data, error } = await supabase.rpc('reprocess_attendance_exceptions', {
    p_limit: 5000,
  });
  if (error) throw new ApiError(error.message);
  return {
    processedCount: Number(data?.processedCount ?? 0),
    rejectedCount: Number(data?.rejectedCount ?? 0),
    unmatchedCount: Number(data?.unmatchedCount ?? 0),
  };
}