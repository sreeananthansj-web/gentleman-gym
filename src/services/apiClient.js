import { supabase } from './supabase.js'

const DEFAULT_TIMEOUT_MS = 25_000

const rawBaseUrl = (import.meta.env?.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

export const apiBaseUrl = /^https?:\/\//.test(rawBaseUrl) ? rawBaseUrl : ''
export const isApiConfigured = apiBaseUrl.length > 0

export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

async function defaultGetAccessToken() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token ?? null
}

function buildUrl(baseUrl, path, query) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = new URL(`${baseUrl}${normalizedPath}`)
  if (query && typeof query === 'object') {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }
  }
  return url.toString()
}

function defaultStatusMessage(status) {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return 'You do not have permission to perform this action.'
  if (status === 404) return 'The requested resource was not found.'
  if (status === 409) return 'A record with that value already exists.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  return 'Something went wrong while communicating with the server.'
}

export function createApiClient({
  baseUrl = apiBaseUrl,
  fetchImpl = (...args) => globalThis.fetch(...args),
  getAccessToken = defaultGetAccessToken,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const cleanBase = String(baseUrl ?? '').trim().replace(/\/+$/, '')

  async function request(path, { method = 'GET', query, body, auth = false, signal } = {}) {
    if (!cleanBase) {
      throw new ApiError(500, 'API_UNCONFIGURED', 'Backend API base URL is not configured.')
    }

    const headers = { Accept: 'application/json' }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }

    if (auth) {
      const token = await getAccessToken()
      if (!token) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.')
      }
      headers.Authorization = `Bearer ${token}`
    }

    const controller = new AbortController()
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
    const onExternalAbort = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onExternalAbort, { once: true })
    }

    let response
    try {
      response = await fetchImpl(buildUrl(cleanBase, path, query), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new ApiError(
          408,
          'TIMEOUT',
          'The server took too long to respond. Please try again in a moment.',
        )
      }
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Could not reach the server. Check your internet connection and try again.',
      )
    } finally {
      globalThis.clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onExternalAbort)
    }

    const text = await response.text()
    let payload = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = null
      }
    }

    if (!response.ok) {
      const errObj = payload?.error ?? {}
      const code = errObj.code || `HTTP_${response.status}`
      const message = errObj.message || defaultStatusMessage(response.status)
      throw new ApiError(response.status, code, message, errObj.details)
    }

    return payload
  }

  return {
    request,
    get: (path, options) => request(path, { ...options, method: 'GET' }),
    post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
    patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
    delete: (path, options) => request(path, { ...options, method: 'DELETE' }),
  }
}

export const apiClient = createApiClient()
