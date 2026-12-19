import { installGasMockEnv } from 'gas-core/testing';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

describe('gas-tm-admin blank starter', () => {
  it('應可透過 gas-core v1.1.0 啟動並回應 system.health', () => {
    installGasMockEnv({ effectiveUserEmail: 'owner@example.com' });
    const app = createApp();
    const res = app.dispatch({ action: 'system.health', httpMethod: 'GET' });
    expect(res.ok).toBe(true);
    expect(res.meta.version).toBe('1.1.0');
  });
});
