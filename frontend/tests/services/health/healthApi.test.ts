import { describe, expect, it } from 'vitest';
import { fetchHealth, isHealthResponse } from '../../../src/services/health/healthApi';
import { stubApi } from '../../helpers/mockApi';

describe('healthApi', () => {
  it('fetchHealth は GET /api/health を呼び、結果を返す', async () => {
    stubApi({ 'GET /api/health': () => Response.json({ status: 'ok', db: 'ok' }) });
    await expect(fetchHealth()).resolves.toEqual({ status: 'ok', db: 'ok' });
  });

  it.each([
    [{ status: 'error', db: 'error' }, true],
    [{ detail: 'x' }, false],
    [undefined, false],
    [null, false],
    ['text', false],
  ])('isHealthResponse(%o) は %s', (value, expected) => {
    expect(isHealthResponse(value)).toBe(expected);
  });
});
