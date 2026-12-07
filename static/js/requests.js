// requests.js — обновлённая логика с кликабельными вложениями

var currentRequestFilter = 'all';
var currentRequestSearch = '';
var selectedFiles = [];
var currentRequestId = null;
var currentRequestData = null;
var allRequestsCache = [];

// ===== ИНИЦИАЛИЗАЦИЯ =====

function initRequests() {
    console.log('✅ initRequests вызван');

    var userRole = window.USER_ROLE || 'Наблюдатель';
    var isAdmin = (userRole === 'Администратор');

    var constructionBlock = document.getElementById('requestsUnderConstruction');
    var mainContent = document.getElementById('requestsMainContent');

    if (!isAdmin) {
        if (constructionBlock) constructionBlock.style.display = 'block';
        if (mainContent) mainContent.style.display = 'none';
        return;
    }

    if (constructionBlock) constructionBlock.style.display = 'none';
    if (mainContent) mainContent.style.display = 'block';

    loadRequests();
    // Модалка заявки теперь в index.html — инициализируем зоны загрузки
    setupFileDropZones();
}

function initRequestDetail() {
    console.log('✅ initRequestDetail вызван');
    var userRole = window.USER_ROLE || 'Наблюдатель';
    if (userRole !== 'Администратор') {
        var container = document.querySelector('.request-detail-page');
        if (container) {
            container.innerHTML = `
                <div style="text-align:center;padding:60px 20px;color:var(--text-muted);">
                    <i class="fas fa-lock" style="font-size:48px;opacity:0.3;display:block;margin-bottom:16px;"></i>
                    <h2>Доступ ограничен</h2>
                    <p>Только администраторы могут просматривать заявки.</p>
                    <button class="btn-primary" onclick="switchPage('requests')" style="margin-top:16px;">Назад к заявкам</button>
                </div>
            `;
        }
        return;
    }

    if (currentRequestId) {
        loadRequestDetail(currentRequestId);
    } else {
        var savedId = localStorage.getItem('viewRequestId');
        if (savedId) {
            currentRequestId = parseInt(savedId);
            localStorage.removeItem('viewRequestId');
            loadRequestDetail(currentRequestId);
        } else {
            showToast('Заявка не найдена', 'error');
            switchPage('requests');
        }
    }
    setupDetailFileDropZone();
    loadUsersForNoteRecipient();
}

function loadUsersForNoteRecipient() {
    apiGet('/api/users')
        .then(function(users) {
            var select = document.getElementById('noteRecipient');
            if (!select) return;
            select.innerHTML = '<option value="">Получатель</option>';
            if (users) {
                users.forEach(function(u) {
                    if (u.id != currentUserId) {
                        select.innerHTML += '<option value="' + u.id + '">' + (u.display_name || u.username) + '</option>';
                    }
                });
            }
        });
}

function setupFileDropZones() {
    var dropZone = document.getElementById('fileDropZone');
    var fileInput = document.getElementById('fileInput');
    if (dropZone && fileInput) {
        dropZone.replaceWith(dropZone.cloneNode(true));
        var newDropZone = document.getElementById('fileDropZone');
        var newFileInput = document.getElementById('fileInput');
        
        newDropZone.addEventListener('click', function() { newFileInput.click(); });
        newDropZone.addEventListener('dragover', function(e) {
            e.preventDefault();
            this.classList.add('dragover');
        });
        newDropZone.addEventListener('dragleave', function(e) {
            e.preventDefault();
            this.classList.remove('dragover');
        });
        newDropZone.addEventListener('drop', function(e) {
            e.preventDefault();
            this.classList.remove('dragover');
            if (e.dataTransfer.files.length) {
                handleFiles(e.dataTransfer.files);
            }
        });
        newFileInput.addEventListener('change', function() {
            if (this.files.length) {
                handleFiles(this.files);
                this.value = '';
            }
        });
    }
}

function setupDetailFileDropZone() {
    var dropZone = document.getElementById('detailFileDropZone');
    var fileInput = document.getElementById('detailFileInput');
    if (dropZone && fileInput) {
        dropZone.replaceWith(dropZone.cloneNode(true));
        var newDropZone = document.getElementById('detailFileDropZone');
        var newFileInput = document.getElementById('detailFileInput');
        
        newDropZone.addEventListener('click', function() { newFileInput.click(); });
        newDropZone.addEventListener('dragover', function(e) {
            e.preventDefault();
            this.classList.add('dragover');
        });
        newDropZone.addEventListener('dragleave', function(e) {
            e.preventDefault();
            this.classList.remove('dragover');
        });
        newDropZone.addEventListener('drop', function(e) {
            e.preventDefault();
            this.classList.remove('dragover');
            if (e.dataTransfer.files.length) {
                newFileInput.files = e.dataTransfer.files;
                uploadDetailFiles();
            }
        });
        newFileInput.addEventListener('change', function() {
            if (this.files.length) {
                uploadDetailFiles();
            }
        });
    }
}

// ===== СПИСОК ЗАЯВОК =====

function loadRequests() {
    var url = '/api/requests';
    if (currentRequestFilter !== 'all') {
        url += '?status=' + currentRequestFilter;
    }
    if (currentRequestSearch) {
        url += (url.indexOf('?') === -1 ? '?' : '&') + 'search=' + encodeURIComponent(currentRequestSearch);
    }
    apiGet(url)
        .then(function(data) {
            if (data) {
                allRequestsCache = data;
                updateRequestsStats(allRequestsCache);
                renderRequestsTable(allRequestsCache);
            }
        });
}

function updateRequestsStats(data) {
    var total = data.length;
    var newCount = data.filter(function(r) { return r.status === 'новая'; }).length;
    var activeCount = data.filter(function(r) { return r.status === 'актуальная'; }).length;
    var doneCount = data.filter(function(r) { return r.status === 'завершена'; }).length;

    var elTotal = document.getElementById('statTotalRequests');
    var elNew = document.getElementById('statNewRequests');
    var elActive = document.getElementById('statActiveRequests');
    var elDone = document.getElementById('statDoneRequests');
    if (elTotal) elTotal.textContent = total;
    if (elNew) elNew.textContent = newCount;
    if (elActive) elActive.textContent = activeCount;
    if (elDone) elDone.textContent = doneCount;
}

function renderRequestsTable(data) {
    var tbody = document.getElementById('requestsBody');
    if (!tbody) return;

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:60px 20px;color:var(--text-muted);">' +
            '<i class="fas fa-inbox" style="font-size:40px;opacity:0.3;display:block;margin-bottom:12px;"></i>' +
            '<p style="font-size:14px;">Нет заявок</p>' +
            '</td></tr>';
        return;
    }

    var priorityLabels = { 'низкий': 'Низкий', 'средний': 'Средний', 'высокий': 'Высокий', 'критический': 'Критический' };
    var statusLabels = { 'новая': 'Новая', 'актуальная': 'Актуальная', 'завершена': 'Завершённая' };

    tbody.innerHTML = data.map(function(req) {
        var statusClass = req.status || 'новая';
        var priorityClass = req.priority || 'средний';
        return '<tr data-id="' + req.id + '" ondblclick="viewRequest(' + req.id + ')">' +
            '<td class="req-id">#' + req.id + '</td>' +
            '<td class="req-title">' + (req.title || '—') + '</td>' +
            '<td><span class="req-status ' + statusClass + '">' + (statusLabels[req.status] || req.status) + '</span></td>' +
            '<td><span class="req-priority ' + priorityClass + '">' + (priorityLabels[req.priority] || 'Средний') + '</span></td>' +
            '<td class="req-date">' + formatDateTime(req.created_at) + '</td>' +
            '<td class="req-author">' + (req.author_name || '—') + '</td>' +
            '<td>' +
            '<div class="req-actions">' +
            '<button class="req-action-btn view" onclick="event.stopPropagation(); viewRequest(' + req.id + ')" title="Просмотр"><i class="fas fa-eye"></i></button>' +
            '<button class="req-action-btn edit" onclick="event.stopPropagation(); editRequest(' + req.id + ')" title="Редактировать"><i class="fas fa-edit"></i></button>' +
            '<button class="req-action-btn delete" onclick="event.stopPropagation(); deleteRequest(' + req.id + ')" title="Удалить"><i class="fas fa-trash"></i></button>' +
            '</div>' +
            '</td>' +
            '</tr>';
    }).join('');
}

function formatDateTime(isoString) {
    if (!isoString) return '—';
    try {
        var d = new Date(isoString);
        return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'});
    } catch(e) {
        return isoString;
    }
}

function filterRequests(filter) {
    currentRequestFilter = filter;
    document.querySelectorAll('.req-filter-tab').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    document.querySelectorAll('.req-stat-card').forEach(function(card) {
        card.classList.toggle('selected', card.dataset.filter === filter);
    });
    loadRequests();
}

function searchRequests(text) {
    currentRequestSearch = text;
    loadRequests();
}

// ===== МОДАЛКА СОЗДАНИЯ/РЕДАКТИРОВАНИЯ =====

function openCreateRequestModal() {
    var modal = document.getElementById('requestModal');
    if (!modal) {
        showToast('Модалка не найдена', 'error');
        return;
    }
    modal.classList.add('show');
    document.getElementById('requestModalTitle').innerHTML = '<i class="fas fa-plus-circle"></i> Новая заявка';
    document.getElementById('requestForm').reset();
    document.getElementById('requestEditId').value = '';
    selectedFiles = [];
    var fl = document.getElementById('fileList');
    if (fl) fl.innerHTML = '';
    var fi = document.getElementById('fileInput');
    if (fi) fi.value = '';
    
    var today = new Date().toISOString().split('T')[0];
    var dueEl = document.getElementById('requestDueDate');
    if (dueEl) dueEl.value = today;
    
    apiGet('/api/users')
        .then(function(users) {
            var select = document.getElementById('requestAssignee');
            if (!select) return;
            select.innerHTML = '<option value="">Не назначен</option>';
            if (users) {
                users.forEach(function(u) {
                    select.innerHTML += '<option value="' + u.id + '">' + (u.display_name || u.username) + '</option>';
                });
            }
        });
}

function editRequest(id) {
    apiGet('/api/requests/' + id)
        .then(function(req) {
            if (!req) {
                showToast('Заявка не найдена', 'error');
                return;
            }
            var modal = document.getElementById('requestModal');
            if (!modal) {
                showToast('Модалка не найдена', 'error');
                return;
            }
            modal.classList.add('show');
            document.getElementById('requestModalTitle').innerHTML = '<i class="fas fa-edit"></i> Редактировать заявку';
            document.getElementById('requestEditId').value = req.id;
            document.getElementById('requestTitle').value = req.title || '';
            document.getElementById('requestDescription').value = req.description || '';
            document.getElementById('requestStatus').value = req.status || 'новая';
            document.getElementById('requestPriority').value = req.priority || 'средний';
            document.getElementById('requestDueDate').value = req.due_date || '';
            selectedFiles = [];
            var fl = document.getElementById('fileList');
            if (fl) fl.innerHTML = '';
            var fi = document.getElementById('fileInput');
            if (fi) fi.value = '';
            apiGet('/api/users')
                .then(function(users) {
                    var select = document.getElementById('requestAssignee');
                    if (!select) return;
                    select.innerHTML = '<option value="">Не назначен</option>';
                    if (users) {
                        users.forEach(function(u) {
                            var selected = (u.id == req.assigned_to) ? 'selected' : '';
                            select.innerHTML += '<option value="' + u.id + '" ' + selected + '>' + (u.display_name || u.username) + '</option>';
                        });
                    }
                });
        });
}

function closeRequestModal() {
    var modal = document.getElementById('requestModal');
    if (modal) modal.classList.remove('show');
    selectedFiles = [];
    var fl = document.getElementById('fileList');
    if (fl) fl.innerHTML = '';
    var fi = document.getElementById('fileInput');
    if (fi) fi.value = '';
}

function saveRequest(e) {
    e.preventDefault();
    var id = document.getElementById('requestEditId').value;
    var title = document.getElementById('requestTitle').value.trim();
    var description = document.getElementById('requestDescription').value.trim();
    var status = document.getElementById('requestStatus').value;
    var priority = document.getElementById('requestPriority').value;
    var due_date = document.getElementById('requestDueDate').value || '';
    var assigned_to = document.getElementById('requestAssignee').value || null;
    
    if (!title) {
        showToast('Введите название', 'error');
        return;
    }
    
    var data = { title: title, description: description, status: status, priority: priority, due_date: due_date, assigned_to: assigned_to };
    var url = id ? '/api/requests/' + id : '/api/requests';
    var method = id ? 'PUT' : 'POST';
    
    fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data)
    })
    .then(r => r.json())
    .then(function(result) {
        if (result && result.success) {
            var requestId = result.id || id;
            if (selectedFiles.length > 0 && requestId) {
                uploadFilesForRequest(requestId, selectedFiles)
                    .then(function() {
                        showToast('✅ Заявка сохранена с файлами', 'success');
                        closeRequestModal();
                        loadRequests();
                        if (currentRequestId == requestId) {
                            loadRequestDetail(requestId);
                        }
                    })
                    .catch(function() {
                        showToast('Заявка сохранена, но файлы не загрузились', 'error');
                        closeRequestModal();
                        loadRequests();
                    });
            } else {
                showToast(id ? '✅ Заявка обновлена' : '✅ Заявка создана', 'success');
                closeRequestModal();
                loadRequests();
                if (currentRequestId == requestId) {
                    loadRequestDetail(requestId);
                }
            }
        } else {
            showToast('Ошибка сохранения: ' + (result && result.error || 'неизвестная'), 'error');
        }
    })
    .catch(function(err) {
        showToast('Ошибка соединения', 'error');
    });
}

function uploadFilesForRequest(requestId, files) {
    var formData = new FormData();
    files.forEach(function(file) {
        formData.append('files', file);
    });
    return fetch('/api/requests/' + requestId + '/files', {
        method: 'POST',
        credentials: 'include',
        body: formData
    }).then(function(r) {
        if (!r.ok) throw new Error('Ошибка загрузки');
        return r.json();
    });
}

function deleteRequest(id) {
    if (!confirm('Удалить заявку?')) return;
    apiDelete('/api/requests/' + id)
        .then(function(result) {
            if (result && result.success) {
                showToast('🗑 Заявка удалена', 'success');
                if (currentRequestId && currentRequestId === id) {
                    switchPage('requests');
                }
                loadRequests();
            }
        });
}

// ===== ОБРАБОТКА ФАЙЛОВ В МОДАЛКЕ =====

function handleFiles(files) {
    var list = document.getElementById('fileList');
    var input = document.getElementById('fileInput');
    
    Array.from(files).forEach(function(file) {
        var exists = selectedFiles.some(function(f) { return f.name === file.name && f.size === file.size; });
        if (!exists) {
            selectedFiles.push(file);
            var div = document.createElement('div');
            div.className = 'file-item';
            div.innerHTML = '<i class="fas fa-file" style="color:#4a8adf;"></i> ' + file.name + 
                ' <span style="color:var(--text-muted);">(' + (file.size / 1024).toFixed(1) + ' КБ)</span>' +
                ' <button type="button" class="remove-file" onclick="removeFile(this, \'' + file.name.replace(/'/g, "\\'") + '\')">✕</button>';
            list.appendChild(div);
        }
    });
    if (selectedFiles.length === 1 && !document.getElementById('requestTitle').value.trim()) {
        var name = selectedFiles[0].name.replace(/\.[^.]+$/, '');
        document.getElementById('requestTitle').value = name;
    }
    if (input) input.value = '';
}

function removeFile(btn, fileName) {
    var index = selectedFiles.findIndex(function(f) { return f.name === fileName; });
    if (index !== -1) {
        selectedFiles.splice(index, 1);
        var item = btn.closest('.file-item');
        if (item) item.remove();
    }
}

// ===== ДЕТАЛИ ЗАЯВКИ =====

function viewRequest(id) {
    currentRequestId = id;
    localStorage.setItem('viewRequestId', id);
    switchPage('request-detail');
}

function loadRequestDetail(id) {
    apiGet('/api/requests/' + id)
        .then(function(req) {
            if (!req) {
                showToast('Заявка не найдена', 'error');
                switchPage('requests');
                return;
            }
            currentRequestData = req;

            var elId = document.getElementById('detailPageId');
            if (elId) elId.textContent = req.id;

            var statusBadge = document.getElementById('detailStatusBadge');
            if (statusBadge) {
                var statusLabels = { 'новая': 'Новая', 'актуальная': 'Актуальная', 'завершена': 'Завершённая' };
                statusBadge.textContent = statusLabels[req.status] || req.status;
                statusBadge.className = 'rd-status ' + (req.status || 'новая');
            }

            var setText = function(eid, val) {
                var el = document.getElementById(eid);
                if (el) el.textContent = val;
            };

            setText('detailTitle', req.title || '—');
            setText('detailAuthor', req.author_name || '—');
            setText('detailAssignee', req.assignee_name || '—');
            setText('detailDueDate', req.due_date || '—');
            var priorityLabels = { 'низкий': 'Низкий', 'средний': 'Средний', 'высокий': 'Высокий', 'критический': 'Критический' };
            setText('detailPriority', priorityLabels[req.priority] || 'Средний');
            setText('detailCreatedAt', formatDateTime(req.created_at));

            var approvalStatus = 'Не начато';
            if (req.status === 'актуальная') approvalStatus = 'В работе';
            else if (req.status === 'завершена') approvalStatus = 'Согласовано';
            setText('detailApprovalStatus', approvalStatus);

            var agreementText = req.title + ' — ' + (req.description || 'Без описания');
            setText('detailAgreementText', agreementText);

            loadRequestNotes(id);
            loadRequestFiles(id);

            currentRequestId = id;
        });
}

function editCurrentRequest() {
    if (currentRequestId) {
        editRequest(currentRequestId);
    }
}

function deleteCurrentRequest() {
    if (currentRequestId) {
        deleteRequest(currentRequestId);
    }
}

// ===== ПРОТОКОЛ (работает из универсальной модалки в index.html) =====

function showProtocol() {
    var modal = document.getElementById('protocolModal');
    var body = document.getElementById('protocolModalBody');
    if (!modal || !body) {
        showToast('Модалка протокола не найдена', 'error');
        return;
    }
    
    var req = currentRequestData;
    if (!req) {
        showToast('Нет данных для протокола', 'error');
        return;
    }

    body.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);">' +
        '<i class="fas fa-spinner fa-spin" style="font-size:24px;"></i>' +
        '<p style="margin-top:8px;">Загрузка протокола...</p></div>';
    modal.classList.add('show');
    
    apiGet('/api/requests/' + req.id + '/notes', false)
        .then(function(notes) {
            if (!notes || notes.length === 0) {
                body.innerHTML = '<div style="text-align:center;padding:40px 20px;color:var(--text-muted);">' +
                    '<i class="fas fa-file-signature" style="font-size:36px;opacity:0.3;display:block;margin-bottom:12px;"></i>' +
                    '<p>Записей в протоколе нет</p></div>';
                return;
            }
            var html = '';
            notes.forEach(function(n) {
                var actionLabel = '';
                var actionMap = {
                    'approve': 'Согласовано',
                    'reject': 'Отклонено',
                    'rework': 'На доработку',
                    'assign': 'Назначено',
                    'comment': 'Комментарий'
                };
                actionLabel = actionMap[n.action] || n.action || 'Комментарий';
                html += '<div class="protocol-item">' +
                    '<div class="protocol-header">' +
                    '<span>' + (n.author_name || 'Пользователь') + ' — ' + actionLabel + '</span>' +
                    '<span class="protocol-time">' + formatDateTime(n.created_at) + '</span>' +
                    '</div>' +
                    '<div class="protocol-row"><span class="label">Сообщение:</span><span>' + (n.text || '—') + '</span></div>' +
                    (n.recipient_name ? '<div class="protocol-row"><span class="label">Получатель:</span><span>' + n.recipient_name + '</span></div>' : '') +
                    '</div>';
            });
            body.innerHTML = html;
        })
        .catch(function(err) {
            console.error('Ошибка протокола:', err);
            body.innerHTML = '<div style="text-align:center;padding:30px;color:#ff4757;">' +
                '<i class="fas fa-exclamation-triangle" style="font-size:24px;margin-bottom:8px;display:block;"></i>' +
                'Ошибка загрузки протокола</div>';
        });
}

function closeProtocolModal() {
    var modal = document.getElementById('protocolModal');
    if (modal) modal.classList.remove('show');
}

// ===== ФАЙЛЫ (кликабельные) =====

function loadRequestFiles(requestId) {
    apiGet('/api/requests/' + requestId + '/files', false)
        .then(function(files) {
            var container = document.getElementById('detailFiles');
            if (!container) return;
            if (!files || files.length === 0) {
                container.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px;font-size:12px;">' +
                    '<i class="fas fa-folder-open" style="font-size:22px;opacity:0.3;display:block;margin-bottom:8px;"></i>' +
                    'Нет вложений</div>';
                return;
            }
            container.innerHTML = files.map(function(f) {
                var ext = (f.filename || '').split('.').pop().toLowerCase();
                var iconClass = 'fa-file';
                var iconType = '';
                if (['jpg','jpeg','png','gif','bmp','webp','svg'].includes(ext)) { iconClass = 'fa-file-image'; iconType = 'image'; }
                else if (['pdf'].includes(ext)) { iconClass = 'fa-file-pdf'; iconType = 'pdf'; }
                else if (['doc','docx'].includes(ext)) { iconClass = 'fa-file-word'; iconType = 'word'; }
                else if (['xls','xlsx'].includes(ext)) { iconClass = 'fa-file-excel'; iconType = 'excel'; }
                else if (['zip','rar','7z'].includes(ext)) { iconClass = 'fa-file-archive'; iconType = 'archive'; }
                else if (['txt','log'].includes(ext)) { iconClass = 'fa-file-alt'; }

                var sizeText = f.file_size ? (f.file_size / 1024).toFixed(1) + ' КБ' : '';

                return '<div class="rd-file-item" onclick="openFile(' + requestId + ',' + f.id + ',\'' + (f.filename || '').replace(/'/g, "\\'") + '\')">' +
                    '<div class="rd-file-icon ' + iconType + '">' +
                        '<i class="fas ' + iconClass + '"></i>' +
                    '</div>' +
                    '<div class="rd-file-info">' +
                        '<div class="rd-file-name" title="' + (f.filename || '') + '">' + (f.filename || 'файл') + '</div>' +
                        (sizeText ? '<div class="rd-file-size">' + sizeText + '</div>' : '') +
                    '</div>' +
                    '<div class="rd-file-actions" onclick="event.stopPropagation();">' +
                        '<button class="rd-file-btn download" onclick="downloadFile(' + requestId + ',' + f.id + ')" title="Скачать"><i class="fas fa-download"></i></button>' +
                        '<button class="rd-file-btn delete" onclick="deleteFile(' + requestId + ',' + f.id + ')" title="Удалить"><i class="fas fa-trash"></i></button>' +
                    '</div>' +
                    '</div>';
            }).join('');
        });
}

// Открыть файл в новой вкладке (для просмотра/редактирования в системных приложениях)
function openFile(requestId, fileId, filename) {
    var url = '/api/requests/' + requestId + '/files/' + fileId + '/download';
    var w = window.open(url, '_blank');
    if (!w) {
        showToast('Разрешите всплывающие окна для открытия файла', 'error');
    }
}

function downloadFile(requestId, fileId) {
    window.location.href = '/api/requests/' + requestId + '/files/' + fileId + '/download';
}

function deleteFile(requestId, fileId) {
    if (!confirm('Удалить файл?')) return;
    apiDelete('/api/requests/' + requestId + '/files/' + fileId)
        .then(function(result) {
            if (result && result.success) {
                showToast('Файл удалён', 'success');
                loadRequestFiles(requestId);
            }
        });
}

function uploadDetailFiles() {
    var input = document.getElementById('detailFileInput');
    if (!input || !input.files.length || !currentRequestId) {
        showToast('Нет файлов или заявка не выбрана', 'error');
        return;
    }
    var formData = new FormData();
    for (var i = 0; i < input.files.length; i++) {
        formData.append('files', input.files[i]);
    }
    fetch('/api/requests/' + currentRequestId + '/files', {
        method: 'POST',
        credentials: 'include',
        body: formData
    })
    .then(r => r.json())
    .then(function(result) {
        if (result && result.success) {
            showToast('✅ Файлы загружены', 'success');
            loadRequestFiles(currentRequestId);
            input.value = '';
        } else {
            showToast('Ошибка загрузки: ' + (result && result.error || 'неизвестная'), 'error');
        }
    })
    .catch(function() {
        showToast('Ошибка соединения', 'error');
    });
}

// ===== ПЕРЕПИСКА =====

function loadRequestNotes(requestId) {
    apiGet('/api/requests/' + requestId + '/notes', false)
        .then(function(notes) {
            var container = document.getElementById('detailNotes');
            if (!container) return;
            if (!notes || notes.length === 0) {
                container.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:24px;font-size:12.5px;">' +
                    '<i class="fas fa-comments" style="font-size:28px;opacity:0.3;display:block;margin-bottom:8px;"></i>' +
                    'Нет сообщений</div>';
                return;
            }
            var isAdmin = window.USER_ROLE === 'Администратор';
            container.innerHTML = notes.map(function(n) {
                var actionLabel = '';
                var actionClass = '';
                if (n.action) {
                    var actionMap = {
                        'approve': 'Согласовано',
                        'reject': 'Отклонено',
                        'rework': 'На доработку',
                        'assign': 'Назначено',
                        'comment': 'Комментарий'
                    };
                    actionLabel = actionMap[n.action] || n.action;
                    actionClass = n.action || 'comment';
                }
                var deleteBtn = '';
                if (isAdmin) {
                    deleteBtn = '<button class="rd-note-delete" onclick="deleteRequestNote(' + n.id + ')" title="Удалить"><i class="fas fa-times"></i></button>';
                }
                return '<div class="rd-note-item">' +
                    '<div class="rd-note-meta">' +
                    '<span class="rd-note-author">' + (n.author_name || 'Пользователь') + '</span>' +
                    '<span class="rd-note-time">' + formatDateTime(n.created_at) + '</span>' +
                    (actionLabel ? '<span class="rd-note-action ' + actionClass + '">' + actionLabel + '</span>' : '') +
                    deleteBtn +
                    '</div>' +
                    '<div class="rd-note-text">' + (n.text || '') + '</div>' +
                    '</div>';
            }).join('');
            container.scrollTop = container.scrollHeight;
        });
}

function deleteRequestNote(noteId) {
    if (!confirm('Удалить это сообщение?')) return;
    fetch('/api/request-notes/' + noteId, {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(r => r.json())
    .then(function(result) {
        if (result && result.success) {
            showToast('Сообщение удалено', 'success');
            loadRequestNotes(currentRequestId);
        } else {
            showToast('Ошибка удаления', 'error');
        }
    });
}

function addRequestNote() {
    var input = document.getElementById('noteInput');
    var recipientSelect = document.getElementById('noteRecipient');
    var actionSelect = document.getElementById('noteAction');
    if (!input) return;
    var text = input.value.trim();
    var recipient = recipientSelect ? recipientSelect.value : null;
    var action = actionSelect ? actionSelect.value : 'comment';
    
    if (!text || !currentRequestId) {
        showToast('Введите сообщение', 'error');
        return;
    }
    
    var data = { text: text, action: action };
    if (recipient) {
        data.recipient_id = parseInt(recipient);
    }
    
    fetch('/api/requests/' + currentRequestId + '/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data)
    })
    .then(r => r.json())
    .then(function(result) {
        if (result && result.success) {
            input.value = '';
            if (recipientSelect) recipientSelect.value = '';
            if (actionSelect) actionSelect.value = 'comment';
            loadRequestNotes(currentRequestId);
            loadRequestDetail(currentRequestId);
            showToast('Сообщение отправлено', 'success');
        } else {
            showToast('Ошибка: ' + (result && result.error || 'неизвестная'), 'error');
        }
    })
    .catch(function() {
        showToast('Ошибка соединения', 'error');
    });
}

// ===== АВТОЗАПУСК =====

document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('requestsBody')) {
        initRequests();
    }
    if (document.getElementById('detailPageId')) {
        initRequestDetail();
    }
});

// ===== ЭКСПОРТ =====

window.initRequests = initRequests;
window.initRequestDetail = initRequestDetail;
window.loadRequests = loadRequests;
window.filterRequests = filterRequests;
window.searchRequests = searchRequests;
window.openCreateRequestModal = openCreateRequestModal;
window.editRequest = editRequest;
window.closeRequestModal = closeRequestModal;
window.saveRequest = saveRequest;
window.deleteRequest = deleteRequest;
window.viewRequest = viewRequest;
window.loadRequestDetail = loadRequestDetail;
window.editCurrentRequest = editCurrentRequest;
window.deleteCurrentRequest = deleteCurrentRequest;
window.downloadFile = downloadFile;
window.openFile = openFile;
window.deleteFile = deleteFile;
window.addRequestNote = addRequestNote;
window.uploadDetailFiles = uploadDetailFiles;
window.handleFiles = handleFiles;
window.removeFile = removeFile;
window.showProtocol = showProtocol;
window.closeProtocolModal = closeProtocolModal;
window.deleteRequestNote = deleteRequestNote;