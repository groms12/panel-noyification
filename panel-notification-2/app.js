const board = document.querySelector('#board');
const columns = [...board.querySelectorAll('.column')];
const orders = columns.map(column => [...column.querySelectorAll('.card')]);
const placeholder = document.querySelector('#drop-placeholder');
const layoutStorageKey = 'bettera-client-board-v1';
let reverse = new Set();
let mode = 'all', scopeFilter = '', noTasksOnly = false;
const selectedCities = new Set(), selectedOwners = new Set();
let periodFrom = '', periodTo = '', lastTransfer = null;
const currentUser = 'Усович В.О';
// In the connected application these values come from the authenticated profile.
const currentUserFullName = document.body.dataset.currentUserFullName || currentUser;
const currentCity = document.body.dataset.currentUserCity || 'Москва';
const currentOffice = document.body.dataset.currentUserOffice || 'Центральный офис';
const isScheduled = card => Boolean(card.dataset.showAt && Date.parse(card.dataset.showAt) > Date.now());
function isAudienceVisible(card) {
    const kind = card.dataset.audienceKind, value = card.dataset.audienceValue;
    if (!kind || !value) return true;
    return value === ({ city: currentCity, office: currentOffice, manager: currentUser })[kind];
}

const destinationLabels = { main: 'ПК+Лид', unknown: 'НО', nonclient: 'НК', stop: 'КБНБ' };
const destinationBases = Object.fromEntries([...document.querySelectorAll('[data-destination-count]')].map(el => [el.dataset.destinationCount, Number(el.textContent)]));
const hasTask = card => Boolean(card.querySelector('.task').textContent.trim());
const isHot = card => card.style.getPropertyValue('--accent').trim().toLowerCase() === '#ff7013';
const taskDate = card => card.dataset.taskCreated || '';
const normalizeText = text => text.toLocaleLowerCase('ru').trim();
const digits = text => text.replace(/\D/g, '');

let draggedId = null, dropBefore = null, dropStage = null;

const allCards = () => orders.flat();
const stageOf = card => orders.findIndex(list => list.includes(card));
const nameOf = card => card.querySelector('h3').textContent;
const phoneOf = card => card.querySelector('.phone').textContent;
const ownerOf = card => card.querySelector('.owner strong').textContent;
const inverted = stage => reverse.has(stage);

function updateBoard() {
    activateScheduledTasks();
    let visible = 0;
    orders.forEach((list, stage) => {
        const displayed = inverted(stage) ? [...list].reverse() : list;
        displayed.forEach(card => {
            columns[stage].querySelector('.cards').append(card);
            const date = taskDate(card);
            card.hidden = !(
                (!card.dataset.funnel || card.dataset.funnel === 'main') && !isScheduled(card) && isAudienceVisible(card) &&
                (mode === 'all' || isHot(card)) &&
                (!selectedOwners.size || selectedOwners.has(ownerOf(card))) &&
                (!selectedCities.size || selectedCities.has(card.dataset.city)) &&
                (scopeFilter !== 'mine' || ownerOf(card) === currentUser) &&
                (scopeFilter !== 'office' || stage >= 3) &&
                (scopeFilter !== 'city' || card.dataset.city === 'Москва') &&
                (!noTasksOnly || !hasTask(card)) &&
                (!(periodFrom || periodTo) || (hasTask(card) && date && (!periodFrom || date >= periodFrom) && (!periodTo || date <= periodTo)))
            );
            if (!card.hidden) visible++;
        });
    });
    document.querySelector('#empty').hidden = visible > 0;
    updateControls();
}

function saveLayout() {
    try {
        localStorage.setItem(layoutStorageKey, JSON.stringify({
            cards: orders.flatMap((list, stage) => list.map(card => ({
                id: Number(card.dataset.id), stage, name: nameOf(card), phone: card.dataset.unknownPhone === 'true' ? '' : phoneOf(card), owner: ownerOf(card), funnel: card.dataset.funnel || 'main', city: card.dataset.city || '', taskCreated: taskDate(card),
                kind: card.dataset.kind || '', author: card.dataset.author || '', source: card.dataset.source || '', description: card.dataset.description || '',
                audienceKind: card.dataset.audienceKind || '', audienceValue: card.dataset.audienceValue || '',
                showAt: card.dataset.showAt || '', visitAt: card.dataset.visitAt || '', office: card.dataset.office || '',
                unknownPhone: card.dataset.unknownPhone === 'true', attachments: card.dataset.attachments || '',
                taskText: card.querySelector('.task').innerText, accent: card.style.getPropertyValue('--accent'), contactAt: card.dataset.contactAt || ''
            }))),
            reverse: [...reverse]
        }));
    } catch (error) { console.warn('Не удалось сохранить расположение карточек:', error); }
}

function visitorCard(entry) {
    const card = document.querySelector('#visitor-template').content.firstElementChild.cloneNode(true);
    card.dataset.id = entry.id;
    card.querySelector('h3').textContent = entry.name;
    card.querySelector('.phone').textContent = entry.phone;
    card.querySelector('.owner strong').textContent = entry.owner;
    card.dataset.city = entry.city || '';
    card.dataset.taskCreated = entry.taskCreated || localISO(new Date());
    card.dataset.funnel = entry.funnel || 'main';
    for (const key of ['kind', 'author', 'source', 'description', 'audienceKind', 'audienceValue', 'showAt', 'visitAt', 'office', 'attachments', 'contactAt']) {
        if (typeof entry[key] === 'string') card.dataset[key] = entry[key];
    }
    card.dataset.unknownPhone = String(Boolean(entry.unknownPhone));
    if (entry.unknownPhone) card.querySelector('.phone').textContent = 'Номер неизвестен';
    if (typeof entry.taskText === 'string') card.querySelector('.task').textContent = entry.taskText;
    if (entry.kind === 'lead') {
        card.style.setProperty('--accent', '#639aff');
        card.style.setProperty('--shade', '#edf3ff');
    } else if (/^#[a-f0-9]{6}$/i.test(entry.accent || '')) card.style.setProperty('--accent', entry.accent);
    card.dataset.pending = String(isScheduled(card));
    const date = entry.contactAt ? new Date(entry.contactAt) : null;
    if (date && !Number.isNaN(date.getTime())) card.querySelector('.date-value').textContent = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
    card.setAttribute('aria-label', `Карточка: ${entry.name}`);
    return card;
}

function changeCount(stage, delta) {
    const count = columns[stage].querySelector('.count');
    count.textContent = Math.max(0, Number(count.textContent) + delta);
}

function restoreLayout() {
    try {
        const saved = JSON.parse(localStorage.getItem(layoutStorageKey));
        if (!saved || !Array.isArray(saved.cards)) return;
        const originals = new Map(allCards().map(card => [Number(card.dataset.id), card]));
        const initialCounts = orders.map(list => list.length);
        const restored = columns.map(() => []), seen = new Set();
        saved.cards.forEach(entry => {
            if (!Number.isSafeInteger(entry.id) || entry.id < 0 || seen.has(entry.id) ||
                !Number.isInteger(entry.stage) || entry.stage < 0 || entry.stage >= columns.length) return;
            let card = originals.get(entry.id);
            if (!card) {
                if (!['name', 'phone', 'owner'].every(key => typeof entry[key] === 'string')) return;
                card = visitorCard(entry);
            }
            if (Object.hasOwn(destinationLabels, entry.funnel)) card.dataset.funnel = entry.funnel;
            restored[entry.stage].push(card);
            seen.add(entry.id);
        });
        orders.forEach((list, stage) => list.forEach(card => {
            if (!seen.has(Number(card.dataset.id))) restored[stage].push(card);
        }));
        restored.forEach((list, stage) => {
            orders[stage] = list;
            changeCount(stage, list.filter(card => (!card.dataset.funnel || card.dataset.funnel === 'main') && !isScheduled(card)).length - initialCounts[stage]);
        });
        if (Array.isArray(saved.reverse)) reverse = new Set(saved.reverse.filter(stage => Number.isInteger(stage) && stage >= 0 && stage < columns.length));
    } catch (error) { console.warn('Не удалось восстановить расположение карточек:', error); }
}

function updateControls() {
    const mainCards = allCards().filter(card => (!card.dataset.funnel || card.dataset.funnel === 'main') && !isScheduled(card) && isAudienceVisible(card));
    document.querySelector('#all-count').textContent = mainCards.length;
    document.querySelector('#attention-count').textContent = mainCards.filter(isHot).length;
    document.querySelector('#no-task-count').textContent = mainCards.filter(card => !hasTask(card)).length;
    for (const [id, active] of [['scope', mode === 'all'], ['attention', mode === 'attention']]) {
        const button = document.getElementById(id);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    document.querySelectorAll('[data-filter]').forEach(button => {
        const active = button.dataset.filter === 'no-task' ? noTasksOnly : button.dataset.filter === scopeFilter;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    for (const [id, selected] of [['rfo', selectedCities], ['owner', selectedOwners]]) {
        document.getElementById(id).classList.toggle('active', selected.size > 0);
        const count = document.querySelector(`[data-selection-count="${id}"]`);
        count.hidden = !selected.size;
        count.textContent = selected.size;
    }
    document.querySelector('#calendar-toggle').classList.toggle('active', Boolean(periodFrom || periodTo));
    document.querySelector('#calendar-toggle').title = periodFrom || periodTo ? `Задачи: ${periodFrom || '…'} — ${periodTo || '…'}` : 'Календарь: период создания задач';
    document.querySelectorAll('[data-destination-count]').forEach(el => {
        const funnel = el.dataset.destinationCount;
        el.textContent = destinationBases[funnel] + allCards().filter(card => card.dataset.funnel === funnel).length;
    });
}

function openCard(card) {
    const details = document.querySelector('#client-details');
    const field = name => details.querySelector(`[data-detail="${name}"]`);
    field('name').textContent = nameOf(card);
    field('phone').textContent = phoneOf(card);
    field('phone').href = `tel:${phoneOf(card).replace(/[^+\d]/g, '')}`;
    field('owner').textContent = ownerOf(card);
    field('city').textContent = card.dataset.city;
    field('city-row').hidden = !card.dataset.city;
    field('task').textContent = card.querySelector('.task').innerText;
    field('note').textContent = card.querySelector('.note')?.textContent || '';
    field('note').hidden = !field('note').textContent;
    field('date').textContent = card.querySelector('.date-value').textContent.trim().split(' ')[0];
    for (const [key, value] of Object.entries({
        author: card.dataset.author || '',
        audience: card.dataset.audienceValue || '',
        source: card.dataset.source || '',
        visit: card.dataset.visitAt ? new Date(card.dataset.visitAt).toLocaleString('ru-RU') : '',
        description: card.dataset.description || '',
        attachments: card.dataset.attachments || ''
    })) {
        field(key).textContent = value;
        field(`${key}-row`).hidden = !value;
    }
    document.querySelector('#client-dialog').showModal();
}

function clearDrop() {
    placeholder.hidden = true;
    document.body.append(placeholder);
    document.querySelectorAll('.drop-target,.dragging,.destination-over').forEach(element => element.classList.remove('drop-target', 'dragging', 'destination-over'));
    dropBefore = null;
    dropStage = null;
}

function moveCard(id, stage, beforeId = null) {
    const card = allCards().find(card => Number(card.dataset.id) === id);
    const oldStage = stageOf(card);
    if (!card || stage < oldStage || stage >= columns.length || beforeId === id) return;
    orders[oldStage].splice(orders[oldStage].indexOf(card), 1);
    const list = orders[stage];
    let position = beforeId === null ? (inverted(stage) ? 0 : list.length) : list.findIndex(card => Number(card.dataset.id) === beforeId) + (inverted(stage) ? 1 : 0);
    list.splice(position < 0 ? list.length : position, 0, card);
    if (oldStage !== stage) { changeCount(oldStage, -1); changeCount(stage, 1); }
    updateBoard();
    saveLayout();
    card.focus({ preventScroll: true });
}

function previewDrop(event) {
    if (draggedId === null) return;
    const column = event.target.closest('.column');
    const card = allCards().find(card => Number(card.dataset.id) === draggedId);
    if (!column || !card || Number(column.dataset.stage) < stageOf(card)) {
        event.dataTransfer.dropEffect = 'none';
        clearDrop();
        return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    board.querySelectorAll('.drop-target').forEach(element => element.classList.remove('drop-target'));
    column.classList.add('drop-target');
    const container = column.querySelector('.cards');
    const next = [...container.querySelectorAll('.card')].filter(element => !element.hidden && Number(element.dataset.id) !== draggedId).find(element => {
        const bounds = element.getBoundingClientRect();
        return event.clientY < bounds.top + bounds.height / 2;
    });
    dropStage = Number(column.dataset.stage);
    dropBefore = next ? Number(next.dataset.id) : null;
    placeholder.hidden = false;
    container.insertBefore(placeholder, next || null);
    const bounds = board.getBoundingClientRect();
    if (event.clientX > bounds.right - 65) board.scrollLeft += 22;
    else if (event.clientX < bounds.left + 65) board.scrollLeft -= 22;
}

document.querySelector('#scope').addEventListener('click', () => { mode = 'all'; updateBoard(); });
document.querySelector('#attention').addEventListener('click', () => { mode = 'attention'; updateBoard(); });
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
    if (button.dataset.filter === 'no-task') noTasksOnly = !noTasksOnly;
    else scopeFilter = scopeFilter === button.dataset.filter ? '' : button.dataset.filter;
    updateBoard();
}));
board.addEventListener('click', event => {
    const sort = event.target.closest('[data-sort]');
    if (sort) {
        const stage = Number(sort.dataset.sort);
        reverse.has(stage) ? reverse.delete(stage) : reverse.add(stage);
        updateBoard();
        saveLayout();
        return;
    }
    if (event.target.closest('#add-lead')) { openCreation('lead'); return; }
    if (event.target.closest('#add-visitor')) { openCreation('visitor'); return; }
    const card = event.target.closest('.card');
    if (card) openCard(card);
});
board.addEventListener('keydown', event => {
    const card = event.target.closest('.card');
    if (!card || event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCard(card); return; }
    if (!event.altKey) return;
    const id = Number(card.dataset.id), stage = stageOf(card);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        moveCard(id, stage + (event.key === 'ArrowRight' ? 1 : -1));
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const siblings = [...card.parentElement.querySelectorAll('.card')].filter(element => !element.hidden);
        const index = siblings.indexOf(card);
        if (event.key === 'ArrowUp' && index > 0) moveCard(id, stage, Number(siblings[index - 1].dataset.id));
        if (event.key === 'ArrowDown' && index < siblings.length - 1) moveCard(id, stage, siblings[index + 2] ? Number(siblings[index + 2].dataset.id) : null);
    }
});
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
}));
board.addEventListener('dragstart', event => {
    const card = event.target.closest('.card');
    if (!card) return;
    draggedId = Number(card.dataset.id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(draggedId));
    card.classList.add('dragging');
});
board.addEventListener('dragover', previewDrop);
board.addEventListener('dragenter', previewDrop);
board.addEventListener('drop', event => {
    if (draggedId === null) return;
    previewDrop(event);
    if (dropStage === null) return;
    event.preventDefault();
    const id = draggedId, stage = dropStage, before = dropBefore;
    draggedId = null;
    clearDrop();
    moveCard(id, stage, before);
});
board.addEventListener('dragend', () => { draggedId = null; clearDrop(); });


// Native popovers close on Escape or an outside click and preserve keyboard access.
function positionPanel(panel) {
    const trigger = document.querySelector(`[popovertarget="${panel.id}"]`);
    const bounds = trigger.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(bounds.left, innerWidth - panel.offsetWidth - 8))}px`;
    const below = bounds.bottom + 8;
    panel.style.top = `${Math.max(8, below + panel.offsetHeight <= innerHeight ? below : bounds.top - panel.offsetHeight - 8)}px`;
}
document.querySelectorAll('.filter-panel').forEach(panel => {
    const trigger = document.querySelector(`[popovertarget="${panel.id}"]`);
    trigger.setAttribute('aria-expanded', 'false');
    panel.addEventListener('toggle', event => {
        trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
        if (event.newState === 'open') positionPanel(panel);
    });
});
window.addEventListener('resize', () => document.querySelectorAll('.filter-panel:popover-open').forEach(positionPanel));
window.addEventListener('scroll', () => document.querySelectorAll('.filter-panel:popover-open').forEach(positionPanel), true);

const regionCities = [...document.querySelectorAll('[name="region-city"]')];
function syncRegionParents() {
    document.querySelectorAll('.region-group legend input').forEach(parent => {
        const children = regionCities.filter(input => input.dataset.region === parent.dataset.region);
        parent.checked = children.every(input => input.checked);
        parent.indeterminate = children.some(input => input.checked) && !parent.checked;
    });
}
document.querySelector('#rfo-panel').addEventListener('change', event => {
    const input = event.target;
    if (!input.matches('input[type="checkbox"]')) return;
    if (input.closest('legend')) regionCities.filter(child => child.dataset.region === input.dataset.region).forEach(child => { child.checked = input.checked; });
    selectedCities.clear();
    regionCities.filter(input => input.checked).forEach(input => selectedCities.add(input.value));
    syncRegionParents();
    updateBoard();
});
document.querySelector('#owner-panel').addEventListener('change', event => {
    const input = event.target;
    if (!input.matches('[name="manager"]')) return;
    // «Я» and the user's alphabetical entry refer to the same account.
    document.querySelectorAll('[name="manager"]').forEach(other => { if (other.value === input.value) other.checked = input.checked; });
    selectedOwners.clear();
    document.querySelectorAll('[name="manager"]:checked').forEach(input => selectedOwners.add(input.value));
    updateBoard();
});
document.querySelectorAll('[data-clear-panel]').forEach(button => button.addEventListener('click', () => {
    const panel = document.getElementById(button.dataset.clearPanel);
    panel.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; input.indeterminate = false; });
    (panel.id === 'rfo-panel' ? selectedCities : selectedOwners).clear();
    updateBoard();
}));

function localISO(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const calendarPanel = document.querySelector('#calendar-panel');
const fromInput = document.querySelector('#period-from'), toInput = document.querySelector('#period-to');
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let waitingForEnd = false;
function drawCalendar() {
    document.querySelector('#calendar-month').textContent = calendarMonth.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    const start = new Date(calendarMonth);
    start.setDate(1 - (start.getDay() + 6) % 7);
    document.querySelectorAll('[data-calendar-cell]').forEach((cell, index) => {
        const date = new Date(start); date.setDate(start.getDate() + index);
        const iso = localISO(date);
        cell.dataset.date = iso;
        cell.textContent = date.getDate();
        cell.setAttribute('aria-label', date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }));
        cell.classList.toggle('other-month', date.getMonth() !== calendarMonth.getMonth());
        cell.classList.toggle('range-edge', iso === fromInput.value || iso === toInput.value);
        cell.classList.toggle('in-range', Boolean(fromInput.value && toInput.value && iso > fromInput.value && iso < toInput.value));
        cell.setAttribute('aria-pressed', String(iso === fromInput.value || iso === toInput.value));
        if (iso === localISO(new Date())) cell.setAttribute('aria-current', 'date'); else cell.removeAttribute('aria-current');
    });
}
function validatePeriod() {
    const invalid = Boolean(fromInput.value && toInput.value && fromInput.value > toInput.value);
    const error = document.querySelector('#period-error');
    error.hidden = !invalid;
    error.textContent = invalid ? 'Начало периода не может быть позже окончания.' : '';
    document.querySelector('#apply-period').disabled = invalid;
    drawCalendar();
    return !invalid;
}
calendarPanel.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    fromInput.value = periodFrom; toInput.value = periodTo;
    waitingForEnd = false;
    if (periodFrom) calendarMonth = new Date(`${periodFrom.slice(0, 7)}-01T12:00:00`);
    validatePeriod();
});
document.querySelector('#calendar-grid').addEventListener('click', event => {
    const cell = event.target.closest('[data-calendar-cell]');
    if (!cell) return;
    if (!waitingForEnd) {
        fromInput.value = cell.dataset.date; toInput.value = ''; waitingForEnd = true;
    } else {
        const a = fromInput.value, b = cell.dataset.date;
        fromInput.value = a < b ? a : b; toInput.value = a < b ? b : a; waitingForEnd = false;
    }
    document.querySelector('#period-hint').textContent = waitingForEnd ? 'Теперь выберите конец периода.' : 'Период выбран. Нажмите «Применить».';
    validatePeriod();
});
for (const [id, delta] of [['previous-month', -1], ['next-month', 1]]) document.getElementById(id).addEventListener('click', () => {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1);
    drawCalendar();
});
[fromInput, toInput].forEach(input => input.addEventListener('change', () => { waitingForEnd = false; validatePeriod(); }));
document.querySelector('#apply-period').addEventListener('click', () => {
    if (!validatePeriod()) return;
    periodFrom = fromInput.value; periodTo = toInput.value;
    calendarPanel.hidePopover(); updateBoard();
});
document.querySelector('#clear-period').addEventListener('click', () => {
    fromInput.value = toInput.value = periodFrom = periodTo = '';
    waitingForEnd = false; validatePeriod(); updateBoard();
});

const searchDialog = document.querySelector('#search-dialog');
const searchForm = document.querySelector('#client-search-form');
const searchHistoryKey = 'bettera-client-search-history-v1';
let searchHistory = [];
try { const value = JSON.parse(localStorage.getItem(searchHistoryKey)); if (Array.isArray(value)) searchHistory = value.filter(Number.isSafeInteger).slice(0, 30); } catch (error) { console.warn('Не удалось прочитать историю поиска:', error); }
function displaySearchCards(cards, history = false) {
    const table = document.querySelector('#search-results');
    table.replaceChildren();
    document.querySelector('#search-results-heading').textContent = history ? 'История поиска' : 'Результаты поиска';
    document.querySelector('#search-empty').hidden = cards.length > 0;
    document.querySelector('#search-empty').textContent = history ? 'История поиска пока пуста.' : 'Клиенты не найдены. Измените параметры поиска.';
    cards.forEach(card => {
        const row = document.querySelector('#search-result-template').content.firstElementChild.cloneNode(true);
        const link = row.querySelector('[data-result-id]');
        link.dataset.resultId = card.dataset.id;
        link.textContent = card.dataset.clientId || card.dataset.id;
        link.setAttribute('aria-label', `Открыть карточку: ${nameOf(card)}`);
        const field = name => row.querySelector(`[data-result="${name}"]`);
        field('city').textContent = card.dataset.city || '—';
        field('phone').textContent = phoneOf(card);
        field('funnel').textContent = destinationLabels[card.dataset.funnel || 'main'];
        field('stage').textContent = card.dataset.funnel && card.dataset.funnel !== 'main' ? '—' : columns[stageOf(card)].querySelector('.title').innerText.replace(/\n/g, ' ');
        field('task').textContent = card.querySelector('.task').innerText || 'Без задачи';
        table.append(row);
    });
}
function showHistory() {
    displaySearchCards(searchHistory.map(id => allCards().find(card => Number(card.dataset.id) === id)).filter(Boolean), true);
}
document.querySelector('#search-toggle').addEventListener('click', () => {
    document.querySelectorAll('.filter-panel:popover-open').forEach(panel => panel.hidePopover());
    showHistory(); searchDialog.showModal();
});
document.querySelector('[data-close-search]').addEventListener('click', () => searchDialog.close());
searchForm.addEventListener('submit', event => {
    event.preventDefault();
    const query = Object.fromEntries(new FormData(searchForm));
    if (!Object.values(query).some(value => value.trim())) {
        document.querySelector('#search-message').textContent = 'Введите хотя бы один параметр поиска.';
        showHistory(); return;
    }
    const found = allCards().filter(card => (
        (!query.phone || digits(phoneOf(card)).includes(digits(query.phone)) && Boolean(digits(query.phone))) &&
        (!query.name || normalizeText(nameOf(card)).includes(normalizeText(query.name))) &&
        (!query.surname || normalizeText(card.dataset.surname || nameOf(card)).includes(normalizeText(query.surname))) &&
        (!query.clid || (card.dataset.clientId || card.dataset.id).includes(query.clid.trim())) &&
        (!query.city || card.dataset.city === query.city) &&
        (!query.funnel || (card.dataset.funnel || 'main') === query.funnel) &&
        (!query.status || (query.status === 'hot' ? isHot(card) : !hasTask(card)))
    ));
    displaySearchCards(found);
    document.querySelector('#search-message').textContent = `Найдено клиентов: ${found.length}. Нажмите CLID, чтобы открыть карточку.`;
    searchHistory = [...new Set([...found.map(card => Number(card.dataset.id)), ...searchHistory])].slice(0, 30);
    try { localStorage.setItem(searchHistoryKey, JSON.stringify(searchHistory)); } catch (error) { console.warn('Не удалось сохранить историю поиска:', error); }
    document.querySelector('#search-toggle').classList.add('active');
});
searchForm.addEventListener('reset', () => {
    document.querySelector('#search-message').textContent = 'Введите один или несколько параметров и нажмите «Найти».';
    document.querySelector('#search-toggle').classList.remove('active'); showHistory();
});
document.querySelector('#search-results').addEventListener('click', event => {
    const link = event.target.closest('[data-result-id]');
    if (!link) return;
    const card = allCards().find(card => card.dataset.id === link.dataset.resultId);
    if (card) { searchDialog.close(); openCard(card); }
});

function transferCard(card, funnel) {
    if (!card || !['unknown', 'nonclient', 'stop'].includes(funnel) || card.dataset.funnel && card.dataset.funnel !== 'main') return;
    lastTransfer = { card, stage: stageOf(card) };
    card.dataset.funnel = funnel;
    changeCount(lastTransfer.stage, -1);
    updateBoard(); saveLayout();
    document.querySelector('#transfer-message').textContent = `«${nameOf(card)}» перенесён в ${destinationLabels[funnel]}.`;
    document.querySelector('#transfer-notice').hidden = false;
}
document.querySelectorAll('[data-destination]').forEach(destination => {
    function isInside(event) {
        const r = destination.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    }
    function preview(event) {
        if (draggedId === null || !isInside(event)) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move';
        placeholder.hidden = true;
        document.body.append(placeholder);
        document.querySelectorAll('.drop-target,.destination-over').forEach(el => el.classList.remove('drop-target', 'destination-over'));
        destination.classList.add('destination-over');
        dropStage = null; dropBefore = null;
    }
    destination.addEventListener('dragover', preview);
    destination.addEventListener('dragenter', preview);
    destination.addEventListener('dragleave', event => { if (!destination.contains(event.relatedTarget)) destination.classList.remove('destination-over'); });
    destination.addEventListener('drop', event => {
        if (draggedId === null || !isInside(event)) return;
        event.preventDefault();
        const card = allCards().find(card => Number(card.dataset.id) === draggedId);
        draggedId = null; clearDrop(); transferCard(card, destination.dataset.destination);
    });
});
document.addEventListener('dragover', event => {
    if (!event.target.closest('[data-destination]')) document.querySelectorAll('.destination-over').forEach(el => el.classList.remove('destination-over'));
});
document.addEventListener('drop', event => {
    if (!event.target.closest('.column,[data-destination]')) { draggedId = null; clearDrop(); }
});
document.querySelector('#undo-transfer').addEventListener('click', () => {
    if (!lastTransfer) return;
    lastTransfer.card.dataset.funnel = 'main';
    changeCount(lastTransfer.stage, 1);
    lastTransfer = null;
    document.querySelector('#transfer-notice').hidden = true;
    updateBoard(); saveLayout();
});


const leadForm = document.querySelector('#lead-form');
const visitorForm = document.querySelector('#visitor-form');
let leadTiming = 'now', scheduledTimer = null;
function localDateTime(date) {
    return `${localISO(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function activateScheduledTasks() {
    allCards().forEach(card => {
        if (card.dataset.pending === 'true' && !isScheduled(card)) {
            card.dataset.pending = 'false';
            if (!card.dataset.funnel || card.dataset.funnel === 'main') changeCount(stageOf(card), 1);
        }
    });
}
function scheduleNextTask() {
    clearTimeout(scheduledTimer);
    const future = allCards().filter(isScheduled).map(card => Date.parse(card.dataset.showAt));
    if (!future.length) return;
    scheduledTimer = setTimeout(() => {
        updateBoard(); saveLayout(); scheduleNextTask();
    }, Math.min(2147483647, Math.max(1, Math.min(...future) - Date.now() + 20)));
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { updateBoard(); scheduleNextTask(); }
});
function syncAudience() {
    const kind = leadForm.elements.audienceKind.value;
    leadForm.querySelectorAll('[data-audience-field]').forEach(label => {
        const active = label.dataset.audienceField === kind;
        label.hidden = !active;
        label.querySelector('select').disabled = !active;
        label.querySelector('select').required = active;
    });
}
function syncSource(form) {
    const label = form.querySelector('[data-source-other]');
    const other = form.elements.source.value === 'Другое';
    label.hidden = !other;
    const input = label.querySelector('input');
    input.disabled = !other; input.required = other;
}
function syncUnknownPhone() {
    const unknown = visitorForm.elements.unknownPhone.checked;
    visitorForm.elements.phone.disabled = unknown;
    visitorForm.elements.phone.required = !unknown;
    visitorForm.elements.phone.closest('label').classList.toggle('is-disabled', unknown);
}
function selectLeadTiming(timing) {
    leadTiming = timing;
    const date = leadForm.elements.showDate, time = leadForm.elements.showTime;
    const scheduled = timing !== 'now';
    document.querySelector('#lead-show-fields').hidden = !scheduled;
    date.disabled = time.disabled = !scheduled;
    date.required = time.required = scheduled;
    date.min = localISO(new Date());
    leadForm.querySelectorAll('[data-timing]').forEach(button => {
        const selected = button.dataset.timing === timing;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    if (timing === 'tomorrow') {
        const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
        date.value = localISO(tomorrow); time.value = '10:00';
    } else if (timing === 'custom' && !date.value) {
        const later = new Date(Date.now() + 60 * 60 * 1000);
        date.value = localISO(later); time.value = localDateTime(later).slice(11);
    }
    updateTimingPreview();
}
function updateTimingPreview() {
    const preview = document.querySelector('#lead-show-preview');
    if (leadTiming === 'now') preview.textContent = 'ⓘ　Клиент создаётся сразу. Задача появится в первой стадии сразу после сохранения.';
    else {
        const value = `${leadForm.elements.showDate.value}T${leadForm.elements.showTime.value}`;
        const date = new Date(value);
        preview.textContent = Number.isNaN(date.getTime()) ? 'Выберите дату и время появления задачи.' : `ⓘ　Клиент создаётся сразу. Задача появится в первой стадии ${date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}. До этого клиента можно найти через поиск.`;
    }
}
function openCreation(kind) {
    const form = kind === 'lead' ? leadForm : visitorForm;
    form.reset();
    form.querySelector('.creation-error').hidden = true;
    form.querySelector('.attachment-names').textContent = '';
    syncSource(form);
    if (kind === 'lead') {
        form.elements.author.value = currentUserFullName;
        form.elements.city.value = currentCity;
        form.elements.audienceCity.value = currentCity;
        form.elements.audienceOffice.value = currentOffice;
        form.elements.audienceManager.value = currentUser;
        document.querySelector('#lead-dialog').style.setProperty('--first-stage-color', columns[0].style.getPropertyValue('--tint'));
        syncAudience(); selectLeadTiming('now');
    } else {
        const now = new Date();
        form.elements.visitAt.value = localDateTime(now);
        form.elements.visitAt.max = localDateTime(now);
        form.elements.owner.value = currentUser;
        form.elements.office.value = currentOffice;
        document.querySelector('#visitor-now').textContent = `Сегодня ${now.toLocaleDateString('ru-RU', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}　◷ ${now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
        syncUnknownPhone();
    }
    document.querySelectorAll('.filter-panel:popover-open').forEach(panel => panel.hidePopover());
    document.getElementById(`${kind}-dialog`).showModal();
}
leadForm.elements.audienceKind.addEventListener('change', syncAudience);
visitorForm.elements.unknownPhone.addEventListener('change', syncUnknownPhone);
leadForm.querySelectorAll('[data-timing]').forEach(button => button.addEventListener('click', () => selectLeadTiming(button.dataset.timing)));
[leadForm.elements.showDate, leadForm.elements.showTime].forEach(input => input.addEventListener('input', updateTimingPreview));
[leadForm, visitorForm].forEach(form => {
    form.elements.source.addEventListener('change', () => syncSource(form));
    form.elements.attachments.addEventListener('change', () => {
        form.querySelector('.attachment-names').textContent = [...form.elements.attachments.files].map(file => file.name).join(', ');
    });
});
document.querySelectorAll('[data-close-creation]').forEach(button => button.addEventListener('click', () => {
    document.getElementById(button.dataset.closeCreation).close();
}));
function creationError(form, message) {
    const error = form.querySelector('.creation-error');
    error.textContent = message; error.hidden = false;
}
function saveNewClient(form, kind) {
    if (!form.reportValidity()) return;
    const data = new FormData(form), now = new Date();
    const name = String(data.get('name') || '').trim();
    const unknownPhone = kind === 'visitor' && form.elements.unknownPhone.checked;
    const phone = unknownPhone ? '' : String(data.get('phone') || '').trim();
    const description = String(data.get('description') || '').trim();
    if (!name) { creationError(form, 'Укажите имя клиента.'); return; }
    if (!unknownPhone && (digits(phone).length < 10 || digits(phone).length > 15)) {
        creationError(form, 'В номере клиента должно быть от 10 до 15 цифр.'); return;
    }
    if (kind === 'visitor' && !description) { creationError(form, 'Заполните краткое содержание визита.'); return; }
    const showAt = kind === 'lead' ? (leadTiming === 'now' ? now.toISOString() : new Date(`${data.get('showDate')}T${data.get('showTime')}`).toISOString()) : '';
    if (kind === 'lead' && leadTiming !== 'now' && Date.parse(showAt) <= now.getTime()) {
        creationError(form, 'Дата появления задачи должна быть позже текущего времени.'); return;
    }
    const visitAt = kind === 'visitor' ? String(data.get('visitAt')) : '';
    if (visitAt && (Number.isNaN(Date.parse(visitAt)) || Date.parse(visitAt) > now.getTime())) {
        creationError(form, 'Укажите фактическую дату визита, не позже текущего времени.'); return;
    }
    const audienceKind = kind === 'lead' ? data.get('audienceKind') : '';
    const audienceValue = kind === 'lead' ? data.get({ city: 'audienceCity', office: 'audienceOffice', manager: 'audienceManager' }[audienceKind]) : '';
    const id = Math.max(-1, ...allCards().map(card => Number(card.dataset.id))) + 1;
    const scheduled = showAt && Date.parse(showAt) > now.getTime();
    const taskText = kind === 'visitor' ? '' : scheduled ? `Первая задача: ${new Date(showAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}` : 'Новый лид — связаться с клиентом';
    const card = visitorCard({
        id, kind, name, phone, unknownPhone,
        owner: kind === 'lead' ? 'Не назначен' : data.get('owner'),
        author: currentUserFullName,
        city: kind === 'lead' ? data.get('city') : currentCity,
        source: data.get('source') === 'Другое' ? String(data.get('sourceOther')).trim() : data.get('source'),
        description, audienceKind, audienceValue, showAt, visitAt,
        office: kind === 'visitor' ? data.get('office') : '',
        attachments: [...form.elements.attachments.files].map(file => file.name).join(', '),
        taskText, taskCreated: kind === 'lead' ? localISO(now) : '', contactAt: now.toISOString(), funnel: 'main'
    });
    const stage = kind === 'lead' ? 0 : 5;
    orders[stage].push(card);
    if (!isScheduled(card)) changeCount(stage, 1);
    updateBoard(); saveLayout(); scheduleNextTask();
    form.closest('dialog').close();
    const notice = document.querySelector('#creation-notice');
    notice.textContent = (kind === 'lead' ? 'Лид создан без ответственного.' : 'Посещение клиента сохранено.') +
        (isScheduled(card) ? ' Задача появится в выбранное время.' : card.hidden ? ' Карточка скрыта текущими фильтрами или настройкой «Кому отобразить».' : '');
    notice.hidden = false;
    document.querySelector('#transfer-notice').hidden = true;
}
leadForm.addEventListener('submit', event => { event.preventDefault(); saveNewClient(leadForm, 'lead'); });
visitorForm.addEventListener('submit', event => { event.preventDefault(); saveNewClient(visitorForm, 'visitor'); });
restoreLayout();
showHistory();
updateBoard();
scheduleNextTask();
