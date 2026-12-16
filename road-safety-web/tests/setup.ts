import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from '../src/mocks/server';
import { simStore } from '../src/mocks/simStore';

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
  simStore.reset();
  localStorage.clear();
});

afterAll(() => {
  server.close();
});
