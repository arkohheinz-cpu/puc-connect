import { Pencil, Trash2 } from 'lucide-react';
import { Link } from 'wouter';
import type { Student } from '../types';

export function StudentCard({
  student,
  onDelete,
  deleting = false,
}: {
  student: Student;
  onDelete?: (id: Student['id']) => void;
  deleting?: boolean;
}) {
  const initials = student.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <article className="student-card">
      <Link href={`/profile/${student.id}`} className="student-card-link">
        {student.photoUrl ? (
          <img
            className="student-card-photo"
            src={student.photoUrl}
            alt={`${student.name}'s profile`}
          />
        ) : (
          <div className="student-card-placeholder" aria-hidden="true">
            {initials}
          </div>
        )}
        <div className="student-card-body">
          <h3>{student.name}</h3>
          <p>{student.program}</p>
          <div className="card-tags">
            <span>{student.department}</span>
            <span>{student.year}</span>
          </div>
        </div>
      </Link>
      {student.isOwnedByCurrentUser && onDelete && (
        <div className="student-card-actions" aria-label="Your profile actions">
          <Link href={`/edit/${student.id}`} className="button button-outline">
            <Pencil size={15} aria-hidden="true" />
            Edit
          </Link>
          <button
            className="button button-danger"
            type="button"
            disabled={deleting}
            onClick={() => onDelete(student.id)}
          >
            <Trash2 size={15} aria-hidden="true" />
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      )}
    </article>
  );
}
