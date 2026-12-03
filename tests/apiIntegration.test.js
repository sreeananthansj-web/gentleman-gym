import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, createApiClient } from '../src/services/apiClient.js'

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(body)
    },
  }
}

test('createApiClient builds clean URLs and skips empty query parameters', async () => {
  const calls = []
  const client = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com/',
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return jsonResponse(200, { rows: [], count: 0 })
    },
  })

  await client.get('/api/enquiries', {
    query: { page: 2, pageSize: 10, search: '', status: undefined, goal: null, sort: 'newest' },
  })

  assert.equal(calls.length, 1)
  assert.equal(
    calls[0].url,
    'https://gentleman-gym-backend.onrender.com/api/enquiries?page=2&pageSize=10&sort=newest',
  )
  assert.equal(calls[0].init.method, 'GET')
  assert.equal(calls[0].init.headers.Accept, 'application/json')
  assert.equal(calls[0].init.headers['Content-Type'], undefined)
})

test('createApiClient attaches Bearer token for authenticated requests and rejects missing tokens', async () => {
  const calls = []
  const clientWithToken = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com',
    getAccessToken: async () => 'jwt-token-123',
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return jsonResponse(200, { accountType: 'user', profile: { full_name: 'Sree' } })
    },
  })

  const me = await clientWithToken.get('/api/auth/me', { auth: true })
  assert.equal(me.profile.full_name, 'Sree')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer jwt-token-123')

  const clientNoToken = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com',
    getAccessToken: async () => null,
    fetchImpl: async () => {
      throw new Error('fetch should not be called without a token')
    },
  })

  await assert.rejects(
    () => clientNoToken.get('/api/members', { auth: true }),
    (err) => err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHORIZED',
  )
})

test('createApiClient sends JSON payloads and surfaces backend error codes and messages', async () => {
  const calls = []
  const client = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com',
    getAccessToken: async () => 'admin-jwt',
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      if (url.endsWith('/api/enquiries')) {
        return jsonResponse(429, {
          error: { code: 'RATE_LIMITED', message: 'Too many enquiry submissions.' },
        })
      }
      if (url.endsWith('/api/members')) {
        return jsonResponse(409, {
          error: { code: 'CONFLICT', message: 'A record with this unique value already exists.' },
        })
      }
      return jsonResponse(200, { ok: true })
    },
  })

  await assert.rejects(
    () => client.post('/api/enquiries', { name: 'Rahul', phone: '9895979950', goal: 'Fitness' }),
    (err) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
  )
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json')
  assert.equal(JSON.parse(calls[0].init.body).name, 'Rahul')

  await assert.rejects(
    () => client.post('/api/members', { full_name: 'Rahul', phone: '9895979950' }, { auth: true }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === 'CONFLICT',
  )
})

test('createApiClient handles network failures and timeouts cleanly', async () => {
  const offlineClient = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com',
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch')
    },
  })

  await assert.rejects(
    () => offlineClient.get('/api/trainers/public'),
    (err) => err instanceof ApiError && err.status === 0 && err.code === 'NETWORK_ERROR',
  )

  const slowClient = createApiClient({
    baseUrl: 'https://gentleman-gym-backend.onrender.com',
    timeoutMs: 15,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const abortErr = new Error('Aborted')
          abortErr.name = 'AbortError'
          reject(abortErr)
        })
      }),
  })

  await assert.rejects(
    () => slowClient.get('/api/faqs/public'),
    (err) => err instanceof ApiError && err.status === 408 && err.code === 'TIMEOUT',
  )
})
