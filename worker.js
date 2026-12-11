export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      url.hostname = 'paysafe-3uvw.onrender.com';
      url.protocol = 'https:';
      url.port = '';
      return fetch(new Request(url, request));
    }

    return env.ASSETS.fetch(request);
  },
};
