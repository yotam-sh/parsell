// A single-page app: FastAPI serves the built files and every page needs live data from the
// browser, so nothing is rendered on the server or prerendered (ADR 0005).
export const ssr = false;
export const prerender = false;
