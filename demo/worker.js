import app from '../worker.js';
import { DemoStore, OFFICER_ID, MEMBER_ID } from './store.js';

function redirect(role) {
  return new Response(null, { status: 303, headers: {
    Location: '/', 'Set-Cookie': `bse_demo_role=${role}; Path=/; HttpOnly; SameSite=Strict`
  } });
}

function controls(role) {
  const buttons = ['officer', 'member', 'guest'].map(value =>
    `<button name="role" value="${value}" ${value === role ? 'disabled' : ''}>${value === 'guest' ? 'Guest' : value === 'member' ? 'Member' : 'Officer'}</button>`
  ).join(' ');
  return `<aside aria-label="Local demo controls" style="padding:12px 20px;background:#30270f;color:#fff0bc;display:flex;gap:16px;align-items:center;flex-wrap:wrap;font:14px system-ui">
    <strong>LOCAL DEMO</strong><span>Sample data only · Discord disconnected</span>
    <form method="post" action="/api/demo/session" style="display:flex;gap:8px;align-items:center"><span>View as:</span>${buttons}</form>
    <form method="post" action="/api/demo/reset"><button>Reset sample data</button></form>
  </aside>`;
}

export default {
  async fetch(request, bindings, ctx) {
    const url = new URL(request.url);
    // This entry point must never serve a public hostname.
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      return new Response('Demo mode is available on localhost only.', { status: 403 });
    }
    const store = new DemoStore(bindings.DEMO_STORE);
    const cookie = request.headers.get('Cookie') || '';
    const selected = cookie.match(/(?:^|;\s*)bse_demo_role=(officer|member|guest)(?:;|$)/)?.[1];
    const role = selected || 'officer';

    if (url.pathname.startsWith('/api/demo/') && request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) {
        return new Response('Same-origin request required', { status: 403 });
      }
      if (url.pathname === '/api/demo/session') {
        const nextRole = (await request.formData()).get('role');
        return ['officer', 'member', 'guest'].includes(nextRole)
          ? redirect(nextRole) : new Response('Invalid role', { status: 400 });
      }
      if (url.pathname === '/api/demo/reset') {
        // Local KV is dedicated to this demo; remove backups and armory caches too.
        let cursor;
        do {
          const page = await bindings.DEMO_STORE.list({ cursor });
          for (const key of page.keys) await bindings.DEMO_STORE.delete(key.name);
          cursor = page.list_complete ? undefined : page.cursor;
        } while (cursor);
        await store.getBseState();
        return redirect(role);
      }
    }
    if (url.pathname === '/api/auth/logout') return redirect('guest');
    if (url.pathname === '/api/auth/discord' || url.pathname === '/api/auth/discord/callback') return redirect('officer');
    if (url.pathname.startsWith('/api/discord/')) {
      return Response.json({ error: 'Discord is disconnected in local demo mode.' }, { status: 409 });
    }

    const id = role === 'member' ? MEMBER_ID : OFFICER_ID;
    const name = role === 'member' ? 'Dunewalker' : 'Sandwarden';
    // Deliberate allowlist: even if .dev.vars exists, no real credentials reach the app.
    const env = {
      ASSETS: bindings.ASSETS,
      LOCAL_DEMO: {
        firestore: store,
        user: role === 'guest' ? null : {
          id, username: name.toLowerCase(), serverNickname: name,
          globalName: name, avatar: null, isOfficer: role === 'officer', issuedAt: Date.now()
        }
      }
    };
    const response = await app.fetch(request, env, ctx);
    if (!response.headers.get('Content-Type')?.includes('text/html')) return response;
    const html = (await response.text())
      .replace(/(<body\b[^>]*>)/i, `$1${controls(role)}`)
      .replace('Discord Sync Active', 'Demo · Discord disconnected');
    const headers = new Headers(response.headers);
    headers.delete('Content-Length');
    headers.delete('ETag');
    headers.set('Cache-Control', 'no-store');
    return new Response(html, { status: response.status, headers });
  }
};
