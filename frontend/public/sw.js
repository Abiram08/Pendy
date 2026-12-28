// Shows Pendy's nudges when the page is closed, and handles the buttons on them.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (e) => {
  const m = e.data ? e.data.json() : { title: 'Pendy', body: '' }
  e.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // The page already shows the agent's progress live, so don't interrupt someone who is looking at it.
      if (m.kind === 'agent' && open.some((c) => c.focused)) return
      await self.registration.showNotification(m.title, {
        body: m.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `${m.kind}:${m.task || 'pendy'}`,
        data: m,
        actions:
          m.kind === 'nudge'
            ? [
                { action: 'done', title: 'Done' },
                { action: 'hour', title: 'In 1 hour' },
              ]
            : [],
      })
    })(),
  )
})

self.addEventListener('notificationclick', (e) => {
  const m = e.notification.data || {}
  e.notification.close()
  if (e.action === 'done' || e.action === 'hour') {
    e.waitUntil(
      fetch('/api/remember/act', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: m.device, task: m.task, action: e.action }),
      }),
    )
    return
  }
  e.waitUntil(
    (async () => {
      const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (!page) return self.clients.openWindow(m.task ? `/?task=${m.task}` : '/')
      page.postMessage({ open: m.task })
      return page.focus()
    })(),
  )
})
