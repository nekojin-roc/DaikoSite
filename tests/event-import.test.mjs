import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventImportError, fetchEventImport } from '../dist/event-import.js';

const TICKET_URL = 'https://ticketdive.com/event/kuruidaore15';
const LIVE_URL = 'https://livepocket.jp/e/avsvo';
const TIGET_URL = 'https://tiget.net/events/547588';
const TICKET_IMAGE = 'https://storage.googleapis.com/playyte-ticket-prod_event/original.webp';
const LIVE_IMAGE = 'https://livepocket.jp/public/event_image/filename/710713/original.webp';
const TIGET_IMAGE = 'https://d13rtcers002cb.cloudfront.net/images/2706b8cc-4efd-42ea-8cc2-4d71d0f13a86';
const WEBP = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAFcAAAAASUVORK5CYII=', 'base64');
const page = html => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const picture = (body = WEBP, contentType = 'image/webp', headers = {}) => new Response(body, { headers: { 'content-type': contentType, ...headers } });
const liveHtml = (image = LIVE_IMAGE, title = '11/04 DaTuRa-ダチュラ-presents. 「ダチュラ学園」') => `<h1 class="heading01">${title}</h1><img alt="イベントイメージ画像" src="${image}">`;
const tigetHtml = (image = TIGET_IMAGE) => `<h1 class="header-title">TIGET</h1>
  <h1 class="pg-event__header__title">Alice in,Wonderland 2026 LAST FES - NAGOYA -</h1>
  <img class="lazyload pg-event__event_image" data-src="${image}" src="data:image/gif;base64,R0lGODlh">
  <dl><dt class="pg-event__detail__title">開催日</dt><dd class="pg-event__detail__contents">2026年12月29日(火)</dd></dl>`;
const tigetTicket = time => `<dl><dt class="pg-event__detail__title">開場 15:00 / 開演 ${time}</dt><dd class="pg-event__detail__ticket">一般</dd></dl>`;
const liveSchedule = `<dl class="event-detail-info__list">
  <div class="event-detail-info__block">
    <dt class="event-detail-info__title"><span class="event-detail-info__date">開催日</span></dt>
    <dd class="event-detail-info__data">2026年11月24日(火)</dd>
  </div>
  <div class="event-detail-info__block">
    <dt class="event-detail-info__title"><span class="event-detail-info__time">時間</span></dt>
    <dd class="event-detail-info__data event-detail-info__data--time">
      <dl class="event-detail-info-time event-detail-info-time--large">
        <dt class="event-detail-info-time__title">開演</dt><dd class="event-detail-info-time__date">17:30</dd>
      </dl>
      <div class="event-detail-info__sub-time"><dl class="event-detail-info-time">
        <dt class="event-detail-info-time__title">開場</dt><dd class="event-detail-info-time__date">17:00</dd>
      </dl></div>
    </dd>
  </div>
</dl>`;
const ticketSchedule = `<div class="FlexBox_flex__8_6hs" role="presentation">
  <span class="Typography_root__9AOcJ">公演日時</span><span class="Typography_root__9AOcJ">2026/11/26(木)<br>開場時刻 <!-- -->18:40<!-- --> / 開演時刻<!-- --> <!-- -->19:00</span>
</div>`;

function mockFetch(responses) {
  const calls = [];
  const fetch = async (input, options) => {
    const url = String(input);
    calls.push({ url, options });
    const response = responses[url];
    assert.ok(response, `Unexpected fetch: ${url}`);
    return typeof response === 'function' ? response(options) : response;
  };
  return { fetch, calls };
}

function errorStatus(status, message) {
  return error => error instanceof EventImportError && error.statusCode === status && (!message || message.test(error.message));
}

test('TicketDive decodes the title and downloads original bytes outside the Next image optimizer', async () => {
  const wrapped = `/_next/image?url=${encodeURIComponent(TICKET_IMAGE)}&amp;w=1120&amp;q=75`;
  const { fetch, calls } = mockFetch({
    [TICKET_URL]: page(`<meta property="og:title" content="Wrong fallback | TicketDive"><meta property="og:image" content="https://storage.googleapis.com/ticketdive/ogp.webp"><span class="Typography_root__new EventInfoUnit_name__changed">MAD&#x27;S iNK presents「狂い倒れvol.15」</span><img alt="fv画像" class="EventImage_image__changed" src="${wrapped}" srcset="${wrapped.replace('1120', '256')} 256w, ${wrapped} 1120w">${ticketSchedule}`),
    [TICKET_IMAGE]: picture(),
  });
  const result = await fetchEventImport(TICKET_URL, { fetch });
  assert.equal(result.name, 'MAD\'S iNK presents「狂い倒れvol.15」');
  assert.equal(result.startsAt, '2026-11-26T19:00');
  assert.deepEqual(result.image, WEBP);
  assert.equal(result.contentType, 'image/webp');
  assert.equal(result.extension, '.webp');
  assert.deepEqual(calls.map(call => call.url), [TICKET_URL, TICKET_IMAGE]);
  for (const { options } of calls) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.cookie, undefined);
    assert.equal(options.headers.authorization, undefined);
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('LivePocket uses the complete h1 title and main image, preserving original image data', async () => {
  const { fetch } = mockFetch({
    [LIVE_URL]: page(`<meta property="og:title" content="11/04 DaTuRa-ダチ...のチケット情報｜LivePocket（ライブポケット）">${liveHtml()}<img alt="イベントイメージ画像" src="https://livepocket.jp/public/event_image/filename/999/recommendation.webp">${liveSchedule.replace('開演', '開場')}${liveSchedule}`),
    [LIVE_IMAGE]: picture(),
  });
  const result = await fetchEventImport(`  ${LIVE_URL}#tickets  `, { fetch });
  assert.equal(result.name, '11/04 DaTuRa-ダチュラ-presents. 「ダチュラ学園」');
  assert.equal(result.startsAt, '2026-11-24T17:30');
  assert.deepEqual(result.image, WEBP);
});

test('TIGET imports the lazy-loaded original and the performance time shared by ticket tiers', async () => {
  const jpeg = Buffer.from('ffd8ffe000104a4649460001', 'hex');
  const { fetch, calls } = mockFetch({
    [TIGET_URL]: page(`<script type="application/ld+json">{"startDate":"2026-12-29T15:00:00+09:00"}</script>
      <meta property="og:title" content="Short title..."><meta property="og:image" content="${TIGET_IMAGE}_thumbnail_l">
      ${tigetHtml()}${tigetTicket('15:30')}${tigetTicket('15:30')}`),
    [TIGET_IMAGE]: picture(jpeg, 'application/octet-stream'),
  });
  assert.deepEqual(await fetchEventImport(`${TIGET_URL}#tickets`, { fetch }), {
    name: 'Alice in,Wonderland 2026 LAST FES - NAGOYA -', startsAt: '2026-12-29T15:30',
    image: jpeg, contentType: 'image/jpeg', extension: '.jpg',
  });
  assert.deepEqual(calls.map(call => call.url), [TIGET_URL, TIGET_IMAGE]);
});

test('TIGET leaves ambiguous or missing showtimes for manual entry', async () => {
  for (const html of [
    tigetHtml() + '<dl><dt class="pg-event__detail__title">開場 15:00</dt></dl>',
    tigetHtml() + tigetTicket('15:30') + tigetTicket('19:30'),
    tigetHtml() + tigetTicket('25:00'),
  ]) {
    const { fetch } = mockFetch({ [TIGET_URL]: page(html), [TIGET_IMAGE]: picture() });
    const result = await fetchEventImport(TIGET_URL, { fetch });
    assert.equal(result.startsAt, undefined);
  }
});

test('TIGET only accepts original images from its own distribution and checks their bytes', async () => {
  for (const image of [
    TIGET_IMAGE.replace('d13rtcers002cb', 'another'),
    TIGET_IMAGE.replace('/images/', '/other/'),
    TIGET_IMAGE + '_thumbnail_l', TIGET_IMAGE.replace('https:', 'http:'), LIVE_IMAGE,
  ]) {
    const { fetch, calls } = mockFetch({ [TIGET_URL]: page(tigetHtml(image)) });
    await assert.rejects(fetchEventImport(TIGET_URL, { fetch }), errorStatus(422, /image/i));
    assert.equal(calls.length, 1);
  }
  for (const response of [picture('<html>error</html>', 'application/octet-stream'), picture(png, 'image/jpeg')]) {
    const { fetch } = mockFetch({ [TIGET_URL]: page(tigetHtml()), [TIGET_IMAGE]: response });
    await assert.rejects(fetchEventImport(TIGET_URL, { fetch }), errorStatus(422, /image/i));
  }
});

test('leaves the date and time unset for non-calendar dates, invalid times or doors-only listings', async () => {
  for (const [url, image, html] of [
    [LIVE_URL, LIVE_IMAGE, liveHtml() + liveSchedule.replace('11月24日', '2月29日')],
    [LIVE_URL, LIVE_IMAGE, liveHtml() + liveSchedule.replace('17:30', '24:00')],
    [LIVE_URL, LIVE_IMAGE, liveHtml() + liveSchedule.replace('開演', '開場')],
    [TICKET_URL, TICKET_IMAGE, `<span class="EventInfoUnit_name__x">Live</span><img alt="fv画像" src="${TICKET_IMAGE}">${ticketSchedule.replace(' / 開演時刻<!-- --> <!-- -->19:00', '')}`],
  ]) {
    const { fetch } = mockFetch({ [url]: page(html), [image]: picture() });
    const result = await fetchEventImport(url, { fetch });
    assert.equal(result.startsAt, undefined);
    assert.deepEqual(result.image, WEBP);
  }
});

test('chooses the largest srcset candidate when no optimized-image wrapper is present', async () => {
  const original = LIVE_IMAGE.replace('original', 'largest');
  const { fetch, calls } = mockFetch({
    [LIVE_URL]: page(`<h1 class="heading01">Event &amp; Friends</h1><img alt="イベントイメージ画像" src="${LIVE_IMAGE}" srcset="${LIVE_IMAGE} 200w, ${original} 2400w">`),
    [original]: picture(),
  });
  assert.equal((await fetchEventImport(LIVE_URL, { fetch })).name, 'Event & Friends');
  assert.equal(calls[1].url, original);
});

test('falls back to event-specific Open Graph metadata and strips the provider suffix', async () => {
  const { fetch } = mockFetch({
    [TICKET_URL]: page(`<meta property="og:title" content="A &amp; B | TicketDive"><meta property="og:image" content="${TICKET_IMAGE}">`),
    [TICKET_IMAGE]: picture(),
    [TIGET_URL]: page(`<meta property="og:title" content="A &amp; B のチケット購入・予約は TIGET から"><meta property="og:image" content="${TIGET_IMAGE}">`),
    [TIGET_IMAGE]: picture(),
  });
  assert.equal((await fetchEventImport(TICKET_URL, { fetch })).name, 'A & B');
  assert.equal((await fetchEventImport(TIGET_URL, { fetch })).name, 'A & B');
});

test('rejects arbitrary URLs, alternate ports, credentials and non-event provider paths before fetching', async () => {
  for (const url of [
    'http://ticketdive.com/event/abc', 'https://127.0.0.1/event/abc',
    'https://ticketdive.com.evil.example/event/abc', 'https://ticketdive.com:8443/event/abc',
    'https://user:password@ticketdive.com/event/abc', 'https://ticketdive.com/',
    'https://livepocket.jp/news/110', 'file:///etc/passwd', 'not a URL',
    'http://tiget.net/events/547588', 'https://tiget.net.evil.example/events/547588',
    'https://tiget.net/events/abc', 'https://tiget.net/event/547588', 'https://tiget.net/events/547588/widgets',
  ]) {
    await assert.rejects(fetchEventImport(url, { fetch: async () => assert.fail('Must not fetch invalid URL') }), errorStatus(400));
  }
});

test('supports www TicketDive and safe redirects within each provider', async () => {
  const initial = 'https://www.ticketdive.com/event/kuruidaore15';
  const movedImage = TICKET_IMAGE.replace('original', 'moved');
  const { fetch, calls } = mockFetch({
    [initial]: new Response(null, { status: 301, headers: { location: TICKET_URL } }),
    [TICKET_URL]: page(`<span class="EventInfoUnit_name__x">Live</span><img alt="fv画像" src="${TICKET_IMAGE}">`),
    [TICKET_IMAGE]: new Response(null, { status: 302, headers: { location: movedImage } }),
    [movedImage]: picture(),
  });
  assert.equal((await fetchEventImport(initial, { fetch })).name, 'Live');
  assert.equal(calls.length, 4);
  const legacy = 'https://t.livepocket.jp/e/avsvo';
  const lp = mockFetch({
    [legacy]: new Response(null, { status: 302, headers: { location: LIVE_URL } }),
    [LIVE_URL]: page(liveHtml()), [LIVE_IMAGE]: picture(),
  });
  assert.equal((await fetchEventImport(legacy, { fetch: lp.fetch })).extension, '.webp');
});

test('revalidates every redirect and never contacts private, unrelated, cross-provider or non-event destinations', async () => {
  for (const destination of [
    'http://127.0.0.1/admin', 'https://evil.example/event/abc',
    LIVE_URL, TIGET_URL, 'https://ticketdive.com/api/proxy?url=http://localhost',
  ]) {
    const { fetch, calls } = mockFetch({
      [TICKET_URL]: new Response(null, { status: 302, headers: { location: destination } }),
    });
    await assert.rejects(fetchEventImport(TICKET_URL, { fetch }), errorStatus(502, /redirect/i));
    assert.equal(calls.length, 1);
  }
  const { fetch, calls } = mockFetch({
    [LIVE_URL]: page(liveHtml()),
    [LIVE_IMAGE]: new Response(null, { status: 307, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }),
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(502));
  assert.equal(calls.length, 2);
});

test('limits redirect loops', async () => {
  const { fetch, calls } = mockFetch({
    [LIVE_URL]: () => new Response(null, { status: 302, headers: { location: LIVE_URL } }),
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(502, /redirect/i));
  assert.equal(calls.length, 6);
});

test('only downloads images in the explicit provider image locations', async () => {
  for (const image of [
    'https://evil.example/image.webp', 'http://livepocket.jp/public/event_image/filename/1/photo.webp',
    'https://livepocket.jp/public/event_image/filename/1/img_noimage.webp',
    'https://livepocket.jp/api/proxy?url=http://localhost',
    'https://livepocket.jp/public/event_image/filename/1/%2e%2e%2f%2e%2e%2fprivate',
    'https://storage.googleapis.com/another-bucket/event.webp',
    'data:image/png;base64,aGVsbG8=',
  ]) {
    const { fetch, calls } = mockFetch({ [LIVE_URL]: page(liveHtml(image)) });
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(422, /image/i));
    assert.equal(calls.length, 1);
  }
  const wrapped = `/_next/image?url=${encodeURIComponent('https://127.0.0.1/private.png')}&w=400`;
  const { fetch, calls } = mockFetch({ [TICKET_URL]: page(`<span class="EventInfoUnit_name__x">Live</span><img alt="fv画像" src="${wrapped}">`) });
  await assert.rejects(fetchEventImport(TICKET_URL, { fetch }), errorStatus(422));
  assert.equal(calls.length, 1);
});

test('missing, generic, shortened and overly long titles fail clearly without downloading an image', async () => {
  for (const html of [
    `<img alt="イベントイメージ画像" src="${LIVE_IMAGE}">`,
    `<meta property="og:title" content="LivePocket（ライブポケット）">`,
    `<meta property="og:title" content="Some title...のチケット情報｜LivePocket（ライブポケット）">`,
    liveHtml(LIVE_IMAGE, 'あ'.repeat(201)),
  ]) {
    const { fetch, calls } = mockFetch({ [LIVE_URL]: page(html) });
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(422, /title/i));
    assert.equal(calls.length, 1);
  }
  const { fetch } = mockFetch({ [TICKET_URL]: page('<meta property="og:title" content="Live | TicketDive"><meta property="og:image" content="https://storage.googleapis.com/ticketdive/ogp.webp">') });
  await assert.rejects(fetchEventImport(TICKET_URL, { fetch }), errorStatus(422, /image/i));
});

test('returns actionable errors for missing pages, provider access blocks, network failure and timeout', async () => {
  for (const [status, expected] of [[404, 422], [410, 422], [403, 502], [429, 502], [500, 502]]) {
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => new Response(null, { status }) }), errorStatus(expected));
  }
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => { throw new TypeError('fetch failed'); } }), errorStatus(502));
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => { throw new DOMException('timed out', 'TimeoutError'); } }), errorStatus(504));
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => new Response('{}', { headers: { 'content-type': 'application/json' } }) }), errorStatus(502, /page/i));
});

test('reports provider security challenges instead of claiming event metadata is missing', async () => {
  for (const [status, action, body] of [
    [202, 'challenge', ''], // LivePocket currently returns an empty 202 challenge.
    [200, 'challenge', '<html><title>Verification required</title></html>'],
    [405, 'captcha', '<html>Captcha required</html>'],
  ]) {
    const { fetch, calls } = mockFetch({
      [LIVE_URL]: new Response(body, { status, headers: { 'content-type': 'text/html', 'x-amzn-waf-action': action } }),
    });
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(502, /blocked automatic access/i));
    assert.deepEqual(calls.map(call => call.url), [LIVE_URL]);
  }
  await assert.rejects(fetchEventImport(LIVE_URL, {
    fetch: async () => new Response('', { status: 202, headers: { 'content-type': 'text/html' } }),
  }), errorStatus(502, /could not be reached or blocked/i));
  const { fetch, calls } = mockFetch({
    [LIVE_URL]: page(liveHtml()),
    [LIVE_IMAGE]: new Response('', { status: 202, headers: { 'x-amzn-waf-action': 'challenge' } }),
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(502, /blocked automatic access/i));
  assert.deepEqual(calls.map(call => call.url), [LIVE_URL, LIVE_IMAGE]);
});

test('uses the isolated browser only for LivePocket challenges and validates its result', async () => {
  const challenge = () => new Response('', { status: 202, headers: { 'x-amzn-waf-action': 'challenge' } });
  const valid = { name: 'Event & Friends', image: WEBP.toString('base64'), contentType: 'image/webp', extension: '.webp' };
  let calls = 0;
  const browserImport = async (url, signal) => {
    calls++;
    assert.equal(url, LIVE_URL);
    assert.ok(signal instanceof AbortSignal);
    return valid;
  };
  assert.deepEqual(await fetchEventImport(LIVE_URL, { fetch: challenge, browserImport }), { name: valid.name, image: WEBP, contentType: valid.contentType, extension: valid.extension });
  for (const [date, startTime, expected] of [
    ['2026年11月24日(火)', '17:30', '2026-11-24T17:30'],
    ['２０２８年２月２９日（火）', '９：０５', '2028-02-29T09:05'],
    ['2026年2月29日(日)', '17:30', undefined],
    ['2026年11月24日(火)', '17:60', undefined],
    ['2026年11月24日(火)', undefined, undefined],
  ]) {
    const result = await fetchEventImport(LIVE_URL, {
      fetch: challenge, browserImport: async () => ({ ...valid, date, startTime }),
    });
    assert.equal(result.startsAt, expected);
    assert.deepEqual(result.image, WEBP);
  }
  assert.equal(calls, 1);
  await assert.rejects(fetchEventImport(TICKET_URL, { fetch: challenge, browserImport }), errorStatus(502));
  assert.equal(calls, 1);
  for (const bad of [
    { ...valid, image: 'not base64!' },
    { ...valid, image: Buffer.from('not an image').toString('base64') },
    { ...valid, contentType: 'image/png' },
    { ...valid, name: ' '.repeat(5) },
    { ...valid, name: 'x'.repeat(201) },
  ]) {
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch: challenge, browserImport: async () => bad }), errorStatus(502, /blocked automatic access/i));
  }
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: challenge, browserImport: async () => { throw new Error('unavailable'); } }), errorStatus(502, /blocked automatic access/i));
});

test('calls the configured internal browser service after a LivePocket challenge', async () => {
  const previous = process.env.DAIKO_BROWSER_IMPORT_URL;
  let received;
  const service = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received = { method: request.method, url: request.url, body: JSON.parse(Buffer.concat(chunks).toString()) };
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ name: 'Browser event', image: WEBP.toString('base64'), contentType: 'image/webp', extension: '.webp' }));
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  process.env.DAIKO_BROWSER_IMPORT_URL = `http://127.0.0.1:${service.address().port}/import`;
  try {
    const result = await fetchEventImport(LIVE_URL, { fetch: async () => new Response('', { status: 202, headers: { 'x-amzn-waf-action': 'challenge' } }) });
    assert.equal(result.name, 'Browser event');
    assert.deepEqual(result.image, WEBP);
    assert.deepEqual(received, { method: 'POST', url: '/import', body: { url: LIVE_URL } });
  } finally {
    if (previous === undefined) delete process.env.DAIKO_BROWSER_IMPORT_URL; else process.env.DAIKO_BROWSER_IMPORT_URL = previous;
    await new Promise((resolve, reject) => service.close(error => error ? reject(error) : resolve()));
  }
});

test('requires raster MIME and matching magic bytes, rejecting SVG and disguised HTML', async () => {
  for (const response of [
    picture('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'image/svg+xml'),
    picture('<html>challenge page</html>', 'image/webp'),
    picture(png, 'image/webp'),
    picture(WEBP, 'application/octet-stream'),
    picture(Buffer.alloc(0), 'image/png'),
  ]) {
    const { fetch } = mockFetch({ [LIVE_URL]: page(liveHtml()), [LIVE_IMAGE]: response });
    await assert.rejects(fetchEventImport(LIVE_URL, { fetch }), errorStatus(422, /image/i));
  }
  const { fetch } = mockFetch({ [LIVE_URL]: page(liveHtml()), [LIVE_IMAGE]: picture(png, 'image/png') });
  const result = await fetchEventImport(LIVE_URL, { fetch });
  assert.equal(result.extension, '.png');
  assert.deepEqual(result.image, png);
});

test('bounds declared and streamed HTML size and cancels oversized bodies', async () => {
  let cancelled = false;
  const huge = new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
    headers: { 'content-type': 'text/html', 'content-length': String(5 * 1024 * 1024 + 1) },
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => huge }), errorStatus(422, /5 MB/));
  assert.equal(cancelled, true);
  const stream = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(5 * 1024 * 1024)); controller.enqueue(new Uint8Array(1)); controller.close(); },
  }), { headers: { 'content-type': 'text/html' } });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: async () => stream }), errorStatus(422, /5 MB/));
});

test('bounds declared and streamed image size even when Content-Length is missing or false', async () => {
  const declared = mockFetch({
    [LIVE_URL]: page(liveHtml()),
    [LIVE_IMAGE]: picture(WEBP, 'image/webp', { 'content-length': String(50 * 1024 * 1024 + 1) }),
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: declared.fetch }), errorStatus(422, /50 MB/));
  let cancelled = false;
  const chunk = new Uint8Array(1024 * 1024);
  const streamed = mockFetch({
    [LIVE_URL]: page(liveHtml()),
    [LIVE_IMAGE]: new Response(new ReadableStream({
      pull(controller) { controller.enqueue(chunk); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'image/webp', 'content-length': '10' } }),
  });
  await assert.rejects(fetchEventImport(LIVE_URL, { fetch: streamed.fetch }), errorStatus(422, /50 MB/));
  assert.equal(cancelled, true);
});
