let csrfToken = ''

export async function api(path, data, params) {
  let response
  try {
    response = await fetch('/api/' + path + '/' + (params ? '?' + new URLSearchParams(params) : ''), {
      method: data === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    })
  } catch {
    throw new Error('Could not connect. Check that the backend is running, then retry.')
  }
  const result = await response.json().catch(() => null)
  if (result?.csrfToken) csrfToken = result.csrfToken
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'The server could not complete this request. Please retry.')
    error.status = response.status
    throw error
  }
  return result
}
