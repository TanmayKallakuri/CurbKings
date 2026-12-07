import { assertEquals } from 'jsr:@std/assert@1'
import { buildAlert, formatDistance } from '../create-post/alert.ts'

Deno.test('formatDistance converts meters to miles with one decimal', () => {
  assertEquals(formatDistance(50), 'under 0.1 mi')
  assertEquals(formatDistance(150), 'under 0.1 mi')
  assertEquals(formatDistance(161), '0.1 mi')
  assertEquals(formatDistance(400), '0.2 mi')
  assertEquals(formatDistance(800), '0.5 mi')
  assertEquals(formatDistance(1600), '1.0 mi')
})

Deno.test('buildAlert matches the spec message', () => {
  assertEquals(buildAlert('ExponentPushToken[x]', 'post-1', 'furniture', 800), {
    to: 'ExponentPushToken[x]',
    title: 'Free furniture nearby',
    body: 'About 0.5 mi away. Tap to see it.',
    data: { type: 'new_post', postId: 'post-1' },
    channelId: 'alerts',
    sound: 'default',
    ttl: 3600,
  })
})

Deno.test('buildAlert uses the category noun and the close-range wording', () => {
  const m = buildAlert('t', 'p', 'kitchen', 50)
  assertEquals(m.title, 'Free kitchen stuff nearby')
  assertEquals(m.body, 'Under 0.1 mi away. Tap to see it.')
})
