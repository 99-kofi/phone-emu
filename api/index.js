import { handleApi } from '../lib/vercel-api.js';

// Single Vercel Function for every /api/* route (see vercel.json rewrites).
// Fluid compute can reuse this instance across concurrent requests, and the
// streaming response in handleEvents sends balance updates over SSE.
export default {
  fetch(request) {
    return handleApi(request);
  },
};
