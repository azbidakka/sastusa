#!/usr/bin/env bash
# SAS denetim hazırlığı — sunucu kurulumu (Ubuntu). Tekrar çalıştırılabilir; kayıtlara dokunmaz.
set -euo pipefail
ALAN="${ALAN:-sas.tusahastanesi.com}"
DEPO="${DEPO:-https://github.com/azbidakka/sastusa.git}"
[ "$(id -u)" = 0 ] || { echo "Bu betik root olarak çalıştırılmalı."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== Paketler kuruluyor"
apt-get update -qq
apt-get install -y -qq git nodejs caddy ufw

echo "== Uygulama indiriliyor"
id sas >/dev/null 2>&1 || useradd --system --home /opt/sas --shell /usr/sbin/nologin sas
if [ -d /opt/sas/.git ]; then git -C /opt/sas pull -q --ff-only; else rm -rf /opt/sas; git clone -q "$DEPO" /opt/sas; fi
mkdir -p /var/lib/sas
chown -R sas:sas /var/lib/sas
git config --system --add safe.directory /opt/sas

echo "== Servis tanımlanıyor"
cat > /etc/systemd/system/sas.service <<UNIT
[Unit]
Description=SAS denetim hazirligi
After=network.target
[Service]
User=sas
WorkingDirectory=/opt/sas
Environment=PORT=3000
Environment=VERI=/var/lib/sas/kayit.json
ExecStart=/usr/bin/node /opt/sas/server.js
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
UNIT

# GitHub'daki dosyalar değişince siteyi kendiliğinden günceller (2 dakikada bir bakar)
cat > /usr/local/bin/sas-guncelle <<'GUN'
#!/usr/bin/env bash
set -e
cd /opt/sas
once=$(git rev-parse HEAD)
git pull -q --ff-only || exit 0
[ "$once" = "$(git rev-parse HEAD)" ] || systemctl restart sas
GUN
chmod +x /usr/local/bin/sas-guncelle
cat > /etc/systemd/system/sas-guncelle.service <<UNIT
[Unit]
Description=SAS sitesini GitHub'dan guncelle
[Service]
Type=oneshot
ExecStart=/usr/local/bin/sas-guncelle
UNIT
cat > /etc/systemd/system/sas-guncelle.timer <<UNIT
[Unit]
Description=SAS guncelleme zamanlayicisi
[Timer]
OnBootSec=1min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
UNIT

# Kayıt dosyasının günlük yedeği (14 gün saklanır)
cat > /etc/cron.daily/sas-yedek <<'YED'
#!/bin/sh
[ -f /var/lib/sas/kayit.json ] || exit 0
mkdir -p /var/lib/sas/yedek
cp /var/lib/sas/kayit.json "/var/lib/sas/yedek/kayit-$(date +%F).json"
find /var/lib/sas/yedek -name 'kayit-*.json' -mtime +14 -delete
YED
chmod +x /etc/cron.daily/sas-yedek

echo "== HTTPS (Caddy) ayarlanıyor"
cat > /etc/caddy/Caddyfile <<CADDY
$ALAN {
	encode gzip
	reverse_proxy 127.0.0.1:3000
}
CADDY

ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null

systemctl daemon-reload
systemctl enable -q --now sas sas-guncelle.timer
systemctl restart sas
systemctl enable -q caddy
systemctl restart caddy

sleep 2
if curl -fsS http://127.0.0.1:3000/api/state >/dev/null; then
  echo "== Tamam. Uygulama çalışıyor."
  echo "   Sunucu IP adresi: $(curl -fsS -4 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
  echo "   DNS'te $ALAN bu IP'ye yönlenince site https://$ALAN adresinde açılır."
else
  echo "!! Uygulama yanıt vermedi. Şunu çalıştırıp çıktısını gönderin:  journalctl -u sas -n 30 --no-pager"; exit 1
fi
