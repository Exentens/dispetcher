// incidents.js — с корзиной

window.incidentData = [];
window.incidentFiltered = [];
window.incidentPaginated = [];

var incidentData = [];
var incidentView = 'table';
var incidentFilter = 'all';
var incidentFiltered = [];
var incidentPage = 1;
var incidentPageSize = 50;
var incidentTotalPages = 1;
var incidentPaginated = [];

function initIncidents() {
    console.log('✅ initIncidents');
    updateCreateButton();
    updateTrashButton();
    loadIncidents();
    if (window.innerWidth <= 768) switchIncidentView('cards');
}

function updateCreateButton() {
    var createBtn = document.getElementById('createIncidentBtn');
    if (!createBtn) return;
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole === 'Администратор' || userRole === 'Диспетчер') {
        createBtn.style.display = 'inline-flex';
    } else {
        createBtn.style.display = 'none';
    }
}

function updateTrashButton() {
    var trashBtn = document.getElementById('trashBtn');
    if (!trashBtn) return;
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole === 'Администратор') {
        trashBtn.style.display = 'inline-flex';
        loadTrashBadge();
    } else {
        trashBtn.style.display = 'none';
    }
}

function loadTrashBadge() {
    fetch('/api/incidents/trash', { credentials: 'include' })
        .then(function(res) { return res.ok ? res.json() : null; })
        .then(function(data) {
            if (!data) return;
            var badge = document.getElementById('trashBadge');
            if (badge) {
                if (data.length > 0) {
                    badge.textContent = data.length;
                    badge.style.display = 'inline-block';
                } else {
                    badge.style.display = 'none';
                }
            }
        })
        .catch(function() { });
}

function loadIncidents() {
    apiGet('/api/incidents')
        .then(function(data) {
            if (data) {
                incidentData = data;
                window.incidentData = data;
                incidentFiltered = data.slice();
                window.incidentFiltered = data.slice();
                applyFilters();
                updatePagination();
                renderIncidents();
                if (typeof updateHome === 'function') updateHome();
                updateCreateButton();
                updateTrashButton();
            }
        })
        .catch(function(e) { console.error('❌ loadIncidents:', e); });
}

function switchIncidentView(view) {
    incidentView = view;
    document.querySelectorAll('.view-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.view === view);
    });
    var tableView = document.getElementById('incidentsTableView');
    var cardsView = document.getElementById('incidentsCardsView');
    var pagination = document.getElementById('paginationContainer');
    if (view === 'table') {
        if (tableView) tableView.style.display = 'block';
        if (cardsView) cardsView.style.display = 'none';
        if (pagination) pagination.style.display = 'flex';
    } else {
        if (tableView) tableView.style.display = 'none';
        if (cardsView) cardsView.style.display = 'grid';
        if (pagination) pagination.style.display = 'none';
    }
    renderIncidents();
}

function filterIncidents(filter) {
    incidentFilter = filter;
    incidentPage = 1;
    document.querySelectorAll('.filter-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    applyFilters();
    updatePagination();
    renderIncidents();
}

function applyFilters() {
    var searchInput = document.getElementById('incidentSearch');
    var searchText = searchInput ? searchInput.value.toLowerCase() : '';
    incidentFiltered = incidentData.filter(function(inc) {
        if (incidentFilter === 'active' && inc.status === 'closed') return false;
        if (incidentFilter === 'closed' && inc.status !== 'closed') return false;
        if (searchText) {
            var text = (inc.address || '') + ' ' + (inc.object || '') + ' ' + (inc.reason || '') + ' ' + (inc.start_date || '');
            if (text.toLowerCase().indexOf(searchText) === -1) return false;
        }
        return true;
    });
    window.incidentFiltered = incidentFiltered;
    incidentTotalPages = Math.ceil(incidentFiltered.length / incidentPageSize) || 1;
    if (incidentPage > incidentTotalPages) incidentPage = incidentTotalPages;
}

function searchIncidents(text) {
    applyFilters();
    updatePagination();
    renderIncidents();
}

function updatePagination() {
    var start = (incidentPage - 1) * incidentPageSize;
    var end = Math.min(start + incidentPageSize, incidentFiltered.length);
    incidentPaginated = incidentFiltered.slice(start, end);
    window.incidentPaginated = incidentPaginated;
    
    var ps = document.getElementById('pageStart');
    var pe = document.getElementById('pageEnd');
    var tc = document.getElementById('totalCount');
    if (ps) ps.textContent = incidentFiltered.length > 0 ? start + 1 : 0;
    if (pe) pe.textContent = end;
    if (tc) tc.textContent = incidentFiltered.length;
    
    var firstBtn = document.getElementById('firstPageBtn');
    var prevBtn = document.getElementById('prevPageBtn');
    var nextBtn = document.getElementById('nextPageBtn');
    var lastBtn = document.getElementById('lastPageBtn');
    if (firstBtn) firstBtn.disabled = incidentPage <= 1;
    if (prevBtn) prevBtn.disabled = incidentPage <= 1;
    if (nextBtn) nextBtn.disabled = incidentPage >= incidentTotalPages;
    if (lastBtn) lastBtn.disabled = incidentPage >= incidentTotalPages;
    
    var pageNumbers = document.getElementById('pageNumbers');
    if (!pageNumbers) return;
    var pages = [];
    if (incidentTotalPages <= 7) {
        for (var i = 1; i <= incidentTotalPages; i++) pages.push(i);
    } else {
        pages.push(1);
        if (incidentPage > 3) pages.push('...');
        for (var j = Math.max(2, incidentPage - 1); j <= Math.min(incidentTotalPages - 1, incidentPage + 1); j++) pages.push(j);
        if (incidentPage < incidentTotalPages - 2) pages.push('...');
        pages.push(incidentTotalPages);
    }
    pageNumbers.innerHTML = pages.map(function(p) {
        if (p === '...') return '<span class="page-btn" style="border:none;cursor:default;">…</span>';
        return '<button class="page-btn ' + (p === incidentPage ? 'active' : '') + '" onclick="goToPage(' + p + ')">' + p + '</button>';
    }).join('');
}

function goToPage(page) {
    if (page < 1 || page > incidentTotalPages) return;
    incidentPage = page;
    updatePagination();
    renderIncidents();
}

function formatDuration(minutes) {
    if (!minutes || minutes < 0) return '—';
    var days = Math.floor(minutes / 1440);
    var hours = Math.floor((minutes % 1440) / 60);
    var mins = Math.floor(minutes % 60);
    var parts = [];
    if (days > 0) parts.push(days + 'д');
    if (hours > 0) parts.push(hours + 'ч');
    if (mins > 0 || parts.length === 0) parts.push(mins + 'м');
    return parts.join(' ');
}

function calculateDuration(startDate, startTime, endDate, endTime) {
    if (!startDate || !startTime || !endDate || !endTime) return null;
    try {
        var sp = startDate.split('.');
        var ep = endDate.split('.');
        var start = new Date(sp[2] + '-' + sp[1] + '-' + sp[0] + 'T' + startTime);
        var end = new Date(ep[2] + '-' + ep[1] + '-' + ep[0] + 'T' + endTime);
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return null;
        return Math.floor((end - start) / 60000);
    } catch (e) { return null; }
}

function editIncident(id) {
    var inc = incidentData.find(function(i) { return i.id === id; });
    if (!inc) { showToast('Инцидент не найден', 'error'); return; }
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole !== 'Администратор' && userRole !== 'Диспетчер') {
        showToast('Нет прав', 'error');
        return;
    }
    openModal('incident', inc);
}

// ============================================================
//  КОПИРОВАНИЕ ТЕКСТА ИНЦИДЕНТА
// ============================================================

/**
 * Собирает текст инцидента для копирования.
 * Формат А: "На {start_date}. {address}, {object}. {reason}. {creator_name}."
 * Если инцидент закрыт — в конец добавляется:
 *   " Выполнено: {failure}. Тип: {fix_type}."
 */
function buildIncidentCopyText(inc) {
    if (!inc) return '';

    var parts = [];

    // Дата
    var startDate = (inc.start_date || '').trim();
    if (startDate) {
        // Убираем лишние точки на конце, чтобы потом поставить одну
        startDate = startDate.replace(/\.+$/, '');
        parts.push('На ' + startDate);
    }

    // Локация: адрес + объект
    var locParts = [];
    var address = (inc.address || '').trim();
    var object = (inc.object || '').trim();
    if (address) locParts.push(address);
    if (object) locParts.push(object);
    if (locParts.length) parts.push(locParts.join(', '));

    // Причина
    var reason = (inc.reason || '').trim();
    if (reason) {
        reason = reason.replace(/\.+$/, '');
        parts.push(reason);
    }

    // Создатель
    var creator = (inc.creator_name || '').trim();
    if (creator) {
        creator = creator.replace(/\.+$/, '');
        parts.push(creator);
    }

    var text = parts.length ? parts.join('. ') + '.' : '';

    // Для закрытых — блок "Выполнено / Тип"
    var isClosed = (inc.status === 'closed') || (inc.end_date && inc.end_time);
    if (isClosed) {
        var tail = [];
        var failure = (inc.failure || '').trim();
        var fixType = (inc.fix_type || '').trim();
        if (failure) {
            failure = failure.replace(/\.+$/, '');
            tail.push('Выполнено: ' + failure);
        }
        if (fixType) {
            fixType = fixType.replace(/\.+$/, '');
            tail.push('Тип: ' + fixType);
        }
        if (tail.length) {
            text += ' ' + tail.join('. ') + '.';
        }
    }

    // Нормализация
    text = text
        .replace(/\s+/g, ' ')
        .replace(/\.\s*\./g, '.')
        .replace(/\s+,/g, ',')
        .trim();

    return text;
}

/**
 * Резервный способ копирования (для браузеров без Clipboard API
 * или при работе по HTTP без HTTPS).
 */
function fallbackCopyText(text) {
    try {
        var textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.top = '0';
        textarea.style.left = '0';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        textarea.setAttribute('readonly', '');
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, textarea.value.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (ok) {
            if (typeof showToast === 'function') {
                showToast('✅ Текст скопирован в буфер обмена', 'success');
            }
            return true;
        }
    } catch (e) {
        console.warn('fallbackCopyText error:', e);
    }
    if (typeof showToast === 'function') {
        showToast('❌ Не удалось скопировать текст', 'error');
    }
    return false;
}

/**
 * Копирует текст инцидента в буфер обмена.
 * Формат выбирается автоматически: активный / закрытый.
 */
function copyIncidentText(id) {
    var inc = incidentData.find(function(i) { return i.id === id; });
    if (!inc) {
        showToast('Инцидент не найден', 'error');
        return;
    }

    var text = buildIncidentCopyText(inc);
    if (!text) {
        showToast('Нечего копировать — текст пуст', 'error');
        return;
    }

    // Логируем действие
    if (typeof logActivity === 'function') {
        logActivity('copy_incident', 'incident', id,
            'Скопирован текст инцидента #' + id + ' (' + (text.length > 60 ? text.slice(0, 60) + '…' : text) + ')');
    }

    // Современный API
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
            showToast('✅ Текст скопирован в буфер обмена', 'success');
        }).catch(function() {
            fallbackCopyText(text);
        });
    } else {
        fallbackCopyText(text);
    }
}

function viewIncident(id) {
    var inc = incidentData.find(function(i) { return i.id === id; });
    if (!inc) { showToast('Инцидент не найден', 'error'); return; }
    var modal = document.getElementById('viewIncidentModal');
    if (!modal) return;

    if (typeof logActivity === 'function') {
        logActivity('view_incident', 'incident', id,
            'Просмотр: ' + (inc.address || '') + (inc.object ? ', ' + inc.object : ''));
    }

    var setText = function(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    setText('viewIncidentId', inc.id);
    setText('viewAddress', inc.address || '—');
    setText('viewObject', inc.object || '—');
    setText('viewReason', inc.reason || '—');
    setText('viewFailure', inc.failure || '—');
    var fixLabels = { 'Временное': 'Временное', 'Постоянное': 'Постоянное', '': '—' };
    setText('viewFixType', fixLabels[inc.fix_type] || '—');
    setText('viewStart', (inc.start_date || '') + ' ' + (inc.start_time || ''));
    setText('viewEnd', (inc.end_date || '') + ' ' + (inc.end_time || ''));

    var duration = calculateDuration(inc.start_date, inc.start_time, inc.end_date, inc.end_time);
    setText('viewDuration', duration !== null ? formatDuration(duration) : '—');

    var statusLabels = { active: 'Активен', closed: 'Закрыт' };
    var statusEl = document.getElementById('viewStatus');
    if (statusEl) {
        statusEl.textContent = statusLabels[inc.status] || inc.status;
        statusEl.className = 'status-badge ' + (inc.status || 'active');
    }
    setText('viewCreator', inc.creator_name || 'Неизвестный');

    modal.dataset.incidentId = id;

    var editBtn = document.getElementById('viewEditBtn');
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (editBtn) {
        if (userRole === 'Администратор' || userRole === 'Диспетчер') {
            editBtn.style.display = 'inline-flex';
            editBtn.onclick = function() {
                closeViewIncidentModal();
                editIncident(id);
            };
        } else {
            editBtn.style.display = 'none';
        }
    }

    var historyBtn = document.getElementById('viewHistoryBtn');
    if (historyBtn) {
        historyBtn.onclick = function() {
            closeViewIncidentModal();
            showIncidentHistory(id);
        };
    }

    // Кнопка "Копировать" — автовыбор формата (активный/закрытый)
    var copyBtn = document.getElementById('viewCopyBtn');
    if (copyBtn) {
        copyBtn.onclick = function() {
            copyIncidentText(id);
        };
    }

    modal.classList.add('show');
}

function closeViewIncidentModal() {
    var modal = document.getElementById('viewIncidentModal');
    if (modal) modal.classList.remove('show');
}

function showIncidentHistory(id) {
    var modal = document.getElementById('incidentHistoryModal');
    var body = document.getElementById('incidentHistoryBody');
    var title = document.getElementById('incidentHistoryTitle');
    if (!modal || !body) return;
    title.textContent = 'История инцидента #' + id;
    body.innerHTML = '<div style="text-align:center;padding:20px;color:#7a8aa0;">Загрузка...</div>';
    modal.classList.add('show');

    fetch('/api/incidents/' + id + '/history', { credentials: 'include' })
        .then(function(res) {
            if (!res.ok) throw new Error();
            return res.json();
        })
        .then(function(data) {
            if (!data || data.length === 0) {
                body.innerHTML = '<div style="text-align:center;padding:20px;color:#7a8aa0;">История отсутствует</div>';
                return;
            }
            var html = '<div style="display:flex;flex-direction:column;gap:8px;">';
            data.forEach(function(entry) {
                html += '<div style="background:var(--bg-secondary);border-left:4px solid #4a8adf;padding:8px 12px;border-radius:4px;border:1px solid var(--border-color);">' +
                    '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;">' +
                    '<span style="font-weight:600;">' + (entry.action_label || entry.action) + '</span>' +
                    '<span style="font-size:12px;color:#7a8aa0;">' + (entry.created_at || '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:13px;margin-top:4px;">Пользователь: <strong>' + (entry.username || 'Неизвестный') + '</strong></div>' +
                    (entry.details ? '<div style="font-size:12px;color:#a0b4d0;margin-top:2px;">' + entry.details + '</div>' : '') +
                    '</div>';
            });
            html += '</div>';
            body.innerHTML = html;
        })
        .catch(function() {
            body.innerHTML = '<div style="text-align:center;padding:20px;color:#ff4757;">Ошибка загрузки</div>';
        });
}

function closeIncidentHistoryModal() {
    var modal = document.getElementById('incidentHistoryModal');
    if (modal) modal.classList.remove('show');
}

function renderTableView() {
    var tbody = document.getElementById('incidentsBody');
    var count = document.getElementById('incidentCount');
    if (!tbody) return;
    if (count) count.textContent = incidentFiltered.length;
    
    if (incidentPaginated.length === 0) {
        tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;padding:40px;color:#4a5a70;"><i class="fas fa-inbox" style="font-size:32px;opacity:0.3;display:block;margin-bottom:10px;"></i>Нет инцидентов</td></tr>';
        return;
    }
    
    var statusLabels = { active: 'Активен', closed: 'Закрыт' };
    var fixTypeLabels = { 'Временное': 'temporary', 'Постоянное': 'permanent', '': 'none', 'null': 'none' };
    var userRole = window.USER_ROLE || 'Наблюдатель';
    var canEdit = (userRole === 'Администратор' || userRole === 'Диспетчер');
    var html = '';
    
    for (var i = 0; i < incidentPaginated.length; i++) {
        var inc = incidentPaginated[i];
        var status = inc.status || 'active';
        var duration = calculateDuration(inc.start_date, inc.start_time, inc.end_date, inc.end_time);
        var durationDisplay = duration !== null ? formatDuration(duration) : '—';
        var isClosed = status === 'closed';
        var fixType = inc.fix_type || '';
        var fixTypeClass = fixTypeLabels[fixType] || 'none';
        var fixTypeDisplay = fixType || '—';
        
        html += '<tr data-id="' + inc.id + '">';
        html += '<td class="id-cell">#' + String(inc.id).padStart(3, '0') + '</td>';
        html += '<td class="datetime-cell">' + (inc.start_date || '') + ' ' + (inc.start_time || '') + '</td>';
        html += '<td title="' + (inc.address || '—') + '">' + (inc.address || '—') + '</td>';
        html += '<td title="' + (inc.object || '—') + '">' + (inc.object || '—') + '</td>';
        html += '<td title="' + (inc.reason || '—') + '">' + (inc.reason || '—') + '</td>';
        html += '<td title="' + (inc.failure || '—') + '">' + (inc.failure || '—') + '</td>';
        html += '<td><span class="fix-type-badge ' + fixTypeClass + '">' + fixTypeDisplay + '</span></td>';
        html += '<td class="datetime-cell">' + (inc.end_date || '') + ' ' + (inc.end_time || '') + '</td>';
        html += '<td><span class="duration ' + (isClosed ? 'closed' : '') + '">' + durationDisplay + '</span></td>';
        html += '<td><span class="status-badge ' + status + '"><span class="dot"></span>' + (statusLabels[status] || status) + '</span></td>';
        html += '<td><div class="actions">';
        html += '<button class="btn-info" onclick="viewIncident(' + inc.id + ')" title="Информация"><i class="fas fa-info-circle"></i></button>';
        if (canEdit) {
            if (!isClosed) {
                html += '<button class="btn-check" onclick="closeIncident(' + inc.id + ')"><i class="fas fa-check"></i></button>';
            } else {
                html += '<button class="btn-check disabled" disabled><i class="fas fa-check"></i></button>';
            }
            html += '<button class="btn-delete" onclick="deleteIncident(' + inc.id + ')" title="В корзину"><i class="fas fa-trash"></i></button>';
        }
        html += '</div></td></tr>';
    }
    
    tbody.innerHTML = html;
    
    document.querySelectorAll('#incidentsBody tr[data-id]').forEach(function(row) {
        row.addEventListener('dblclick', function() {
            var id = parseInt(this.dataset.id);
            viewIncident(id);
        });
    });
}

function renderCardsView() {
    var container = document.getElementById('incidentsCardsView');
    if (!container) return;
    var items = incidentFiltered;
    if (items.length === 0) {
        container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:#4a5a70;"><i class="fas fa-inbox" style="font-size:48px;opacity:0.3;display:block;margin-bottom:16px;"></i><p>Нет инцидентов</p></div>';
        return;
    }
    
    var statusLabels = { active: 'Активен', closed: 'Закрыт' };
    var fixTypeLabels = { 'Временное': 'temporary', 'Постоянное': 'permanent', '': 'none', 'null': 'none' };
    var userRole = window.USER_ROLE || 'Наблюдатель';
    var canEdit = (userRole === 'Администратор' || userRole === 'Диспетчер');
    var html = '';
    
    for (var i = 0; i < items.length; i++) {
        var inc = items[i];
        var status = inc.status || 'active';
        var duration = calculateDuration(inc.start_date, inc.start_time, inc.end_date, inc.end_time);
        var durationDisplay = duration !== null ? formatDuration(duration) : '—';
        var isClosed = status === 'closed';
        var fixType = inc.fix_type || '';
        var fixTypeClass = fixTypeLabels[fixType] || 'none';
        var fixTypeDisplay = fixType || '—';
        
        html += '<div class="card-item animate-in" data-id="' + inc.id + '">';
        html += '<div class="card-header">';
        html += '<span class="id">#' + String(inc.id).padStart(3, '0') + '</span>';
        html += '<span class="time"><i class="far fa-clock"></i> ' + (inc.start_date || '') + ' ' + (inc.start_time || '') + '</span>';
        html += '<span class="status-badge ' + status + '"><span class="dot"></span>' + (statusLabels[status] || status) + '</span>';
        html += '</div>';
        html += '<div class="card-body">';
        html += '<div class="field"><div class="label">📍 Адрес</div><div class="value">' + (inc.address || '—') + '</div></div>';
        html += '<div class="field"><div class="label">🏗 Объект</div><div class="value">' + (inc.object || '—') + '</div></div>';
        html += '<div class="field"><div class="label">📋 Причина</div><div class="value">' + (inc.reason || '—') + '</div></div>';
        html += '<div class="field"><div class="label">🔧 Работы</div><div class="value">' + (inc.failure || '—') + '</div></div>';
        html += '<div class="field"><div class="label">🔄 Устранение</div><div class="value"><span class="fix-type-badge ' + fixTypeClass + '">' + fixTypeDisplay + '</span></div></div>';
        html += '<div class="field"><div class="label">✅ Окончание</div><div class="value">' + (inc.end_date || '') + ' ' + (inc.end_time || '') + '</div></div>';
        html += '<div class="field"><div class="label">⏱ Время</div><div class="value" style="color:' + (isClosed ? '#2ecc71' : '#4a8adf') + ';font-weight:700;">' + durationDisplay + '</div></div>';
        html += '</div>';
        html += '<div class="card-footer">';
        html += '<div class="duration ' + (isClosed ? 'closed' : '') + '">⏱ ' + durationDisplay + '</div>';
        html += '<div class="actions">';
        html += '<button class="btn-info" onclick="viewIncident(' + inc.id + ')" title="Информация"><i class="fas fa-info-circle"></i></button>';
        if (canEdit) {
            if (!isClosed) {
                html += '<button class="btn-check" onclick="closeIncident(' + inc.id + ')"><i class="fas fa-check"></i></button>';
            } else {
                html += '<button class="btn-check disabled" disabled><i class="fas fa-check"></i></button>';
            }
            html += '<button class="btn-delete" onclick="deleteIncident(' + inc.id + ')" title="В корзину"><i class="fas fa-trash"></i></button>';
        }
        html += '</div></div></div>';
    }
    
    container.innerHTML = html;
    
    document.querySelectorAll('#incidentsCardsView .card-item[data-id]').forEach(function(card) {
        card.addEventListener('dblclick', function() {
            var id = parseInt(this.dataset.id);
            viewIncident(id);
        });
    });
}

function renderIncidents() {
    renderTableView();
    renderCardsView();
}

function closeIncident(id) {
    var inc = incidentData.find(function(i) { return i.id === id; });
    if (!inc) return;
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole !== 'Администратор' && userRole !== 'Диспетчер') {
        showToast('Нет прав', 'error');
        return;
    }
    openModal('incident', inc);
    document.getElementById('modalTitle').innerHTML = '<i class="fas fa-check-circle"></i> Завершить инцидент';
    var form = document.getElementById('mainForm');
    var hint = document.getElementById('closeHint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'closeHint';
        hint.style.cssText = 'background:rgba(46,204,113,0.1);padding:10px 14px;border-radius:8px;margin-bottom:12px;color:#2ecc71;font-size:13px;border:1px solid rgba(46,204,113,0.2);';
        form.prepend(hint);
    }
    hint.innerHTML = '🔄 Заполните "Выполненные работы" и дату/время окончания';
    document.getElementById('incidentFields').style.display = 'block';
    document.getElementById('taskFields').style.display = 'none';
    
    var now = new Date();
    var dateStr = now.toISOString().split('T')[0];
    var timeStr = now.toTimeString().slice(0, 5);
    document.getElementById('incidentEndDate').value = dateStr;
    document.getElementById('incidentEndTime').value = timeStr;
    setTimeout(updateDurationDisplay, 50);
    // Обновить снапшот
    setTimeout(function() {
        if (typeof _modalOriginalState !== 'undefined') {
            // Снапшот будет обновлён при следующем _getFormState
        }
    }, 100);
}

function deleteIncident(id) {
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole !== 'Администратор' && userRole !== 'Диспетчер') {
        showToast('Нет прав', 'error');
        return;
    }
    if (!confirm('Переместить инцидент в корзину?\nОн будет храниться 30 дней.')) return;
    apiDelete('/api/incidents/' + id).then(function(result) {
        if (result && result.success) {
            showToast('🗑 Инцидент перемещён в корзину', 'success');
            loadIncidents();
            if (typeof updateHome === 'function') updateHome();
            updateTrashButton();
        }
    });
}

function exportIncidentsToExcel() {
    if (window.incidentData && window.incidentData.length === 0) {
        showToast('Нет данных для экспорта', 'error');
        return;
    }
    window.location.href = '/api/incidents/export-excel';
}

// ============================================================
//  КОРЗИНА
// ============================================================

function openTrashModal() {
    var modal = document.getElementById('trashModal');
    if (!modal) return;
    modal.classList.add('show');
    loadTrash();
}

function closeTrashModal() {
    var modal = document.getElementById('trashModal');
    if (modal) modal.classList.remove('show');
}

function loadTrash() {
    var body = document.getElementById('trashBody');
    if (!body) return;
    body.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);"><i class="fas fa-spinner fa-spin" style="font-size:22px;"></i><p style="margin-top:8px;">Загрузка...</p></div>';
    
    fetch('/api/incidents/trash', { credentials: 'include' })
        .then(function(res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        })
        .then(function(data) {
            if (!data || data.length === 0) {
                body.innerHTML = '<div style="text-align:center;padding:60px 20px;color:var(--text-muted);">' +
                    '<i class="fas fa-trash-alt" style="font-size:44px;opacity:0.3;display:block;margin-bottom:14px;"></i>' +
                    '<p style="font-size:14px;">Корзина пуста</p></div>';
                var emptyBtn = document.getElementById('emptyTrashBtn');
                if (emptyBtn) emptyBtn.disabled = true;
                return;
            }
            var emptyBtn = document.getElementById('emptyTrashBtn');
            if (emptyBtn) emptyBtn.disabled = false;
            
            var html = '';
            data.forEach(function(inc) {
                var daysLeftText = inc.days_left > 0 
                    ? inc.days_left + ' дн.' 
                    : '<span style="color:#ff4757;">последний день</span>';
                html += '<div class="trash-item">' +
                    '<div class="trash-info">' +
                    '<div class="trash-title">#' + inc.id + ' — ' + (inc.address || 'Без адреса') +
                    (inc.object ? ' <span style="color:var(--text-muted);font-weight:500;">(' + inc.object + ')</span>' : '') +
                    '</div>' +
                    '<div class="trash-meta">' +
                    '<span><i class="fas fa-user"></i> Удалил: <strong>' + (inc.deleted_by_name || 'Неизвестный') + '</strong></span>' +
                    '<span><i class="fas fa-clock"></i> ' + formatDateTimeRu(inc.deleted_at) + '</span>' +
                    '<span><i class="fas fa-hourglass-half"></i> Осталось: ' + daysLeftText + '</span>' +
                    '</div>' +
                    '</div>' +
                    '<div class="trash-actions">' +
                    '<button class="btn-restore" onclick="restoreIncident(' + inc.id + ')" title="Восстановить">' +
                    '<i class="fas fa-undo"></i> <span>Восстановить</span></button>' +
                    '<button class="btn-delete-perm" onclick="permanentDelete(' + inc.id + ')" title="Удалить навсегда">' +
                    '<i class="fas fa-times"></i></button>' +
                    '</div>' +
                    '</div>';
            });
            body.innerHTML = html;
        })
        .catch(function(err) {
            console.error('trash:', err);
            body.innerHTML = '<div style="text-align:center;padding:40px 20px;color:#ff4757;">' +
                '<i class="fas fa-exclamation-triangle" style="font-size:32px;display:block;margin-bottom:10px;"></i>' +
                'Ошибка загрузки корзины</div>';
        });
}

function formatDateTimeRu(iso) {
    if (!iso) return '—';
    try {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return iso;
        return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return iso; }
}

function restoreIncident(id) {
    if (!confirm('Восстановить инцидент #' + id + '?')) return;
    fetch('/api/incidents/' + id + '/restore', {
        method: 'POST',
        credentials: 'include'
    })
    .then(function(res) { return res.json(); })
    .then(function(result) {
        if (result && result.success) {
            showToast('✅ Инцидент восстановлен', 'success');
            loadTrash();
            loadIncidents();
            updateTrashButton();
        } else {
            showToast('❌ Ошибка: ' + (result && result.error || 'неизвестная'), 'error');
        }
    })
    .catch(function() { showToast('Ошибка соединения', 'error'); });
}

function permanentDelete(id) {
    if (!confirm('Удалить инцидент #' + id + ' НАВСЕГДА?\nЭто действие необратимо!')) return;
    fetch('/api/incidents/' + id + '/permanent', {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(function(res) { return res.json(); })
    .then(function(result) {
        if (result && result.success) {
            showToast('🗑 Инцидент удалён навсегда', 'success');
            loadTrash();
            updateTrashButton();
        } else {
            showToast('❌ Ошибка удаления', 'error');
        }
    })
    .catch(function() { showToast('Ошибка соединения', 'error'); });
}

function emptyTrash() {
    if (!confirm('Очистить всю корзину?\nВсе инциденты будут удалены НАВСЕГДА!')) return;
    fetch('/api/incidents/trash/cleanup', {
        method: 'POST',
        credentials: 'include'
    })
    .then(function(res) { return res.json(); })
    .then(function(result) {
        if (result && result.success) {
            showToast('🗑 Корзина очищена (' + (result.deleted || 0) + ' инцидентов)', 'success');
            loadTrash();
            updateTrashButton();
        } else {
            showToast('❌ Ошибка', 'error');
        }
    })
    .catch(function() { showToast('Ошибка соединения', 'error'); });
}

// ============================================================
//  ЭКСПОРТ
// ============================================================

window.initIncidents = initIncidents;
window.loadIncidents = loadIncidents;
window.switchIncidentView = switchIncidentView;
window.filterIncidents = filterIncidents;
window.searchIncidents = searchIncidents;
window.renderIncidents = renderIncidents;
window.closeIncident = closeIncident;
window.deleteIncident = deleteIncident;
window.editIncident = editIncident;
window.goToPage = goToPage;
window.exportIncidentsToExcel = exportIncidentsToExcel;
window.viewIncident = viewIncident;
window.closeViewIncidentModal = closeViewIncidentModal;
window.showIncidentHistory = showIncidentHistory;
window.closeIncidentHistoryModal = closeIncidentHistoryModal;
window.openTrashModal = openTrashModal;
window.closeTrashModal = closeTrashModal;
window.loadTrash = loadTrash;
window.restoreIncident = restoreIncident;
window.permanentDelete = permanentDelete;
window.emptyTrash = emptyTrash;

// Копирование текста инцидента
window.copyIncidentText = copyIncidentText;
window.buildIncidentCopyText = buildIncidentCopyText;
window.fallbackCopyText = fallbackCopyText;

console.log('✅ incidents.js загружен (с корзиной)');