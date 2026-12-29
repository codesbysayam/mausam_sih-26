/* MAUSAM Service Worker Push Handler (ES5-compatible for importScripts) */
(function () {
  var DEFAULT_ICON = '/pwa-192x192.png';
  var DEFAULT_BADGE = '/pwa-192x192.png';
  var DEFAULT_URL = '/warnings';

  function sanitizeRelativeUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return DEFAULT_URL;
    var trimmed = rawUrl.trim();
    if (!trimmed) return DEFAULT_URL;
    // Allow only same-origin relative paths (reject protocol-relative "//", "javascript:", external origins)
    if (/^\/(?!\/)[\w\-./?=&%#]*$/.test(trimmed)) {
      return trimmed;
    }
    return DEFAULT_URL;
  }

  function sanitizeText(value, fallback, maxLen) {
    if (typeof value !== 'string') return fallback;
    var cleaned = value.trim();
    if (!cleaned) return fallback;
    return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
  }

  self.addEventListener('push', function (event) {
    var payload = {};
    if (event.data) {
      try {
        payload = event.data.json();
      } catch (_err) {
        try {
          payload = { body: event.data.text() };
        } catch (_textErr) {
          payload = {};
        }
      }
    }

    var severity = typeof payload.severity === 'string' ? payload.severity.toLowerCase() : 'orange';
    var district = sanitizeText(payload.district, '', 80);
    var defaultTitle = district
      ? 'IMD Weather Warning — ' + district
      : 'IMD Severe Weather Warning';

    var title = sanitizeText(payload.title, defaultTitle, 120);
    var body = sanitizeText(
      payload.body,
      'A new severe weather alert is active for your monitored district. Open MAUSAM for official bulletin details.',
      320
    );
    var tag = sanitizeText(payload.tag, 'mausam-imd-warning-' + (district || 'national'), 100);
    var targetUrl = sanitizeRelativeUrl(payload.url);

    var options = {
      body: body,
      icon: DEFAULT_ICON,
      badge: DEFAULT_BADGE,
      tag: tag,
      renotify: severity === 'red',
      requireInteraction: severity === 'red',
      data: {
        url: targetUrl,
        severity: severity,
        district: district,
        warningId: typeof payload.warningId === 'string' ? payload.warningId.slice(0, 100) : '',
      },
    };

    event.waitUntil(self.registration.showNotification(title, options));
  });

  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var data = event.notification && event.notification.data ? event.notification.data : {};
    var targetUrl = sanitizeRelativeUrl(data.url);

    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (clientList) {
          for (var i = 0; i < clientList.length; i++) {
            var client = clientList[i];
            if (client.url && client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
              if ('navigate' in client) {
                return client.navigate(targetUrl).then(function () {
                  return client.focus();
                });
              }
              return client.focus();
            }
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(targetUrl);
          }
          return undefined;
        })
    );
  });
})();
