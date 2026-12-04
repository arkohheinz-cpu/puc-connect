import { ArrowLeft, ArrowUpRight, Eye, FolderKanban, Heart, Users, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useRoute } from 'wouter';
import './ClassProjects.css';

type ProjectClass = 'Level 100' | 'Level 200' | 'Level 300' | 'Level 400' | 'FESAC';

type ClassProject = {
  id: string;
  title: string;
  classLevel: ProjectClass;
  tags: ProjectClass[];
  groupMembers: string[];
  likes: number;
  views: number;
  coverImage: string;
  photos: string[];
  description: string;
  lecturerComment: string;
};

const classFilters: ('All Classes' | ProjectClass)[] = [
  'All Classes',
  'Level 100',
  'Level 200',
  'Level 300',
  'Level 400',
  'FESAC',
];

const projects: ClassProject[] = [
  {
    id: 'pu-circle-attendance-esp32',
    title: 'PU Circle Attendance System with ESP32 Steno Device',
    classLevel: 'Level 200',
    tags: [],
    groupMembers: ['Kofi Mensah', 'Ama Boateng', 'Kwame Owusu'],
    likes: 42,
    views: 286,
    coverImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=80',
    photos: [
      'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1200&q=80',
    ],
    description: 'A classroom attendance solution that combines an ESP32-based Steno device with a web dashboard. The prototype records student check-ins and gives lecturers a live view of attendance activity.',
    lecturerComment: 'A well-considered project that brings embedded systems and practical campus needs together. The team demonstrated strong collaboration and a clear understanding of the attendance workflow.',
  },
  {
    id: 'campus-navigation-app',
    title: 'Campus Navigation App',
    classLevel: 'Level 100',
    tags: [],
    groupMembers: ['Abigail Asare', 'Daniel Tetteh', 'Esi Nyarko'],
    likes: 31,
    views: 194,
    coverImage: 'https://images.unsplash.com/photo-1569336415962-a4bd9f69cd83?auto=format&fit=crop&w=1200&q=80',
    photos: [
      'https://images.unsplash.com/photo-1569336415962-a4bd9f69cd83?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1200&q=80',
    ],
    description: 'A mobile-friendly campus guide that helps students and visitors locate lecture halls, offices, and student services. The prototype focuses on clear directions and a simple, accessible map experience.',
    lecturerComment: 'A thoughtful first-year project with a strong focus on usability. The team identified a common campus challenge and presented a clear path from idea to working prototype.',
  },
  {
    id: 'fesac-event-management',
    title: 'FESAC Event Management System',
    classLevel: 'Level 300',
    tags: ['FESAC'],
    groupMembers: ['Mabel Ofori', 'Samuel Addo', 'Ruth Agyeman', 'Joel Kusi'],
    likes: 37,
    views: 231,
    coverImage: 'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80',
    photos: [
      'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=1200&q=80',
    ],
    description: 'A proposed platform for planning FESAC events, coordinating volunteers, managing registrations, and sharing event updates with the campus community.',
    lecturerComment: 'The proposal demonstrates good understanding of event coordination and stakeholder needs. The next step is to test the registration workflow with a small campus event.',
  },
];

const bestActivityId = 'pu-circle-attendance-esp32';

export default function ClassProjects() {
  const [selectedClass, setSelectedClass] = useState<(typeof classFilters)[number]>('All Classes');
  const bestActivity = projects.find((project) => project.id === bestActivityId) ?? projects[0];
  const filteredProjects = useMemo(
    () => selectedClass === 'All Classes'
      ? projects
      : projects.filter((project) => project.classLevel === selectedClass || project.tags.includes(selectedClass)),
    [selectedClass],
  );

  return (
    <section className="academic-page class-projects-page">
      <header className="academic-page-heading class-projects-heading">
        <div>
          <span className="eyebrow">Learning showcase</span>
          <h1>Class Projects</h1>
          <p>Explore student projects, class activities, and campus initiatives.</p>
          <p className="class-projects-demo-note">Example showcase content. Project uploads, likes, and views are not connected yet.</p>
        </div>
        <Link href="/classes" className="button button-outline">
          <FolderKanban size={16} aria-hidden="true" />
          Browse classes
        </Link>
      </header>

      <section className="class-projects-filters" aria-label="Filter projects by class">
        <span>Show projects</span>
        <div className="class-projects-filter-list" role="group" aria-label="Class filters">
          {classFilters.map((filter) => (
            <button
              key={filter}
              type="button"
              className={`class-projects-filter${selectedClass === filter ? ' is-selected' : ''}`}
              aria-pressed={selectedClass === filter}
              onClick={() => setSelectedClass(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </section>

      {bestActivity && (
        <article className="class-project-feature" aria-labelledby="best-activity-title">
          <div className="class-project-feature-copy">
            <span className="class-project-feature-label">
              <Trophy size={17} aria-hidden="true" />
              Best Activity of the Week
            </span>
            <h2 id="best-activity-title">{bestActivity.title}</h2>
            <p>{bestActivity.classLevel} · {bestActivity.groupMembers.length} group members</p>
            <Link href={`/projects/${bestActivity.id}`} className="button class-project-feature-button">
              View featured project
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <Link
            href={`/projects/${bestActivity.id}`}
            className="class-project-feature-image"
            aria-label={`View featured project: ${bestActivity.title}`}
          >
            <img src={bestActivity.coverImage} alt="" />
          </Link>
        </article>
      )}

      <section className="class-projects-results" aria-labelledby="class-projects-results-heading">
        <div className="class-projects-section-heading">
          <div>
            <span className="eyebrow">{filteredProjects.length} projects</span>
            <h2 id="class-projects-results-heading">
              {selectedClass === 'All Classes' ? 'Project gallery' : `${selectedClass} projects`}
            </h2>
          </div>
        </div>
        {filteredProjects.length ? (
          <div className="class-project-grid">
            {filteredProjects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        ) : (
          <div className="class-project-empty">
            <FolderKanban size={28} aria-hidden="true" />
            <h3>No projects for {selectedClass} yet</h3>
            <p>Projects shared by this class will appear here.</p>
          </div>
        )}
      </section>
    </section>
  );
}

export function ClassProjectDetail() {
  const [, params] = useRoute('/projects/:id');
  const project = projects.find((item) => item.id === params?.id);

  if (!project) {
    return (
      <section className="academic-page class-projects-page">
        <div className="class-project-empty">
          <FolderKanban size={28} aria-hidden="true" />
          <h1>Project not found</h1>
          <p>This project may have been removed or the link may be incorrect.</p>
          <Link href="/projects" className="button button-primary">Back to Class Projects</Link>
        </div>
      </section>
    );
  }

  const videoSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${project.title} project demo`)}`;

  return (
    <article className="academic-page class-projects-page class-project-detail">
      <Link href="/projects" className="class-project-back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        Back to Class Projects
      </Link>

      <header className="class-project-detail-heading">
        <span className="eyebrow">{project.classLevel}{project.tags.includes('FESAC') ? ' · FESAC' : ''}</span>
        <h1>{project.title}</h1>
        <div className="class-project-metrics" aria-label="Project engagement">
          <span><Heart size={16} aria-hidden="true" /> {project.likes} likes</span>
          <span><Eye size={16} aria-hidden="true" /> {project.views} views</span>
        </div>
      </header>

      <div className="class-project-detail-layout">
        <div className="class-project-detail-main">
          <img className="class-project-detail-cover" src={project.coverImage} alt={`${project.title} project`} />
          <section className="class-project-detail-section" aria-labelledby="project-description-heading">
            <h2 id="project-description-heading">Project description</h2>
            <p>{project.description}</p>
          </section>
          <section className="class-project-detail-section" aria-labelledby="project-gallery-heading">
            <h2 id="project-gallery-heading">Project photos</h2>
            <div className="class-project-detail-gallery">
              {project.photos.map((photo, index) => (
                <img key={photo} src={photo} alt={`${project.title}, project photo ${index + 1}`} loading="lazy" />
              ))}
            </div>
          </section>
          <section className="class-project-detail-section class-project-video-section" aria-labelledby="project-video-heading">
            <div>
              <h2 id="project-video-heading">Project video</h2>
              <p>No project-specific demo has been submitted. Search for related video demonstrations.</p>
            </div>
            <a href={videoSearchUrl} target="_blank" rel="noopener noreferrer">
              Find a video
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </section>
        </div>

        <aside className="class-project-detail-sidebar">
          <section className="class-project-detail-section" aria-labelledby="project-team-heading">
            <h2 id="project-team-heading">Group members</h2>
            <ul className="class-project-member-list">
              {project.groupMembers.map((member) => <li key={member}>{member}</li>)}
            </ul>
          </section>
          <section className="class-project-lecturer-comment" aria-labelledby="lecturer-comment-heading">
            <span>Lecturer comment</span>
            <h2 id="lecturer-comment-heading">Project feedback</h2>
            <blockquote>{project.lecturerComment}</blockquote>
          </section>
        </aside>
      </div>
    </article>
  );
}

function ProjectCard({ project }: { project: ClassProject }) {
  return (
    <article className="class-project-card">
      <Link href={`/projects/${project.id}`} className="class-project-card-image">
        <img src={project.coverImage} alt={`${project.title} project`} loading="lazy" />
      </Link>
      <div className="class-project-card-content">
        <span className="class-project-class-label">
          {project.classLevel}{project.tags.includes('FESAC') ? ' · FESAC' : ''}
        </span>
        <h3>{project.title}</h3>
        <div className="class-project-members">
          <Users size={15} aria-hidden="true" />
          <span>{project.groupMembers.join(', ')}</span>
        </div>
        <div className="class-project-card-footer">
          <div className="class-project-card-metrics">
            <span aria-label={`${project.likes} likes`}><Heart size={15} aria-hidden="true" /> {project.likes}</span>
            <span aria-label={`${project.views} views`}><Eye size={15} aria-hidden="true" /> {project.views}</span>
          </div>
          <Link href={`/projects/${project.id}`} className="button button-primary">
            View Project
          </Link>
        </div>
      </div>
    </article>
  );
}
