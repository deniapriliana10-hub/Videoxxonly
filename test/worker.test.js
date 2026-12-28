import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

function createEnv() {
  const links = new Map();
  const settings = new Map();
  const DB = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) {
          values = args;
          return statement;
        },
        async all() {
          if (sql.includes("FROM settings")) {
            return { results: [...settings.entries()].map(([key, value]) => ({ key, value })) };
          }
          return { results: [...links.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)) };
        },
        async first() {
          if (sql.includes("RETURNING")) {
            const link = links.get(values[0]);
            if (!link) return null;
            link.clicks += 1;
            return { url: link.url, clicks: link.clicks };
          }
          const link = links.get(values[0]);
          return link ? { url: link.url } : null;
        },
        async run() {
          if (sql.includes("INTO settings")) {
            settings.set("promo_url", values[0]);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT")) {
            const [slug, url, created_at, updated_at] = values;
            if (links.has(slug)) throw new Error("UNIQUE constraint failed");
            links.set(slug, { slug, url, clicks: 0, created_at, updated_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("clicks = clicks + 1")) {
            const link = links.get(values[0]);
            if (link) link.clicks += 1;
            return { meta: { changes: link ? 1 : 0 } };
          }
          if (sql.startsWith("UPDATE")) {
            const [url, updated_at, slug] = values;
            const link = links.get(slug);
            if (!link) return { meta: { changes: 0 } };
            link.url = url;
            link.updated_at = updated_at;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE")) {
            return { meta: { changes: links.delete(values[0]) ? 1 : 0 } };
          }
          throw new Error(`SQL tidak dikenal: ${sql}`);
        },
      };
      return statement;
    },
  };
  return { DB, ADMIN_TOKEN: "token-rahasia-untuk-test", links, settings };
}

const ctx = { waitUntil(promise) { return promise; } };

test("admin dapat membuat, mengubah, menghitung klik, lalu menghapus link", async () => {
  const env = createEnv();
  const auth = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };

  const createResponse = await worker.fetch(new Request("https://link.example/api/links", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ slug: "sinta", url: "https://example.com/tujuan" }),
  }), env, ctx);
  assert.equal(createResponse.status, 201);

  const duplicateResponse = await worker.fetch(new Request("https://link.example/api/links", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ slug: "sinta", url: "https://example.com/lain" }),
  }), env, ctx);
  assert.equal(duplicateResponse.status, 409);

  const redirectResponse = await worker.fetch(new Request("https://link.example/sinta"), env, ctx);
  assert.equal(redirectResponse.status, 302);
  assert.equal(redirectResponse.headers.get("location"), "https://example.com/tujuan");
  assert.equal(env.links.get("sinta").clicks, 1);

  const updateResponse = await worker.fetch(new Request("https://link.example/api/links/sinta", {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({ url: "https://example.com/tujuan-baru" }),
  }), env, ctx);
  assert.equal(updateResponse.status, 200);
  assert.equal(env.links.get("sinta").url, "https://example.com/tujuan-baru");

  const deleteResponse = await worker.fetch(new Request("https://link.example/api/links/sinta", {
    method: "DELETE",
    headers: auth,
  }), env, ctx);
  assert.equal(deleteResponse.status, 200);
  assert.equal(env.links.has("sinta"), false);
});

test("API menolak pengguna yang belum login dan URL berbahaya", async () => {
  const env = createEnv();
  const unauthorized = await worker.fetch(new Request("https://link.example/api/links"), env, ctx);
  assert.equal(unauthorized.status, 401);

  const invalid = await worker.fetch(new Request("https://link.example/api/links", {
    method: "POST",
    headers: { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ slug: "bahaya", url: "javascript:alert(1)" }),
  }), env, ctx);
  assert.equal(invalid.status, 400);
});

test("login membuat sesi admin", async () => {
  const env = createEnv();
  const form = new FormData();
  form.set("token", env.ADMIN_TOKEN);
  const response = await worker.fetch(new Request("https://link.example/login", {
    method: "POST",
    body: form,
  }), env, ctx);
  assert.equal(response.status, 303);
  assert.match(response.headers.get("set-cookie"), /shortlink_session=/);
});

test("rotasi: 5 klik ke tujuan, klik ke-6 ke link pemilik", async () => {
  const env = createEnv();
  const auth = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };
  await worker.fetch(new Request("https://link.example/api/links", {
    method: "POST", headers: auth,
    body: JSON.stringify({ slug: "promo", url: "https://example.com/tujuan" }),
  }), env, ctx);
  const setResponse = await worker.fetch(new Request("https://link.example/api/settings", {
    method: "PUT", headers: auth,
    body: JSON.stringify({ promo_url: "https://example.com/link-saya" }),
  }), env, ctx);
  assert.equal(setResponse.status, 200);

  const destinations = [];
  for (let i = 0; i < 7; i += 1) {
    const response = await worker.fetch(new Request("https://link.example/promo"), env, ctx);
    destinations.push(response.headers.get("location"));
  }
  assert.deepEqual(destinations, [
    "https://example.com/tujuan",
    "https://example.com/tujuan",
    "https://example.com/tujuan",
    "https://example.com/tujuan",
    "https://example.com/tujuan",
    "https://example.com/link-saya",
    "https://example.com/tujuan",
  ]);
});
