// ============================================================
//  summaries.js — Логика страницы «Сводки»
//  - Drag&drop / выбор файла Excel
//  - Список сводок (по дате создания, новые сверху)
//  - Просмотр Excel прямо на странице (рендер таблиц)
//  - Экспорт (скачивание) Excel-файла
//  - Удаление (автор или администратор)
// ============================================================

var summariesData = [];
var selectedSummaryFile = null;
var currentSummaryId = null;
var currentPreviewData = null;
var currentSheetIndex = 0;

// ============================================================
//  ИНИЦИАЛИЗАЦИЯ
// ============================================================

function initSummaries() {
    console.log('✅ initSummaries');
    applySummariesPermissions();
    setupSummaryDropZone();
    loadSummaries();
}

function applySummariesPermissions() {
    var role = window.USER_ROLE || 'Наблюдатель';
    var canUpload = (role === 'Администратор' || role === 'Диспетчер');
    var btn = document.getElementById('uploadSummaryBtn');
    if (btn) btn.style.display = canUpload ? 'inline-flex' : 'none';
}

// ============================================================
//  ЗАГРУЗКА СПИСКА СВОДОК
// ============================================================

function loadSummaries() {
    apiGet('/api/summaries', false)
        .then(function(data) {
            if (data && !data.error) {
                summariesData = data;
                renderSummaries();
            } else {
                summariesData = [];
                renderSummaries();
            }
        })
        .catch(function(err) {
            console.error('❌ loadSummaries:', err);
            summariesData = [];
            renderSummaries();
        });
}

function renderSummaries() {
    var container = document.getElementById('summariesList');
    var emptyEl = document.getElementById('summariesEmpty');
    var countEl = document.getElementById('summaryCount');
    if (!container) return;

    if (countEl) countEl.textContent = summariesData.length;

    if (!summariesData || summariesData.length === 0) {
        container.innerHTML = '';
        if (emptyEl) emptyEl.style.display = 'block';
        return;
    }
    if (emptyEl) emptyEl.style.display = 'none';

    container.innerHTML = summariesData.map(function(s) {
        var canDelete = !!s.can_delete;
        var sizeText = formatSummaryFileSize(s.file_size);
        return '<div class="summary-item" data-id="' + s.id + '">' +
            '<div class="summary-icon"><i class="fas fa-file-excel"></i></div>' +
            '<div class="summary-info">' +
                '<div class="summary-title">' + escapeSummaryHtml(s.title || s.filename || 'Без названия') + '</div>' +
                (s.description ? '<div class="summary-desc">' + escapeSummaryHtml(s.description) + '</div>' : '') +
                '<div class="summary-meta">' +
                    '<span><i class="fas fa-file"></i> ' + escapeSummaryHtml(s.filename || '—') + '</span>' +
                    '<span><i class="fas fa-database"></i> ' + sizeText + '</span>' +
                    '<span><i class="fas fa-user"></i> ' + escapeSummaryHtml(s.uploader_name || 'Неизвестный') + '</span>' +
                    '<span><i class="fas fa-clock"></i> ' + formatSummaryDateTime(s.created_at) + '</span>' +
                '</div>' +
            '</div>' +
            '<div class="summary-actions">' +
                '<button class="summary-btn view" onclick="viewSummary(' + s.id + ')" title="Просмотр"><i class="fas fa-eye"></i></button>' +
                '<button class="summary-btn download" onclick="downloadSummary(' + s.id + ')" title="Скачать Excel"><i class="fas fa-download"></i></button>' +
                (canDelete ? '<button class="summary-btn delete" onclick="deleteSummary(' + s.id + ')" title="Удалить"><i class="fas fa-trash"></i></button>' : '') +
            '</div>' +
        '</div>';
    }).join('');
}

// ============================================================
//  УТИЛИТЫ
// ============================================================

function escapeSummaryHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatSummaryFileSize(bytes) {
    if (!bytes || bytes <= 0) return '0 Б';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' КБ';
    return (bytes / (1024 * 1024)).toFixed(2) + ' МБ';
}

function formatSummaryDateTime(iso) {
    if (!iso) return '—';
    try {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return iso;
        return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
        return iso;
    }
}

// ============================================================
//  МОДАЛКА ЗАГРУЗКИ
// ============================================================

function openSummaryUploadModal() {
    var role = window.USER_ROLE || 'Наблюдатель';
    if (role !== 'Администратор' && role !== 'Диспетчер') {
        showToast('Только диспетчеры и администраторы могут загружать сводки', 'error');
        return;
    }
    var modal = document.getElementById('summaryUploadModal');
    if (!modal) return;
    var form = document.getElementById('summaryUploadForm');
    if (form) form.reset();
    selectedSummaryFile = null;
    var preview = document.getElementById('summaryFilePreview');
    if (preview) preview.innerHTML = '';
    modal.classList.add('show');
}

function closeSummaryUploadModal() {
    var modal = document.getElementById('summaryUploadModal');
    if (modal) modal.classList.remove('show');
    selectedSummaryFile = null;
}

function setupSummaryDropZone() {
    var dz = document.getElementById('summaryDropZone');
    var input = document.getElementById('summaryFileInput');
    if (!dz || !input) return;

    dz.addEventListener('click', function() { input.click(); });
    dz.addEventListener('dragover', function(e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.add('dragover');
    });
    dz.addEventListener('dragleave', function(e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.remove('dragover');
    });
    dz.addEventListener('drop', function(e) {
        e.preventDefault();
        e.stopPropagation();
        this.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
            handleSummaryFile(e.dataTransfer.files[0]);
        }
    });
    input.addEventListener('change', function() {
        if (this.files && this.files.length) {
            handleSummaryFile(this.files[0]);
            this.value = '';
        }
    });
}

function handleSummaryFile(file) {
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'xlsx' && ext !== 'xls') {
        showToast('Поддерживаются только Excel-файлы (.xlsx, .xls)', 'error');
        return;
    }
    selectedSummaryFile = file;
    var preview = document.getElementById('summaryFilePreview');
    if (preview) {
        preview.innerHTML = '<div class="summary-file-selected">' +
            '<i class="fas fa-file-excel"></i>' +
            '<span>' + escapeSummaryHtml(file.name) + '</span>' +
            '<span class="file-size">' + formatSummaryFileSize(file.size) + '</span>' +
            '<button type="button" onclick="clearSummaryFile()" class="file-clear">✕</button>' +
        '</div>';
    }
    var titleInput = document.getElementById('summaryTitle');
    if (titleInput && !titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.[^.]+$/, '');
    }
}

function clearSummaryFile() {
    selectedSummaryFile = null;
    var preview = document.getElementById('summaryFilePreview');
    if (preview) preview.innerHTML = '';
}

function submitSummaryUpload(e) {
    e.preventDefault();
    if (!selectedSummaryFile) {
        showToast('Выберите Excel-файл', 'error');
        return;
    }
    var title = document.getElementById('summaryTitle').value.trim();
    if (!title) {
        showToast('Введите название', 'error');
        return;
    }
    var description = document.getElementById('summaryDescription').value.trim();

    var fd = new FormData();
    fd.append('file', selectedSummaryFile);
    fd.append('title', title);
    fd.append('description', description);

    showLoading();
    fetch('/api/summaries', {
        method: 'POST',
        credentials: 'include',
        body: fd
    })
    .then(function(res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
    })
    .then(function(result) {
        hideLoading();
        if (result && result.success) {
            showToast('✅ Сводка загружена', 'success');
            closeSummaryUploadModal();
            loadSummaries();
        } else {
            showToast('❌ ' + ((result && result.error) || 'Ошибка загрузки'), 'error');
        }
    })
    .catch(function(err) {
        hideLoading();
        console.error('❌ upload summary:', err);
        showToast('❌ Ошибка соединения', 'error');
    });
}

// ============================================================
//  ПРОСМОТР СВОДКИ
// ============================================================

function viewSummary(id) {
    var summary = summariesData.find(function(s) { return s.id === id; });
    if (!summary) {
        showToast('Сводка не найдена', 'error');
        return;
    }
    currentSummaryId = id;
    currentSheetIndex = 0;
    currentPreviewData = null;

    var modal = document.getElementById('summaryViewModal');
    if (!modal) return;

    var titleEl = document.getElementById('summaryViewTitle');
    if (titleEl) titleEl.textContent = summary.title || summary.filename || 'Сводка';

    var metaEl = document.getElementById('summaryViewMeta');
    if (metaEl) {
        metaEl.innerHTML =
            '<i class="fas fa-file"></i> ' + escapeSummaryHtml(summary.filename || '—') +
            ' &nbsp;•&nbsp; <i class="fas fa-database"></i> ' + formatSummaryFileSize(summary.file_size) +
            ' &nbsp;•&nbsp; <i class="fas fa-user"></i> ' + escapeSummaryHtml(summary.uploader_name || 'Неизвестный') +
            ' &nbsp;•&nbsp; <i class="fas fa-clock"></i> ' + formatSummaryDateTime(summary.created_at);
    }

    var tabsEl = document.getElementById('summaryViewTabs');
    if (tabsEl) tabsEl.innerHTML = '';

    var bodyEl = document.getElementById('summaryViewBody');
    if (bodyEl) {
        bodyEl.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">' +
            '<i class="fas fa-spinner fa-spin" style="font-size:24px;"></i>' +
            '<p>Загрузка предпросмотра...</p></div>';
    }

    var dlBtn = document.getElementById('summaryDownloadBtn');
    if (dlBtn) {
        dlBtn.onclick = function() { downloadSummary(id); };
    }

    modal.classList.add('show');

    fetch('/api/summaries/' + id + '/preview', { credentials: 'include' })
        .then(function(res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        })
        .then(function(data) {
            if (data && data.error) {
                if (bodyEl) {
                    bodyEl.innerHTML = '<div style="text-align:center;padding:40px 20px;color:#ff4757;">' +
                        '<i class="fas fa-exclamation-triangle" style="font-size:32px;display:block;margin-bottom:12px;"></i>' +
                        '<p>' + escapeSummaryHtml(data.error) + '</p></div>';
                }
                return;
            }
            currentPreviewData = data;
            renderPreviewTabs(data);
            renderPreviewSheet(0);
        })
        .catch(function(err) {
            console.error('❌ preview summary:', err);
            if (bodyEl) {
                bodyEl.innerHTML = '<div style="text-align:center;padding:40px 20px;color:#ff4757;">' +
                    '<i class="fas fa-exclamation-triangle" style="font-size:32px;display:block;margin-bottom:12px;"></i>' +
                    '<p>Ошибка загрузки предпросмотра</p></div>';
            }
        });
}

function renderPreviewTabs(data) {
    var tabs = document.getElementById('summaryViewTabs');
    if (!tabs) return;
    if (!data || !data.sheets || data.sheets.length === 0) {
        tabs.innerHTML = '';
        return;
    }
    if (data.sheets.length === 1) {
        tabs.innerHTML = '';
        return;
    }
    tabs.innerHTML = data.sheets.map(function(sh, idx) {
        return '<button class="summary-tab ' + (idx === 0 ? 'active' : '') +
            '" onclick="switchSummarySheet(' + idx + ')">' +
            escapeSummaryHtml(sh.name) + '</button>';
    }).join('');
}

function switchSummarySheet(idx) {
    currentSheetIndex = idx;
    var tabs = document.querySelectorAll('#summaryViewTabs .summary-tab');
    tabs.forEach(function(b, i) {
        b.classList.toggle('active', i === idx);
    });
    renderPreviewSheet(idx);
}

function renderPreviewSheet(idx) {
    var body = document.getElementById('summaryViewBody');
    if (!body) return;

    if (!currentPreviewData || !currentPreviewData.sheets || !currentPreviewData.sheets[idx]) {
        body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">Нет данных</div>';
        return;
    }

    var sheet = currentPreviewData.sheets[idx];
    if (!sheet.rows || sheet.rows.length === 0) {
        body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">Лист пуст</div>';
        return;
    }

    var maxCols = 0;
    sheet.rows.forEach(function(r) {
        if (r && r.length > maxCols) maxCols = r.length;
    });
    if (maxCols === 0) {
        body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">Лист пуст</div>';
        return;
    }

    var html = '<div class="summary-table-wrap">';
    if (sheet.truncated) {
        html += '<div class="summary-truncated"><i class="fas fa-info-circle"></i> Показаны первые ' +
            sheet.rows.length + ' строк из ' + (sheet.total_rows || '?') + '</div>';
    }
    html += '<table class="summary-table"><tbody>';
    sheet.rows.forEach(function(row, rIdx) {
        var tag = rIdx === 0 ? 'th' : 'td';
        html += '<tr>';
        for (var c = 0; c < maxCols; c++) {
            var val = row[c];
            if (val === null || val === undefined) val = '';
            html += '<' + tag + '>' + escapeSummaryHtml(String(val)) + '</' + tag + '>';
        }
        html += '</tr>';
    });
    html += '</tbody></table></div>';
    body.innerHTML = html;
}

function closeSummaryViewModal() {
    var modal = document.getElementById('summaryViewModal');
    if (modal) modal.classList.remove('show');
    currentSummaryId = null;
    currentPreviewData = null;
    currentSheetIndex = 0;
}

// ============================================================
//  СКАЧИВАНИЕ И УДАЛЕНИЕ
// ============================================================

function downloadSummary(id) {
    window.location.href = '/api/summaries/' + id + '/download';
}

function deleteSummary(id) {
    if (!confirm('Удалить эту сводку?')) return;
    fetch('/api/summaries/' + id, {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(function(res) { return res.json(); })
    .then(function(result) {
        if (result && result.success) {
            showToast('🗑 Сводка удалена', 'success');
            loadSummaries();
        } else {
            showToast('❌ ' + ((result && result.error) || 'Ошибка удаления'), 'error');
        }
    })
    .catch(function() {
        showToast('Ошибка соединения', 'error');
    });
}

// ============================================================
//  ЭКСПОРТ
// ============================================================

window.initSummaries = initSummaries;
window.loadSummaries = loadSummaries;
window.renderSummaries = renderSummaries;
window.openSummaryUploadModal = openSummaryUploadModal;
window.closeSummaryUploadModal = closeSummaryUploadModal;
window.submitSummaryUpload = submitSummaryUpload;
window.handleSummaryFile = handleSummaryFile;
window.clearSummaryFile = clearSummaryFile;
window.viewSummary = viewSummary;
window.closeSummaryViewModal = closeSummaryViewModal;
window.switchSummarySheet = switchSummarySheet;
window.downloadSummary = downloadSummary;
window.deleteSummary = deleteSummary;

console.log('✅ summaries.js загружен');