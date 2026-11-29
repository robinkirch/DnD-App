import path from 'node:path';

/** Gemeinsame Konstanten der E2E-Tests (Ports, URLs, Backend-Ordner). */
export const BACKEND_DIR = path.resolve(__dirname, '../../dnd-app-backend');
export const API_PORT = 5101;
export const WEB_PORT = 9102;
export const API_URL = `http://localhost:${API_PORT}/api`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const BACKEND_LOG_DIR = path.join(BACKEND_DIR, 'logs-test');
