/*
  Файл: static/js/reports.js
  Исправленная версия с поддержкой частых причин, убраны Email и Telegram
*/
var reportCharts = {};
var reportData = {
    incidents: [],
    transport: [],
    requests: [],
    users: []
};
var currentReportTab = 'incidents';
var currentTemplateId = null;

// Безопасная обёртка для apiGet
function safeApiGet(url) {
    if (typeof apiGet === 'function') {
        return apiGet(url);
    } else {
        console.warn('apiGet не определена, используем fetch напрямую');
        return fetch(url, { credentials: 'include' })
            .then(r => {
                if (!r.ok) throw new Error('Ошибка ' + r.status);
                return r.json();
            })
            .catch(e => {
                console.error('Ошибка fetch:', e);
                return null;
            });
    }
}

function initReports() {
    console.log('✅ initReports вызван');
    var now = new Date();
    var oneMonthAgo = new Date();
    oneMonthAgo.setMonth(now.getMonth() - 1);
    var startInput = document.getElementById('reportStartDate');
    var endInput = document.getElementById('reportEndDate');
    if (startInput) startInput.value = oneMonthAgo.toISOString().split('T')[0];
    if (endInput) endInput.value = now.toISOString().split('T')[0];
    loadUsersForFilter();
    refreshReports();
    document.getElementById('reportStartDate')?.addEventListener('change', refreshReports);
    document.getElementById('reportEndDate')?.addEventListener('change', refreshReports);
    document.getElementById('reportDateGroup')?.addEventListener('change', refreshReports);
    document.getElementById('reportObjectFilter')?.addEventListener('change', refreshReports);
    document.getElementById('reportStatusFilter')?.addEventListener('change', refreshReports);
    document.getElementById('reportAssigneeFilter')?.addEventListener('change', refreshReports);
}

function loadUsersForFilter() {
    safeApiGet('/api/users')
        .then(users => {
            var select = document.getElementById('reportAssigneeFilter');
            if (!select) return;
            var currentVal = select.value;
            select.innerHTML = '<option value="all">Все</option>';
            users.forEach(u => {
                select.innerHTML += '<option value="' + u.id + '">' + (u.display_name || u.username) + '</option>';
            });
            select.value = currentVal;
        });
}

function refreshReports() {
    console.log('🔄 refreshReports вызван');
    var startDate = document.getElementById('reportStartDate')?.value || '';
    var endDate = document.getElementById('reportEndDate')?.value || '';
    var dateGroup = document.getElementById('reportDateGroup')?.value || 'day';
    var object = document.getElementById('reportObjectFilter')?.value || 'all';
    var status = document.getElementById('reportStatusFilter')?.value || 'all';
    var assignee = document.getElementById('reportAssigneeFilter')?.value || 'all';
    var params = new URLSearchParams({
        startDate: startDate,
        endDate: endDate,
        group: dateGroup,
        object: object,
        status: status,
        assignee: assignee
    });
    var url = '/api/reports/stats?' + params.toString();
    console.log('📊 Загрузка статистики:', url);
    safeApiGet(url)
        .then(data => {
            console.log('📊 Получены данные:', data);
            if (data) {
                renderCharts(data);
                var total = data.incidentTimeline ? data.incidentTimeline.reduce((s, d) => s + d.count, 0) : 0;
                var label = document.getElementById('incidentCountLabel');
                if (label) label.textContent = total + ' инцидентов';
                if (data.avgResolutionTime) {
                    var avgLabel = document.getElementById('avgResolutionTimeLabel');
                    if (avgLabel) avgLabel.textContent = data.avgResolutionTime + ' ч';
                }
            }
        });
    // Загружаем табличные данные для текущей вкладки
    loadReportTable(currentReportTab, params);
    // Загружаем частые причины
    loadTopReasons(params);
}

function loadTopReasons(params) {
    var url = '/api/reports/top-reasons?' + params.toString();
    safeApiGet(url)
        .then(data => {
            var container = document.getElementById('topReasonsList');
            if (!container) return;
            if (!data || data.length === 0) {
                container.innerHTML = '<div style="color:var(--text-muted);text-align:center;">Нет данных</div>';
                return;
            }
            var html = '';
            data.forEach((item, index) => {
                var percent = (item.count / data.reduce((sum, i) => sum + i.count, 0) * 100).toFixed(1);
                html += `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border-color);">
                    <span>${index+1}. ${item.reason || 'Не указана'}</span>
                    <span style="font-weight:600;color:#4a8adf;">${item.count} (${percent}%)</span>
                </div>`;
            });
            container.innerHTML = html;
        });
}

function renderCharts(data) {
    console.log('📈 Рендеринг графиков');
    Object.values(reportCharts).forEach(chart => {
        if (chart) {
            try { chart.destroy(); } catch(e) {}
        }
    });
    reportCharts = {};

    var timelineCanvas = document.getElementById('incidentTimelineChart');
    var statusCanvas = document.getElementById('incidentStatusChart');
    var objectCanvas = document.getElementById('incidentObjectChart');
    var transportCanvas = document.getElementById('transportStatusChart');
    var resolutionCanvas = document.getElementById('resolutionTimeChart');

    if (!timelineCanvas || !statusCanvas || !objectCanvas || !transportCanvas || !resolutionCanvas) {
        console.warn('Некоторые canvas не найдены');
        return;
    }

    // 1. График по дням/неделям/месяцам
    if (data.incidentTimeline && data.incidentTimeline.length > 0) {
        var ctx = timelineCanvas.getContext('2d');
        var labels = data.incidentTimeline.map(d => d.label);
        var values = data.incidentTimeline.map(d => d.count);
        reportCharts.timeline = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Инциденты',
                    data: values,
                    backgroundColor: 'rgba(74,138,223,0.6)',
                    borderColor: '#4a8adf',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } },
                animation: { duration: 500 }
            }
        });
    } else {
        timelineCanvas.getContext('2d').clearRect(0, 0, timelineCanvas.width, timelineCanvas.height);
    }

    // 2. Статусы
    if (data.statusDistribution && Object.keys(data.statusDistribution).length > 0) {
        var ctx2 = statusCanvas.getContext('2d');
        var statusLabels = Object.keys(data.statusDistribution);
        var statusValues = Object.values(data.statusDistribution);
        var colors = statusLabels.map(s => s === 'active' ? '#2ecc71' : '#7a8aa0');
        reportCharts.status = new Chart(ctx2, {
            type: 'doughnut',
            data: {
                labels: statusLabels.map(s => s === 'active' ? 'Активные' : 'Закрытые'),
                datasets: [{
                    data: statusValues,
                    backgroundColor: colors,
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
                animation: { duration: 500 }
            }
        });
    } else {
        statusCanvas.getContext('2d').clearRect(0, 0, statusCanvas.width, statusCanvas.height);
    }

    // 3. Объекты
    if (data.objectDistribution && Object.keys(data.objectDistribution).length > 0) {
        var ctx3 = objectCanvas.getContext('2d');
        var objLabels = Object.keys(data.objectDistribution);
        var objValues = Object.values(data.objectDistribution);
        var objColors = ['#e74c3c','#3498db','#2ecc71','#f39c12','#9b59b6','#1abc9c'];
        reportCharts.objects = new Chart(ctx3, {
            type: 'bar',
            data: {
                labels: objLabels,
                datasets: [{
                    label: 'Количество',
                    data: objValues,
                    backgroundColor: objColors.slice(0, objLabels.length),
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } },
                animation: { duration: 500 }
            }
        });
    } else {
        objectCanvas.getContext('2d').clearRect(0, 0, objectCanvas.width, objectCanvas.height);
    }

    // 4. Транспорт
    if (data.transportStatus && Object.keys(data.transportStatus).length > 0) {
        var ctx4 = transportCanvas.getContext('2d');
        var tLabels = Object.keys(data.transportStatus);
        var tValues = Object.values(data.transportStatus);
        var tColors = {
            'в_работе': '#2ecc71',
            'ожидание': '#f7b731',
            'ремонт': '#ff4757',
            'в_гараже': '#7a8aa0'
        };
        var bgColors = tLabels.map(l => tColors[l] || '#4a8adf');
        reportCharts.transport = new Chart(ctx4, {
            type: 'doughnut',
            data: {
                labels: tLabels.map(l => {
                    var map = {'в_работе':'В работе','ожидание':'Ожидание','ремонт':'Ремонт','в_гараже':'В гараже'};
                    return map[l] || l;
                }),
                datasets: [{
                    data: tValues,
                    backgroundColor: bgColors,
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
                animation: { duration: 500 }
            }
        });
    } else {
        transportCanvas.getContext('2d').clearRect(0, 0, transportCanvas.width, transportCanvas.height);
    }

    // 5. Среднее время устранения
    if (data.resolutionTimeTrend && data.resolutionTimeTrend.length > 0) {
        var ctx5 = resolutionCanvas.getContext('2d');
        var rtLabels = data.resolutionTimeTrend.map(d => d.label);
        var rtValues = data.resolutionTimeTrend.map(d => d.avgHours);
        reportCharts.resolution = new Chart(ctx5, {
            type: 'line',
            data: {
                labels: rtLabels,
                datasets: [{
                    label: 'Среднее время (ч)',
                    data: rtValues,
                    borderColor: '#f7b731',
                    backgroundColor: 'rgba(247,183,49,0.1)',
                    fill: true,
                    tension: 0.3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } },
                animation: { duration: 500 }
            }
        });
    } else {
        resolutionCanvas.getContext('2d').clearRect(0, 0, resolutionCanvas.width, resolutionCanvas.height);
    }
}

function loadReportTable(tab, params) {
    var url = '/api/reports/table?' + params.toString() + '&type=' + tab;
    console.log('📋 Загрузка таблицы:', url);
    safeApiGet(url)
        .then(data => {
            if (data) {
                var tbodyId = '';
                switch (tab) {
                    case 'incidents': tbodyId = 'reportIncidentsTbody'; break;
                    case 'transport': tbodyId = 'reportTransportTbody'; break;
                    case 'requests': tbodyId = 'reportRequestsTbody'; break;
                    case 'users': tbodyId = 'reportUsersTbody'; break;
                }
                var tbody = document.getElementById(tbodyId);
                if (!tbody) return;
                if (!data || data.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:20px;">Нет данных</td></tr>';
                    return;
                }
                var html = '';
                if (tab === 'incidents') {
                    data.forEach(row => {
                        html += `<tr>
                            <td>#${row.id}</td>
                            <td>${row.start_date || ''} ${row.start_time || ''}</td>
                            <td>${row.address || '—'}</td>
                            <td>${row.object || '—'}</td>
                            <td>${row.reason || '—'}</td>
                            <td><span class="status-badge ${row.status}"><span class="dot"></span>${row.status === 'active' ? 'Активен' : 'Закрыт'}</span></td>
                            <td>${row.duration || '—'}</td>
                        </tr>`;
                    });
                } else if (tab === 'transport') {
                    data.forEach(row => {
                        var statusMap = {'в_работе':'В работе','ожидание':'Ожидание','ремонт':'Ремонт','в_гараже':'В гараже'};
                        html += `<tr>
                            <td>${row.id}</td>
                            <td>${row.name || '—'}</td>
                            <td>${row.driver || '—'}</td>
                            <td><span class="status-badge ${row.status}"><span class="dot"></span>${statusMap[row.status] || row.status}</span></td>
                            <td>${row.total_work_time || '—'}</td>
                            <td>${row.total_trips || '—'}</td>
                        </tr>`;
                    });
                } else if (tab === 'requests') {
                    data.forEach(row => {
                        var statusMap = {'новая':'Новая','актуальная':'Актуальная','завершена':'Завершённая'};
                        html += `<tr>
                            <td>#${row.id}</td>
                            <td>${row.title || '—'}</td>
                            <td><span class="status-badge ${row.status}"><span class="dot"></span>${statusMap[row.status] || row.status}</span></td>
                            <td>${row.priority || '—'}</td>
                            <td>${formatDateTime(row.created_at)}</td>
                            <td>${row.assignee_name || '—'}</td>
                        </tr>`;
                    });
                } else if (tab === 'users') {
                    data.forEach(row => {
                        html += `<tr>
                            <td>${row.display_name || row.username}</td>
                            <td>${row.role || '—'}</td>
                            <td>${row.closed_incidents || 0}</td>
                            <td>${row.avg_time || '—'}</td>
                            <td>${row.active_tasks || 0}</td>
                        </tr>`;
                    });
                }
                tbody.innerHTML = html;
            }
        });
}

function switchReportTab(tab) {
    currentReportTab = tab;
    document.querySelectorAll('.report-tab').forEach(el => {
        el.classList.toggle('active', el.dataset.tab === tab);
    });
    document.querySelectorAll('.report-table-content').forEach(el => {
        el.style.display = el.id === 'report' + tab.charAt(0).toUpperCase() + tab.slice(1) + 'Table' ? 'block' : 'none';
    });
    var params = getFilterParams();
    loadReportTable(tab, params);
}

function getFilterParams() {
    var startDate = document.getElementById('reportStartDate')?.value || '';
    var endDate = document.getElementById('reportEndDate')?.value || '';
    var dateGroup = document.getElementById('reportDateGroup')?.value || 'day';
    var object = document.getElementById('reportObjectFilter')?.value || 'all';
    var status = document.getElementById('reportStatusFilter')?.value || 'all';
    var assignee = document.getElementById('reportAssigneeFilter')?.value || 'all';
    return new URLSearchParams({
        startDate: startDate,
        endDate: endDate,
        group: dateGroup,
        object: object,
        status: status,
        assignee: assignee
    });
}

function applyReportFilters() {
    refreshReports();
}

function resetReportFilters() {
    var now = new Date();
    var oneMonthAgo = new Date();
    oneMonthAgo.setMonth(now.getMonth() - 1);
    document.getElementById('reportStartDate').value = oneMonthAgo.toISOString().split('T')[0];
    document.getElementById('reportEndDate').value = now.toISOString().split('T')[0];
    document.getElementById('reportDateGroup').value = 'day';
    document.getElementById('reportObjectFilter').value = 'all';
    document.getElementById('reportStatusFilter').value = 'all';
    document.getElementById('reportAssigneeFilter').value = 'all';
    refreshReports();
}

function filterReportTable(text) {
    var table = document.querySelector('.report-table-content.active table tbody');
    if (!table) return;
    var rows = table.querySelectorAll('tr');
    var search = text.toLowerCase();
    rows.forEach(row => {
        var rowText = row.textContent.toLowerCase();
        row.style.display = rowText.includes(search) ? '' : 'none';
    });
}

// ===== ЭКСПОРТ =====
function exportReport(type, format) {
    var params = getFilterParams();
    if (format === 'xlsx') {
        window.location.href = '/api/reports/export?type=' + type + '&format=xlsx&' + params.toString();
        return;
    }
    var tableId = '';
    switch (type) {
        case 'incidents': tableId = 'reportIncidentsTbody'; break;
        case 'transport': tableId = 'reportTransportTbody'; break;
        case 'requests': tableId = 'reportRequestsTbody'; break;
        case 'users': tableId = 'reportUsersTbody'; break;
    }
    var tbody = document.getElementById(tableId);
    if (!tbody) return;
    var rows = tbody.querySelectorAll('tr');
    var data = [];
    var headers = [];
    var ths = tbody.closest('table').querySelectorAll('thead th');
    ths.forEach(th => headers.push(th.textContent.trim()));
    data.push(headers);
    rows.forEach(row => {
        var cols = row.querySelectorAll('td');
        var rowData = [];
        cols.forEach(td => rowData.push(td.textContent.trim()));
        data.push(rowData);
    });

    if (format === 'csv') {
        var csv = data.map(row => row.join(';')).join('\n');
        var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = type + '_report.csv';
        link.click();
        showToast('✅ CSV экспортирован', 'success');
    } else if (format === 'pdf') {
        if (typeof window.jspdf === 'undefined') {
            showToast('Библиотека jsPDF не загружена', 'error');
            return;
        }
        var { jsPDF } = window.jspdf;
        var doc = new jsPDF('l', 'pt', 'a4');
        var table = {
            headers: headers,
            rows: data.slice(1)
        };
        doc.autoTable(table);
        doc.save(type + '_report.pdf');
        showToast('✅ PDF экспортирован', 'success');
    }
}

// ===== ШАБЛОНЫ =====
function saveCurrentTemplate() {
    var name = prompt('Введите название шаблона:');
    if (!name) return;
    var filters = {
        startDate: document.getElementById('reportStartDate')?.value || '',
        endDate: document.getElementById('reportEndDate')?.value || '',
        group: document.getElementById('reportDateGroup')?.value || 'day',
        object: document.getElementById('reportObjectFilter')?.value || 'all',
        status: document.getElementById('reportStatusFilter')?.value || 'all',
        assignee: document.getElementById('reportAssigneeFilter')?.value || 'all'
    };
    fetch('/api/reports/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, filters: filters })
    })
    .then(r => r.json())
    .then(res => {
        if (res.success) {
            showToast('✅ Шаблон сохранён', 'success');
            loadTemplates();
        } else {
            showToast('❌ Ошибка: ' + (res.error || 'неизвестная'), 'error');
        }
    });
}

function showTemplateModal() {
    var modal = document.getElementById('templateModal');
    if (!modal) return;
    modal.classList.add('show');
    loadTemplates();
}

function closeTemplateModal() {
    document.getElementById('templateModal').classList.remove('show');
}

function loadTemplates() {
    var container = document.getElementById('templateList');
    if (!container) return;
    safeApiGet('/api/reports/templates')
        .then(templates => {
            if (!templates || templates.length === 0) {
                container.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px;">Нет сохранённых шаблонов</div>';
                return;
            }
            container.innerHTML = templates.map(t => `
                <div class="template-item" style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border-color);">
                    <span>${t.name}</span>
                    <div>
                        <button class="btn-secondary" onclick="applyTemplate(${t.id})" style="font-size:11px;">Применить</button>
                        <button class="btn-danger" onclick="deleteTemplate(${t.id})" style="font-size:11px;background:rgba(255,71,87,0.15);color:#ff4757;border:none;padding:2px 8px;border-radius:4px;cursor:pointer;">Удалить</button>
                    </div>
                </div>
            `).join('');
        });
}

function applyTemplate(id) {
    safeApiGet('/api/reports/templates/' + id)
        .then(template => {
            if (!template) return;
            var f = template.filters;
            document.getElementById('reportStartDate').value = f.startDate || '';
            document.getElementById('reportEndDate').value = f.endDate || '';
            document.getElementById('reportDateGroup').value = f.group || 'day';
            document.getElementById('reportObjectFilter').value = f.object || 'all';
            document.getElementById('reportStatusFilter').value = f.status || 'all';
            document.getElementById('reportAssigneeFilter').value = f.assignee || 'all';
            closeTemplateModal();
            refreshReports();
            showToast('✅ Шаблон применён', 'success');
        });
}

function deleteTemplate(id) {
    if (!confirm('Удалить шаблон?')) return;
    fetch('/api/reports/templates/' + id, { method: 'DELETE' })
        .then(r => r.json())
        .then(res => {
            if (res.success) {
                showToast('🗑 Шаблон удалён', 'success');
                loadTemplates();
            } else {
                showToast('❌ Ошибка: ' + (res.error || 'неизвестная'), 'error');
            }
        });
}

function formatDateTime(iso) {
    if (!iso) return '—';
    try {
        var d = new Date(iso);
        return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'});
    } catch(e) {
        return iso;
    }
}

window.initReports = initReports;
window.refreshReports = refreshReports;
window.applyReportFilters = applyReportFilters;
window.resetReportFilters = resetReportFilters;
window.switchReportTab = switchReportTab;
window.exportReport = exportReport;
window.saveCurrentTemplate = saveCurrentTemplate;
window.showTemplateModal = showTemplateModal;
window.closeTemplateModal = closeTemplateModal;
window.applyTemplate = applyTemplate;
window.deleteTemplate = deleteTemplate;
window.filterReportTable = filterReportTable;

console.log('✅ reports.js загружен (исправленная версия)');