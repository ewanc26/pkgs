/**
 * Tests for the live ListenBrainz API fetcher (fetchListenBrainzListens).
 *
 * Mocks globalThis.fetch with ListenBrainz-shaped responses. No test touches
 * the network, and none uses a real token.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  fetchListenBrainzListens,
  validateListenBrainzToken,
  convertListenBrainzToPlayRecord,
} from '@ewanc26/croft-click-core';
import {
  FIXTURE_TOKEN,
  FIXTURE_USER,
  VALID_TOKEN_RESPONSE,
  INVALID_TOKEN_RESPONSE,
  fixtureListen,
  fixturePage,
  listensResponse,
} from './fixtures/listenbrainz-api.js';

interface SeenRequest {
  url: URL;
  authorization: string | undefined;
}

type Handler = (req: SeenRequest) => Response;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Runs `run` with fetch replaced by `handler`, recording every request. */
async function withMockFetch<T>(handler: Handler, run: (seen: SeenRequest[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const seen: SeenRequest[] = [];
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const req = {
      url: new URL(String(input)),
      authorization: headers.Authorization,
    };
    seen.push(req);
    return handler(req);
  }) as typeof fetch;
  try {
    return await run(seen);
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** Routes the two endpoints the fetcher uses; `listens` answers the listens endpoint in order. */
function routeFixture(listens: Array<() => Response>): Handler {
  let next = 0;
  return (req) => {
    if (req.url.pathname === '/1/validate-token') return json(VALID_TOKEN_RESPONSE);
    const reply = listens[Math.min(next, listens.length - 1)];
    next++;
    return reply();
  };
}

const NO_PACING = { minIntervalMs: 0 };

describe('fetchListenBrainzListens', () => {
  it('rejects a blank token without making a request', async () => {
    await withMockFetch(
      () => json({}),
      async (seen) => {
        await assert.rejects(() => fetchListenBrainzListens('   ', NO_PACING), /token is required/i);
        assert.strictEqual(seen.length, 0);
      },
    );
  });

  it('sends the token only as an Authorization header, never in the URL', async () => {
    await withMockFetch(routeFixture([() => json(listensResponse([fixtureListen(1700000000)]))]), async (seen) => {
      await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
      assert.ok(seen.length >= 2);
      for (const req of seen) {
        assert.strictEqual(req.authorization, `Token ${FIXTURE_TOKEN}`);
        assert.ok(!req.url.toString().includes(FIXTURE_TOKEN), 'token must not appear in a URL');
      }
    });
  });

  it('returns the username the token belongs to and the listens from one short page', async () => {
    const listens = [fixtureListen(1700000300), fixtureListen(1700000200), fixtureListen(1700000100)];
    await withMockFetch(routeFixture([() => json(listensResponse(listens))]), async (seen) => {
      const result = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
      assert.strictEqual(result.username, FIXTURE_USER);
      assert.deepStrictEqual(result.records, listens);
      const listensRequests = seen.filter((r) => r.url.pathname.endsWith('/listens'));
      assert.strictEqual(listensRequests.length, 1, 'a short page ends paging');
      assert.strictEqual(listensRequests[0].url.searchParams.get('count'), '1000');
      assert.strictEqual(listensRequests[0].url.searchParams.get('max_ts'), null);
    });
  });

  it('pages with max_ts set to the oldest listen seen so far, with no gaps', async () => {
    // Page 1 is full (1000 listens); page 2 is short, so paging stops there.
    const firstPage = listensResponse(fixturePage(100000, 1000));
    const oldestOnFirstPage = 100000 - 999;
    const secondPage = listensResponse(fixturePage(oldestOnFirstPage - 1, 3));

    await withMockFetch(routeFixture([() => json(firstPage), () => json(secondPage)]), async (seen) => {
      const result = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
      const listensRequests = seen.filter((r) => r.url.pathname.endsWith('/listens'));
      assert.strictEqual(listensRequests.length, 2);
      // max_ts is exclusive, so +1 keeps listens that share the oldest timestamp.
      assert.strictEqual(listensRequests[1].url.searchParams.get('max_ts'), String(oldestOnFirstPage + 1));
      assert.strictEqual(result.records.length, 1003);
    });
  });

  it('keeps listens that share a timestamp across a page boundary, without duplicates', async () => {
    // Page 1 ends with two listens at 99002; only one of them fits in the full page.
    const pageOne = [...fixturePage(100000, 999), fixtureListen(99002, 'Twin')];
    // Page 2 (max_ts = 99003) returns the rest of that timestamp, then older listens.
    const pageTwo = [fixtureListen(99002, 'Twin'), fixtureListen(99002, 'Other'), fixtureListen(99001, 'Older')];

    await withMockFetch(
      routeFixture([() => json(listensResponse(pageOne)), () => json(listensResponse(pageTwo))]),
      async () => {
        const { records } = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
        assert.strictEqual(records.filter((r) => r.track_metadata.track_name === 'Twin').length, 1);
        assert.ok(
          records.some((r) => r.track_metadata.track_name === 'Other'),
          'the second listen at 99002 is kept',
        );
        assert.ok(records.some((r) => r.track_metadata.track_name === 'Older'));
        // 1000 from page one (including Twin), plus Other and Older. The repeated Twin is dropped.
        assert.strictEqual(records.length, 1002);
      },
    );
  });

  it('waits out a 429 using X-RateLimit-Reset-In, then succeeds', async () => {
    let listensCalls = 0;
    const handler: Handler = (req) => {
      if (req.url.pathname === '/1/validate-token') return json(VALID_TOKEN_RESPONSE);
      listensCalls++;
      if (listensCalls === 1) return json({ code: 429 }, 429, { 'X-RateLimit-Reset-In': '0' });
      return json(listensResponse([fixtureListen(1700000000)]));
    };
    await withMockFetch(handler, async () => {
      const { records } = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
      assert.strictEqual(records.length, 1);
      assert.strictEqual(listensCalls, 2);
    });
  });

  it('gives a clear rate-limit error when 429 persists', async () => {
    const handler: Handler = (req) => {
      if (req.url.pathname === '/1/validate-token') return json(VALID_TOKEN_RESPONSE);
      return json({ code: 429 }, 429, { 'X-RateLimit-Reset-In': '0' });
    };
    await withMockFetch(handler, async () => {
      await assert.rejects(
        () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
        (err: Error) => {
          assert.match(err.message, /rate limit reached/i);
          assert.ok(!err.message.includes(FIXTURE_TOKEN));
          return true;
        },
      );
    });
  });

  it('explains an invalid token without repeating it', async () => {
    await withMockFetch(
      () => json(INVALID_TOKEN_RESPONSE),
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
          (err: Error) => {
            assert.match(err.message, /refused the token/i);
            assert.ok(!err.message.includes(FIXTURE_TOKEN));
            return true;
          },
        );
      },
    );
  });

  it('treats an HTTP 401 from the token check as an invalid token', async () => {
    await withMockFetch(
      () => json({ code: 401 }, 401),
      async () => {
        await assert.rejects(() => validateListenBrainzToken(FIXTURE_TOKEN, NO_PACING), /refused the token/i);
      },
    );
  });

  it('reports an unknown user clearly', async () => {
    await withMockFetch(
      (req) => (req.url.pathname === '/1/validate-token' ? json(VALID_TOKEN_RESPONSE) : json({ code: 404 }, 404)),
      async () => {
        await assert.rejects(() => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING), /was not found/i);
      },
    );
  });

  it('turns a network failure into a readable error that does not include the token', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    try {
      await assert.rejects(
        () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
        (err: Error) => {
          assert.match(err.message, /Could not reach ListenBrainz/);
          assert.ok(!err.message.includes(FIXTURE_TOKEN));
          return true;
        },
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('returns records the existing ListenBrainz converter accepts', async () => {
    await withMockFetch(routeFixture([() => json(listensResponse([fixtureListen(1700000000)]))]), async () => {
      const { records } = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
      const play = convertListenBrainzToPlayRecord(records[0], 'malachite/test');
      assert.ok(play, 'a fetched listen converts to a play record');
    });
  });
});

describe('fetchListenBrainzListens failure handling', () => {
  it('waits the default 5 seconds on a 429 that has no X-RateLimit-Reset-In header', async () => {
    let listenCalls = 0;
    await withMockFetch(
      (req) => {
        if (req.url.pathname === '/1/validate-token') return json(VALID_TOKEN_RESPONSE);
        listenCalls++;
        return listenCalls === 1
          ? new Response('', { status: 429 })
          : json(listensResponse([fixtureListen(1700000100)]));
      },
      async () => {
        const started = Date.now();
        const result = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
        const elapsed = Date.now() - started;
        assert.strictEqual(result.records.length, 1);
        assert.ok(elapsed >= 4500, `expected a wait of about 5 seconds, got ${elapsed} ms`);
      },
    );
  });

  it('rejects with AbortError when the signal aborts while the response body is read', async () => {
    const controller = new AbortController();
    await withMockFetch(
      (req) => {
        if (req.url.pathname === '/1/validate-token') return json(VALID_TOKEN_RESPONSE);
        const body = new Response(null, { status: 200 });
        Object.defineProperty(body, 'json', {
          value: async () => {
            controller.abort();
            throw new DOMException('Aborted', 'AbortError');
          },
        });
        return body;
      },
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, { ...NO_PACING, signal: controller.signal }),
          (err: Error) => err.name === 'AbortError',
        );
      },
    );
  });

  it('stops with an error, not a silent truncation, when a full page has no readable listens', async () => {
    const unreadable = Array.from({ length: 1000 }, () => ({ not: 'a listen' }));
    await withMockFetch(
      routeFixture([() => json({ payload: { listens: unreadable } })]),
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
          /full page with no readable listens/,
        );
      },
    );
  });
});

describe('fetchListenBrainzListens guards against silent truncation', () => {
  it('fails when a full page adds nothing new, instead of ending the history early', async () => {
    // Every listen shares one timestamp, so the second page (max_ts just above it) repeats the first.
    const samePage = Array.from({ length: 1000 }, (_, i) => fixtureListen(1700000000, `Same ${i}`));
    await withMockFetch(
      routeFixture([() => json(listensResponse(samePage)), () => json(listensResponse(samePage))]),
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
          /full page with no new listens/,
        );
      },
    );
  });

  it('treats a 200 without a listens payload (a proxy page, say) as an error, not an empty history', async () => {
    await withMockFetch(
      routeFixture([() => new Response('<html>captive portal</html>', { status: 200 })]),
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
          /unexpected response/,
        );
      },
    );
  });

  it('reports a 429 on the token check as rate limiting, not as a bad token', async () => {
    await withMockFetch(
      (req) => (req.url.pathname === '/1/validate-token'
        ? new Response('{"code":429}', { status: 429, headers: { 'X-RateLimit-Reset-In': '0' } })
        : json(listensResponse([]))),
      async () => {
        await assert.rejects(
          () => fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING),
          /rate limit reached/,
        );
      },
    );
  });
});

describe('fetchListenBrainzListens counts unreadable listens', () => {
  it('leaves them out of the records and reports how many', async () => {
    const unreadable = { listened_at: 1700000100, track_metadata: { artist_name: 'Fixture Artist' } };
    const listens = [fixtureListen(1700000300), fixtureListen(1700000200), unreadable];
    await withMockFetch(
      routeFixture([() => json({ payload: { count: listens.length, user_id: FIXTURE_USER, listens } })]),
      async () => {
        const result = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
        assert.equal(result.records.length, 2);
        assert.equal(result.dropped, 1);
      },
    );
  });
});

describe('fetchListenBrainzListens counts an unreadable listen once across pages', () => {
  it('does not count a boundary listen twice when the next page returns it again', async () => {
    // First page: 999 readable listens plus one unreadable one, so the page is full (1000) and
    // paging continues. The unreadable listen is the oldest, so the next page overlaps it.
    const readable = Array.from({ length: 999 }, (_, i) => fixtureListen(1700002000 - i));
    const unreadable = { listened_at: 1700000000 - 999 + 1, track_metadata: { artist_name: 'Fixture Artist' } };
    const firstPage = [...readable, unreadable];
    // Second page overlaps at the boundary: the unreadable listen comes back, plus one new readable listen.
    const secondPage = [unreadable, fixtureListen(1700000000 - 999 - 1)];
    await withMockFetch(
      routeFixture([
        () => json({ payload: { count: firstPage.length, user_id: FIXTURE_USER, listens: firstPage } }),
        () => json({ payload: { count: secondPage.length, user_id: FIXTURE_USER, listens: secondPage } }),
      ]),
      async () => {
        const result = await fetchListenBrainzListens(FIXTURE_TOKEN, NO_PACING);
        assert.equal(result.dropped, 1);
      },
    );
  });
});
