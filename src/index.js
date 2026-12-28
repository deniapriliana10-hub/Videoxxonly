const RESERVED = new Set(["admin", "api", "login", "logout", "favicon.ico", "robots.txt"]);
const SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SESSION_COOKIE = "shortlink_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function html(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function randomSlug(length = 7) {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}

function validTargetUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function createSession(env) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = String(expires);
  const signature = await hmac(env.ADMIN_TOKEN, payload);
  return `${payload}.${signature}`;
}

async function isAuthenticated(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const authorization = request.headers.get("authorization") || "";
  if (authorization.startsWith("Bearer ") && timingSafeEqual(authorization.slice(7), env.ADMIN_TOKEN)) {
    return true;
  }
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
  if (!match) return false;
  const [expires, signature] = decodeURIComponent(match[1]).split(".");
  if (!expires || !signature || Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmac(env.ADMIN_TOKEN, expires);
  return timingSafeEqual(signature, expected);
}

function pageShell(title, content) {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; font-family: Inter, system-ui, sans-serif; }
  body { margin: 0; background: #f6f7fb; color: #171923; }
  main { max-width: 980px; margin: 0 auto; padding: 32px 18px 56px; }
  .card { background: white; border: 1px solid #e5e7ef; border-radius: 18px; padding: 22px; box-shadow: 0 10px 30px rgba(20,24,40,.06); }
  h1 { margin: 0 0 8px; font-size: clamp(28px, 5vw, 44px); }
  p { color: #626778; line-height: 1.55; }
  form { display: grid; gap: 12px; }
  .row { display: grid; grid-template-columns: 1fr 220px auto; gap: 10px; }
  input { width: 100%; box-sizing: border-box; padding: 13px 14px; border: 1px solid #d8dbe6; border-radius: 12px; font: inherit; background: white; color: inherit; }
  button { border: 0; border-radius: 12px; padding: 12px 16px; font: inherit; font-weight: 700; cursor: pointer; background: #f48120; color: white; }
  button.secondary { background: #eceef5; color: #252938; }
  button.danger { background: #fee8e8; color: #b42318; }
  table { width: 100%; border-collapse: collapse; margin-top: 18px; }
  th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid #eceef5; vertical-align: top; }
  th { color: #626778; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
  a { color: #c85a00; font-weight: 700; word-break: break-all; }
  .muted { color: #7a7f8f; font-size: 14px; word-break: break-all; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .actions button { padding: 8px 11px; font-size: 14px; }
  #message { min-height: 24px; font-weight: 650; }
  .top { display: flex; justify-content: space-between; align-items: start; gap: 16px; }
  @media (max-width: 760px) { .row { grid-template-columns: 1fr; } table, thead, tbody, tr, th, td { display: block; } thead { display: none; } tr { padding: 10px 0; border-bottom: 1px solid #eceef5; } td { border: 0; padding: 5px 0; } }
  @media (prefers-color-scheme: dark) { body { background: #101218; color: #f4f5f8; } .card { background: #191c25; border-color: #2a2e3c; } input { background: #101218; border-color: #343949; } button.secondary { background: #2a2e3c; color: white; } th, td, tr { border-color: #2a2e3c !important; } p, .muted { color: #a8adbd; } }
</style>
</head>
<body><main>${content}</main></body>
</html>`;
}

function loginPage(error = "") {
  return pageShell("Login Shortlinknya Mang Deni", `
    <section class="card" style="max-width:460px;margin:8vh auto 0">
      <h1>Shortlinknya Mang Deni</h1>
      <p>Masuk dengan token admin yang kamu simpan sebagai secret <code>ADMIN_TOKEN</code> di Cloudflare.</p>
      ${error ? `<p style="color:#b42318;font-weight:700">${escapeHtml(error)}</p>` : ""}
      <form method="post" action="/login">
        <input type="password" name="token" placeholder="Token admin" autocomplete="current-password" required autofocus>
        <button type="submit">Masuk</button>
      </form>
    </section>`);
}

function adminPage() {
  return pageShell("Dashboard Shortlinknya Mang Deni", `
    <div class="top">
      <div><h1>Shortlinknya Mang Deni</h1><p>Buat link pendek dengan slug sendiri, lalu pantau jumlah kliknya.</p></div>
      <form method="post" action="/logout"><button class="secondary" type="submit">Keluar</button></form>
    </div>
    <section class="card">
      <form id="create-form">
        <div class="row">
          <input id="url" type="url" placeholder="https://tujuan.example/halaman-panjang" required>
          <input id="slug" type="text" placeholder="slug-custom (opsional)" pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,63}">
          <button type="submit">Buat link</button>
        </div>
      </form>
      <p id="message" role="status"></p>
      <div id="links">Memuat link…</div>
    </section>
    <section class="card" style="margin-top:18px">
      <h2 style="margin:0 0 8px">Link saya (rotasi klik)</h2>
      <p>Setiap 5 klik ke link tujuan asli, klik ke-6 diarahkan ke link kamu di bawah ini, lalu berulang. Kosongkan dan simpan untuk mematikan rotasi.</p>
      <form id="promo-form">
        <div class="row" style="grid-template-columns:1fr auto">
          <input id="promo-url" type="url" placeholder="https://link-kamu.example/tujuan">
          <button type="submit">Simpan link saya</button>
        </div>
      </form>
    </section>
    <script>
      const message = document.querySelector('#message');
      const linksBox = document.querySelector('#links');
      const esc = (value) => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

      async function api(path, options = {}) {
        const response = await fetch(path, { headers: { 'content-type': 'application/json' }, ...options });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Terjadi kesalahan.');
        return data;
      }

      async function loadLinks() {
        const { links } = await api('/api/links');
        if (!links.length) {
          linksBox.innerHTML = '<p>Belum ada shortlink. Buat yang pertama di atas.</p>';
          return;
        }
        linksBox.innerHTML = '<table><thead><tr><th>Shortlink</th><th>Tujuan</th><th>Klik</th><th>Aksi</th></tr></thead><tbody>' +
          links.map(link => {
            const shortUrl = location.origin + '/' + encodeURIComponent(link.slug);
            return '<tr><td><a href="' + esc(shortUrl) + '" target="_blank" rel="noreferrer">' + esc(shortUrl) + '</a></td>' +
              '<td class="muted">' + esc(link.url) + '</td><td>' + Number(link.clicks).toLocaleString('id-ID') + '</td>' +
              '<td><div class="actions">' +
              '<button class="secondary" data-copy="' + esc(shortUrl) + '">Salin</button>' +
              '<button class="secondary" data-edit="' + esc(link.slug) + '" data-url="' + esc(link.url) + '">Edit</button>' +
              '<button class="danger" data-delete="' + esc(link.slug) + '">Hapus</button>' +
              '</div></td></tr>';
          }).join('') + '</tbody></table>';
      }

      document.querySelector('#create-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        message.textContent = 'Membuat link…';
        try {
          const data = await api('/api/links', {
            method: 'POST',
            body: JSON.stringify({ url: document.querySelector('#url').value, slug: document.querySelector('#slug').value.trim() || undefined })
          });
          message.textContent = 'Berhasil: ' + location.origin + '/' + data.link.slug;
          event.target.reset();
          await loadLinks();
        } catch (error) { message.textContent = error.message; }
      });

      linksBox.addEventListener('click', async (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        try {
          if (button.dataset.copy) {
            await navigator.clipboard.writeText(button.dataset.copy);
            message.textContent = 'Shortlink disalin.';
          } else if (button.dataset.edit) {
            const url = prompt('URL tujuan baru:', button.dataset.url);
            if (!url) return;
            await api('/api/links/' + encodeURIComponent(button.dataset.edit), { method: 'PATCH', body: JSON.stringify({ url }) });
            message.textContent = 'Link diperbarui.';
            await loadLinks();
          } else if (button.dataset.delete) {
            if (!confirm('Hapus shortlink /' + button.dataset.delete + '?')) return;
            await api('/api/links/' + encodeURIComponent(button.dataset.delete), { method: 'DELETE' });
            message.textContent = 'Link dihapus.';
            await loadLinks();
          }
        } catch (error) { message.textContent = error.message; }
      });

      async function loadSettings() {
        const { settings } = await api('/api/settings');
        document.querySelector('#promo-url').value = settings.promo_url || '';
      }

      document.querySelector('#promo-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        message.textContent = 'Menyimpan link saya…';
        try {
          const data = await api('/api/settings', {
            method: 'PUT',
            body: JSON.stringify({ promo_url: document.querySelector('#promo-url').value.trim() })
          });
          message.textContent = data.settings.promo_url
            ? 'Rotasi aktif: 5 klik ke tujuan, klik ke-6 ke link kamu.'
            : 'Rotasi dimatikan. Semua klik ke link tujuan.';
        } catch (error) { message.textContent = error.message; }
      });

      loadLinks().catch(error => { linksBox.textContent = error.message; });
      loadSettings().catch(error => { message.textContent = error.message; });
    </script>`);
}

async function getSettings(env) {
  const result = await env.DB.prepare("SELECT key, value FROM settings").all();
  const settings = { promo_url: "" };
  for (const row of result.results || []) {
    if (row.key === "promo_url") settings.promo_url = row.value || "";
  }
  return settings;
}

async function updateSettings(request, env) {
  const body = await request.json().catch(() => null);
  const raw = body && typeof body.promo_url === "string" ? body.promo_url.trim() : "";
  const promoUrl = raw ? validTargetUrl(raw) : "";
  if (raw && !promoUrl) return json({ error: "Link kamu harus diawali http:// atau https://." }, 400);
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('promo_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).bind(promoUrl).run();
  return json({ settings: { promo_url: promoUrl } });
}

async function listLinks(env) {
  const result = await env.DB.prepare(
    "SELECT slug, url, clicks, created_at, updated_at FROM links ORDER BY created_at DESC",
  ).all();
  return result.results || [];
}

async function createLink(request, env) {
  const body = await request.json().catch(() => null);
  const target = body && validTargetUrl(body.url || "");
  if (!target) return json({ error: "URL tujuan harus diawali http:// atau https://." }, 400);

  let slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (slug && (!SLUG_RE.test(slug) || RESERVED.has(slug.toLowerCase()))) {
    return json({ error: "Slug hanya boleh huruf, angka, tanda hubung, dan garis bawah." }, 400);
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = slug || randomSlug();
    try {
      const now = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO links (slug, url, clicks, created_at, updated_at) VALUES (?, ?, 0, ?, ?)",
      ).bind(candidate, target, now, now).run();
      return json({ link: { slug: candidate, url: target, clicks: 0 } }, 201);
    } catch (error) {
      if (slug) return json({ error: "Slug itu sudah dipakai." }, 409);
      if (attempt === 7) throw error;
    }
  }
  return json({ error: "Gagal membuat slug unik." }, 500);
}

async function updateLink(request, env, slug) {
  const body = await request.json().catch(() => null);
  const target = body && validTargetUrl(body.url || "");
  if (!target) return json({ error: "URL tujuan harus diawali http:// atau https://." }, 400);
  const result = await env.DB.prepare(
    "UPDATE links SET url = ?, updated_at = ? WHERE slug = ?",
  ).bind(target, new Date().toISOString(), slug).run();
  if (!result.meta || result.meta.changes === 0) return json({ error: "Link tidak ditemukan." }, 404);
  return json({ ok: true });
}

async function deleteLink(env, slug) {
  const result = await env.DB.prepare("DELETE FROM links WHERE slug = ?").bind(slug).run();
  if (!result.meta || result.meta.changes === 0) return json({ error: "Link tidak ditemukan." }, 404);
  return json({ ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!env.DB) return json({ error: "Binding D1 bernama DB belum dikonfigurasi." }, 500);

    if (path === "/" && request.method === "GET") {
      return Response.redirect(new URL("/admin", url).toString(), 302);
    }

    if (path === "/login" && request.method === "GET") {
      if (await isAuthenticated(request, env)) return Response.redirect(new URL("/admin", url).toString(), 302);
      return html(loginPage());
    }

    if (path === "/login" && request.method === "POST") {
      const form = await request.formData();
      const token = String(form.get("token") || "");
      if (!env.ADMIN_TOKEN || !timingSafeEqual(token, env.ADMIN_TOKEN)) {
        return html(loginPage("Token admin salah."), 401);
      }
      const session = await createSession(env);
      return new Response(null, {
        status: 303,
        headers: {
          location: "/admin",
          "set-cookie": `${SESSION_COOKIE}=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`,
        },
      });
    }

    if (path === "/logout" && request.method === "POST") {
      return new Response(null, {
        status: 303,
        headers: {
          location: "/login",
          "set-cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
        },
      });
    }

    if (path === "/admin" && request.method === "GET") {
      if (!(await isAuthenticated(request, env))) return Response.redirect(new URL("/login", url).toString(), 302);
      return html(adminPage());
    }

    if (path === "/api/settings") {
      if (!(await isAuthenticated(request, env))) return json({ error: "Belum login." }, 401);
      if (request.method === "GET") return json({ settings: await getSettings(env) });
      if (request.method === "PUT") return updateSettings(request, env);
      return json({ error: "Endpoint tidak ditemukan." }, 404);
    }

    if (path === "/api/links" || path.startsWith("/api/links/")) {
      if (!(await isAuthenticated(request, env))) return json({ error: "Belum login." }, 401);
      if (path === "/api/links" && request.method === "GET") return json({ links: await listLinks(env) });
      if (path === "/api/links" && request.method === "POST") return createLink(request, env);
      const slug = decodeURIComponent(path.slice("/api/links/".length));
      if (slug && !slug.includes("/") && request.method === "PATCH") return updateLink(request, env, slug);
      if (slug && !slug.includes("/") && request.method === "DELETE") return deleteLink(env, slug);
      return json({ error: "Endpoint tidak ditemukan." }, 404);
    }

    if (request.method === "GET" && /^\/[^/]+$/.test(path)) {
      const slug = decodeURIComponent(path.slice(1));
      const link = await env.DB.prepare(
        "UPDATE links SET clicks = clicks + 1 WHERE slug = ? RETURNING url, clicks",
      ).bind(slug).first();
      if (!link) return html(pageShell("Link tidak ditemukan", "<section class='card'><h1>Link tidak ditemukan</h1><p>Shortlink ini tidak ada atau sudah dihapus.</p></section>"), 404);
      const { promo_url: promoUrl } = await getSettings(env);
      if (promoUrl && Number(link.clicks) % 6 === 0) return Response.redirect(promoUrl, 302);
      return Response.redirect(link.url, 302);
    }

    return json({ error: "Tidak ditemukan." }, 404);
  },
};
