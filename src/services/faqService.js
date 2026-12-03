import { apiClient, isApiConfigured } from './apiClient'
import { requireSupabase } from './supabase'
import { unwrap } from '../utils/errors'
import { nextDisplayOrder } from './serviceUtils'

const COLUMNS = 'id, question, answer, display_order, is_active, created_at'

function mapPublicFaq(row) {
  return { id: row.id, q: row.question, a: row.answer }
}

/** Public site: active FAQs shaped like the static list ({ q, a }). */
export async function listPublicFaqs() {
  if (isApiConfigured) {
    const data = await apiClient.get('/api/faqs/public')
    return (data?.rows ?? []).map(mapPublicFaq)
  }

  const sb = requireSupabase()
  const rows = unwrap(
    await sb.from('faqs').select(COLUMNS).eq('is_active', true).order('display_order', { ascending: true }),
  )
  return (rows ?? []).map(mapPublicFaq)
}

export async function listFaqs() {
  if (isApiConfigured) {
    const data = await apiClient.get('/api/faqs', { auth: true })
    return data?.rows ?? []
  }

  const sb = requireSupabase()
  return (
    unwrap(
      await sb.from('faqs').select(COLUMNS).order('display_order', { ascending: true }),
      'Could not load FAQs.',
    ) ?? []
  )
}

export async function saveFaq({ id, question, answer, is_active }) {
  const payload = { question: question.trim(), answer: answer.trim(), is_active: Boolean(is_active) }
  if (isApiConfigured) {
    return id
      ? apiClient.patch(`/api/faqs/${id}`, payload, { auth: true })
      : apiClient.post('/api/faqs', payload, { auth: true })
  }

  const sb = requireSupabase()
  if (id) {
    return unwrap(
      await sb.from('faqs').update(payload).eq('id', id).select(COLUMNS).single(),
      'Could not save the FAQ.',
    )
  }
  payload.display_order = await nextDisplayOrder('faqs')
  return unwrap(await sb.from('faqs').insert(payload).select(COLUMNS).single(), 'Could not add the FAQ.')
}

export async function setFaqActive(id, isActive) {
  if (isApiConfigured) {
    await apiClient.patch(`/api/faqs/${id}/active`, { is_active: isActive }, { auth: true })
    return
  }

  const sb = requireSupabase()
  unwrap(await sb.from('faqs').update({ is_active: isActive }).eq('id', id).select('id').single())
}

export async function deleteFaq(id) {
  if (isApiConfigured) {
    await apiClient.delete(`/api/faqs/${id}`, { auth: true })
    return
  }

  const sb = requireSupabase()
  const rows = unwrap(await sb.from('faqs').delete().eq('id', id).select('id'), 'Could not delete the FAQ.')
  if (!rows?.length) throw new Error('The FAQ could not be deleted.')
}
