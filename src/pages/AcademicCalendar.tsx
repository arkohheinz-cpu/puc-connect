import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock3, MapPin, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { toast } from 'sonner';
import { AcademicCalendarGrid, calendarDateKey, calendarMonthRange, calendarMonthStart } from '../components/AcademicCalendarGrid';
import {
  createAcademicCalendarEvent,
  deleteAcademicCalendarEvent,
  getAttendanceAccess,
  getAuthSession,
  listAcademicCalendarEvents,
  listAttendanceSections,
} from '../api';
import type { AcademicCalendarEventType } from '../types';

const eventLabels: Record<AcademicCalendarEventType, string> = {
  class: 'Class',
  exam: 'Examination',
  registration: 'Registration',
  holiday: 'Holiday',
  academic: 'Academic',
  other: 'Other',
};
const adminRoles = ['platform_admin', 'attendance_admin'];

function accraDateTimeValue(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

function toAccraIso(value: string): string {
  const parsed = new Date(`${value}:00+00:00`);
  if (Number.isNaN(parsed.getTime())) throw new Error('Enter a valid date and time.');
  return parsed.toISOString();
}

function formatEventTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'Africa/Accra',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function AcademicCalendar() {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(calendarMonthStart());
  const [selectedDate, setSelectedDate] = useState(calendarDateKey(new Date()));
  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<AcademicCalendarEventType>('class');
  const [sectionId, setSectionId] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [startsAt, setStartsAt] = useState(() => accraDateTimeValue(new Date()));
  const [endsAt, setEndsAt] = useState(() => accraDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)));

  const access = useQuery({
    queryKey: ['attendance-access'],
    queryFn: getAttendanceAccess,
  });
  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: ({ signal }) => getAuthSession(signal),
  });
  const sections = useQuery({
    queryKey: ['attendance-sections'],
    queryFn: listAttendanceSections,
    enabled: access.isSuccess,
  });
  const range = useMemo(() => calendarMonthRange(month), [month]);
  const events = useQuery({
    queryKey: ['academic-calendar-events', range.from],
    queryFn: () => listAcademicCalendarEvents(range.from, range.to),
  });
  const roles = access.data?.roles ?? [];
  const isAdmin = roles.some((role) => adminRoles.includes(role));
  const eventTypes = Object.keys(eventLabels) as AcademicCalendarEventType[];
  const visibleEventTypes: AcademicCalendarEventType[] = isAdmin
    ? eventTypes
    : eventTypes.filter((type: AcademicCalendarEventType) => type === 'class');
  const canCreate = isAdmin || roles.includes('lecturer') || roles.includes('course_rep');
  const dayEvents = events.data?.filter((event) => calendarDateKey(event.startsAt) === selectedDate) ?? [];
  const selectedDateLabel = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'full',
    timeZone: 'Africa/Accra',
  }).format(new Date(`${selectedDate}T12:00:00Z`));

  const createEvent = useMutation({
    mutationFn: createAcademicCalendarEvent,
    onSuccess: async () => {
      toast.success('Calendar event added.');
      setTitle('');
      setDescription('');
      setLocation('');
      await queryClient.invalidateQueries({ queryKey: ['academic-calendar-events'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not add calendar event.'),
  });
  const deleteEvent = useMutation({
    mutationFn: deleteAcademicCalendarEvent,
    onSuccess: async () => {
      toast.success('Calendar event removed.');
      await queryClient.invalidateQueries({ queryKey: ['academic-calendar-events'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not remove calendar event.'),
  });

  function changeMonth(offset: number) {
    setMonth((current) => new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + offset, 1)));
    setSelectedDate((current) => {
      const currentDay = Number(current.slice(-2));
      const nextMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
      const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate();
      return `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(currentDay, lastDay)).padStart(2, '0')}`;
    });
  }

  function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const start = toAccraIso(startsAt);
      const end = toAccraIso(endsAt);
      if (new Date(start) >= new Date(end)) {
        toast.error('The event end time must be after its start time.');
        return;
      }
      if (eventType === 'class' && !sectionId) {
        toast.error('Select the class section for this timetable entry.');
        return;
      }
      createEvent.mutate({
        title,
        eventType,
        description,
        sectionId: sectionId || undefined,
        startsAt: start,
        endsAt: end,
        location,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enter a valid event date and time.');
    }
  }

  return (
    <section className="academic-page">
      <header className="academic-page-heading">
        <div>
          <span className="eyebrow">Academic workspace</span>
          <h1>Timetable & calendar</h1>
          <p>View class meetings and important academic dates in Africa/Accra time.</p>
        </div>
        <Link href="/classes" className="button button-outline">
          <CalendarDays size={16} aria-hidden="true" />
          Manage classes
        </Link>
      </header>

      {access.error && <p className="field-error" role="alert">Could not check calendar permissions: {access.error.message}</p>}
      {events.error && <p className="field-error" role="alert">Could not load calendar events: {events.error.message}</p>}
      {sections.error && <p className="field-error" role="alert">Could not load your class sections: {sections.error.message}</p>}

      <div className="academic-calendar-layout">
        <section className="academic-calendar-panel" aria-label="Monthly academic calendar">
          <AcademicCalendarGrid
            month={month}
            events={events.data ?? []}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onMonthChange={changeMonth}
          />
        </section>

        <section className="academic-calendar-panel academic-day-panel" aria-labelledby="selected-day-heading">
          <div className="academic-panel-heading">
            <span className="academic-panel-icon"><CalendarDays size={19} aria-hidden="true" /></span>
            <div>
              <span className="eyebrow">Selected date</span>
              <h2 id="selected-day-heading">{selectedDateLabel}</h2>
            </div>
          </div>
          {events.isLoading ? (
            <p className="muted-message">Loading events…</p>
          ) : dayEvents.length ? (
            <ul className="academic-event-list">
              {dayEvents.map((item) => (
                <li key={item.id}>
                  <article className={`academic-event-card event-${item.eventType}`}>
                    <div className="academic-event-card-heading">
                      <span className="academic-event-type">{eventLabels[item.eventType]}</span>
                      {(isAdmin || item.createdBy === auth.data?.user?.id) && (
                        <button
                          className="academic-event-delete"
                          type="button"
                          aria-label={`Remove ${item.title}`}
                          disabled={deleteEvent.isPending}
                          onClick={() => deleteEvent.mutate(item.id)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <h3>{item.title}</h3>
                    {(item.courseCode || item.sectionCode) && (
                      <p>{item.courseCode} · {item.sectionCode}</p>
                    )}
                    <p className="academic-event-meta">
                      <Clock3 size={14} aria-hidden="true" />
                      {formatEventTime(item.startsAt)} – {new Intl.DateTimeFormat(undefined, {
                        timeZone: 'Africa/Accra',
                        timeStyle: 'short',
                      }).format(new Date(item.endsAt))}
                    </p>
                    {item.location && <p className="academic-event-meta"><MapPin size={14} aria-hidden="true" />{item.location}</p>}
                    {item.description && <p className="academic-event-description">{item.description}</p>}
                  </article>
                </li>
              ))}
            </ul>
          ) : (
            <div className="academic-empty-state">
              <CalendarDays size={24} aria-hidden="true" />
              <h3>No events scheduled</h3>
              <p>Class meetings and academic dates will appear here when they are added.</p>
            </div>
          )}
        </section>
      </div>

      {canCreate && (
        <section className="academic-form-panel" aria-labelledby="add-event-heading">
          <div className="academic-panel-heading">
            <span className="academic-panel-icon"><Plus size={19} aria-hidden="true" /></span>
            <div>
              <span className="eyebrow">{isAdmin ? 'Administrator and lecturer' : 'Lecturer'}</span>
              <h2 id="add-event-heading">Add calendar event</h2>
            </div>
          </div>
          <p className="academic-form-note">
            Class events are visible only to students and staff assigned to that section. General academic events are managed by attendance administrators.
          </p>
          <form className="academic-event-form" onSubmit={submitEvent}>
            <label className="field">
              Event title
              <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={140} />
            </label>
            <label className="field">
              Event type
              <select
                value={eventType}
                onChange={(event) => {
                  const nextType = event.target.value as AcademicCalendarEventType;
                  setEventType(nextType);
                  if (nextType !== 'class') setSectionId('');
                }}
              >
                {visibleEventTypes.map((type: AcademicCalendarEventType) => (
                  <option value={type} key={type}>{eventLabels[type]}</option>
                ))}
              </select>
            </label>
            {(eventType === 'class' || (isAdmin && eventType === 'exam')) && (
              <label className="field">
                Class section {eventType === 'class' ? '' : '(optional)'}
                <select
                  value={sectionId}
                  onChange={(event) => setSectionId(event.target.value)}
                  required={eventType === 'class'}
                >
                  <option value="">{eventType === 'class' ? 'Select a section' : 'University-wide event'}</option>
                  {(sections.data ?? []).map((section) => (
                    <option value={section.id} key={section.id}>
                      {section.courseCode} · {section.sectionCode} · {section.termCode}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              Starts (Africa/Accra)
              <input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required />
            </label>
            <label className="field">
              Ends (Africa/Accra)
              <input type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required />
            </label>
            <label className="field">
              Location
              <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={120} />
            </label>
            <label className="field field-wide">
              Description
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={1000} />
            </label>
            <button className="button button-primary academic-event-submit" type="submit" disabled={createEvent.isPending}>
              <Plus size={16} aria-hidden="true" />
              {createEvent.isPending ? 'Adding event…' : 'Add event'}
            </button>
          </form>
        </section>
      )}
    </section>
  );
}
