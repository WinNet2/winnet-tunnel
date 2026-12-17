# تست و بررسی

## ۱. سلامت سرویس‌ها

```bash
winnet-tunnel info
systemctl status winnet-panel winnet-caddy winnet-xray --no-pager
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
