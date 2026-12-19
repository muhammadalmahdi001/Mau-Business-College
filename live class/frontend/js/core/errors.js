// Plain-language errors. The brand voice rule: say what happened and what to do next,
// never show a status code or a raw machine word to a learner.

const KNOWN = {
  unauthenticated: 'Your sign-in has ended. Sign in again to continue.',
  invalid_credentials: 'That ID and password do not match. Check both and try again.',
  mfa_code_required: 'Enter the 6-digit code from your authenticator app.',
  mfa_code_invalid: 'That code is not right. Wait for the next code and try again.',
  identity_inactive: 'This account is switched off. Ask your administrator to turn it back on.',
  forbidden: 'You do not have permission to do that in this class.',
  rate_limited: 'That was too fast. Wait a few seconds and try again.',
  session_not_found: 'We could not find that class. It may have been cancelled or moved.',
  class_not_found: 'We could not find that class series.',
  material_not_found: 'That file is no longer in this class.',
  recording_not_found: 'That recording does not exist.',
  recording_not_available: 'This recording is not ready to watch yet.',
  replay_not_available: 'The replay for this class is not available to you.',
  session_full: 'The class is full. You can join the waiting list.',
  large_class_needs_media_server:
    'A class of more than 21 needs the media server, and it is not set up. Ask the administrator.',
  broadcast_not_enabled: 'Streaming a class is not turned on for this college. Ask the administrator.',
  broadcast_needs_stream: 'Paste the YouTube live link for this class, or choose another way to run it.',
  captioner_active: 'Someone else is already making captions for this class.',
  no_seat: 'You no longer hold the captioner seat.',
  too_many_caption_lines: 'Captions are coming too fast. Wait a moment.',
  schedule_conflict: 'That time clashes with another class. Pick a different slot.',
  quiz_not_open: 'This quiz is not open.',
  poll_not_open: 'This poll is not open any more.',
  already_submitted: 'You have already sent your answer.',
  deadline_passed: 'The time for this has passed. Your saved answers were used.',
  invalid_transition: 'That cannot be done while the class is in this state.',
  class_not_live: 'The class has not started yet.',
  class_not_ended: 'The class has not ended yet.',
  session_not_ended: 'The class has not ended yet.',
  class_already_started: 'The class has already started.',
  cannot_reschedule_now: 'A class cannot be moved this close to its start or after it began.',
  cannot_cancel_started_session: 'A class that has started cannot be cancelled. End it instead.',
  not_started: 'The class has not started yet.',
  recording_notice_ack_required: 'Read the recording notice and tick the box to join.',
  recording_disabled_by_policy: 'Recording is switched off for this class.',
  already_recording: 'A recording is already running.',
  not_recording: 'No recording is running.',
  another_share_active: 'Someone else is already sharing their screen.',
  another_device_active: 'You are signed in to this class on another device.',
  screen_share_not_permitted: 'Screen sharing is not allowed for you right now. Ask the trainer.',
  audio_publish_not_permitted: 'Your microphone is locked by the trainer.',
  video_publish_not_permitted: 'Your camera is locked by the trainer.',
  whiteboard_not_permitted: 'Only the trainer can draw on the whiteboard right now.',
  private_chat_disabled: 'Private messages are switched off in this class.',
  students_may_only_message_staff: 'You can send private messages to trainers only.',
  results_not_released: 'The trainer has not released these results yet.',
  file_too_large: 'That file is too large. Choose a smaller file.',
  file_type_not_allowed: 'That type of file cannot be uploaded to a class.',
  file_content_does_not_match_type: 'The file contents do not match its name. Export it again and retry.',
  file_rejected_by_scan: 'The file was rejected by the safety check.',
  only_pdf_and_images_can_be_presented:
    'Only PDFs and images can be shown to the class. Convert slides to pages first.',
  webvtt_required: 'Captions must be a WebVTT (.vtt) file.',
  link_expired: 'That link has expired. Open it again from the class page.',
  link_invalid: 'That link is not valid.',
  invite_expired: 'That invitation has expired.',
  invite_already_used: 'That invitation has already been used.',
  display_name_taken: 'Someone in the class already uses that name. Add your last initial.',
  version_conflict: 'Someone else changed this at the same time. Reload and try again.',
  dispute_already_open: 'You already have an open dispute for this class.',
  cannot_approve_own_submission: 'You cannot approve your own request. Ask another approver.',
  cannot_approve_own_request: 'You cannot approve your own request. Ask another approver.',
  cannot_suspend_lead_or_admin: 'The lead trainer and administrators cannot be suspended.',
  cannot_remove_lead_or_admin: 'The lead trainer and administrators cannot be removed.',
  suspended: 'You are suspended from this class for now.',
  removed_reentry_not_permitted: 'You were removed from this class and cannot come back.',
  admission_rejected: 'The trainer did not admit you to this class.',
  not_assigned_to_cohort: 'You are not on the list for this class. Check with your administrator.',
  trainer_not_assigned_to_cohort: 'You are not assigned to this cohort.',
  user_in_multiple_rooms: 'You are already in another live class.',
  nothing_to_review: 'There is nothing to review.',
  no_captions: 'There are no captions for this recording yet.',
  domain_not_approved: 'Links must point to an approved library website.',
  disk_space_critical:
    'The server is almost out of storage, so new recordings are paused. Tell an administrator.',
  stream_failed: 'The live connection dropped. We are reconnecting.',
  network: 'We could not reach the server. Check your connection; we will keep trying.',
  timeout: 'The server took too long to answer. Try again in a moment.',
  internal_error:
    'Something went wrong on our side. Try again; if it keeps happening, tell your administrator.',
  request_failed: 'That did not work. Try again.',
  download_failed: 'The download did not start. Try again.',
};

export function plainError(err) {
  if (!err) return KNOWN.request_failed;
  const code = typeof err === 'string' ? err : err.message;
  if (KNOWN[code]) return KNOWN[code];
  if (err.status >= 500) return KNOWN.internal_error;
  if (/^[a-z]+(_[a-z0-9]+)+$/.test(code || ''))
    return code.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) + '.';
  return code || KNOWN.request_failed;
}

export function reasonOf(err) {
  return err?.data?.reason || err?.data?.detail || null;
}

// Which field a validation error points at, when the server says (data.field or data.fields).
export function fieldErrors(err) {
  const d = err?.data || {};
  if (d.fields && typeof d.fields === 'object') return d.fields;
  if (d.field) return { [d.field]: plainError(err) };
  return {};
}

export const isNetwork = err => !!err && !err.status;
export const isAuthLost = err => !!err && err.status === 401 && err.message === 'unauthenticated';
