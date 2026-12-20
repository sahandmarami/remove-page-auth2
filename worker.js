/**
 * Remove Page — GitHub OAuth relay worker (Cloudflare Workers)
 * -------------------------------------------------------------
 * این ورکر فقط دو کار می‌کند:
 *   GET  /authorize?state=<32hex>  → ریدایرکت به صفحه‌ی لاگین گیت‌هاب
 *   POST /exchange {code, state}   → تبادل کد با client_secret و ساخت نشست
 *
 * سکرت فقط اینجا (متغیرهای کلادفلر) زندگی می‌کند — هرگز توی کد سایت نیست.
 * فرانت‌اند سایت به این قرارداد قفل است:
 *   - دکمه‌ی ورود پاپ‌آپ سایت را باز می‌کند:  <worker>/authorize?state=...
 *   - گیت‌هاب پاپ‌آپ را به آدرس سایت برمی‌گرداند: ?code&state
 *   - سایت همان code/state را با fetch به <worker>/exchange می‌فرستد
 *   - پاسخ موفق باید JSON باشد: { session: { user: {login,name,avatar_url,html_url}, token } }
 *     پاسخ ناموفق: { error: "پیام فارسی" } با کد وضعیت غیر ۲xx
 *
 * متغیرهای لازم (Cloudflare → Worker → Settings → Variables & Secrets):
 *   GH_CLIENT_ID      (Text)   کلاینت‌آی‌دی اپ گیت‌هاب
 *   GH_CLIENT_SECRET  (Secret) کلاینت‌سکرت — نوعش حتماً Secret باشد
 *   ALLOWED_ORIGIN    (Text)   https://sahandmarami.github.io
 *   SITE_CALLBACK     (Text)   https://sahandmarami.github.io/remove-page/
 */

const GITHUB_AUTHORIZE = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN = "https://github.com/login/oauth/access_token";
const GITHUB_USER = "https://api.github.com/user";

/** state ای که سایتِ اصلی با crypto.randomUUID ساخته و در localStorage گذاشته */
const STATE_RE = /^[0-9a-f]{16,64}$/;
/** کد OAuth گیت‌هاب: حروف/اعداد، معمولاً ~۲۰ کاراکتر */
const CODE_RE = /^[A-Za-z0-9]{10,64}$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // preflight مرورگر برای fetch بین‌دامنه‌ایِ /exchange
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), env);
    }

    // health check — توی مرورگر باز کن: {"ok":true,...}
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(JSON.stringify({ ok: true, service: "remove-page-auth" }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }

    // ۱) شروع لاگین: ریدایرکت به گیت‌هاب (redirect_uri عمداً فرستاده نمی‌شود —
    //    گیت‌هاب خودش به همان Callback URL ثبت‌شده روی اپ برمی‌گرداند؛ این کار
    //    هم برای OAuth App و هم برای GitHub App درست کار می‌کند)
    if (url.pathname === "/authorize" && request.method === "GET") {
      const state = url.searchParams.get("state") ?? "";
      if (!STATE_RE.test(state)) {
        return text("پارامتر state نامعتبر است — ورود را از خود سایت شروع کن", 400);
      }
      if (!env.GH_CLIENT_ID) {
        return text("متغیر GH_CLIENT_ID روی Worker ست نشده است", 500);
      }
      const target = new URL(GITHUB_AUTHORIZE);
      target.searchParams.set("client_id", env.GH_CLIENT_ID);
      target.searchParams.set("state", state);
      const res = Response.redirect(target.toString(), 302);
      res.headers.set("cache-control", "no-store");
      return res;
    }

    // ۲) تبادل کد: سایتِ داخل پاپ‌آپ (که روی github.io است) اینجا fetch می‌زند
    if (url.pathname === "/exchange" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) ?? {};
      const code = typeof body.code === "string" ? body.code : "";
      const state = typeof body.state === "string" ? body.state : "";

      if (!CODE_RE.test(code) || !STATE_RE.test(state)) {
        return withCors(
          json({ error: "درخواست نامعتبر است — ورود را از خود سایت شروع کن" }, 400),
          env
        );
      }
      if (!env.GH_CLIENT_ID || !env.GH_CLIENT_SECRET) {
        return withCors(
          json({
            error:
              "واسط ورود کامل تنظیم نشده — GH_CLIENT_ID و GH_CLIENT_SECRET را در متغیرهای Worker ست کن",
          }, 500),
          env
        );
      }

      // تبادل کد با سکرت (فقط همین‌جا اتفاق می‌افتد)
      const tokenRes = await fetch(GITHUB_TOKEN, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "remove-page-auth",
        },
        body: JSON.stringify({
          client_id: env.GH_CLIENT_ID,
          client_secret: env.GH_CLIENT_SECRET,
          code,
          state,
        }),
      });
      const tok = (await tokenRes.json().catch(() => null)) ?? {};
      if (!tokenRes.ok || typeof tok.access_token !== "string") {
        const why = tok.error_description ? ` — ${tok.error_description}` : "";
        return withCors(
          json({ error: `تبادل کد با گیت‌هاب ناموفق بود${why}` }, 401),
          env
        );
      }

      // گرفتن پروفایل تأییدشده با همان توکن
      const userRes = await fetch(GITHUB_USER, {
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${tok.access_token}`,
          "user-agent": "remove-page-auth",
        },
      });
      const u = (await userRes.json().catch(() => null)) ?? {};
      if (!userRes.ok || typeof u.login !== "string" || !u.login) {
        return withCors(
          json({ error: "خواندن پروفایل از گیت‌هاب ناموفق بود — دوباره امتحان کن" }, 401),
          env
        );
      }

      return withCors(
        json({
          session: {
            user: {
              login: u.login,
              name: typeof u.name === "string" && u.name ? u.name : null,
              avatar_url: typeof u.avatar_url === "string" ? u.avatar_url : "",
              html_url:
                typeof u.html_url === "string" ? u.html_url : `https://github.com/${u.login}`,
            },
            token: tok.access_token,
          },
        }),
        200
      );
    }

    return text("مسیر پیدا نشد", 404);
  },
};

/* ---------------- helpers ---------------- */

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function text(msg, status) {
  return new Response(msg, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/** هدرهای CORS برای fetch سایت (محدود به آدرس خودِ سایت — نه * ) */
function withCors(res, env) {
  const origin = env.ALLOWED_ORIGIN || "";
  if (origin) {
    res.headers.set("access-control-allow-origin", origin);
    res.headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    res.headers.set("access-control-allow-headers", "content-type");
    res.headers.set("access-control-max-age", "86400");
    res.headers.set("vary", "Origin");
  }
  res.headers.set("cache-control", "no-store");
  return res;
}
