/* eslint-env serviceworker */

const FALLBACK_TITLE = 'Curb'
const FALLBACK_BODY = 'Something new is nearby.'
const POST_ID = /^[0-9a-f-]{36}$/i

function text(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.slice(0, 300) : fallback
}

function readPayload(event) {
  try {
    const payload = event.data ? event.data.json() : null
    return payload && typeof payload === 'object' ? payload : {}
  } catch {
    return {}
  }
}

function postIdOf(data) {
  const postId = data && typeof data === 'object' ? data.postId : null
  return typeof postId === 'string' && POST_ID.test(postId) ? postId : null
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  const payload = readPayload(event)
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const options = {
    body: text(payload.body, FALLBACK_BODY),
    icon: '/icon-192.png',
    data,
  }
  const postId = postIdOf(data)
  if (postId) options.tag = postId
  // iOS revokes the subscription when a push shows nothing, so always show one.
  event.waitUntil(self.registration.showNotification(text(payload.title, FALLBACK_TITLE), options))
})

async function openTarget(path) {
  const target = new URL(path, self.location.origin).href
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const client = windows.find((c) => c.focused) || windows[0]
  let focused = null
  if (client) {
    try {
      focused = (await client.focus()) || client
    } catch {
      focused = null
    }
  }
  if (!focused) {
    await self.clients.openWindow(target)
    return
  }
  try {
    if (focused.url !== target) await focused.navigate(target)
  } catch {
    // The app is already in front; opening a second window would be worse than staying put.
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const postId = postIdOf(event.notification.data)
  event.waitUntil(openTarget(postId ? `/post/${postId}` : '/'))
})
