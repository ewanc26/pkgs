/**
 * Response fixtures for the ListenBrainz API tests. Shapes follow
 * https://listenbrainz.readthedocs.io/en/latest/users/json.html. The token is a
 * placeholder, not a real credential.
 */

export const FIXTURE_TOKEN = 'fixture-token-not-real-0000000000000000';
export const FIXTURE_USER = 'fixture-user';

export interface FixtureListen {
  listened_at: number;
  track_metadata: {
    artist_name: string;
    track_name: string;
    release_name?: string;
  };
}

export function fixtureListen(listenedAt: number, trackName = `Track ${listenedAt}`): FixtureListen {
  return {
    listened_at: listenedAt,
    track_metadata: {
      artist_name: 'Fixture Artist',
      track_name: trackName,
      release_name: 'Fixture Album',
    },
  };
}

/** A descending page of `count` listens starting at `startTs` (one per second). */
export function fixturePage(startTs: number, count: number): FixtureListen[] {
  return Array.from({ length: count }, (_, i) => fixtureListen(startTs - i));
}

export function listensResponse(listens: FixtureListen[]) {
  return { payload: { count: listens.length, user_id: FIXTURE_USER, listens } };
}

export const VALID_TOKEN_RESPONSE = {
  code: 200,
  message: 'Token valid.',
  valid: true,
  user_name: FIXTURE_USER,
};

export const INVALID_TOKEN_RESPONSE = {
  code: 200,
  message: 'Token invalid.',
  valid: false,
};
