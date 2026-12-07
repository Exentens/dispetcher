// home.js — заметки только для диспетчеров, чистое отображение закрепления

var USER_NAME = window.USER_NAME || 'Администратор';
var notes = [];
var draggedNoteId = null;
var currentUserId = null;

var presetColors = ['#4a8adf', '#2ecc71', '#f7b731', '#ff6b35', '#e74c3c', '#9b59b6', '#1abc9c', '#e84393'];

// ============================================================
//  ПРОВЕРКА ПРАВ НА ЗАМЕТКИ
// ============================================================

function canManageNotes() {
    var role = window.USER_ROLE || 'Наблюдатель';
    return role === 'Администратор' || role === 'Диспетчер';
}

function applyNotesPermissions() {
    var canManage = canManageNotes();
    var btn = document.getElementById('addNoteBtn');
    if (btn) btn.style.display = canManage ? '' : 'none';
    var hint = document.getElementById('notesHint');
    if (hint) hint.style.display = canManage ? '' : 'none';
}

// ============================================================
//  ПОЛУЧЕНИЕ ТЕКУЩЕГО ПОЛЬЗОВАТЕЛЯ
// ============================================================

function getCurrentUser() {
    return fetch('/api/auth/me')
        .then(r => r.json())
        .then(user => {
            if (user && !user.error) {
                currentUserId = parseInt(user.id);
                window.USER_ROLE = user.role;
                console.log('✅ Текущий пользователь ID:', currentUserId, 'Роль:', user.role);
                return user;
            } else {
                console.warn('⚠️ Не удалось получить пользователя');
                return null;
            }
        })
        .catch(err => {
            console.error('❌ Ошибка получения пользователя:', err);
            return null;
        });
}

// ============================================================
//  ЗАГРУЗКА ЗАМЕТОК
// ============================================================

function loadNotes(useCache) {
    if (useCache === undefined) useCache = true;
    apiGet('/api/notes', useCache)
        .then(function(data) {
            if (data) {
                notes = data;
                notes.forEach(function(note) {
                    if (!note.color) note.color = '#4a8adf';
                    if (!note.note_date) note.note_date = new Date().toLocaleDateString('ru-RU');
                    if (!note.author) {
                        note.author = note.author_username || 'Пользователь';
                    }
                    note.owner_id = parseInt(note.owner_id);
                    note.pinned = parseInt(note.pinned) || 0;
                });
                renderNotes();
                updateNoteCount();
            }
        })
        .catch(function(e) {
            console.error('❌ Ошибка загрузки заметок:', e);
        });
}

function updateNoteCount() {
    var countEl = document.getElementById('noteCount');
    if (countEl) {
        countEl.textContent = notes.length + ' заметок';
    }
}

// ============================================================
//  РЕНДЕРИНГ ЗАМЕТОК (без inline pin-иконки)
// ============================================================

function renderNotes() {
    var notesList = document.getElementById('homeNotesList');
    if (!notesList) return;

    if (notes.length === 0) {
        notesList.innerHTML = '<div style="color:#4a5a70;padding:10px;text-align:center;">Нет заметок</div>';
        return;
    }

    var sortedNotes = [...notes].sort((a, b) => (b.pinned || 0) - (a.pinned || 0));
    var canManage = canManageNotes();

    notesList.innerHTML = sortedNotes.map(function(note) {
        var authorName = note.author || note.author_username || 'Пользователь';
        var visibilityIcon = note.visibility === 'private' ? '🔒' : '👥';
        var color = note.color || '#4a8adf';
        var isOwner = (note.owner_id == currentUserId);
        var isShared = (note.visibility === 'all');
        var isAdmin = (window.USER_ROLE === 'Администратор');

        // Кнопки управления показываем только диспетчерам и админам
        var canEdit = canManage && (isShared || isOwner || isAdmin);
        var canDelete = canManage && (isShared || isOwner || isAdmin);
        var canPin = canManage && (isOwner || isAdmin);

        var actionsHtml = '';
        if (canPin) {
            var pinTitle = note.pinned ? 'Открепить' : 'Закрепить';
            var pinClass = note.pinned ? 'note-pin pinned' : 'note-pin';
            actionsHtml += '<button class="' + pinClass + '" onclick="togglePinNote(' + note.id + ')" title="' + pinTitle + '"><i class="fas fa-thumbtack"></i></button>';
        }
        if (canEdit) {
            actionsHtml += '<button class="note-edit" onclick="editNoteFromButton(' + note.id + ')" title="Редактировать"><i class="fas fa-edit"></i></button>';
        }
        if (canDelete) {
            actionsHtml += '<button class="note-delete" onclick="deleteNote(' + note.id + ')" title="Удалить"><i class="fas fa-trash"></i></button>';
        }

        var fullText = note.text;
        var displayText = fullText.length > 80 ? fullText.substring(0, 80) + '…' : fullText;
        var pinnedClass = note.pinned ? 'pinned' : '';
        // ВАЖНО: убрали inline-иконку закрепления, теперь всё через CSS .pinned
        return '<div class="note-item-mini ' + pinnedClass + '" data-id="' + note.id + '" draggable="true" style="cursor:grab;border-left:4px solid ' + color + ';">' +
            '<div class="note-text" title="' + fullText.replace(/"/g, '&quot;') + '">' +
            '<span class="color-dot" style="background:' + color + ';"></span>' +
            displayText +
            ' <span style="font-size:10px;color:#4a5a70;margin-left:6px;">— ' + authorName + ' ' + visibilityIcon + '</span>' +
            '</div>' +
            '<div class="note-date">' + (note.note_date || '') + '</div>' +
            '<div class="note-actions">' + actionsHtml + '</div>' +
            '</div>';
    }).join('');

    var items = notesList.querySelectorAll('.note-item-mini');
    items.forEach(function(item) {
        item.addEventListener('dragstart', handleDragStart);
        item.addEventListener('dragend', handleDragEnd);
        item.addEventListener('dragover', handleDragOver);
        item.addEventListener('dragleave', handleDragLeave);
        item.addEventListener('drop', handleDrop);
        item.addEventListener('dblclick', function() {
            var id = parseInt(this.dataset.id);
            var note = notes.find(n => n.id === id);
            if (note) {
                openViewNoteModal(id);
            }
        });
    });

    updateNoteCount();
}

// ============================================================
//  DRAG & DROP
// ============================================================

function handleDragStart(e) {
    draggedNoteId = parseInt(this.dataset.id);
    this.style.opacity = '0.5';
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', draggedNoteId);
}

function handleDragEnd(e) {
    this.style.opacity = '1';
}

function handleDragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    this.style.borderColor = '#4a8adf';
}

function handleDragLeave(e) {
    this.style.borderColor = '';
}

function handleDrop(e) {
    e.preventDefault();
    this.style.borderColor = '';
    var targetId = parseInt(this.dataset.id);
    if (draggedNoteId !== null && draggedNoteId !== targetId) {
        var fromIndex = notes.findIndex(n => n.id === draggedNoteId);
        var toIndex = notes.findIndex(n => n.id === targetId);
        if (fromIndex !== -1 && toIndex !== -1) {
            var moved = notes.splice(fromIndex, 1)[0];
            notes.splice(toIndex, 0, moved);
            renderNotes();
            showToast('Порядок заметок обновлён', 'info');
        }
    }
    draggedNoteId = null;
}

// ============================================================
//  ПРОСМОТР ЗАМЕТКИ
// ============================================================

var viewNoteId = null;

function openViewNoteModal(id) {
    var note = notes.find(n => n.id === id);
    if (!note) {
        showToast('Заметка не найдена', 'error');
        return;
    }
    if (typeof logActivity === 'function') {
        var preview = (note.text || '').substring(0, 80);
        logActivity('view_note', 'note', id, 'Просмотр заметки: ' + preview);
    }
    viewNoteId = id;
    document.getElementById('viewNoteText').textContent = note.text || '';
    document.getElementById('viewNoteAuthor').textContent = note.author || note.author_username || 'Неизвестный';
    document.getElementById('viewNoteDate').textContent = note.note_date || '';
    var visibilityText = note.visibility === 'private' ? '🔒 Личная' : '👥 Для всех';
    document.getElementById('viewNoteVisibility').textContent = 'Видимость: ' + visibilityText;

    document.getElementById('viewNoteTitle').innerHTML = '<i class="fas fa-sticky-note"></i> Заметка #' + id;

    var editBtn = document.getElementById('viewNoteEditBtn');
    var isOwner = (note.owner_id == currentUserId);
    var isShared = (note.visibility === 'all');
    var isAdmin = (window.USER_ROLE === 'Администратор');
    var canEdit = canManageNotes() && (isShared || isOwner || isAdmin);
    if (canEdit) {
        editBtn.style.display = 'inline-flex';
        editBtn.onclick = function() {
            closeViewNoteModal();
            openNoteModal(id);
        };
    } else {
        editBtn.style.display = 'none';
    }

    document.getElementById('viewNoteModal').classList.add('show');
}

function closeViewNoteModal() {
    document.getElementById('viewNoteModal').classList.remove('show');
    viewNoteId = null;
}

// ============================================================
//  СОЗДАНИЕ/РЕДАКТИРОВАНИЕ ЗАМЕТКИ
// ============================================================

var currentEditNoteId = null;

function openNoteModal(noteId) {
    if (!canManageNotes()) {
        showToast('Только диспетчеры и администраторы могут создавать заметки', 'error');
        return;
    }
    currentEditNoteId = noteId || null;
    var modal = document.getElementById('noteModal');
    var title = document.getElementById('noteModalTitle');
    var text = document.getElementById('noteText');
    var visibility = document.getElementById('noteModalVisibility');
    var colorPicker = document.getElementById('noteColorPicker');
    var editId = document.getElementById('noteEditId');
    var authorDisplay = document.getElementById('noteAuthorDisplay');
    var authorName = document.getElementById('noteAuthorName');

    if (noteId) {
        var note = notes.find(n => n.id === noteId);
        if (!note) {
            showToast('Заметка не найдена', 'error');
            return;
        }
        if (note.visibility !== 'all' && note.owner_id != currentUserId && window.USER_ROLE !== 'Администратор') {
            showToast('Вы не можете редактировать эту заметку', 'error');
            return;
        }
        title.innerHTML = '<i class="fas fa-edit"></i> Редактировать заметку';
        text.value = note.text;
        visibility.value = note.visibility || 'all';
        colorPicker.value = note.color || '#4a8adf';
        editId.value = noteId;
        authorDisplay.style.display = 'block';
        authorName.textContent = note.author || note.author_username || 'Неизвестный';
    } else {
        title.innerHTML = '<i class="fas fa-plus-circle"></i> Новая заметка';
        text.value = '';
        visibility.value = 'all';
        colorPicker.value = presetColors[0];
        editId.value = '';
        authorDisplay.style.display = 'none';
    }

    document.querySelectorAll('.color-swatch').forEach(function(el) {
        el.classList.toggle('active', el.dataset.color === colorPicker.value);
    });

    modal.classList.add('show');
    text.focus();
}

function closeNoteModal() {
    document.getElementById('noteModal').classList.remove('show');
    document.getElementById('noteForm').reset();
    currentEditNoteId = null;
}

function saveNote(e) {
    e.preventDefault();
    if (!canManageNotes()) {
        showToast('Только диспетчеры и администраторы могут сохранять заметки', 'error');
        return;
    }
    var text = document.getElementById('noteText').value.trim();
    var visibility = document.getElementById('noteModalVisibility').value;
    var color = document.getElementById('noteColorPicker').value;
    var editId = document.getElementById('noteEditId').value;

    if (!text) {
        showToast('Введите текст заметки', 'error');
        return;
    }

    var data = { text: text, color: color, visibility: visibility };

    if (editId) {
        fetch('/api/notes/' + editId, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(data)
        })
        .then(r => r.json())
        .then(function(result) {
            if (result && result.success) {
                showToast('✅ Заметка обновлена', 'success');
                closeNoteModal();
                localStorage.removeItem('api_/api/notes');
                loadNotes(false);
            } else {
                showToast('❌ ' + (result && result.error || 'Ошибка обновления'), 'error');
            }
        })
        .catch(function() {
            showToast('❌ Ошибка соединения', 'error');
        });
    } else {
        apiPost('/api/notes', data)
            .then(function(result) {
                if (result && result.success) {
                    showToast('✅ Заметка добавлена', 'success');
                    closeNoteModal();
                    localStorage.removeItem('api_/api/notes');
                    loadNotes(false);
                } else {
                    showToast('❌ ' + (result && result.error || 'Ошибка сохранения'), 'error');
                }
            });
    }
}

// ============================================================
//  ДЕЙСТВИЯ С ЗАМЕТКАМИ
// ============================================================

function editNoteFromButton(id) {
    openNoteModal(id);
}

function deleteNote(id) {
    if (!canManageNotes()) {
        showToast('Только диспетчеры и администраторы могут удалять заметки', 'error');
        return;
    }
    if (!confirm('Удалить заметку?')) return;

    fetch('/api/notes/' + id, {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(function(res) {
        if (res.status === 401) {
            window.location.href = '/login';
            return null;
        }
        if (!res.ok) throw new Error('Ошибка: ' + res.status);
        return res.json();
    })
    .then(function(result) {
        if (result && result.success) {
            showToast('🗑 Заметка удалена', 'success');
            notes = notes.filter(function(n) { return n.id !== id; });
            renderNotes();
            updateNoteCount();
            localStorage.removeItem('api_/api/notes');
            loadNotes(false);
        } else {
            showToast('❌ ' + (result && result.error || 'Ошибка удаления'), 'error');
        }
    })
    .catch(function(e) {
        console.error('Ошибка удаления заметки:', e);
        showToast('❌ Ошибка соединения', 'error');
    });
}

function togglePinNote(id) {
    if (!canManageNotes()) {
        showToast('Только диспетчеры и администраторы могут закреплять заметки', 'error');
        return;
    }
    fetch('/api/notes/' + id + '/pin', {
        method: 'POST',
        credentials: 'include'
    })
    .then(function(res) {
        if (res.status === 401) {
            window.location.href = '/login';
            return null;
        }
        if (!res.ok) throw new Error('Ошибка: ' + res.status);
        return res.json();
    })
    .then(function(result) {
        if (result && result.success) {
            var note = notes.find(function(n) { return n.id === id; });
            if (note) {
                note.pinned = note.pinned ? 0 : 1;
                showToast(note.pinned ? '📌 Заметка закреплена' : '📍 Заметка откреплена', 'success');
            }
            notes.sort(function(a, b) { return (b.pinned || 0) - (a.pinned || 0); });
            renderNotes();
            updateNoteCount();
            localStorage.removeItem('api_/api/notes');
            loadNotes(false);
        } else {
            showToast('❌ ' + (result && result.error || 'Ошибка'), 'error');
        }
    })
    .catch(function(e) {
        console.error('Ошибка закрепления заметки:', e);
        showToast('❌ Ошибка соединения', 'error');
    });
}

// ============================================================
//  ОБНОВЛЕНИЕ ВРЕМЕНИ
// ============================================================

function updateClock() {
    var now = new Date();
    var days = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    var months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    var dayName = days[now.getDay()];
    var day = now.getDate();
    var month = months[now.getMonth()];
    var year = now.getFullYear();
    var hours = String(now.getHours()).padStart(2, '0');
    var minutes = String(now.getMinutes()).padStart(2, '0');

    var todayEl = document.getElementById('todayDate');
    if (todayEl) {
        todayEl.textContent = dayName + ', ' + day + ' ' + month + ' ' + year + ' года, ' + hours + ':' + minutes;
    }
}

// ============================================================
//  ОБНОВЛЕНИЕ ГЛАВНОЙ
// ============================================================

function updateHome() {
    updateClock();

    var welcomeUser = document.getElementById('welcomeUser');
    if (welcomeUser) {
        welcomeUser.textContent = USER_NAME;
    }

    var total = window.incidentData ? window.incidentData.length : 0;
    var active = window.incidentData ? window.incidentData.filter(function(i) { return i.status !== 'closed'; }).length : 0;

    var today = new Date().toDateString();
    var todayIncidents = window.incidentData ? window.incidentData.filter(function(i) {
        if (!i.start_date) return false;
        var parts = i.start_date.split('.');
        if (parts.length !== 3) return false;
        var d = new Date(parts[2], parts[1]-1, parts[0]);
        return d.toDateString() === today;
    }).length : 0;

    var transportInWork = 0;
    var transportTotal = 0;
    if (window.transportVehicles) {
        transportTotal = window.transportVehicles.length;
        transportInWork = window.transportVehicles.filter(function(v) {
            return v.status === 'в_работе';
        }).length;
    }

    var statTotal = document.getElementById('statTotalIncidents');
    var statActiveSmall = document.getElementById('statActiveIncidentsSmall');
    var statTodaySmall = document.getElementById('statTodayIncidentsSmall');
    var statTransportWork = document.getElementById('statTransportWork');
    var statTransportTotal = document.getElementById('statTransportTotal');

    if (statTotal) statTotal.textContent = total;
    if (statActiveSmall) statActiveSmall.textContent = active;
    if (statTodaySmall) statTodaySmall.textContent = todayIncidents;
    if (statTransportWork) statTransportWork.textContent = transportInWork;
    if (statTransportTotal) statTransportTotal.textContent = '/ ' + transportTotal;

    var homeIncidents = document.getElementById('homeIncidentsList');
    if (homeIncidents) {
        var activeIncidentsList = window.incidentData ?
            window.incidentData.filter(function(i) { return i.status !== 'closed'; }).slice(0, 5) : [];
        if (activeIncidentsList.length > 0) {
            homeIncidents.innerHTML = activeIncidentsList.map(function(inc) {
                var startTime = '';
                if (inc.start_date && inc.start_time) {
                    startTime = inc.start_date + ' ' + inc.start_time;
                } else if (inc.start_date) {
                    startTime = inc.start_date;
                } else if (inc.start_time) {
                    startTime = inc.start_time;
                }
                return '<div class="mini-card table-row" onclick="switchPage(\'incidents\')">' +
                    '<div class="mini-info">' +
                    '<div class="mini-title">📍 ' + (inc.address || 'Без адреса') + '</div>' +
                    '<div class="mini-sub">' + (inc.object || '') + (inc.reason ? ' — ' + inc.reason.substring(0, 30) : '') + '</div>' +
                    '</div>' +
                    '<div class="mini-time">🕐 ' + startTime + '</div>' +
                    '<span class="mini-status active" style="text-align:center;justify-content:center;">Активен</span>' +
                    '</div>';
            }).join('');
        } else {
            homeIncidents.innerHTML = '<div style="color:#4a5a70;padding:10px;">Нет активных инцидентов</div>';
        }
    }

    var homeTrips = document.getElementById('homeTripsList');
    if (homeTrips) {
        var tripsList = [];
        if (typeof window.getPlannedTripsForHome === 'function') {
            tripsList = window.getPlannedTripsForHome();
        }
        if (tripsList.length > 0) {
            var now = new Date();
            homeTrips.innerHTML = tripsList.map(function(trip) {
                var tripDateTime = new Date(trip.date + ' ' + trip.time);
                var isPast = tripDateTime < now;
                var showStartBtn = !isPast;

                return `<div class="home-trip-item" onclick="event.stopPropagation(); switchPage('transport')" style="cursor:pointer;">
                    <div class="trip-info">
                        <div class="trip-title">🚛 ${trip.vehicle || '—'} — ${trip.driver || '—'}</div>
                        <div class="trip-sub">📝 ${trip.comment || 'Без комментария'}</div>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;">
                        <span class="trip-time">📅 ${trip.date} ${trip.time}</span>
                        ${showStartBtn ? `<button class="btn-start-home" onclick="event.stopPropagation(); startPlannedTripFromHome(${trip.id})" title="В путь"><i class="fas fa-play"></i></button>` : ''}
                    </div>
                </div>`;
            }).join('');
        } else {
            homeTrips.innerHTML = '<div style="color:#4a5a70;padding:10px;">Нет запланированных поездок</div>';
        }
    }

    // Обновляем видимость кнопок по правам
    applyNotesPermissions();
}

function startPlannedTripFromHome(id) {
    if (typeof window.startPlannedTrip === 'function') {
        window.startPlannedTrip(id);
        setTimeout(function() {
            updateHome();
        }, 1000);
    } else {
        showToast('❌ Функция не найдена', 'error');
    }
}

// ============================================================
//  ОБНОВЛЕНИЕ СТРАНИЦЫ
// ============================================================

function refreshHome() {
    showToast('🔄 Обновление данных...', 'info');
    if (typeof loadNotes === 'function') {
        localStorage.removeItem('api_/api/notes');
        loadNotes(false);
    }
    if (typeof loadIncidents === 'function') {
        localStorage.removeItem('api_/api/incidents');
        loadIncidents();
    }
    if (typeof loadTransport === 'function') {
        localStorage.removeItem('api_/api/vehicles');
        loadTransport();
    }
    if (typeof loadPlannedTrips === 'function') {
        localStorage.removeItem('api_/api/planned-trips');
        loadPlannedTrips();
    }
    setTimeout(function() {
        updateHome();
        showToast('✅ Данные обновлены', 'success');
    }, 500);
}

// ============================================================
//  ИНИЦИАЛИЗАЦИЯ
// ============================================================

function initHome() {
    console.log('🚀 initHome вызван');

    getCurrentUser()
        .then(function(user) {
            if (user) {
                console.log('👤 Пользователь успешно получен, ID:', currentUserId);
            } else {
                console.warn('⚠️ Не удалось получить пользователя, currentUserId =', currentUserId);
            }
            applyNotesPermissions();
            loadNotes();
        })
        .catch(function(err) {
            console.error('❌ Ошибка получения пользователя:', err);
            applyNotesPermissions();
            loadNotes();
        });

    updateClock();
    initColorPalette();

    setTimeout(function() {
        if (typeof loadIncidents === 'function') {
            loadIncidents();
        }
        if (typeof loadTransport === 'function') {
            loadTransport();
        }
        if (typeof loadPlannedTrips === 'function') {
            loadPlannedTrips();
        }
        updateHome();
    }, 300);
}

function initColorPalette() {
    var container = document.getElementById('colorPalette');
    if (!container) return;
    container.innerHTML = '';
    presetColors.forEach(function(color) {
        var swatch = document.createElement('div');
        swatch.className = 'color-swatch';
        swatch.style.background = color;
        swatch.dataset.color = color;
        swatch.addEventListener('click', function() {
            document.getElementById('noteColorPicker').value = color;
            document.querySelectorAll('.color-swatch').forEach(function(el) {
                el.classList.remove('active');
            });
            this.classList.add('active');
        });
        container.appendChild(swatch);
    });
    var picker = document.getElementById('noteColorPicker');
    picker.addEventListener('input', function() {
        document.querySelectorAll('.color-swatch').forEach(function(el) {
            el.classList.toggle('active', el.dataset.color === this.value);
        }, this);
    });
}

// ============================================================
//  ЭКСПОРТ
// ============================================================

window.initHome = initHome;
window.updateHome = updateHome;
window.openNoteModal = openNoteModal;
window.closeNoteModal = closeNoteModal;
window.saveNote = saveNote;
window.editNoteFromButton = editNoteFromButton;
window.deleteNote = deleteNote;
window.togglePinNote = togglePinNote;
window.loadNotes = loadNotes;
window.renderNotes = renderNotes;
window.startPlannedTripFromHome = startPlannedTripFromHome;
window.updateClock = updateClock;
window.refreshHome = refreshHome;
window.openViewNoteModal = openViewNoteModal;
window.closeViewNoteModal = closeViewNoteModal;
window.canManageNotes = canManageNotes;
window.applyNotesPermissions = applyNotesPermissions;

console.log('✅ home.js загружен (заметки только для диспетчеров, чистый закреп)');