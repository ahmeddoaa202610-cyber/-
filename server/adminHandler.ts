import {
  clearTestLogs,
  deleteDeviceById,
  extractClientIpFromRequest,
  extractDeviceIdFromHeaders,
  fetchAdminDashboard,
  fetchAppSettingsSafe,
  normalizeDeviceId,
  updateAppSettingsByAdmin,
  updateDeviceByAdmin,
  upsertDeviceHeartbeat,
  verifyAdminRequestAuth,
} from './supabaseAdmin.ts';

function readHeader(headers: Record<string, unknown> | undefined, name: string): string {
  if (!headers) return '';
  const direct = headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()];
  const val = Array.isArray(direct) ? direct[0] : direct;
  return typeof val === 'string' ? val.trim() : '';
}

function parseBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof rawBody === 'object') {
    return rawBody as Record<string, unknown>;
  }
  return {};
}

function resolveAction(req: any, body: Record<string, unknown>): string {
  const queryAction = typeof req?.query?.action === 'string' ? req.query.action.trim() : '';
  if (queryAction) return queryAction;

  if (typeof req?.url === 'string') {
    try {
      const u = new URL(req.url, 'http://localhost');
      const urlAction = u.searchParams.get('action')?.trim();
      if (urlAction) return urlAction;
    } catch {
      // ignore invalid URL
    }
  }

  return typeof body.action === 'string' ? body.action.trim() : '';
}

export async function handleAdminApiRequest(req: any, res: any): Promise<void> {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST' && method !== 'PATCH') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseBody(req?.body);
  const action = resolveAction(req, body);

  // Public bootstrap / heartbeat endpoint (records only UUID, installed flag, last_seen; never chats)
  if (action === 'heartbeat' || action === 'bootstrap') {
    const headerDeviceId = extractDeviceIdFromHeaders(req?.headers);
    const bodyDeviceId = normalizeDeviceId(body.deviceId);
    const deviceId = headerDeviceId || bodyDeviceId;
    const installed = Boolean(body.installed || req?.query?.installed === 'true');

    if (method === 'POST' && deviceId) {
      const heartbeat = await upsertDeviceHeartbeat({ deviceId, installed });
      const settingsRes = await fetchAppSettingsSafe();
      res.status(200).json({
        ok: true,
        dbConfigured: heartbeat.dbConfigured,
        dbConnected: heartbeat.dbConnected && settingsRes.dbConnected,
        device: heartbeat.device
          ? {
              id: heartbeat.device.id,
              blocked: heartbeat.device.blocked,
              plan: heartbeat.device.plan,
              paidUntil: heartbeat.device.paid_until,
              installed: heartbeat.device.installed,
            }
          : null,
        settings: settingsRes.settings,
      });
      return;
    }

    const settingsRes = await fetchAppSettingsSafe();
    res.status(200).json({
      ok: true,
      dbConfigured: settingsRes.dbConfigured,
      dbConnected: settingsRes.dbConnected,
      device: null,
      settings: settingsRes.settings,
    });
    return;
  }

  // Protected admin actions: ALWAYS verify ADMIN_PASSWORD on every single request with lockout
  const providedPassword =
    readHeader(req?.headers, 'x-admin-password') ||
    (typeof body.password === 'string' ? body.password : '');

  const auth = verifyAdminRequestAuth({
    providedPassword,
    clientIp: extractClientIpFromRequest(req),
  });

  if (!auth.ok) {
    if (auth.retryAfterSeconds) {
      res.setHeader('Retry-After', String(auth.retryAfterSeconds));
    }
    res.status(auth.status).json({
      error: auth.error,
      code: auth.code,
      retryAfterSeconds: auth.retryAfterSeconds,
    });
    return;
  }

  if (action === 'update_device') {
    if (method !== 'POST' && method !== 'PATCH') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const result = await updateDeviceByAdmin({
      id: typeof body.id === 'string' ? body.id : '',
      name: body.name === null || typeof body.name === 'string' ? body.name : undefined,
      blocked: typeof body.blocked === 'boolean' ? body.blocked : undefined,
      plan: typeof body.plan === 'string' ? body.plan : undefined,
      paidUntil:
        body.paid_until === null || typeof body.paid_until === 'string'
          ? body.paid_until
          : body.paidUntil === null || typeof body.paidUntil === 'string'
            ? body.paidUntil
            : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error || 'Update failed' });
      return;
    }
    res.status(200).json({ ok: true, device: result.device });
    return;
  }

  if (action === 'update_settings') {
    if (method !== 'POST' && method !== 'PATCH') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const settingsPayload =
      body.settings && typeof body.settings === 'object' ? body.settings : body;
    const result = await updateAppSettingsByAdmin({ input: settingsPayload });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error || 'Failed to save settings' });
      return;
    }
    res.status(200).json({ ok: true, settings: result.settings });
    return;
  }

  if (action === 'delete_device') {
    const deviceId = typeof body.id === 'string' ? body.id : typeof req.query?.id === 'string' ? req.query.id : '';
    const result = await deleteDeviceById({ id: deviceId });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error || 'Delete failed' });
      return;
    }
    res.status(200).json({ ok: true });
    return;
  }

  if (action === 'clear_test_logs') {
    const result = await clearTestLogs({});
    if (!result.ok) {
      res.status(result.status).json({ error: result.error || 'Clear failed' });
      return;
    }
    res.status(200).json({ ok: true, deletedCount: result.deletedCount });
    return;
  }

  // Default / 'dashboard' action: return full summary + devices + settings
  const summary = await fetchAdminDashboard();
  res.status(200).json({
    ok: true,
    ...summary,
  });
}
