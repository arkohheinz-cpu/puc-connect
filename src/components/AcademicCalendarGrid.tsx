import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { AcademicCalendarEvent } from '../types';

const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function calendarMonthRange(month: Date): { from: string; to: string } {
  const firstDay = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
  return { from: firstDay.toISOString(), to: nextMonth.toISOString() };
}

export function calendarDateKey(value: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(typeof value === 'string' ? new Date(value) : value);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  return `${year}-${month}-${day}`;
}

export function calendarMonthStart(value: Date = new Date()): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1));
}

export function AcademicCalendarGrid({
  month,
  events,
  selectedDate,
  onSelectDate,
  onMonthChange,
  compact = false,
}: {
  month: Date;
  events: AcademicCalendarEvent[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onMonthChange: (offset: number) => void;
  compact?: boolean;
}) {
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const eventDates = new Set(events.map((event) => calendarDateKey(event.startsAt)));
  const today = calendarDateKey(new Date());
  const label = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(month);

  return (
    <div className={`academic-calendar${compact ? ' is-compact' : ''}`}>
      <div className="academic-calendar-heading">
        <h2>{label}</h2>
        <div>
          <button type="button" aria-label="Previous month" onClick={() => onMonthChange(-1)}>
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next month" onClick={() => onMonthChange(1)}>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="academic-calendar-weekdays" aria-hidden="true">
        {weekdays.map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="academic-calendar-days">
        {Array.from({ length: firstWeekday }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const date = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const hasEvents = eventDates.has(date);
          return (
            <button
              key={date}
              type="button"
              className={[
                date === today ? 'is-today' : '',
                date === selectedDate ? 'is-selected' : '',
                hasEvents ? 'has-events' : '',
              ].filter(Boolean).join(' ')}
              aria-label={`${date}${hasEvents ? ', events scheduled' : ''}`}
              aria-pressed={date === selectedDate}
              onClick={() => onSelectDate(date)}
            >
              <span>{day}</span>
              {hasEvents && <i aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
