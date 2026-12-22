// A63 LIVE — every route of /registry-live43 this desk uses, written out in full so each call is a plain path the register can see.
const get = (path: string) => path;
const send = (path: string, _method: "POST" | "PUT") => path;

export const L = {
  sessions: get("/sync/live/sessions"),
  providers: get("/registry-live43/providers"),
  setProviders: send("/registry-live43/providers", "PUT"),
  sweep: send("/registry-live43/recording-expiry/sweep", "POST"),
  provider: (id: string) => get(`/registry-live43/sessions/${id}/provider`),
  joinAudio: (id: string) => send(`/registry-live43/sessions/${id}/join-audio`, "POST"),
  dialIn: (id: string) => send(`/registry-live43/sessions/${id}/dial-in`, "PUT"),
  grantShare: (id: string, userId: string) =>
    send(`/registry-live43/sessions/${id}/screen-share/${userId}/grant`, "POST"),
  revokeShare: (id: string, userId: string) =>
    send(`/registry-live43/sessions/${id}/screen-share/${userId}/revoke`, "POST"),
  hideChat: (id: string) => send(`/registry-live43/chat/${id}/hidden`, "PUT"),
  mute: (id: string, userId: string) =>
    send(`/registry-live43/sessions/${id}/chat-mute/${userId}`, "PUT"),
  chatTranscript: (id: string) => get(`/registry-live43/sessions/${id}/chat-transcript`),
  pen: (id: string, userId: string) =>
    send(`/registry-live43/sessions/${id}/whiteboard/${userId}/pen`, "PUT"),
  board: (id: string) => get(`/registry-live43/sessions/${id}/whiteboard/snapshot`),
  pushCaptions: (id: string) => send(`/registry-live43/sessions/${id}/captions`, "POST"),
  captionFeed: (id: string) => get(`/registry-live43/sessions/${id}/captions/feed`),
  importVtt: (id: string) => send(`/registry-live43/sessions/${id}/transcript/import`, "POST"),
  attach: (id: string) => send(`/registry-live43/sessions/${id}/transcript/attach`, "POST"),
  expiry: (id: string) => send(`/registry-live43/sessions/${id}/recording-expiry`, "PUT"),
  downloadPolicy: (id: string) => send(`/registry-live43/sessions/${id}/recording-download`, "PUT"),
  downloads: (id: string) => get(`/registry-live43/sessions/${id}/recording-downloads`),
  table: (id: string) => get(`/registry-live43/sessions/${id}/participation/table`),
  struggling: (id: string) => get(`/registry-live43/sessions/${id}/bandwidth/struggling`),
  repeatLate: (courseId: string) => get(`/registry-live43/courses/${courseId}/repeat-late`),
  feedback: (courseId: string) => get(`/registry-live43/courses/${courseId}/feedback`),
  series: (id: string) => send(`/registry-live43/sessions/${id}/series`, "POST"),
  materialise: (id: string) => send(`/registry-live43/sessions/${id}/series/materialise`, "POST"),
  skip: (id: string) => send(`/registry-live43/sessions/${id}/series/skip`, "POST"),
  endSeries: (id: string) => send(`/registry-live43/sessions/${id}/series/end`, "POST"),
  ics: (id: string) => get(`/registry-live43/calendar/sessions/${id}/ics`),
};
