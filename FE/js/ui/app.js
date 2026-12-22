import { api } from '../api/client.js';
import { mountGallery } from '../scene/navigator.js';
import { enableHeadset } from '../webxr/headset.js';
import { drawMap } from './minimap.js';

const get = (id) => document.getElementById(id);
const status = get('connection');
const form = get('tour-form');
const start = form.querySelector('button[type="submit"]');
const locationName = get('location-name');
const questionInput = get('question');
const send = get('send-button');
const walk = get('walk-button');
const interact = get('interaction-button');
const message = get('tour-message');
const cards = get('point-card');
const answerArea = get('answer');
const tourState = get('tour-state');
const route = get('route-list');
const blocker = get('block-point');
const block = get('block-button');
const end = get('end-button');
const planner = get('planner');
const map = get('minimap');

let catalog = null;
let gallery = null;
let tour = null;
let activeCard = null;
let activeAnswer = null;
let position = null;
let busy = false;
let plannerLabel = null;
const getPoint = (id) => catalog?.exhibits.find((point) => point.id === id);
const isActive = () => Boolean(tour && !tour.end_reason);
function setMessage(text = '', error = false) {
  message.textContent = text;
  message.dataset.error = String(error);
}

function onConnection(state, text) {
  status.dataset.status = state;
  status.querySelector('span').textContent = text;
}

function buildRoomButtons() {
  const icons = {
    ST: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
    VR: 'M4 6h16q2 0 2 3v7q0 4-4 2l-4-4h-4l-4 4q-4 2-4-2V9q0-3 2-3z M6 10h2 M16 10h2',
    QA: 'M3 4h18v14H9l-5 4v-4H3z M9 9a3 3 0 1 1 4 3l-1 1 M12 15h.1',
    CAM: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  };
  for (const point of catalog.exhibits) {
    const button = document.createElement('button');
    button.dataset.id = point.id;
    button.style.setProperty('--room', catalog.scene.rooms.find(r => r.id === point.room_id)?.accent_color || '#ace');
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[point.id] || icons.ST}"/></svg><span></span><small></small>`;
    button.querySelector('span').textContent = point.name.replace('AIRC-', '').replace('Tham quan ảo VR/AR','VR/AR');
    button.addEventListener('click', () => {
      gallery.walkTo(point.id);
      get('viewport').focus({ preventScroll: true });
    });
    get('rooms').append(button);
  }
}

function updateControls() {
  const open = isActive();
  const hasNext = open && Boolean(tour.next_exhibit_id);
  const nearby = position?.near === tour?.next_exhibit_id ? tour?.next_exhibit_id : null;
  for (const button of get('rooms').children) {
    const id = button.dataset.id;
    const closed = tour?.closed.includes(id);
    const here = activeCard?.id === id;
    const next = hasNext && tour.next_exhibit_id === id;
    button.disabled = busy || closed || (open && !next && !tour.viewed.includes(id));
    button.setAttribute('aria-current', here ? 'location' : 'false');
    button.querySelector('small').textContent = closed ? 'Đã đóng' : here ? 'Bạn đang ở đây' : next ? 'Tiếp theo ↗' : tour?.viewed.includes(id) ? 'Đã xem' : id + ' · ' + getPoint(id).duration_s + ' giây';
  }
  start.disabled = busy || !catalog;
  for (const input of [get('topic'), get('budget')]) input.disabled = busy;
  end.disabled = busy;
  block.disabled = busy || !blocker.value;
  blocker.disabled = busy || !blocker.value;
  const canAsk = activeCard && !tour?.closed.includes(activeCard.id);
  questionInput.disabled = send.disabled = busy || !canAsk;
  questionInput.placeholder = canAsk ? `Hỏi về ${activeCard.id}…` : 'Vào phòng để hỏi AI…';
  interact.hidden = !hasNext || !nearby;
  interact.disabled = busy;
  walk.hidden = !gallery || (!position?.walking && (!hasNext || Boolean(nearby)));
  walk.disabled = busy;
  walk.textContent = position?.walking ? 'Dừng di chuyển' : `Đi đến ${tour?.next_exhibit_id || 'trạm'} ↗`;
}

async function perform(action) {
  if (busy) return;
  busy = true;
  updateControls();
  try { await action(); }
  catch (error) { setMessage(error.message, true); }
  finally { busy = false; updateControls(); }
}

function appendRouteRow(id, state) {
  const item = getPoint(id);
  if (!item) return;
  const li = document.createElement('li');
  li.className = state;
  const code = document.createElement('span');
  code.className = 'route-code';
  code.textContent = id;
  const title = document.createElement('span');
  title.textContent = item.name;
  const detail = document.createElement('small');
  detail.textContent = state === 'viewed' ? 'Đã xem' : state === 'next' ? 'Tiếp theo' : `${item.duration_s} giây`;
  li.append(code, title, detail);
  route.append(li);
}

function renderTrace(tools) {
  const list = get('tool-list');
  list.replaceChildren();
  for (const tool of tools) {
    const row = document.createElement('div');
    const pre = document.createElement('pre');
    pre.textContent = JSON.stringify({ input: tool.input, result: tool.result }, null, 2);
    const heading = document.createElement('b');
    heading.textContent = tool.tool;
    row.append(heading, pre);
    list.append(row);
  }
  get('tool-details').hidden = tools.length === 0;
}

function applyTour(result) {
  tour = result;
  const open = isActive();
  if (result.planner) plannerLabel = { react_verified: 'Gemma', rules_fallback: 'Dự phòng', rules: 'Theo luật', fixed: 'Giữ tuyến' }[result.planner];
  planner.hidden = !plannerLabel;
  planner.textContent = plannerLabel || '';
  form.hidden = true;
  tourState.hidden = false;
  end.hidden = !open;
  get('new-button').hidden = open;
  const download = get('download-log');
  download.hidden = open;
  download.href = api.log(result.session_id);
  get('simulation').hidden = !open;
  get('remaining').textContent = `Còn ${result.remaining_s} giây`;
  route.replaceChildren();
  for (const id of result.viewed) appendRouteRow(id, 'viewed');
  if (open) for (const id of result.remaining_route) appendRouteRow(id, id === result.next_exhibit_id ? 'next' : 'queued');
  const oldValue = blocker.value;
  blocker.replaceChildren();
  for (const point of catalog.exhibits.filter((item) => !result.closed.includes(item.id))) {
    const option = new Option(`${point.id} · ${point.name}`, point.id);
    blocker.add(option);
  }
  if ([...blocker.options].some((option) => option.value === oldValue)) blocker.value = oldValue;
  else if (result.remaining_route.includes('VR')) blocker.value = 'VR';
  else if (result.next_exhibit_id) blocker.value = result.next_exhibit_id;
  const recap = get('recap');
  recap.hidden = open;
  recap.replaceChildren();
  if (!open) {
    for (const change of result.route_changes || []) {
      const row = document.createElement('p');
      row.textContent = `${change.blocked_exhibit_id} đóng · ${change.explanation} Tuyến còn lại ${change.route.join(' → ') || 'trống'}.`;
      recap.append(row);
    }
  }
  if (position) drawMap(map, catalog, position, tour);
  const finalText = result.end_reason
    ? `Tuyến ban đầu ${result.initial_route.join(' → ') || 'rỗng'}. ${result.end_explanation}`
    : result.explanation;
  if (finalText) setMessage(finalText);
  gallery?.setTour(result.next_exhibit_id, result.closed);
  renderTrace(result.tools || []);
  updateCardStatus();
  updateControls();
}

function updateCardStatus() {
  if (!activeCard) return;
  const closed = tour?.closed.includes(activeCard.id);
  for (const button of get('suggestions').querySelectorAll('button')) button.disabled = Boolean(closed);
  get('point-visit-status').textContent = closed ? 'Phòng đang đóng trong phiên.'
    : tour?.viewed.includes(activeCard.id) ? 'Đã xem trong phiên.'
      : tour?.next_exhibit_id === activeCard.id ? `Mở thẻ tại vòng sáng để tính ${activeCard.duration_s} giây.`
        : 'Có thể hỏi về phòng ngay.';
}

function showCard(card) {
  if (card?.id === activeCard?.id) { updateCardStatus(); return; }
  activeCard = card;
  activeAnswer = null;
  answerArea.hidden = true;
  questionInput.value = '';
  cards.hidden = !card;
  if (!card) { updateControls(); return; }
  get('point-meta').textContent = `${card.id} · ${card.area}`;
  get('point-name').textContent = card.name;
  get('point-description').textContent = card.overview || card.topic;
  const buttons = get('suggestions');
  buttons.replaceChildren();
  for (const phrase of card.questions || []) {
    const button = document.createElement('button');
    button.className = 'button outline';
    button.type = 'button';
    button.textContent = phrase;
    button.addEventListener('click', () => ask(phrase));
    buttons.append(button);
  }
  updateCardStatus();
  updateControls();
}

function showAnswer(answer) {
  activeAnswer = answer;
  answerArea.hidden = false;
  const heading = document.createElement('h3');
  heading.textContent = 'Hướng dẫn viên trả lời';
  const text = document.createElement('p');
  text.textContent = answer.answer;
  answerArea.replaceChildren(heading, text);
  if (answer.quote) {
    const quote = document.createElement('blockquote');
    quote.textContent = answer.quote;
    answerArea.append(quote);
  }
  const citation = document.createElement(answer.source?.url ? 'a' : 'small');
  citation.textContent = answer.source_id || 'Chưa có đoạn trích phù hợp';
  if (answer.source?.url) {
    citation.href = answer.source.url;
    citation.target = '_blank';
    citation.rel = 'noopener noreferrer';
  }
  answerArea.append(citation);
  requestAnimationFrame(() => answerArea.scrollIntoView({ block: 'nearest' }));
  if (answer.source?.kind === 'simulated_room_context') {
    const label = document.createElement('small');
    label.className = 'source-scope';
    label.textContent = 'Minh họa trong mô phỏng';
    answerArea.append(label);
  }
}

function ask(phrase) {
  const point = activeCard;
  if (!point || tour?.closed.includes(point.id) || !phrase.trim()) return;
  return perform(async () => {
    setMessage('Đang tra cứu căn cứ…');
    let answer;
    if (isActive()) {
      const result = await api.action(tour.session_id, { action: 'ask', exhibit_id: point.id, question: phrase });
      answer = result.answer;
      applyTour(result);
    } else {
      answer = await api.roomQuestion(point.id, phrase);
      renderTrace([answer.trace]);
    }
    setMessage('');
    if (point.id === activeCard?.id) {
      showAnswer(answer);
      questionInput.value = '';
    }
  });
}

function selectExhibit(id, near) {
  if (id && tour?.closed.includes(id)) { setMessage(`Trạm ${id} đang đóng.`, true); return; }
  if (!id || near !== id) {
    setMessage('Hãy đến vòng đánh dấu trước trạm, rồi nhấn E hoặc chọn Mở thẻ.');
    return;
  }
  if (!isActive()) {
    showCard(getPoint(id));
    setMessage('Bạn có thể hỏi về phòng hoặc bắt đầu phiên để nhận tuyến tham quan.');
    return;
  }
  if (id !== tour.next_exhibit_id && !tour.viewed.includes(id)) {
    setMessage(tour.next_exhibit_id ? `Hãy ghé ${tour.next_exhibit_id} trước theo tuyến đang chọn.` : 'Tuyến hiện đã hết điểm cần xem.');
    return;
  }
  return perform(async () => {
    const result = await api.action(tour.session_id, { action: 'open', exhibit_id: id });
    applyTour(result);
  });
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const input = new FormData(form);
  perform(async () => {
    setMessage('Hướng dẫn viên đang kiểm tra trạng thái và lập tuyến…');
    const result = await api.start({ topic: input.get('topic'), budget_s: Number(input.get('budget')), mode: 'adaptive' });
    applyTour(result);
  });
});

get('ask-form').addEventListener('submit', (event) => {
  event.preventDefault();
  ask(questionInput.value);
});

block.addEventListener('click', () => {
  if (!isActive() || !blocker.value) return;
  perform(async () => {
    setMessage(`Đang cập nhật trạng thái ${blocker.value}…`);
    applyTour(await api.action(tour.session_id, { action: 'block', exhibit_id: blocker.value }));
  });
});

end.addEventListener('click', () => perform(async () => {
  applyTour(await api.action(tour.session_id, { action: 'end' }));
}));

get('new-button').addEventListener('click', () => {
  tour = plannerLabel = null;
  showCard(null);
  for (const id of ['tour-state', 'planner', 'simulation', 'point-card', 'answer', 'tool-details']) get(id).hidden = true;
  form.hidden = false;
  gallery?.setTour(null);
  gallery?.reset();
  setMessage('');
  updateControls();
});

const agentToggle = get('agent-toggle');
agentToggle.addEventListener('click', () => {
  const open = agentToggle.getAttribute('aria-expanded') !== 'true';
  agentToggle.setAttribute('aria-expanded', String(open));
  agentToggle.setAttribute('aria-label', open ? 'Thu gọn hướng dẫn viên' : 'Mở hướng dẫn viên');
  agentToggle.textContent = open ? '−' : '+';
  get('agent-content').hidden = !open;
  get('ask-form').hidden = !open;
  document.querySelector('.tour-layout').classList.toggle('agent-collapsed', !open);
});

walk.addEventListener('click', () => {
  if (position?.walking) gallery?.stop();
  else if (tour?.next_exhibit_id) gallery?.walkTo(tour.next_exhibit_id);
});

get('reset-camera').addEventListener('click', () => gallery?.reset());
interact.addEventListener('click', () => selectExhibit(position?.near, position?.near));

for (const button of document.querySelectorAll('[data-move]')) {
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    gallery?.setKey(button.dataset.move, true);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(event, () => gallery?.setKey(button.dataset.move, false));
  }
}

function headsetPanel() {
  const near = gallery.nearest();
  const next = getPoint(tour?.next_exhibit_id);
  const route = tour?.remaining_route.join(' → ');
  const progress = tour?.end_reason ? 'Đã kết thúc' : route || 'Hết tuyến';
  const ready = near && (near === tour?.next_exhibit_id || tour?.viewed.includes(near));
  const actions = [];
  if (!tour) actions.push({ id: 'start', label: 'Bắt đầu tour' });
  if (ready && isActive()) actions.push({ id: 'open', label: `Mở thẻ ${near}` });
  if (activeCard && !tour?.closed.includes(activeCard.id)) {
    for (const [index, text] of (activeCard.questions || []).entries()) {
      if (actions.length < 5) actions.push({ id: `question-${index}`, label: text });
    }
  }
  return {
    progress: tour ? `${progress}   ·   Còn ${tour.remaining_s} giây` : '',
    title: next ? `Tiếp theo · ${next.name} (${next.duration_s} giây)` : activeCard?.name || 'Không gian AIRC',
    body: activeAnswer
      ? [activeAnswer.answer, activeAnswer.quote].filter(Boolean).join(' — ')
      : (activeCard && tour ? `${activeCard.name} · ${activeCard.overview}` : message.textContent)
        || 'Dùng cần điều khiển để di chuyển. Hướng tia vào thẻ hoặc menu và bóp cò để chọn.',
    source: activeAnswer?.source_id ? `${activeAnswer.source_id}${activeAnswer.source?.kind === 'simulated_room_context' ? ' · Minh họa' : ''}` : '',
    actions: busy ? [] : actions,
  };
}

function headsetAction(id) {
  if (id === 'start') {
    if (!tour && !busy) form.requestSubmit();
  } else if (id === 'open') selectExhibit(gallery.nearest(), gallery.nearest());
  else if (id.startsWith('question-')) {
    const index = Number(id.slice('question-'.length));
    const phrase = activeCard?.questions?.[index];
    if (phrase) ask(phrase);
  }
}

async function initialize() {
  const fallback = get('scene-fallback');
  try {
    catalog = await api.scene();
    onConnection('online', 'Agent đã kết nối');
  } catch (error) {
    onConnection('error', 'API chưa kết nối');
    fallback.textContent = 'Không tải được cảnh. Hãy mở trang qua máy chủ AIRC.';
    setMessage(error.message, true);
    return;
  }

  try {
    gallery = mountGallery(get('viewport'), catalog, {
      onPosition: (nextPosition) => {
        const changed = position?.roomId !== nextPosition.roomId || position?.near !== nextPosition.near || position?.walking !== nextPosition.walking;
        position = nextPosition;
        drawMap(map, catalog, position, tour);
        if (!changed) return;
        locationName.textContent = position.room || 'Không gian AIRC';
        const nextCard = catalog.exhibits.find((point) => point.room_id === position.roomId);
        if (nextCard?.id !== activeCard?.id) showCard(nextCard || null);
        updateControls();
      },
      onSelect: selectExhibit,
      onInteract: (near) => selectExhibit(near, near),
    });
    buildRoomButtons();
    fallback.hidden = true;
    await enableHeadset(gallery, get('xr-button'), get('xr-hint'), {
      panel: headsetPanel, action: headsetAction, select: selectExhibit,
      error: (error) => setMessage(error, true),
    });
  } catch (error) {
    if (!gallery) fallback.textContent = 'Thiết bị hoặc trình duyệt hiện chưa mở được cảnh WebGL.';
    setMessage(error.message, true);
  } finally {
    updateControls();
  }
}

initialize();
