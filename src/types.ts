export type Student = {
  id: string | number;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  linkedin: string | null;
  program: string;
  department: string;
  year: string;
  bio: string | null;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  isOwnedByCurrentUser: boolean;
};

export type StudentInput = Omit<
  Student,
  'id' | 'createdAt' | 'updatedAt' | 'isOwnedByCurrentUser'
>;

export type StudentStats = {
  totalStudents: number;
  departments: number;
  programs: number;
  recentlyJoined: number;
};

export type ResourceAudience = 'program' | 'all';
export type StudyResourceKind = 'file' | 'video' | 'announcement';

export type StudyResource = {
  id: string;
  title: string;
  program: string;
  subject: string | null;
  classLevel: string | null;
  description: string | null;
  kind: StudyResourceKind;
  fileName: string | null;
  filePath: string | null;
  mimeType: string | null;
  fileSize: number;
  announcementBody: string | null;
  clipStartSeconds: number | null;
  clipEndSeconds: number | null;
  audience: ResourceAudience;
  uploadedAt: string;
  uploaderName: string;
  isOwnedByCurrentUser: boolean;
};

export type StudyResourceInput = {
  title: string;
  program: string;
  audience: ResourceAudience;
  kind: 'announcement';
  announcementBody: string;
};

export type StudyResourceUploadInput = {
  title: string;
  program: string;
  fileName: string;
  mimeType: string;
  audience: ResourceAudience;
  clipStart?: string;
  clipEnd?: string;
};

export type AuthUser = {
  id: string;
  email: string;
  studentId: string | number | null;
  role: 'super_admin' | 'admin' | 'course_rep' | 'student';
  classAssigned: string | null;
};

export type AuthSession = {
  user: AuthUser | null;
  csrfToken: string;
};

export type AttendanceRole = 'platform_admin' | 'attendance_admin' | 'lecturer' | 'auditor' | 'course_rep';
export type AttendanceStatus = 'pending' | 'present' | 'late' | 'absent' | 'excused';

export type AttendanceStudentIdentity = {
  id: string;
  studentNumber: string;
  fullName: string;
};

export type AttendanceAccess = {
  roles: AttendanceRole[];
  student: AttendanceStudentIdentity | null;
  classAssigned: string | null;
};

export type CourseAnnouncement = {
  id: string;
  classAssigned: string;
  title: string;
  body: string;
  createdAt: string;
  createdBy: string;
};

export type CourseClassStatus = {
  id: string;
  classAssigned: string;
  status: 'holding' | 'cancelled' | 'lecturer_late';
  forDate: string;
  updatedAt: string;
};

export type CourseTimetableEntry = {
  id: string;
  classAssigned: string;
  subject: string;
  weekday: number;
  startsAt: string;
  endsAt: string;
  venue: string;
  lecturer: string;
};

export type CourseLiveUpdate = {
  id: string;
  classAssigned: string;
  message: string;
  createdAt: string;
  createdBy: string;
};

export type CourseRepCandidate = {
  userId: string;
  studentNumber: string;
  fullName: string;
  email: string | null;
  classAssigned: string | null;
};

export type AttendanceSection = {
  id: string;
  sectionCode: string;
  courseCode: string;
  courseTitle: string;
  termCode: string;
  termTitle: string;
};

export type AcademicCalendarEventType =
  | 'class'
  | 'exam'
  | 'registration'
  | 'holiday'
  | 'academic'
  | 'other';

export type AcademicCalendarEvent = {
  id: string;
  title: string;
  eventType: AcademicCalendarEventType;
  description: string | null;
  sectionId: string | null;
  startsAt: string;
  endsAt: string;
  location: string | null;
  createdBy: string;
  sectionCode: string | null;
  courseCode: string | null;
  courseTitle: string | null;
};

export type AttendanceSession = {
  id: string;
  sectionId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'open' | 'closed' | 'cancelled';
  sourceSystem: string | null;
  externalSessionId: string | null;
  sectionCode: string;
  courseCode: string;
  courseTitle: string;
  termCode: string;
};

export type AttendanceRosterEntry = {
  studentId: string;
  studentNumber: string;
  fullName: string;
  email: string | null;
  status: AttendanceStatus;
  firstCheckInAt: string | null;
  reason: string | null;
};

export type StudentAttendanceRecord = {
  id: string;
  status: Exclude<AttendanceStatus, 'pending'>;
  firstCheckInAt: string | null;
  reason: string | null;
  sessionTitle: string;
  startsAt: string;
  endsAt: string;
  sectionCode: string;
  courseCode: string;
  courseTitle: string;
  termCode: string;
};

export type DashboardAttendanceRecord = {
  status: AttendanceStatus;
  startsAt: string;
  studentId: string;
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say' | null;
  year: string | null;
  program: string | null;
  department: string | null;
};

export type AttendanceException = {
  id: string;
  sourceSystem: string;
  externalEventId: string;
  studentNumber: string;
  externalSessionId: string;
  eventType: 'check_in' | 'check_out';
  occurredAt: string;
  processingStatus: 'unmatched' | 'rejected';
  errorMessage: string | null;
};

export type AttendanceImportRun = {
  id: string;
  sourceSystem: string;
  importType: 'roster' | 'events';
  status: 'processing' | 'completed' | 'completed_with_errors' | 'failed';
  receivedCount: number;
  insertedCount: number;
  duplicateCount: number;
  processedCount: number;
  rejectedCount: number;
  startedAt: string;
};
