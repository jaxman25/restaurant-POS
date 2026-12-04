"""Phase 1 of docs/TESTING_STRATEGY.md: authentication and session.

Malformed-PIN cases stop before the database, so they run anywhere. Anything
that needs a real account is skipped unless ``POS_SMOKE_PIN`` is set:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_auth_phase1 -v

Each test uses its own ``X-Forwarded-For`` so the login rate limiter's buckets
do not leak between tests. That header is how the limiter identifies a client,
which is also worth remembering when reading these tests.
"""
import hashlib
import os
import time
import unittest
from datetime import timedelta

from app import create_app
from app.security import RateLimiter
from db import get_db_connection, release_db_connection

SMOKE_PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    """True when the configured PostgreSQL instance accepts a connection."""
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


def client_ip(label):
    """Deterministic, unique client address per test."""
    digest = hashlib.sha256(label.encode()).hexdigest()
    return f"10.{int(digest[0:2], 16)}.{int(digest[2:4], 16)}.{int(digest[4:6], 16)}"


class AuthTestBase(unittest.TestCase):
    """Shared app and a per-test client address."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def login(self, pin, address=None):
        return self.client.post(
            '/api/auth/login',
            json={'pin': pin},
            headers={'X-Forwarded-For': address or self.address},
        )

    @property
    def address(self):
        return client_ip(f'{type(self).__name__}.{self._testMethodName}')


class PinFormatTest(AuthTestBase):
    """Malformed PINs are rejected before any database work."""

    def assert_rejected(self, payload, label):
        response = self.client.post(
            '/api/auth/login', json=payload, headers={'X-Forwarded-For': self.address}
        )
        self.assertEqual(response.status_code, 400, f'{label}: {response.get_data(as_text=True)}')
        self.assertFalse(response.get_json()['success'], label)

    def test_rejects_short_pin(self):
        self.assert_rejected({'pin': '12345'}, '5 digits')

    def test_rejects_long_pin(self):
        self.assert_rejected({'pin': '123456789'}, '9 digits')

    def test_rejects_missing_pin(self):
        self.assert_rejected({}, 'no pin')
        self.assert_rejected({'pin': None}, 'null pin')
        self.assert_rejected({'pin': ''}, 'empty pin')

    def test_rejects_non_digit_pin(self):
        self.assert_rejected({'pin': 'abcdef'}, 'letters')
        self.assert_rejected({'pin': '12345a'}, 'trailing letter')
        self.assert_rejected({'pin': ' 123456'}, 'leading space')

    def test_rejects_non_string_pin(self):
        """A JSON number must be a 400, not an unhandled 500."""
        self.assert_rejected({'pin': 123456}, 'number')

    def test_rejects_non_ascii_digits(self):
        """Arabic-Indic digits pass str.isdigit() but can never match a PIN."""
        self.assert_rejected({'pin': '١٢٣٤٥٦'}, 'arabic-indic digits')

    def test_rejects_unparseable_body(self):
        """A request that is not JSON, or is the JSON literal null, is a 400."""
        raw = self.client.post(
            '/api/auth/login', data='not json',
            content_type='application/json', headers={'X-Forwarded-For': self.address},
        )
        self.assertEqual(raw.status_code, 400, raw.get_data(as_text=True))
        null = self.client.post(
            '/api/auth/login', data='null',
            content_type='application/json', headers={'X-Forwarded-For': self.address},
        )
        self.assertEqual(null.status_code, 400, null.get_data(as_text=True))

    def test_failures_still_count_toward_the_limit(self):
        """Rejecting bad formats must not become a way to dodge the limiter."""
        statuses = [
            self.client.post(
                '/api/auth/login', json={'pin': 'abc'},
                headers={'X-Forwarded-For': client_ip('format-flood')},
            ).status_code
            for _ in range(6)
        ]
        self.assertEqual(statuses[:5], [400] * 5, statuses)
        self.assertEqual(statuses[5], 429, statuses)


class UnknownPinTest(AuthTestBase):
    """An unknown PIN is a 401 and says nothing about which users exist."""

    def setUp(self):
        if not database_available():
            self.skipTest('database unavailable')

    def test_unknown_pin_is_401(self):
        response = self.login('918273')
        self.assertEqual(response.status_code, 401, response.get_data(as_text=True))
        body = response.get_json()
        self.assertFalse(body['success'])
        self.assertEqual(body['error'], 'Invalid PIN')
        self.assertNotIn('user', body)


class RateLimitTest(AuthTestBase):
    """Failures are throttled; successful logins are not."""

    def test_blocks_after_five_failures(self):
        statuses = [self.login('99999999').status_code for _ in range(6)]
        self.assertEqual(statuses[:5], [401] * 5, statuses)
        self.assertEqual(statuses[5], 429, statuses)

    def test_blocked_response_carries_retry_after(self):
        for _ in range(5):
            self.login('99999999')
        response = self.login('99999999')
        self.assertEqual(response.status_code, 429)
        self.assertTrue(response.headers.get('Retry-After'))
        self.assertIn('retry_after', response.get_json())

    def test_failures_also_block_a_correct_pin(self):
        """The limit guards the endpoint, not just one wrong PIN."""
        for _ in range(5):
            self.login('99999999')
        response = self.login(SMOKE_PIN or '99999999')
        self.assertEqual(response.status_code, 429, response.get_data(as_text=True))

    @unittest.skipUnless(SMOKE_PIN, 'set POS_SMOKE_PIN to test successful logins')
    def test_successful_logins_do_not_consume_the_quota(self):
        """Six shift changes in a minute must not lock the till."""
        statuses = [self.login(SMOKE_PIN).status_code for _ in range(6)]
        self.assertEqual(statuses, [200] * 6)

    def test_rejection_is_per_client(self):
        for _ in range(5):
            self.login('99999999')
        self.assertEqual(self.login('99999999').status_code, 429)
        # A different till on the same network has its own bucket.
        other = self.client.post(
            '/api/auth/login',
            json={'pin': '99999999'},
            headers={'X-Forwarded-For': client_ip('someone-else')},
        )
        self.assertEqual(other.status_code, 401)


@unittest.skipUnless(SMOKE_PIN, 'set POS_SMOKE_PIN to run session tests')
class SessionTest(AuthTestBase):
    """Session lifecycle: login, identity, logout, expiry."""

    def setUp(self):
        if not database_available():
            self.skipTest('database unavailable')
        response = self.login(SMOKE_PIN)
        if response.status_code != 200:
            self.skipTest(f'login failed: {response.status_code}')

    def test_me_returns_the_logged_in_user(self):
        body = self.client.get('/api/auth/me').get_json()
        self.assertTrue(body['authenticated'])
        self.assertTrue(body['user']['name'])
        self.assertIn('permissions', body['user'])

    def test_me_is_401_without_a_session(self):
        fresh = self.app.test_client()
        self.assertEqual(fresh.get('/api/auth/me').status_code, 401)

    def test_logout_clears_the_session(self):
        self.assertEqual(self.client.post('/api/auth/logout').status_code, 200)
        self.assertEqual(self.client.get('/api/auth/me').status_code, 401)

    def test_expired_session_cookie_is_rejected(self):
        """The server, not just the browser, enforces the 8-hour lifetime."""
        app = create_app()
        app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(seconds=1)
        client = app.test_client()
        response = client.post(
            '/api/auth/login', json={'pin': SMOKE_PIN},
            headers={'X-Forwarded-For': client_ip('expiry')},
        )
        if response.status_code != 200:
            self.skipTest(f'login failed: {response.status_code}')
        self.assertEqual(client.get('/api/auth/me').status_code, 200)
        time.sleep(2)
        self.assertEqual(client.get('/api/auth/me').status_code, 401)


@unittest.skipUnless(SMOKE_PIN, 'set POS_SMOKE_PIN to run change-PIN tests')
class ChangePinTest(AuthTestBase):
    """Change PIN: guarded, validated, and never writes a bad value."""

    def setUp(self):
        if not database_available():
            self.skipTest('database unavailable')
        response = self.login(SMOKE_PIN)
        if response.status_code != 200:
            self.skipTest(f'login failed: {response.status_code}')

    def change(self, current, new):
        return self.client.post('/api/auth/change-pin', json={'currentPin': current, 'newPin': new})

    def test_requires_a_session(self):
        fresh = self.app.test_client()
        response = fresh.post('/api/auth/change-pin', json={'currentPin': '1', 'newPin': '123456'})
        self.assertEqual(response.status_code, 401)

    def test_requires_both_pins(self):
        self.assertEqual(self.change(None, '123456').status_code, 400)
        self.assertEqual(self.change(SMOKE_PIN, None).status_code, 400)

    def test_rejects_short_or_non_digit_new_pin(self):
        self.assertEqual(self.change(SMOKE_PIN, '12345').status_code, 400)
        self.assertEqual(self.change(SMOKE_PIN, '123456789').status_code, 400)
        self.assertEqual(self.change(SMOKE_PIN, 'abcdef').status_code, 400)

    def test_rejects_wrong_current_pin(self):
        response = self.change('00000000', '654321')
        self.assertEqual(response.status_code, 401)
        self.assertFalse(response.get_json()['success'])

    def test_pin_is_not_changed_by_a_rejected_request(self):
        """A 401 leaves the PIN untouched, so the old one still logs in."""
        self.change('00000000', '654321')
        self.assertEqual(self.login(SMOKE_PIN).status_code, 200)


class LimiterCleanupTest(unittest.TestCase):
    """Cleanup must not forget entries that are still inside a window."""

    def _entry(self, limiter, window):
        limiter.peek('10.0.0.9', 'auth.login', limit=5, window=window)
        limiter.consume('10.0.0.9', 'auth.login', window=window)
        client_id = limiter._get_client_id('10.0.0.9', 'auth.login')
        with limiter._lock:
            limiter._cache[client_id]['last_request'] = time.time() - 200
        return client_id

    def test_long_window_survives_cleanup(self):
        """LOGIN_RATE_WINDOW=300 must not be under-enforced by a 120s sweep."""
        limiter = RateLimiter()
        client_id = self._entry(limiter, window=300)
        limiter._cleanup_expired(time.time())
        self.assertIn(client_id, limiter._cache)

    def test_default_window_is_still_reclaimed(self):
        limiter = RateLimiter()
        client_id = self._entry(limiter, window=60)
        limiter._cleanup_expired(time.time())
        self.assertNotIn(client_id, limiter._cache)


if __name__ == '__main__':
    unittest.main()
