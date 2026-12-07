// transport.js — полный код с исправлением: после отправки поездки обновляем домашнюю страницу

window.transportVehicles = [];
window.transportFiltered = [];
window.transportCurrentView = 'list';
window.transportCurrentTab = 'list';
window.plannedCurrentView = 'list';
window.plannedTrips = [];

window.driversList = [];

var statsData = [];
var statsCurrentPage = 1;
var statsPageSize = 50;
var statsTotalPages = 1;
var statsTotalRecords = 0;

var archiveData = [];
var archiveCurrentPage = 1;
var archivePageSize = 50;
var archiveTotalPages = 1;
var archiveTotalRecords = 0;

var currentUserRole = 'Наблюдатель';

// ============================================================
//  ИНИЦИАЛИЗАЦИЯ
// ============================================================

function initTransport() {
    console.log('✅ initTransport вызван');
    loadDrivers();
    loadTransportData();
    setTimeout(function() {
        loadVehiclesAndDrivers();
    }, 300);
    getUserRole();

    if (window.innerWidth <= 768) {
        switchTransportView('cards');
        switchPlannedView('cards');
    }
}

// ============================================================
//  ЗАГРУЗКА ДАННЫХ ИЗ БД
// ============================================================

function loadDrivers() {
    apiGet('/api/drivers')
        .then(function(data) {
            if (data) {
                window.driversList = data;
                updateDriverSelects();
                updateAdminDriverSelects();
            }
        })
        .catch(function(e) {
            console.error('Ошибка загрузки водителей:', e);
        });
}

function loadTransportData() {
    apiGet('/api/vehicles')
        .then(function(data) {
            if (data) {
                window.transportVehicles = data;
                window.transportFiltered = data.slice();
                renderTransport();
                updateTransportStats();
                updateAllToGarageBtn();
                loadVehiclesAndDrivers();
            }
        })
        .catch(function(e) {
            console.error('Ошибка загрузки транспорта:', e);
        });
}

function updateDriverSelects() {
    var selects = document.querySelectorAll('.driver-select');
    var drivers = window.driversList || [];
    selects.forEach(function(select) {
        if (!select) return;
        var currentVal = select.value;
        select.innerHTML = '<option value="">Не назначен</option>' + 
            drivers.map(function(d) {
                return '<option value="' + d.id + '">' + d.name + '</option>';
            }).join('');
        if (currentVal) select.value = currentVal;
    });
}

function updateAdminDriverSelects() {
    var select = document.getElementById('adminVehicleDriver');
    if (!select) return;
    var drivers = window.driversList || [];
    var currentVal = select.value;
    select.innerHTML = '<option value="">Не назначен</option>' + 
        drivers.map(function(d) {
            return '<option value="' + d.id + '">' + d.name + '</option>';
        }).join('');
    if (currentVal) select.value = currentVal;
}

// ============================================================
//  ПОЛУЧЕНИЕ РОЛИ ПОЛЬЗОВАТЕЛЯ
// ============================================================

function getUserRole() {
    fetch('/api/auth/me', { credentials: 'include' })
        .then(function(res) { return res.json(); })
        .then(function(user) {
            if (user && !user.error) {
                currentUserRole = user.role || 'Наблюдатель';
                console.log('👤 Роль пользователя:', currentUserRole);
                renderStatsTable();
            }
        })
        .catch(function(e) {
            console.error('Ошибка получения роли:', e);
        });
}

// ============================================================
//  ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК И ВИДОВ
// ============================================================

function switchTransportTab(tab) {
    window.transportCurrentTab = tab;
    
    document.querySelectorAll('.transport-tab').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    
    var tabs = {
        'list': 'transportTabContent',
        'planned': 'plannedTabContent',
        'stats': 'statsTabContent',
        'archive': 'archiveTabContent'
    };
    
    Object.keys(tabs).forEach(function(key) {
        var el = document.getElementById(tabs[key]);
        if (el) el.style.display = key === tab ? 'block' : 'none';
    });
    
    var viewToggle = document.getElementById('transportViewToggle');
    var plannedViewToggle = document.getElementById('plannedViewToggle');
    
    if (viewToggle) {
        viewToggle.style.display = tab === 'list' ? 'flex' : 'none';
    }
    if (plannedViewToggle) {
        plannedViewToggle.style.display = tab === 'planned' ? 'flex' : 'none';
    }
    
    if (tab === 'list') {
        renderTransport();
        updateTransportStats();
    } else if (tab === 'planned') {
        loadPlannedTrips();
    } else if (tab === 'stats') {
        loadStatistics();
    } else if (tab === 'archive') {
        loadArchive();
    }
}

function switchTransportView(view) {
    window.transportCurrentView = view;
    
    document.querySelectorAll('#transportViewToggle .view-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.view === view);
    });
    
    var listView = document.getElementById('transportListView');
    var cardsView = document.getElementById('transportCardsView');
    
    if (view === 'list') {
        listView.style.display = 'block';
        cardsView.style.display = 'none';
    } else {
        listView.style.display = 'none';
        cardsView.style.display = 'grid';
        cardsView.className = 'transport-cards-grid';
    }
}

function switchPlannedView(view) {
    window.plannedCurrentView = view;
    
    document.querySelectorAll('#plannedViewToggle .view-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.view === view);
    });
    
    var listView = document.getElementById('plannedListView');
    var cardsView = document.getElementById('plannedCardsView');
    
    if (view === 'list') {
        listView.style.display = 'block';
        cardsView.style.display = 'none';
    } else {
        listView.style.display = 'none';
        cardsView.style.display = 'grid';
        cardsView.className = 'planned-cards-grid';
    }
}

// ============================================================
//  СПИСОК ТРАНСПОРТА
// ============================================================

function filterTransport() {
    var searchText = document.getElementById('transportSearch').value.toLowerCase();
    var statusFilter = document.getElementById('transportFilterStatus').value;
    
    window.transportFiltered = window.transportVehicles.filter(function(v) {
        var matchStatus = statusFilter === 'all' || v.status === statusFilter;
        var matchSearch = (v.name || '').toLowerCase().includes(searchText) || 
                          (v.driver || '').toLowerCase().includes(searchText) ||
                          (v.number || '').toLowerCase().includes(searchText);
        return matchStatus && matchSearch;
    });
    
    renderTransport();
}

function updateTransportStats() {
    var stats = document.getElementById('transportStats');
    var count = document.getElementById('transportCount');
    if (!stats) return;
    
    if (count) count.textContent = window.transportVehicles.length;
    
    var statuses = {
        в_работе: { label: 'В работе', count: 0, icon: 'fa-play-circle', color: '#2ecc71' },
        ожидание: { label: 'Ожидание', count: 0, icon: 'fa-clock', color: '#f7b731' },
        ремонт: { label: 'Ремонт', count: 0, icon: 'fa-tools', color: '#ff4757' },
        в_гараже: { label: 'В гараже', count: 0, icon: 'fa-home', color: '#7a8aa0' }
    };
    
    window.transportVehicles.forEach(function(v) {
        if (statuses[v.status]) statuses[v.status].count++;
    });
    
    stats.innerHTML = Object.values(statuses).map(function(s) {
        return '<div class="transport-stat">' +
            '<div class="icon" style="color:' + s.color + '"><i class="fas ' + s.icon + '"></i></div>' +
            '<div class="value" style="color:' + s.color + '">' + s.count + '</div>' +
            '<div class="label">' + s.label + '</div>' +
            '</div>';
    }).join('');
}

function renderTransport() {
    renderTransportList();
    renderTransportCards();
}

function renderTransportList() {
    var tbody = document.getElementById('transportListBody');
    if (!tbody) return;
    
    var items = window.transportFiltered || window.transportVehicles;
    
    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:40px;color:#4a5a70;">Нет записей</td></tr>';
        return;
    }
    
    var statusLabels = {
        в_работе: 'В работе',
        ожидание: 'Ожидание',
        ремонт: 'Ремонт',
        в_гараже: 'В гараже'
    };
    
    tbody.innerHTML = items.map(function(v, i) {
        var statusLabel = statusLabels[v.status] || v.status || 'В гараже';
        var statusClass = v.status || 'в_гараже';
        return '<tr style="height:50px;" data-id="' + v.id + '">' +
            '<td style="padding:8px 10px;">' + (i + 1) + '</td>' +
            '<td style="padding:8px 10px;" title="' + (v.name || '—') + '">' + (v.name || '—') + '</td>' +
            '<td style="padding:8px 10px;" title="' + (v.driver || '—') + '">' + (v.driver || '—') + '</td>' +
            '<td style="padding:8px 10px;text-align:center;" class="status-cell"><span class="status-badge ' + statusClass + '"><span class="dot"></span>' + statusLabel + '</span></td>' +
            '<td style="padding:8px 10px;" title="' + (v.notes || '—') + '">' + (v.notes || '—') + '</td>' +
            '<td style="padding:8px 10px;">' + (v.updated_at || '—') + '</td>' +
            '<td style="padding:8px 10px;"><div class="actions-cell">' +
            '<button class="btn-wait" onclick="setTransportStatus(' + v.id + ', \'ожидание\')" title="В ожидание"><i class="fas fa-clock"></i></button>' +
            '<button class="btn-garage" onclick="setTransportStatus(' + v.id + ', \'в_гараже\')" title="В гараж"><i class="fas fa-home"></i></button>' +
            '<button class="btn-edit" onclick="editTransportRecord(' + v.id + ')"><i class="fas fa-edit"></i></button>' +
            '</div></td>' +
            '</tr>';
    }).join('');
    
    document.querySelectorAll('#transportListBody tr[data-id]').forEach(function(row) {
        row.addEventListener('dblclick', function() {
            editTransportRecord(parseInt(this.dataset.id));
        });
    });
}

function renderTransportCards() {
    var container = document.getElementById('transportCardsView');
    if (!container) return;
    
    var items = window.transportFiltered || window.transportVehicles;
    
    if (items.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-truck"></i><p>Нет записей</p></div>';
        return;
    }
    
    var statusLabels = {
        в_работе: 'В работе',
        ожидание: 'Ожидание',
        ремонт: 'Ремонт',
        в_гараже: 'В гараже'
    };
    var statusClasses = {
        в_работе: 'status-working',
        ожидание: 'status-waiting',
        ремонт: 'status-repair',
        в_гараже: 'status-garage'
    };
    
    container.innerHTML = items.map(function(v) {
        var statusLabel = statusLabels[v.status] || v.status || 'В гараже';
        var statusClass = statusClasses[v.status] || '';
        
        return '<div class="transport-card animate-in" data-id="' + v.id + '">' +
            '<div class="card-header">' +
            '<span class="id">#' + String(v.id).padStart(3, '0') + '</span>' +
            '<span class="vehicle-status ' + statusClass + '" style="min-width:75px;text-align:center;justify-content:center;">' + statusLabel + '</span>' +
            '</div>' +
            '<div class="transport-card-body">' +
            '<div class="field"><div class="label">🚛 Транспорт</div><div class="value" title="' + (v.name || '—') + '">' + (v.name || '—') + '</div></div>' +
            '<div class="field"><div class="label">👤 Водитель</div><div class="value">' + (v.driver || '—') + '</div></div>' +
            '<div class="field full-width"><div class="label">📝 Примечание</div><div class="value">' + (v.notes || '—') + '</div></div>' +
            '<div class="field full-width"><div class="label">🕐 Обновлено</div><div class="value">' + (v.updated_at || '—') + '</div></div>' +
            '</div>' +
            '<div class="card-footer">' +
            '<div class="card-actions">' +
            '<button class="btn-wait" onclick="setTransportStatus(' + v.id + ', \'ожидание\')" title="В ожидание"><i class="fas fa-clock"></i> Ожидание</button>' +
            '<button class="btn-garage" onclick="setTransportStatus(' + v.id + ', \'в_гараже\')" title="В гараж"><i class="fas fa-home"></i> Гараж</button>' +
            '<button class="btn-edit" onclick="editTransportRecord(' + v.id + ')"><i class="fas fa-edit"></i></button>' +
            '</div>' +
            '</div>' +
            '</div>';
    }).join('');
    
    document.querySelectorAll('#transportCardsView .transport-card[data-id]').forEach(function(card) {
        card.addEventListener('dblclick', function() {
            editTransportRecord(parseInt(this.dataset.id));
        });
    });
    
    updateAllToGarageBtn();
}

function updateAllToGarageBtn() {
    var allBtn = document.getElementById('allToGarageBtn');
    if (!allBtn) return;
    
    var hasNonGarage = window.transportVehicles.some(function(v) { 
        return v.status !== 'в_гараже' && v.status !== 'ремонт'; 
    });
    allBtn.disabled = !hasNonGarage;
    allBtn.style.opacity = hasNonGarage ? '1' : '0.5';
}

// ============================================================
//  УПРАВЛЕНИЕ СТАТУСАМИ
// ============================================================

function setTransportStatus(id, newStatus) {
    var vehicle = window.transportVehicles.find(function(v) { return v.id === id; });
    if (!vehicle) return;
    
    if (vehicle.status === newStatus) {
        showToast('Транспорт уже в статусе "' + getStatusLabel(newStatus) + '"', 'info');
        return;
    }
    
    var data = {
        name: vehicle.name,
        driver_id: vehicle.driver_id || null,
        status: newStatus,
        notes: vehicle.notes || ''
    };
    
    if (newStatus === 'в_гараже') {
        data.driver_id = null;
        data.notes = '';
        showToast('🚗 ' + vehicle.name + ' переведён в гараж, водитель и примечание очищены', 'success');
    } else if (newStatus === 'ожидание') {
        data.notes = '';
        showToast('⏳ ' + vehicle.name + ' переведён в ожидание, примечание очищено', 'success');
    } else if (newStatus === 'в_работе') {
        showToast('🚛 ' + vehicle.name + ' переведён в работу', 'success');
    } else if (newStatus === 'ремонт') {
        showToast('🔧 ' + vehicle.name + ' переведён в ремонт', 'success');
    }
    
    apiPost('/api/vehicles/' + id + '/update', data)
        .then(function(result) {
            if (result && result.success) {
                vehicle.status = newStatus;
                vehicle.updated_at = new Date().toLocaleString('ru-RU');
                if (newStatus === 'в_гараже') {
                    vehicle.driver = '';
                    vehicle.driver_id = null;
                    vehicle.notes = '';
                } else if (newStatus === 'ожидание') {
                    vehicle.notes = '';
                }
                renderTransport();
                updateTransportStats();
                loadPlannedTrips();
                showToast('✅ Статус обновлён', 'success');
            } else {
                showToast('❌ Ошибка обновления статуса: ' + (result?.error || 'неизвестная ошибка'), 'error');
            }
        })
        .catch(function(err) {
            console.error('❌ Ошибка:', err);
            showToast('❌ Ошибка соединения с сервером', 'error');
        });
}

function sendAllToGarage() {
    var vehiclesToMove = window.transportVehicles.filter(function(v) {
        return v.status !== 'в_гараже' && v.status !== 'ремонт';
    });
    
    if (vehiclesToMove.length === 0) {
        showToast('Нет транспорта для перевода в гараж', 'info');
        return;
    }
    
    if (!confirm('Перевести все машины в гараж? (Кроме машин в ремонте)')) return;
    
    var promises = vehiclesToMove.map(function(v) {
        var data = {
            name: v.name,
            driver_id: null,
            status: 'в_гараже',
            notes: ''
        };
        return apiPost('/api/vehicles/' + v.id + '/update', data);
    });
    
    Promise.all(promises).then(function() {
        loadTransportData();
        showToast('✅ Все машины переведены в гараж', 'success');
    });
}

function getStatusLabel(status) {
    var labels = {
        в_работе: 'В работе',
        ожидание: 'Ожидание',
        ремонт: 'Ремонт',
        в_гараже: 'В гараже'
    };
    return labels[status] || status || 'В гараже';
}

// ============================================================
//  ЗАГРУЗКА СПИСКОВ ДЛЯ СЕЛЕКТОВ
// ============================================================

function loadVehiclesAndDrivers() {
    var plannedVehicle = document.getElementById('plannedVehicle');
    if (plannedVehicle) {
        var currentVal2 = plannedVehicle.value;
        var vehicles2 = window.transportVehicles || [];
        plannedVehicle.innerHTML = '<option value="">Выберите транспорт</option>' + 
            vehicles2.map(function(v) {
                return '<option value="' + v.id + '">' + v.name + (v.number ? ' (' + v.number + ')' : '') + '</option>';
            }).join('');
        if (currentVal2) plannedVehicle.value = currentVal2;
    }
    
    var driverSelects = document.querySelectorAll('#plannedDriver, #transportEditDriver, #adminVehicleDriver');
    var drivers = window.driversList || [];
    driverSelects.forEach(function(select) {
        if (!select) return;
        var currentVal = select.value;
        select.innerHTML = '<option value="">Не назначен</option>' + 
            drivers.map(function(d) {
                return '<option value="' + d.id + '">' + d.name + '</option>';
            }).join('');
        if (currentVal) select.value = currentVal;
    });
}

// ============================================================
//  РЕДАКТИРОВАНИЕ ТРАНСПОРТА
// ============================================================

function editTransportRecord(id) {
    console.log('🔍 editTransportRecord вызван с id:', id);
    var vehicle = window.transportVehicles.find(function(v) { return v.id === id; });
    if (!vehicle) {
        showToast('Запись не найдена', 'error');
        return;
    }
    console.log('🔍 Найден транспорт:', vehicle);
    
    document.getElementById('transportEditModal').classList.add('show');
    document.getElementById('transportEditId').value = id;
    
    loadVehiclesAndDrivers();
    
    setTimeout(function() {
        var nameInput = document.getElementById('transportEditName');
        if (nameInput) {
            nameInput.value = vehicle.name || '';
        }
        
        var statusSelect = document.getElementById('transportEditStatus');
        if (statusSelect) {
            statusSelect.value = vehicle.status || 'в_гараже';
        }
        
        var notesInput = document.getElementById('transportEditNotes');
        if (notesInput) {
            notesInput.value = vehicle.notes || '';
        }
        
        var driverSelect = document.getElementById('transportEditDriver');
        if (driverSelect) {
            driverSelect.value = vehicle.driver_id || '';
        }
    }, 300);
}

function closeTransportEditModal() {
    document.getElementById('transportEditModal').classList.remove('show');
}

function saveTransportEdit(e) {
    e.preventDefault();
    
    var id = parseInt(document.getElementById('transportEditId').value);
    console.log('🔍 saveTransportEdit, id:', id);
    var vehicle = window.transportVehicles.find(function(v) { return v.id === id; });
    if (!vehicle) {
        showToast('Запись не найдена', 'error');
        return;
    }
    
    var nameInput = document.getElementById('transportEditName');
    var driverSelect = document.getElementById('transportEditDriver');
    var statusSelect = document.getElementById('transportEditStatus');
    var notesInput = document.getElementById('transportEditNotes');
    
    var name = nameInput ? nameInput.value.trim() : '';
    var driver_id = driverSelect ? driverSelect.value : null;
    var status = statusSelect ? statusSelect.value : 'в_гараже';
    var notes = notesInput ? notesInput.value.trim() : '';
    
    if (!name) {
        showToast('Введите название', 'error');
        return;
    }
    
    console.log('🔍 Отправляем данные:', { name, driver_id, status, notes });
    
    var data = {
        name: name,
        driver_id: driver_id || null,
        status: status,
        notes: notes || ''
    };
    
    apiPost('/api/vehicles/' + id + '/update', data)
        .then(function(result) {
            console.log('🔍 Результат обновления:', result);
            if (result && result.success) {
                vehicle.name = name;
                vehicle.driver_id = driver_id || null;
                vehicle.status = status;
                vehicle.notes = notes || '';
                vehicle.updated_at = new Date().toLocaleString('ru-RU');
                
                if (driver_id) {
                    var driver = window.driversList.find(function(d) { return d.id === parseInt(driver_id); });
                    vehicle.driver = driver ? driver.name : '';
                } else {
                    vehicle.driver = '';
                }
                
                showToast('✅ Транспорт обновлён', 'success');
                closeTransportEditModal();
                renderTransport();
                updateTransportStats();
                loadVehiclesAndDrivers();
                loadTransportData();
            } else {
                var errorMsg = result?.error || 'неизвестная ошибка';
                console.error('❌ Ошибка обновления:', errorMsg);
                showToast('❌ Ошибка обновления транспорта: ' + errorMsg, 'error');
            }
        })
        .catch(function(err) {
            console.error('❌ Ошибка запроса:', err);
            showToast('❌ Ошибка соединения с сервером', 'error');
        });
}

// ============================================================
//  ЗАПЛАНИРОВАННЫЕ ПОЕЗДКИ
// ============================================================

function loadPlannedTrips() {
    apiGet('/api/planned-trips')
        .then(function(data) {
            if (data) {
                window.plannedTrips = data;
                renderPlannedTrips();
                // Обновляем домашнюю страницу, если она активна
                if (typeof updateHome === 'function') {
                    updateHome();
                }
            }
        })
        .catch(function(e) {
            console.error('Ошибка загрузки запланированных поездок:', e);
        });
}

function renderPlannedTrips() {
    renderPlannedList();
    renderPlannedCards();
    var count = document.getElementById('plannedCount');
    var trips = window.plannedTrips || [];
    if (count) count.textContent = 'Всего: ' + trips.length;
}

function renderPlannedList() {
    var tbody = document.getElementById('plannedListBody');
    if (!tbody) return;
    
    var trips = window.plannedTrips || [];
    
    if (trips.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:40px;color:#4a5a70;">Нет запланированных поездок</td></tr>';
        return;
    }
    
    var sorted = trips.slice().sort(function(a, b) {
        return new Date(a.date + ' ' + a.time) - new Date(b.date + ' ' + a.time);
    });
    
    tbody.innerHTML = sorted.map(function(trip, i) {
        var now = new Date();
        var tripDateTime = new Date(trip.date + ' ' + trip.time);
        var diffHours = (now - tripDateTime) / (1000 * 60 * 60);
        var isOverdue = diffHours > 8;
        var isPast = tripDateTime < now;
        var isSoon = !isPast && (tripDateTime - now) < 3 * 60 * 60 * 1000;
        var statusClass = isOverdue ? 'done' : (isSoon ? 'active' : 'waiting');
        var statusText = isOverdue ? 'Просрочена' : (isSoon ? 'Скоро' : 'Запланирована');
        
        return '<tr style="height:50px;" data-id="' + trip.id + '">' +
            '<td style="padding:8px 10px;">' + (i + 1) + '</td>' +
            '<td style="padding:8px 10px;">' + trip.date + ' ' + trip.time + '</td>' +
            '<td style="padding:8px 10px;">' + (trip.vehicle || '—') + '</td>' +
            '<td style="padding:8px 10px;">' + (trip.driver || '—') + '</td>' +
            '<td style="padding:8px 10px;" title="' + (trip.comment || '—') + '">' + (trip.comment || '—') + '</td>' +
            '<td style="padding:8px 10px;text-align:center;" class="status-cell"><span class="planned-status ' + statusClass + '">' + statusText + '</span></td>' +
            '<td style="padding:8px 10px;"><div class="actions-cell planned-actions">' +
            (!isPast && !isOverdue ? 
                '<button class="btn-start" onclick="startPlannedTrip(' + trip.id + ')" title="В путь"><i class="fas fa-play"></i></button>' +
                '<button class="btn-edit" onclick="editPlannedTrip(' + trip.id + ')"><i class="fas fa-edit"></i></button>' +
                '<button class="btn-cancel" onclick="cancelPlannedTrip(' + trip.id + ')" title="Отменить"><i class="fas fa-times"></i></button>' :
                '<button class="btn-edit" onclick="editPlannedTrip(' + trip.id + ')"><i class="fas fa-edit"></i></button>' +
                '<button class="btn-delete" onclick="deletePlannedTrip(' + trip.id + ')"><i class="fas fa-trash"></i></button>'
            ) +
            '</div></td>' +
            '</tr>';
    }).join('');
}

function renderPlannedCards() {
    var container = document.getElementById('plannedCardsView');
    if (!container) return;
    
    var trips = window.plannedTrips || [];
    
    if (trips.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-calendar-plus"></i><p>Нет запланированных поездок</p></div>';
        return;
    }
    
    var sorted = trips.slice().sort(function(a, b) {
        return new Date(a.date + ' ' + a.time) - new Date(b.date + ' ' + a.time);
    });
    
    container.innerHTML = sorted.map(function(trip) {
        var now = new Date();
        var tripDateTime = new Date(trip.date + ' ' + trip.time);
        var diffHours = (now - tripDateTime) / (1000 * 60 * 60);
        var isOverdue = diffHours > 8;
        var isPast = tripDateTime < now;
        var isSoon = !isPast && (tripDateTime - now) < 3 * 60 * 60 * 1000;
        var statusClass = isOverdue ? 'done' : (isSoon ? 'active' : 'waiting');
        var statusText = isOverdue ? 'Просрочена' : (isSoon ? 'Скоро' : 'Запланирована');
        
        return '<div class="planned-card animate-in" data-id="' + trip.id + '">' +
            '<div class="card-header">' +
            '<span class="id">#' + String(trip.id).padStart(3, '0') + '</span>' +
            '<span class="time"><i class="far fa-calendar"></i> ' + trip.date + ' ' + trip.time + '</span>' +
            '<span class="planned-status ' + statusClass + '" style="min-width:75px;text-align:center;justify-content:center;">' + statusText + '</span>' +
            '</div>' +
            '<div class="planned-info">' +
            '<div><span class="label">🚛 Транспорт</span><br><strong>' + (trip.vehicle || '—') + '</strong></div>' +
            '<div><span class="label">👤 Водитель</span><br><strong>' + (trip.driver || '—') + '</strong></div>' +
            '</div>' +
            (trip.comment ? '<div class="planned-comment">📝 ' + trip.comment + '</div>' : '') +
            '<div class="card-footer">' +
            '<div class="planned-actions">' +
            (!isPast && !isOverdue ? 
                '<button class="btn-start" onclick="startPlannedTrip(' + trip.id + ')" title="В путь"><i class="fas fa-play"></i> В путь</button>' +
                '<button class="btn-edit" onclick="editPlannedTrip(' + trip.id + ')"><i class="fas fa-edit"></i></button>' +
                '<button class="btn-cancel" onclick="cancelPlannedTrip(' + trip.id + ')" title="Отменить"><i class="fas fa-times"></i> Отмена</button>' :
                '<button class="btn-edit" onclick="editPlannedTrip(' + trip.id + ')"><i class="fas fa-edit"></i></button>' +
                '<button class="btn-delete" onclick="deletePlannedTrip(' + trip.id + ')"><i class="fas fa-trash"></i></button>'
            ) +
            '</div>' +
            '</div>' +
            '</div>';
    }).join('');
}

function openAddPlannedModal() {
    document.getElementById('plannedModal').classList.add('show');
    document.getElementById('plannedForm').reset();
    document.getElementById('plannedEditId').value = '';
    document.getElementById('plannedModalTitle').innerHTML = '<i class="fas fa-calendar-plus"></i> Запланировать поездку';
    
    var now = new Date();
    document.getElementById('plannedDate').value = now.toISOString().split('T')[0];
    document.getElementById('plannedTime').value = now.toTimeString().slice(0, 5);
    
    loadVehiclesAndDrivers();
}

function closePlannedModal() {
    document.getElementById('plannedModal').classList.remove('show');
    document.getElementById('plannedEditId').value = '';
    document.getElementById('plannedModalTitle').innerHTML = '<i class="fas fa-calendar-plus"></i> Запланировать поездку';
}

function savePlannedTrip(e) {
    e.preventDefault();
    
    var editId = document.getElementById('plannedEditId').value;
    var date = document.getElementById('plannedDate').value;
    var time = document.getElementById('plannedTime').value;
    var vehicle_id = document.getElementById('plannedVehicle').value;
    var driver_id = document.getElementById('plannedDriver').value;
    var comment = document.getElementById('plannedComment').value.trim();
    
    console.log('🔍 savePlannedTrip, editId:', editId, 'date:', date, 'time:', time, 'vehicle_id:', vehicle_id);
    
    if (!date || !time || !vehicle_id) {
        showToast('Заполните все обязательные поля', 'error');
        return;
    }
    
    var data = {
        date: date,
        time: time,
        vehicle_id: parseInt(vehicle_id),
        driver_id: driver_id ? parseInt(driver_id) : null,
        comment: comment || ''
    };
    
    console.log('🔍 Отправляем данные поездки:', data);
    
    if (editId) {
        apiPost('/api/planned-trips/' + editId + '/update', data)
            .then(function(result) {
                console.log('🔍 Результат обновления поездки:', result);
                if (result && result.success) {
                    showToast('✅ Поездка обновлена', 'success');
                    closePlannedModal();
                    loadPlannedTrips();
                } else {
                    var errorMsg = result?.error || 'неизвестная ошибка';
                    console.error('❌ Ошибка обновления поездки:', errorMsg);
                    showToast('❌ Ошибка обновления: ' + errorMsg, 'error');
                }
            })
            .catch(function(err) {
                console.error('❌ Ошибка запроса:', err);
                showToast('❌ Ошибка соединения с сервером', 'error');
            });
    } else {
        apiPost('/api/planned-trips', data)
            .then(function(result) {
                console.log('🔍 Результат создания поездки:', result);
                if (result && result.success) {
                    showToast('✅ Поездка запланирована', 'success');
                    closePlannedModal();
                    loadPlannedTrips();
                } else {
                    var errorMsg = result?.error || 'неизвестная ошибка';
                    console.error('❌ Ошибка создания поездки:', errorMsg);
                    showToast('❌ Ошибка создания: ' + errorMsg, 'error');
                }
            })
            .catch(function(err) {
                console.error('❌ Ошибка запроса:', err);
                showToast('❌ Ошибка соединения с сервером', 'error');
            });
    }
}

function startPlannedTrip(id) {
    if (!confirm('Отметить поездку как выполненную?')) return;
    
    apiPost('/api/planned-trips/' + id + '/start', {})
        .then(function(result) {
            if (result && result.success) {
                showToast('✅ Поездка начата', 'success');
                loadPlannedTrips();
                loadTransportData();
                // Обновляем домашнюю страницу
                if (typeof updateHome === 'function') {
                    setTimeout(updateHome, 300);
                }
            } else {
                showToast('❌ Ошибка: ' + (result?.error || 'неизвестная ошибка'), 'error');
            }
        })
        .catch(function(err) {
            console.error('Ошибка отправки поездки:', err);
            showToast('❌ Ошибка соединения с сервером', 'error');
        });
}

function cancelPlannedTrip(id) {
    if (!confirm('Отменить поездку?')) return;
    
    apiDelete('/api/planned-trips/' + id)
        .then(function(result) {
            if (result && result.success) {
                showToast('🗑 Поездка отменена', 'success');
                loadPlannedTrips();
            }
        });
}

function editPlannedTrip(id) {
    var trip = window.plannedTrips.find(function(t) { return t.id === id; });
    if (!trip) {
        showToast('Поездка не найдена', 'error');
        return;
    }
    
    document.getElementById('plannedModal').classList.add('show');
    document.getElementById('plannedForm').reset();
    document.getElementById('plannedModalTitle').innerHTML = '<i class="fas fa-edit"></i> Редактировать поездку';
    document.getElementById('plannedEditId').value = trip.id;
    
    loadVehiclesAndDrivers();
    
    document.getElementById('plannedDate').value = trip.date;
    document.getElementById('plannedTime').value = trip.time;
    document.getElementById('plannedVehicle').value = trip.vehicle_id || '';
    document.getElementById('plannedDriver').value = trip.driver_id || '';
    document.getElementById('plannedComment').value = trip.comment || '';
}

function deletePlannedTrip(id) {
    if (!confirm('Удалить поездку?')) return;
    
    apiDelete('/api/planned-trips/' + id)
        .then(function(result) {
            if (result && result.success) {
                showToast('🗑 Поездка удалена', 'success');
                loadPlannedTrips();
            }
        });
}

// ============================================================
//  АРХИВ
// ============================================================

function loadArchive() {
    apiGet('/api/archive-trips')
        .then(function(data) {
            if (data) {
                archiveData = data;
                archiveTotalRecords = archiveData.length;
                archiveTotalPages = Math.max(1, Math.ceil(archiveTotalRecords / archivePageSize));
                if (archiveCurrentPage > archiveTotalPages) archiveCurrentPage = archiveTotalPages;
                
                renderArchive();
                updateArchivePagination();
                document.getElementById('archiveCount').textContent = 'Всего: ' + archiveTotalRecords;
            }
        });
}

function renderArchive() {
    var tbody = document.getElementById('archiveBody');
    if (!tbody) return;
    
    var start = (archiveCurrentPage - 1) * archivePageSize;
    var end = Math.min(start + archivePageSize, archiveData.length);
    var pageData = archiveData.slice(start, end);
    
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:40px;color:#4a5a70;">Нет записей в архиве</td></tr>';
        return;
    }
    
    tbody.innerHTML = pageData.map(function(record) {
        return '<tr>' +
            '<td>' + record.id + '</td>' +
            '<td>' + (record.date || '—') + '</td>' +
            '<td>' + (record.time || '—') + '</td>' +
            '<td title="' + (record.vehicle || '—') + '">' + (record.vehicle || '—') + '</td>' +
            '<td>' + (record.driver || '—') + '</td>' +
            '<td title="' + (record.comment || '—') + '">' + (record.comment || '—') + '</td>' +
            '<td class="status-cell"><span class="status-badge ' + (record.status === 'Выполнена' ? 'active' : 'closed') + '"><span class="dot"></span>' + (record.status || '—') + '</span></td>' +
            '<td><button class="btn-delete-sm" onclick="deleteArchiveRecord(' + record.id + ')"><i class="fas fa-trash"></i></button></td>' +
            '</tr>';
    }).join('');
}

function updateArchivePagination() {
    var start = (archiveCurrentPage - 1) * archivePageSize + 1;
    var end = Math.min(archiveCurrentPage * archivePageSize, archiveTotalRecords);
    
    document.getElementById('archivePageStart').textContent = archiveTotalRecords > 0 ? start : 0;
    document.getElementById('archivePageEnd').textContent = end;
    document.getElementById('archiveTotalCount').textContent = archiveTotalRecords;
    
    document.getElementById('archiveFirstBtn').disabled = archiveCurrentPage <= 1;
    document.getElementById('archivePrevBtn').disabled = archiveCurrentPage <= 1;
    document.getElementById('archiveNextBtn').disabled = archiveCurrentPage >= archiveTotalPages;
    document.getElementById('archiveLastBtn').disabled = archiveCurrentPage >= archiveTotalPages;
    
    var pageNumbers = document.getElementById('archivePageNumbers');
    if (!pageNumbers) return;
    
    var pages = [];
    var total = archiveTotalPages;
    var current = archiveCurrentPage;
    
    if (total <= 7) {
        for (var i = 1; i <= total; i++) pages.push(i);
    } else {
        pages.push(1);
        if (current > 3) pages.push('...');
        for (var j = Math.max(2, current - 1); j <= Math.min(total - 1, current + 1); j++) {
            pages.push(j);
        }
        if (current < total - 2) pages.push('...');
        pages.push(total);
    }
    
    pageNumbers.innerHTML = pages.map(function(p) {
        if (p === '...') {
            return '<span class="page-btn" style="border:none;cursor:default;">…</span>';
        }
        return '<button class="page-btn ' + (p === current ? 'active' : '') + '" onclick="goToArchivePage(' + p + ')">' + p + '</button>';
    }).join('');
}

function goToArchivePage(page) {
    if (page < 1 || page > archiveTotalPages) return;
    archiveCurrentPage = page;
    renderArchive();
    updateArchivePagination();
}

function deleteArchiveRecord(id) {
    if (!confirm('Удалить запись из архива?')) return;
    
    apiDelete('/api/archive-trips/' + id)
        .then(function(result) {
            if (result && result.success) {
                showToast('🗑 Запись удалена', 'success');
                loadArchive();
            }
        });
}

// ============================================================
//  ЭКСПОРТ АРХИВА В EXCEL
// ============================================================

function exportArchiveToExcel() {
    if (archiveData.length === 0) {
        showToast('Нет данных для экспорта', 'error');
        return;
    }
    
    window.location.href = '/api/archive-trips/export-excel';
}

// ============================================================
//  СТАТИСТИКА
// ============================================================

function loadStatistics() {
    apiGet('/api/transport-history')
        .then(function(data) {
            if (data) {
                statsData = data;
                statsTotalRecords = statsData.length;
                statsTotalPages = Math.max(1, Math.ceil(statsTotalRecords / statsPageSize));
                if (statsCurrentPage > statsTotalPages) statsCurrentPage = statsTotalPages;
                
                renderStatsTable();
                updateStatsPagination();
                renderStatsAggregations();
            }
        });
}

function renderStatsTable() {
    var tbody = document.getElementById('statsBody');
    if (!tbody) return;
    
    var start = (statsCurrentPage - 1) * statsPageSize;
    var end = Math.min(start + statsPageSize, statsData.length);
    var pageData = statsData.slice(start, end);
    
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:40px;color:#4a5a70;">Нет данных</td></tr>';
        return;
    }
    
    var statusLabels = {
        в_работе: 'В работе',
        ожидание: 'Ожидание',
        ремонт: 'Ремонт',
        в_гараже: 'В гараже'
    };
    
    var isAdmin = currentUserRole === 'Администратор';
    
    tbody.innerHTML = pageData.map(function(record) {
        var displayDate = record.date || '—';
        var displayTime = record.time || '—';
        var displayDuration = record.duration || '—';
        var statusLabel = statusLabels[record.status] || record.status || 'В гараже';
        var statusClass = record.status || 'в_гараже';
        
        return '<tr>' +
            '<td>' + displayDate + ' ' + displayTime + '</td>' +
            '<td title="' + (record.vehicle_name || record.vehicle || '—') + '">' + (record.vehicle_name || record.vehicle || '—') + '</td>' +
            '<td>' + (record.driver || '—') + '</td>' +
            '<td style="text-align:center;" class="status-cell"><span class="status-badge ' + statusClass + '" style="min-width:75px;justify-content:center;"><span class="dot"></span>' + statusLabel + '</span></td>' +
            '<td title="' + (record.notes || '—') + '">' + (record.notes || '—') + '</td>' +
            '<td class="duration-cell">' + displayDuration + '</td>' +
            (isAdmin ? 
                '<td><button class="btn-delete-sm" onclick="deleteStatsRecord(' + record.id + ')" title="Удалить запись"><i class="fas fa-trash"></i></button></td>' :
                '<td style="text-align:center;color:#4a5a70;font-size:10px;">—</td>'
            ) +
            '</tr>';
    }).join('');
}

function deleteStatsRecord(id) {
    if (!confirm('Удалить запись из статистики?')) return;
    
    apiDelete('/api/transport-history/' + id)
        .then(function(result) {
            if (result && result.success) {
                showToast('🗑 Запись удалена', 'success');
                loadStatistics();
            } else {
                showToast('❌ Ошибка удаления', 'error');
            }
        });
}

function updateStatsPagination() {
    var start = (statsCurrentPage - 1) * statsPageSize + 1;
    var end = Math.min(statsCurrentPage * statsPageSize, statsTotalRecords);
    
    document.getElementById('statsPageStart').textContent = statsTotalRecords > 0 ? start : 0;
    document.getElementById('statsPageEnd').textContent = end;
    document.getElementById('statsTotalCount').textContent = statsTotalRecords;
    
    document.getElementById('statsFirstBtn').disabled = statsCurrentPage <= 1;
    document.getElementById('statsPrevBtn').disabled = statsCurrentPage <= 1;
    document.getElementById('statsNextBtn').disabled = statsCurrentPage >= statsTotalPages;
    document.getElementById('statsLastBtn').disabled = statsCurrentPage >= statsTotalPages;
    
    var pageNumbers = document.getElementById('statsPageNumbers');
    if (!pageNumbers) return;
    
    var pages = [];
    var total = statsTotalPages;
    var current = statsCurrentPage;
    
    if (total <= 7) {
        for (var i = 1; i <= total; i++) pages.push(i);
    } else {
        pages.push(1);
        if (current > 3) pages.push('...');
        for (var j = Math.max(2, current - 1); j <= Math.min(total - 1, current + 1); j++) {
            pages.push(j);
        }
        if (current < total - 2) pages.push('...');
        pages.push(total);
    }
    
    pageNumbers.innerHTML = pages.map(function(p) {
        if (p === '...') {
            return '<span class="page-btn" style="border:none;cursor:default;">…</span>';
        }
        return '<button class="page-btn ' + (p === current ? 'active' : '') + '" onclick="goToStatsPage(' + p + ')">' + p + '</button>';
    }).join('');
}

function goToStatsPage(page) {
    if (page < 1 || page > statsTotalPages) return;
    statsCurrentPage = page;
    renderStatsTable();
    updateStatsPagination();
}

function renderStatsAggregations() {
    var container = document.getElementById('statsAggregations');
    if (!container) return;
    
    if (statsData.length === 0) {
        container.innerHTML = '';
        return;
    }
    
    var byStatus = {};
    var byVehicle = {};
    var total = statsData.length;
    
    statsData.forEach(function(record) {
        byStatus[record.status] = (byStatus[record.status] || 0) + 1;
        var vehicleName = record.vehicle_name || record.vehicle;
        if (vehicleName) {
            byVehicle[vehicleName] = (byVehicle[vehicleName] || 0) + 1;
        }
    });
    
    var statusLabels = {
        в_работе: 'В работе',
        ожидание: 'Ожидание',
        ремонт: 'Ремонт',
        в_гараже: 'В гараже'
    };
    
    var html = '<div class="stats-aggregation-row">';
    html += '<div class="agg-block"><span class="agg-label">Всего записей:</span><span class="agg-value">' + total + '</span></div>';
    
    for (var status in byStatus) {
        var pct = Math.round((byStatus[status] / total) * 100);
        html += '<div class="agg-block"><span class="agg-label">' + (statusLabels[status] || status) + ':</span><span class="agg-value">' + byStatus[status] + ' (' + pct + '%)</span></div>';
    }
    
    var sortedVehicles = Object.keys(byVehicle).sort(function(a, b) {
        return byVehicle[b] - byVehicle[a];
    }).slice(0, 5);
    
    if (sortedVehicles.length > 0) {
        html += '<div class="agg-block" style="flex:2;"><span class="agg-label">Топ транспорта:</span>';
        html += '<span class="agg-value">' + sortedVehicles.map(function(v) {
            return v + ' (' + byVehicle[v] + ')';
        }).join(', ') + '</span></div>';
    }
    
    html += '</div>';
    container.innerHTML = html;
}

function resetStatsFilters() {
    document.getElementById('statsStartDate').value = '';
    document.getElementById('statsEndDate').value = '';
    document.getElementById('statsVehicleFilter').value = 'all';
    document.getElementById('statsDriverFilter').value = 'all';
    statsCurrentPage = 1;
    loadStatistics();
}

function exportStatsToExcel() {
    if (statsData.length === 0) {
        showToast('Нет данных для экспорта', 'error');
        return;
    }
    
    window.location.href = '/api/transport-history/export-excel';
}

// ============================================================
//  ГЛАВНАЯ СТРАНИЦА — ПОЛУЧЕНИЕ ЗАПЛАНИРОВАННЫХ ПОЕЗДОК
// ============================================================

function getPlannedTripsForHome() {
    var trips = window.plannedTrips || [];
    trips = trips.filter(function(t) { return t.done !== 1; });
    trips.sort(function(a, b) {
        return new Date(a.date + ' ' + a.time) - new Date(b.date + ' ' + b.time);
    });
    return trips.slice(0, 5);
}

// ============================================================
//  ЭКСПОРТ ФУНКЦИЙ
// ============================================================

window.initTransport = initTransport;
window.loadTransport = loadTransportData;
window.renderTransport = renderTransport;
window.filterTransport = filterTransport;
window.switchTransportView = switchTransportView;
window.switchTransportTab = switchTransportTab;
window.switchPlannedView = switchPlannedView;
window.setTransportStatus = setTransportStatus;
window.sendAllToGarage = sendAllToGarage;
window.editTransportRecord = editTransportRecord;
window.closeTransportEditModal = closeTransportEditModal;
window.saveTransportEdit = saveTransportEdit;
window.openAddPlannedModal = openAddPlannedModal;
window.closePlannedModal = closePlannedModal;
window.savePlannedTrip = savePlannedTrip;
window.startPlannedTrip = startPlannedTrip;
window.cancelPlannedTrip = cancelPlannedTrip;
window.editPlannedTrip = editPlannedTrip;
window.deletePlannedTrip = deletePlannedTrip;
window.loadStatistics = loadStatistics;
window.goToStatsPage = goToStatsPage;
window.resetStatsFilters = resetStatsFilters;
window.exportStatsToExcel = exportStatsToExcel;
window.goToArchivePage = goToArchivePage;
window.deleteArchiveRecord = deleteArchiveRecord;
window.exportArchiveToExcel = exportArchiveToExcel;
window.loadVehiclesAndDrivers = loadVehiclesAndDrivers;
window.getPlannedTripsForHome = getPlannedTripsForHome;
window.deleteStatsRecord = deleteStatsRecord;
window.getUserRole = getUserRole;
window.loadPlannedTrips = loadPlannedTrips;

console.log('✅ transport.js загружен');