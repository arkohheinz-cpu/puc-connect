import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Files,
  Globe2,
  Megaphone,
  Eye,
  Trash2,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  createStudyResource,
  deleteStudyResource,
  deleteStudyResourceRecord,
  getAuthSession,
  getStudent,
  getStudyResourceDownloadUrl,
  listResourcePrograms,
  listStudyResources,
  studyResourceFileExists,
  uploadStudyResource,
} from '../api';
import type {
  ResourceAudience,
  StudyResource,
  StudyResourceInput,
  StudyResourceKind,
  StudyResourceUploadInput,
} from '../types';

const MAX_FILE_BYTES = 500 * 1024 * 1024;
const mimeTypes: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

function isStudyResourceKind(value: string): value is StudyResourceKind {
  return value === 'file' || value === 'video' || value === 'announcement';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatResourceDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatFileType(resource: StudyResource): string {
  if (resource.kind === 'announcement') return 'Announcement';
  const extension = resource.fileName?.split('.').pop()?.toUpperCase();
  if (resource.kind === 'video') return extension ? `Video (${extension})` : 'Video';
  return extension || 'File';
}

function videoTimeToSeconds(value: string): number | null {
  const match = /^(\d{1,6}):([0-5]\d):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

function validateStudyFile(file: File, kind: StudyResourceKind): string | null {
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    return 'Files and videos must be larger than 0 bytes and no larger than 500 MB.';
  }
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  const mimeType = mimeTypes[extension];
  if (!mimeType || (kind === 'video') !== mimeType.startsWith('video/')) {
    return kind === 'video'
      ? 'Select an MP4, MOV, or WebM video.'
      : 'Select a PDF, PowerPoint, or Word file.';
  }
  return null;
}

function isMissingStudyResourceFile(error: unknown): boolean {
  return error instanceof Error && /file missing|object not found|saved file path is missing/i.test(error.message);
}

export default function Resources() {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<StudyResourceKind>('file');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [clipStart, setClipStart] = useState('00:00:00');
  const [clipEnd, setClipEnd] = useState('');
  const [uploadProgram, setUploadProgram] = useState('');
  const [filterProgram, setFilterProgram] = useState('');
  const [audience, setAudience] = useState<ResourceAudience>('program');
  const [file, setFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);
  const [videoPreviewError, setVideoPreviewError] = useState<string | null>(null);
  const [videoIsLoading, setVideoIsLoading] = useState(false);
  const resourceDialog = useRef<HTMLDialogElement>(null);
  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: ({ signal }) => getAuthSession(signal),
  });
  const studentId = auth.data?.user?.studentId;
  const isAdmin = auth.data?.user?.role === 'admin' || auth.data?.user?.role === 'super_admin';
  const canCreateAnnouncements = isAdmin;
  const canUploadFiles = isAdmin;
  const profile = useQuery({
    queryKey: ['student', studentId],
    queryFn: () => {
      if (studentId == null) throw new Error('Your student profile is not set up.');
      return getStudent(studentId);
    },
    enabled: studentId != null,
  });
  useEffect(() => {
    if (isAdmin && !studentId && kind !== 'announcement') setKind('announcement');
    if (!isAdmin && kind === 'announcement') setKind('file');
  }, [isAdmin, studentId, kind]);
  const programs = useQuery({
    queryKey: ['resource-programs'],
    queryFn: listResourcePrograms,
  });
  const resources = useQuery({
    queryKey: ['study-resources', filterProgram],
    queryFn: () => listStudyResources(filterProgram || undefined),
  });
  const upload = useMutation({
    mutationFn: async (input: {
      title: string;
      program: string;
      audience: ResourceAudience;
      kind: StudyResourceKind;
      announcementBody: string;
      clipStart: string;
      clipEnd: string;
      file: File | null;
    }) => {
      if (input.kind === 'announcement') {
        const payload: StudyResourceInput = {
          title: input.title,
          program: input.program,
          audience: input.audience,
          kind: 'announcement',
          announcementBody: input.announcementBody,
        };
        return createStudyResource(payload);
      }
      if (!input.file) throw new Error('Select a file to upload.');
      const fileError = validateStudyFile(input.file, input.kind);
      if (fileError) throw new Error(fileError);
      const startSeconds = input.kind === 'video' ? videoTimeToSeconds(input.clipStart) : 0;
      const endSeconds = input.kind === 'video' && input.clipEnd
        ? videoTimeToSeconds(input.clipEnd)
        : null;
      if (startSeconds === null || (input.clipEnd && endSeconds === null)) {
        throw new Error('Enter video times in HH:MM:SS format.');
      }
      if (endSeconds !== null && endSeconds <= startSeconds) {
        throw new Error('Clip end time must be after the start time.');
      }
      const extension = input.file.name.slice(input.file.name.lastIndexOf('.')).toLowerCase();
      const mimeType = mimeTypes[extension];
      if (!mimeType) throw new Error('Select a supported file type.');
      const payload: StudyResourceUploadInput = {
        title: input.title,
        program: input.program,
        audience: input.audience,
        fileName: input.file.name,
        mimeType,
        ...(input.kind === 'video'
          ? { clipStart: input.clipStart, ...(input.clipEnd ? { clipEnd: input.clipEnd } : {}) }
          : {}),
      };
      return uploadStudyResource(payload, input.file);
    },
    onSuccess: async (resource) => {
      toast.success(resource.kind === 'announcement' ? 'Announcement created.' : 'Study resource uploaded.');
      setTitle('');
      setAnnouncementBody('');
      setFile(null);
      setClipStart('00:00:00');
      setClipEnd('');
      if (fileInput.current) fileInput.current.value = '';
      await queryClient.invalidateQueries({ queryKey: ['study-resources'] });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to upload study resource.');
    },
  });
  const remove = useMutation({
    mutationFn: deleteStudyResource,
    onSuccess: async (_data, id) => {
      toast.success('Resource removed.');
      if (selectedResourceId === id) resourceDialog.current?.close();
      await queryClient.invalidateQueries({ queryKey: ['study-resources'] });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to delete study resource.');
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['study-resources'] });
    },
  });
  const removeMissing = useMutation({
    mutationFn: deleteStudyResourceRecord,
    onSuccess: async (_data, id) => {
      toast.success('Resource record removed.');
      if (selectedResourceId === id) resourceDialog.current?.close();
      await queryClient.invalidateQueries({ queryKey: ['study-resources'] });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to delete study resource.');
    },
  });

  useEffect(() => {
    if (profile.data?.program && !uploadProgram) {
      setUploadProgram(profile.data.program);
    }
  }, [profile.data?.program, uploadProgram]);

  const fileResources = resources.data?.filter((resource) => resource.kind !== 'announcement') ?? [];
  const fileUrlQueries = useQueries({
    queries: fileResources.map((resource) => ({
      queryKey: ['study-resource-urls', resource.id, resource.filePath],
      queryFn: async () => {
        if (!resource.filePath) throw new Error('The saved file path is missing.');
        if (!(await studyResourceFileExists(resource.filePath))) {
          throw new Error('File missing, please re-upload.');
        }
        try {
          const [previewUrl, downloadUrl] = await Promise.all([
            getStudyResourceDownloadUrl(resource.filePath),
            getStudyResourceDownloadUrl(resource.filePath, true),
          ]);
          return { previewUrl, downloadUrl };
        } catch (error) {
          if (error instanceof Error && /object not found/i.test(error.message)) {
            throw new Error('File missing, please re-upload.');
          }
          throw error;
        }
      },
      staleTime: 50 * 60 * 1000,
    })),
  });
  const fileUrlQueriesById = new Map(
    fileResources.map((resource, index) => [resource.id, fileUrlQueries[index]]),
  );
  const selectedResource = resources.data?.find((resource) => resource.id === selectedResourceId);
  const selectedResourceQuery = selectedResource && selectedResource.kind !== 'announcement'
    ? fileUrlQueriesById.get(selectedResource.id)
    : undefined;
  const selectedResourceUrls = selectedResourceQuery?.data;

  useEffect(() => {
    const dialog = resourceDialog.current;
    if (!dialog) return;
    if (selectedResourceId !== null && !dialog.open) dialog.showModal();
    if (selectedResourceId === null && dialog.open) dialog.close();
  }, [selectedResourceId]);

  function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (kind !== 'announcement' && !file) {
      toast.error('Select a file to upload.');
      return;
    }
    upload.mutate({
      title: title.trim(),
      program: uploadProgram,
      audience,
      kind,
      announcementBody: announcementBody.trim(),
      clipStart,
      clipEnd,
      file,
    });
  }

  function removeResource(id: string, fileMissing = false) {
    if (!window.confirm('Are you sure you want to delete this resource?')) return;
    if (fileMissing) {
      removeMissing.mutate(id);
      return;
    }
    remove.mutate(id);
  }

  function openResourcePreview(id: string) {
    setVideoPreviewError(null);
    setVideoIsLoading(
      resources.data?.find((resource) => resource.id === id)?.kind === 'video',
    );
    setSelectedResourceId(id);
  }

  const selectedFileError = file ? validateStudyFile(file, kind) : null;

  return (
    <section className="content-section resources-section">
      <div className="page-heading">
        <span className="eyebrow">Academic Portal</span>
        <h1>Study Resources</h1>
        <p>Access and manage course materials and academic announcements.</p>
      </div>

      <div className="resource-layout">
        {!isAdmin ? (
          <div className="resource-upload resource-prerequisite form-card">
            <h2>Browse study resources</h2>
            <p>Students can view resources and announcements. Content publishing is limited to administrators.</p>
          </div>
        ) : (
        <form className="resource-upload form-card" onSubmit={submitUpload}>
          <div className="resource-panel-heading">
            <Upload size={19} aria-hidden="true" />
            <div>
              <h2>{canUploadFiles ? 'Add Study Resource' : 'Publish Announcement'}</h2>
              <p>
                {canUploadFiles
                  ? canCreateAnnouncements
                    ? 'Upload files and videos up to 500 MB, or publish announcements.'
                    : 'Upload files and videos up to 500 MB.'
                  : 'Publish an official announcement for a selected program or all students.'}
              </p>
            </div>
          </div>
          <label className="field">
            Resource Type
            <select
              value={kind}
              onChange={(event) => {
                const nextKind = event.target.value;
                if (!isStudyResourceKind(nextKind)) return;
                setKind(nextKind);
                setFile(null);
                if (fileInput.current) fileInput.current.value = '';
              }}
              disabled={upload.isPending}
            >
              {canUploadFiles && <option value="file">File or slides</option>}
              {canUploadFiles && <option value="video">Video</option>}
              {canCreateAnnouncements && <option value="announcement">Announcement</option>}
            </select>
          </label>
          <label className="field">
            Title
            <input
              maxLength={120}
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Introduction to Biology - Week 2"
            />
          </label>
          <label className="field">
            Program
            <select
              required
              value={uploadProgram}
              onChange={(event) => setUploadProgram(event.target.value)}
              disabled={programs.isLoading || !programs.data?.length}
            >
              <option value="" disabled>Select a program</option>
              {(programs.data ?? []).map((program) => (
                <option key={program} value={program}>{program}</option>
              ))}
            </select>
            <span className="field-hint">
              {audience === 'all'
                ? 'Available to all students; the program supports browsing.'
                : 'Available to students in the selected program.'}
            </span>
          </label>
          <fieldset className="resource-audience">
            <legend>Access Scope</legend>
            <label>
              <input
                type="radio"
                name="audience"
                value="program"
                checked={audience === 'program'}
                onChange={() => setAudience('program')}
              />
              <Users size={17} aria-hidden="true" />
              <span><strong>Selected Program</strong><small>Available to students in the selected program</small></span>
            </label>
            <label>
              <input
                type="radio"
                name="audience"
                value="all"
                checked={audience === 'all'}
                onChange={() => setAudience('all')}
              />
              <Globe2 size={17} aria-hidden="true" />
              <span><strong>All Students</strong><small>Available to all signed-in students</small></span>
            </label>
          </fieldset>
          {kind === 'announcement' ? (
            <label className="field">
              Announcement Details
              <textarea
                maxLength={5000}
                required
                rows={5}
                value={announcementBody}
                onChange={(event) => setAnnouncementBody(event.target.value)}
                placeholder="Enter the announcement for the selected audience."
              />
              <span className="field-hint">Maximum 5,000 characters.</span>
            </label>
          ) : (
            <div className="field">
              <span>{kind === 'video' ? 'Video file *' : 'File or slides *'}</span>
              <div
                className={`resource-file-picker${isDraggingFile ? ' is-dragging' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={(event) => {
                  const nextTarget = event.relatedTarget;
                  if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
                    setIsDraggingFile(false);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDraggingFile(false);
                  setFile(event.dataTransfer.files[0] ?? null);
                }}
              >
                <Upload size={20} aria-hidden="true" />
                <div>
                  <label htmlFor="resource-file">
                    {file ? file.name : 'Select a file or drag it to this area'}
                  </label>
                  <span>{file ? formatFileSize(file.size) : 'No file selected'}</span>
                  <input
                    ref={fileInput}
                    id="resource-file"
                    type="file"
                    accept={kind === 'video' ? '.mp4,.mov,.webm' : '.pdf,.ppt,.pptx,.doc,.docx'}
                    aria-required="true"
                    aria-invalid={Boolean(selectedFileError)}
                    disabled={upload.isPending}
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
              <span className="field-hint">
                {kind === 'video'
                  ? 'Accepted formats: MP4, MOV, or WebM. Maximum size: 500 MB.'
                  : 'Accepted formats: PDF, PowerPoint, or Word. Maximum size: 500 MB.'}
              </span>
              {selectedFileError && <span className="field-error" role="alert">{selectedFileError}</span>}
            </div>
          )}
          {kind === 'video' && (
            <div className="video-time-fields">
              <label className="field">
                Clip Start (HH:MM:SS)
                <input
                  type="text"
                  pattern="[0-9]{1,6}:[0-5][0-9]:[0-5][0-9]"
                  required
                  value={clipStart}
                  onChange={(event) => setClipStart(event.target.value)}
                  placeholder="00:00:00"
                />
              </label>
              <label className="field">
                Clip End (Optional)
                <input
                  type="text"
                  pattern="[0-9]{1,6}:[0-5][0-9]:[0-5][0-9]"
                  value={clipEnd}
                  onChange={(event) => setClipEnd(event.target.value)}
                  placeholder="HH:MM:SS"
                />
              </label>
              <p className="field-hint">
                Video previews use the specified start and end times. Downloads include the full video.
              </p>
            </div>
          )}
          {upload.isPending && kind !== 'announcement' && (
            <div className="upload-progress">
              <progress aria-label="Upload in progress" />
              <span>Uploading {file?.name ?? 'file'}…</span>
            </div>
          )}
          {programs.error && <p className="field-error" role="alert">Unable to load programs: {programs.error.message}</p>}
          <button
            className="button button-primary resource-submit"
            type="submit"
            disabled={upload.isPending || !uploadProgram || Boolean(selectedFileError)}
          >
            <Upload size={16} aria-hidden="true" />
            {upload.isPending
              ? 'Submitting…'
              : kind === 'announcement'
                ? 'Create Announcement'
                : kind === 'video'
                  ? 'Upload Video'
                  : 'Upload File'}
          </button>
        </form>
        )}

        <div className="resource-list-panel">
          <div className="resource-list-heading">
            <div>
              <span className="eyebrow">Resource Library</span>
              <h2>Study Resources</h2>
            </div>
            <label>
              <span className="sr-only">Filter study resources by program</span>
              <select value={filterProgram} onChange={(event) => setFilterProgram(event.target.value)}>
                <option value="">All Programs</option>
                {(programs.data ?? []).map((program) => (
                  <option key={program} value={program}>{program}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="resource-list-hint">
            Resources are available according to their assigned program and access scope.
          </p>
          {resources.isLoading ? (
            <p className="muted-message" role="status">Loading study resources…</p>
          ) : resources.error ? (
            <div className="empty-state"><p className="field-error" role="alert">Unable to load study resources: {resources.error.message}</p></div>
          ) : resources.data?.length ? (
            <div className="resource-table-wrap">
              <table className="resource-table">
                <thead>
                  <tr>
                    <th scope="col">Thumbnail</th>
                    <th scope="col">Title</th>
                    <th scope="col">Subject</th>
                    <th scope="col">File Type</th>
                    <th scope="col">Size</th>
                    <th scope="col">Date</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {resources.data.map((resource) => {
                    const fileUrlQuery = fileUrlQueriesById.get(resource.id);
                    const missingFile = Boolean(
                      fileUrlQuery?.isError && isMissingStudyResourceFile(fileUrlQuery.error),
                    );
                    const ResourceIcon = resource.kind === 'announcement'
                      ? Megaphone
                      : resource.kind === 'video'
                        ? Video
                        : Files;
                    return (
                      <tr key={resource.id}>
                        <td>
                          <div className="resource-thumbnail" aria-hidden="true">
                            <ResourceIcon size={20} />
                          </div>
                        </td>
                        <td className="resource-title-cell">
                          <strong>{resource.title}</strong>
                          <span>Uploaded by {resource.uploaderName}</span>
                          {fileUrlQuery?.isError && (
                            <span className="resource-row-error" role="alert">
                              {fileUrlQuery.error.message}
                            </span>
                          )}
                        </td>
                        <td>{resource.subject || resource.program || '—'}</td>
                        <td>{formatFileType(resource)}</td>
                        <td>{resource.kind === 'announcement' ? '—' : formatFileSize(resource.fileSize)}</td>
                        <td>{formatResourceDate(resource.uploadedAt)}</td>
                        <td>
                          <div className="resource-table-actions">
                            <button
                              className="button button-outline"
                              type="button"
                              onClick={() => openResourcePreview(resource.id)}
                            >
                              <Eye size={15} aria-hidden="true" />
                              Preview Resource
                            </button>
                            {isAdmin && (
                              <button
                                className="button button-quiet resource-table-delete"
                                type="button"
                                disabled={remove.isPending || removeMissing.isPending}
                                onClick={() => removeResource(resource.id, missingFile)}
                              >
                                <Trash2 size={15} aria-hidden="true" />
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <Files size={28} aria-hidden="true" />
              <h2>No Study Resources Available</h2>
              <p>Study materials and announcements will appear here when available.</p>
            </div>
          )}
        </div>
      </div>
      <dialog
        className="resource-details-dialog"
        ref={resourceDialog}
        aria-labelledby="resource-details-title"
        onClose={() => setSelectedResourceId(null)}
      >
        {selectedResource && (
          <div className="resource-details">
            <header className="resource-school-header">
              <img src="/pentecost-university-logo.jpg" alt="Pentecost University" />
              <div>
                <strong>Pentecost University</strong>
                <span>Student Portal · Study Resources</span>
              </div>
            </header>
            <div className="resource-details-heading">
              <span className="eyebrow">Study Resource</span>
              <h2 id="resource-details-title">Resource Details</h2>
            </div>
            <dl className="resource-details-grid">
              <div>
                <dt>Title</dt>
                <dd>{selectedResource.title}</dd>
              </div>
              <div>
                <dt>Subject</dt>
                <dd>{selectedResource.subject || selectedResource.program || 'Not specified'}</dd>
              </div>
              <div>
                <dt>Class / Level</dt>
                <dd>{selectedResource.classLevel || 'Not specified'}</dd>
              </div>
              <div>
                <dt>Program</dt>
                <dd>{selectedResource.program || 'Not specified'}</dd>
              </div>
              <div>
                <dt>Uploaded by</dt>
                <dd>{selectedResource.uploaderName}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatResourceDate(selectedResource.uploadedAt)}</dd>
              </div>
              <div>
                <dt>Access Scope</dt>
                <dd>{selectedResource.audience === 'all' ? 'All Students' : 'Selected Program'}</dd>
              </div>
              <div className="resource-description-field">
                <dt>Description</dt>
                <dd>{selectedResource.description || 'No description provided.'}</dd>
              </div>
            </dl>

            {selectedResource.kind !== 'announcement' && (
              <div className="resource-preview-area">
                {selectedResourceQuery?.isError ? (
                  <p className="field-error" role="alert">
                    {selectedResourceQuery.error.message}
                  </p>
                ) : !selectedResourceUrls ? (
                  <p className="muted-message" role="status">Preparing resource preview…</p>
                ) : videoPreviewError ? (
                  <p className="field-error" role="alert">{videoPreviewError}</p>
                ) : selectedResource.kind === 'video' ? (
                  <>
                    <video
                      className="resource-video"
                      controls
                      autoPlay
                      preload="metadata"
                      src={selectedResourceUrls.previewUrl}
                      aria-label={selectedResource.title}
                      onCanPlay={() => setVideoIsLoading(false)}
                      onError={() => {
                        setVideoIsLoading(false);
                        setVideoPreviewError(
                          'The video preview could not be loaded. Use Download to access the file.',
                        );
                      }}
                      onLoadedMetadata={(event) => {
                        const start = selectedResource.clipStartSeconds ?? 0;
                        event.currentTarget.currentTime = Math.min(start, event.currentTarget.duration);
                      }}
                      onTimeUpdate={(event) => {
                        const player = event.currentTarget;
                        const start = selectedResource.clipStartSeconds ?? 0;
                        if (player.currentTime < start) {
                          player.currentTime = start;
                          return;
                        }
                        if (
                          selectedResource.clipEndSeconds !== null &&
                          player.currentTime >= selectedResource.clipEndSeconds
                        ) {
                          player.currentTime = selectedResource.clipEndSeconds;
                          player.pause();
                        }
                      }}
                    />
                    {videoIsLoading && (
                      <p className="muted-message" role="status">Loading video…</p>
                    )}
                  </>
                ) : (
                  selectedResource.mimeType === 'application/pdf' ||
                  selectedResource.fileName?.toLowerCase().endsWith('.pdf')
                ) ? (
                  <iframe
                    className="resource-document-preview"
                    title={`${selectedResource.title} preview`}
                    src={selectedResourceUrls.previewUrl}
                  />
                ) : (
                  <p className="muted-message" role="status">
                    Preview is not available for this file type. Download the resource to view it.
                  </p>
                )}
              </div>
            )}

            <footer className="resource-details-actions">
              {selectedResourceUrls && selectedResource.kind !== 'announcement' && (
                <a className="button button-outline" href={selectedResourceUrls.downloadUrl}>
                  <Download size={16} aria-hidden="true" />
                  Download
                </a>
              )}
              <button
                className="button button-outline"
                type="button"
                onClick={() => resourceDialog.current?.close()}
              >
                Close
              </button>
              {isAdmin && (
                <button
                  className="button button-danger"
                  type="button"
                  disabled={remove.isPending || removeMissing.isPending}
                  onClick={() => removeResource(
                    selectedResource.id,
                    Boolean(
                      selectedResourceQuery?.isError &&
                      isMissingStudyResourceFile(selectedResourceQuery.error),
                    ),
                  )}
                >
                  Delete
                </button>
              )}
            </footer>
          </div>
        )}
      </dialog>
    </section>
  );
}
