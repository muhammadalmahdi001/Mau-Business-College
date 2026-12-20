/** Every string a design-system component can show by itself. The app injects translations through DesignProvider. */
export interface Labels {
  close: string;
  cancel: string;
  confirm: string;
  dismiss: string;
  loading: string;
  required: string;
  optional: string;
  search: string;
  searchPlaceholder: string;
  noResults: string;
  clear: string;
  remove: string;
  moreActions: string;
  openMenu: string;
  skipToContent: string;
  mainNavigation: string;
  mobileNavigation: string;
  breadcrumb: string;
  collapseNav: string;
  expandNav: string;
  notifications: string;
  notificationsEmpty: string;
  markAllRead: string;
  unread: string;
  help: string;
  userMenu: string;
  signOut: string;
  workspace: string;
  theme: string;
  themeLight: string;
  themeDark: string;
  themeSystem: string;
  language: string;
  addEvidence: string;
  takePhoto: string;
  dropFiles: string;
  chooseFiles: string;
  orDragHere: string;
  removeFile: string;
  fileTooBig: string;
  fileTypeNotAllowed: string;
  tooManyFiles: string;
  previewOf: string;
  step: string;
  stepOf: string;
  stepDone: string;
  stepCurrent: string;
  stepTodo: string;
  back: string;
  next: string;
  previous: string;
  nextPage: string;
  page: string;
  of: string;
  rows: string;
  rowsSelected: string;
  selectRow: string;
  selectAllRows: string;
  clearSelection: string;
  sortedAscending: string;
  sortedDescending: string;
  sortBy: string;
  total: string;
  showing: string;
  retry: string;
  copyReference: string;
  referenceCopied: string;
  reference: string;
  whatHappened: string;
  whatToDo: string;
  online: string;
  offline: string;
  syncing: string;
  synced: string;
  waitingToSend: string;
  syncFailed: string;
  statusCovered: string;
  statusWaiting: string;
  statusMissing: string;
  statusProvisional: string;
  statusReturned: string;
  statusInfo: string;
  statusDraft: string;
  statusAccepted: string;
  statusSubmitted: string;
  statusNeutral: string;
  evidenceImage: string;
  evidenceVideo: string;
  evidenceAudio: string;
  evidenceDocument: string;
  confidence: string;
  confidenceLow: string;
  confidenceHigh: string;
  charactersLeft: string;
  charactersOver: string;
  criteriaMatrix: string;
  unit: string;
  criterion: string;
  status: string;
  tableAlternative: string;
  chartTable: string;
  today: string;
  yesterday: string;
  tomorrow: string;
  commandPalette: string;
  commandPaletteHint: string;
  pauseNotifications: string;
  expand: string;
  collapse: string;
  yes: string;
  no: string;
  select: string;
  selected: string;
  choose: string;
  add: string;
  selectedCount: string;
  noOptions: string;
  installedAt: string;
}

export const DEFAULT_LABELS: Labels = {
  close: "Close",
  cancel: "Cancel",
  confirm: "Confirm",
  dismiss: "Dismiss",
  loading: "Loading",
  required: "required",
  optional: "optional",
  search: "Search",
  searchPlaceholder: "Search",
  noResults: "Nothing matches that search.",
  clear: "Clear",
  remove: "Remove",
  moreActions: "More actions",
  openMenu: "Open menu",
  skipToContent: "Skip to content",
  mainNavigation: "Main",
  mobileNavigation: "Main",
  breadcrumb: "Breadcrumb",
  collapseNav: "Collapse menu",
  expandNav: "Expand menu",
  notifications: "Notifications",
  notificationsEmpty: "You are all caught up.",
  markAllRead: "Mark all as read",
  unread: "unread",
  help: "Help",
  userMenu: "Account menu",
  signOut: "Sign out",
  workspace: "Workspace",
  theme: "Appearance",
  themeLight: "Light",
  themeDark: "Dark",
  themeSystem: "Match my device",
  language: "Language",
  addEvidence: "Add evidence",
  takePhoto: "Take a photo",
  dropFiles: "Drop files here",
  chooseFiles: "Choose files",
  orDragHere: "or drag them here",
  removeFile: "Remove file",
  fileTooBig: "is too large. The limit is",
  fileTypeNotAllowed: "is not a file type we accept.",
  tooManyFiles: "You can add up to",
  previewOf: "Preview of",
  step: "Step",
  stepOf: "of",
  stepDone: "done",
  stepCurrent: "current step",
  stepTodo: "not started",
  back: "Back",
  next: "Next",
  previous: "Previous",
  nextPage: "Next",
  page: "Page",
  of: "of",
  rows: "rows",
  rowsSelected: "selected",
  selectRow: "Select row",
  selectAllRows: "Select all rows",
  clearSelection: "Clear selection",
  sortedAscending: "sorted ascending",
  sortedDescending: "sorted descending",
  sortBy: "Sort by",
  total: "Total",
  showing: "Showing",
  retry: "Try again",
  copyReference: "Copy reference",
  referenceCopied: "Reference copied",
  reference: "Reference",
  whatHappened: "What happened",
  whatToDo: "What to do",
  online: "Online",
  offline: "Offline",
  syncing: "Sending…",
  synced: "All sent",
  waitingToSend: "waiting to send",
  syncFailed: "Could not send",
  statusCovered: "Covered",
  statusWaiting: "Waiting for review",
  statusMissing: "Missing",
  statusProvisional: "Provisional",
  statusReturned: "Returned",
  statusInfo: "Note",
  statusDraft: "Draft",
  statusAccepted: "Accepted",
  statusSubmitted: "Submitted",
  statusNeutral: "Not started",
  evidenceImage: "Photo",
  evidenceVideo: "Video",
  evidenceAudio: "Audio",
  evidenceDocument: "Document",
  confidence: "How confident are you?",
  confidenceLow: "Not confident",
  confidenceHigh: "Very confident",
  charactersLeft: "characters left",
  charactersOver: "characters over",
  criteriaMatrix: "Coverage by criterion",
  unit: "Unit",
  criterion: "Criterion",
  status: "Status",
  tableAlternative: "Show as table",
  chartTable: "Data table",
  today: "Today",
  yesterday: "Yesterday",
  tomorrow: "Tomorrow",
  commandPalette: "Search and jump to",
  commandPaletteHint: "Type to search. Use the arrow keys to choose, Enter to open.",
  pauseNotifications: "Pause",
  expand: "Expand",
  collapse: "Collapse",
  yes: "Yes",
  no: "No",
  select: "Select",
  selected: "selected",
  choose: "Choose",
  add: "Add",
  selectedCount: "selected",
  noOptions: "No options available.",
  installedAt: "",
};
