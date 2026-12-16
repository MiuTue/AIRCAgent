async function request(path, payload) {
  const response = await fetch(`/api/${path}`, payload ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  } : undefined);
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(typeof problem.detail === 'string' ? problem.detail : `API AIRC trả lỗi ${response.status}.`);
  }
  return response.json();
}

export const api = {
  scene: () => request('scene'),
  start: (input) => request('sessions', input),
  action: (sessionId, input) => request(`sessions/${sessionId}/actions`, input),
  roomQuestion: (pointId, question) => request(`exhibits/${pointId}/ask`, { question }),
  log: (sessionId) => `/api/sessions/${sessionId}/log`,
};
