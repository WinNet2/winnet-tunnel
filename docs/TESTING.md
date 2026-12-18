# تست و بررسی

## ۱. سلامت سرویس‌ها

```bash
winnet-tunnel info
systemctl status winnet-panel winnet-xray --no-pager
```

## ۲. اعتبارسنجی کانفیگ

روی ایران و خارج:

```bash
xray run -test -c /etc/winnet-tunnel/xray.json
```

## ۳. تست بدون بریج

روی ایران، وقتی بریج خارج متوقف است:

```bash
curl -m 8 --socks5-hostname 127.0.0.1:10810 https://api.ipify.org
```

نتیجه درست: اتصال سریع خطا می‌دهد و نباید IP ایران را برگرداند.

## ۴. تست با بریج

بعد از وارد کردن Bundle و اعمال روی خارج:

```bash
curl -m 15 --socks5-hostname 127.0.0.1:10810 https://api.ipify.org
```

نتیجه درست: IP سرور خارج برگردد.

## ۵. بررسی اتصال بریج روی خارج

```bash
ss -tnp | grep xray
journalctl -u winnet-xray -n 30 --no-pager
```

## ۶. بررسی پورت‌ها روی ایران

```bash
ss -ltnp | grep xray
```

باید پورت‌های تانل و پورت‌های SOCKS لوکیشن‌ها را ببینید. SOCKS فقط روی `127.0.0.1` است.

## ۷. بررسی ترافیک

```bash
xray api statsquery -s 127.0.0.1:10085 -pattern 'inbound>>>loc-'
```

## ۸. بررسی گواهی پنل

```bash
curl --noproxy '*' -v https://SERVER_IP:PANEL_PORT/login
```

باید بدون `-k` و بدون خطای گواهی پاسخ بگیرید.

## ۹. تست‌های خودکار

روی سورس پروژه:

```bash
npm test
npm run typecheck
npm run build
```

تست‌ها شامل اعتبارسنجی پورت‌ها (از جمله پورت رزرو 10085)، ساخت کانفیگ Xray برای پورتال و بریج، Bundle، TOTP، سقف ترافیک و زمان‌بندی scheduler هستند.

## ۱۰. به‌روزرسانی

- در «سرویس و لاگ» → تب «بروزرسانی»، «بررسی آپدیت» را بزنید.
- برای آپدیت پنل: دکمه‌ی «به‌روزرسانی پنل»؛ مراحل در همان تب نمایش داده می‌شوند و پنل بعد از بیلد ری‌استارت می‌شود.
- برای آپدیت هسته: دکمه‌ی «به‌روزرسانی Xray»؛ بعد از آن `xray version` و `systemctl status winnet-xray` را چک کنید.
- برای تست مسیر CLI: `winnet-tunnel update` (پورت، پچ، دامنه و مدیر حفظ می‌شوند).
