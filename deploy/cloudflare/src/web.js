export default {
  fetch(request, env) {
    return new URL(request.url).pathname.startsWith("/api/")
      ? env.API.fetch(request)
      : env.ASSETS.fetch(request);
  },
};
