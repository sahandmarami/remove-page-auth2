# ورکر ورود گیت‌هاب — Remove Page

واسط OAuth لاگین سایت [Remove Page](https://sahandmarami.github.io/remove-page/).
سکرت اپ گیت‌هاب فقط همین‌جا (روی کلادفلر) زندگی می‌کند — توی کد سایت هیچ سکرتی نیست.

## نصب با یک کلیک

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/sahandmarami/remove-page-auth-worker)

۱. دکمه بالا را بزن و با اکانت **Cloudflare** وارد شو
۲. در صفحه‌ی setup، مقدار **GH_CLIENT_SECRET** را وارد کن (سکرت اپ گیت‌هاب — بقیه‌ی متغیرها از قبل پر شده‌اند)
۳. **Create** را بزن — کد و متغیرها همه از قبل تنظیم است
۴. بعد از دیپلوی: در Worker برو به **Settings → Domains & Routes** و مطمئن شو دامنه‌ی `workers.dev` فعال است
۵. آدرس ورکر (شبیه `https://remove-page-auth.<نام‌حساب>.workers.dev`) را کپی کن و به سازنده‌ی سایت بفرست تا دکمه‌ی «ورود سریع با گیت‌هاب» روی سایت فعال شود

## تست سریع

آدرس ورکر را در مرورگر باز کن — این باید دیده شود:

```json
{"ok":true,"service":"remove-page-auth"}
```

## چک‌لیست گیت‌هاب (یک‌بار برای همیشه)

- **Callback URL** اپ باید دقیقاً این باشد (با اسلش آخر):
  `https://sahandmarami.github.io/remove-page/`
- در تنظیمات اپ، تیک **Expire user authorization tokens** برداشته شود تا نشست کاربرها منقضی نشود
- اگر سکرت قبلاً جایی غیر از کلادفلر به اشتراک گذاشته شده، در تنظیمات اپ **Regenerate client secret** بزن و مقدار جدید را در Worker → Settings → Variables & Secrets به‌روز کن

## چطور کار می‌کند

۱. دکمه‌ی سایت پاپ‌آپ باز می‌کند: `GET /authorize?state=…` → ریدایرکت به صفحه‌ی لاین گیت‌هاب
۲. گیت‌هاب پاپ‌آپ را به سایت برمی‌گرداند: `?code&state`
۳. سایت state را با مقدار ذخیره‌شده مقایسه می‌کند (ضد CSRF) و کد را می‌فرستد به `POST /exchange`
۴. ورکر با سکرت، کد را عوض می‌کند و `{session:{user,token}}` برمی‌گرداند؛ نشست فقط در localStorage مرورگر کاربر ذخیره می‌شود
