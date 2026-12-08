/**
 * Where the API and WebSocket live. Local dev talks to localhost:4000; a
 * production build with no VITE_API_URL assumes the single-service deploy,
 * where the API serves this app and lives under /api on the same origin.
 * A WebSocket value that is a path (e.g. "/ws" in dev:mobile) resolves
 * against the current page, with ws/wss matching http/https.
 */
const sameOrigin = import.meta.env.PROD && !import.meta.env.VITE_API_URL;

export const API_URL: string = import.meta.env.VITE_API_URL ?? (sameOrigin ? `${window.location.origin}/api` : "http://localhost:4000");

const rawWs: string = import.meta.env.VITE_WS_URL ?? (sameOrigin ? "/ws" : "ws://localhost:4000/ws");

export const WS_URL: string = rawWs.startsWith("/")
  ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${rawWs}`
  : rawWs;
