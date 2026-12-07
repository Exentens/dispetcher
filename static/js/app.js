// app.js — с защитой от race condition и подтверждением закрытия модалки

var CACHE_TTL_DEFAULT = 30 * 1000;
var CACHE_TTL_STATIC = 10 * 60 * 1000;

// Защита от множественных редиректов
var _redirectingToLogin = false;
var _sessionCheckPromise = null;

function _redirectToLogin() {
    if (_redirectingToLogin) return;
    _redirectingToLogin = true;
    window.location.href = '/login';
}

function _verifySession() {
    if (_sessionCheckPromise) return _sessionCheckPromise;
    _sessionCheckPromise = fetch('/api/auth/me', { credentials: 'include' })
        .then(function(res) {
            _sessionCheckPromise = null;
            return res.status !== 401;
        })
        .catch(function() {
            _sessionCheckPromise = null;
            return false;
        });
    return _sessionCheckPromise;
}

function _handle401() {
    // Не редиректим сразу — сначала проверяем сессию
    _verifySession().then(function(ok) {
        if (!ok) _redirectToLogin();
    });
}

function getCachedData(key) {
    try {
        var cached = localStorage.getItem(key);
        if (!cached) return null;
        var data = JSON.parse(cached);
        if (data.timestamp && (Date.now() - data.timestamp) < data.ttl) {
            return data.value;
        }
        return null;
    } catch (e) { return null; }
}

function setCachedData(key, value, ttl) {
    try {
        localStorage.setItem(key, JSON.stringify({
            timestamp: Date.now(), ttl: ttl || CACHE_TTL_DEFAULT, value: value
        }));
    } catch (e) { }
}

function showLoading() {
    var overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.style.display = 'flex';
}

function hideLoading() {
    var overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.style.display = 'none';
}

function logActivity(action, targetType, targetId, details) {
    try {
        fetch('/api/activity/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                action: action, target_type: targetType || null,
                target_id: targetId || null, details: details || null
            })
        }).catch(function() { });
    } catch (e) { }
}

var moduleStates = { chat: true, requests: true, reports: true, summaries: true };

function loadModuleSettings() {
    fetch('/api/settings', { credentials: 'include' })
        .then(function(res) {
            if (!res.ok) throw new Error();
            return res.json();
        })
        .then(function(data) {
            if (data && Array.isArray(data)) {
                var map = {};
                data.forEach(function(item) { map[item.key] = item.value; });
                moduleStates.chat = map['module_chat_enabled'] !== '0';
                moduleStates.requests = map['module_requests_enabled'] !== '0';
                moduleStates.reports = map['module_reports_enabled'] !== '0';
                moduleStates.summaries = map['module_summaries_enabled'] !== '0';
                applyModuleVisibility();
            }
        })
        .catch(function() {
            moduleStates.chat = true;
            moduleStates.requests = true;
            moduleStates.reports = true;
            moduleStates.summaries = true;
            applyModuleVisibility();
        });
}

function applyModuleVisibility() {
    var chatNav = document.getElementById('navChat');
    var requestsNav = document.getElementById('navRequests');
    var reportsNav = document.getElementById('navReports');
    var summariesNav = document.getElementById('navSummaries');
    if (chatNav) chatNav.style.display = moduleStates.chat ? '' : 'none';
    if (requestsNav) requestsNav.style.display = moduleStates.requests ? '' : 'none';
    if (reportsNav) reportsNav.style.display = moduleStates.reports ? '' : 'none';
    if (summariesNav) summariesNav.style.display = moduleStates.summaries ? '' : 'none';
    var currentPage = localStorage.getItem('currentPage') || 'home';
    if ((currentPage === 'chat' && !moduleStates.chat) ||
        (currentPage === 'requests' && !moduleStates.requests) ||
        (currentPage === 'reports' && !moduleStates.reports) ||
        (currentPage === 'summaries' && !moduleStates.summaries)) {
        switchPage('home');
    }
}

var sidebar = document.getElementById('sidebar');
var mainContent = document.getElementById('mainContent');
var hamburgerBtn = document.getElementById('hamburgerBtn');
var sidebarOverlay = document.getElementById('sidebarOverlay');
var toggleSidebarBtn = document.getElementById('toggleSidebarBtn');

var isSidebarExpanded = localStorage.getItem('sidebarExpanded') !== null ? localStorage.getItem('sidebarExpanded') === 'true' : true;
var isMobile = window.matchMedia('(max-width: 768px)').matches;

function checkAuth() {
    fetch('/api/auth/me')
        .then(function(res) { return res.json(); })
        .then(function(user) {
            if (user && !user.error) {
                var userNameEl = document.getElementById('userName');
                var userAvatarEl = document.getElementById('userAvatar');
                if (userNameEl) userNameEl.textContent = user.display_name || user.username;
                if (userAvatarEl) userAvatarEl.textContent = (user.display_name || user.username)[0].toUpperCase();
                window.USER_NAME = user.display_name || user.username;
                window.USER_USERNAME = user.username;
                window.USER_ROLE = user.role;
                window.USER_POSITION = user.position || '';
                var logoutBtn = document.getElementById('logoutBtn');
                if (logoutBtn) logoutBtn.style.display = 'flex';
                if (typeof loadModuleSettings === 'function') loadModuleSettings();
            } else {
                _redirectToLogin();
            }
        })
        .catch(function() { _redirectToLogin(); });
}

function logout() { window.location.href = '/logout'; }

function openProfileModal() {
    var modal = document.getElementById('userProfileModal');
    var body = document.getElementById('profileBody');
    if (!modal || !body) return;
    var name = window.USER_NAME || 'Пользователь';
    var position = window.USER_POSITION || '';
    var initial = (name || 'П').charAt(0).toUpperCase();
    body.innerHTML =
        '<div class="profile-avatar-large">' + initial + '</div>' +
        '<div class="profile-name">' + name + '</div>' +
        '<div class="profile-position">' + (position || '—') + '</div>' +
        '<div class="profile-info-table">' +
            '<div class="profile-info-row">' +
                '<div class="profile-info-label">Ф.И.О.</div>' +
                '<div class="profile-info-value">' + name + '</div>' +
            '</div>' +
            '<div class="profile-info-row">' +
                '<div class="profile-info-label">Должность</div>' +
                '<div class="profile-info-value">' + (position || '—') + '</div>' +
            '</div>' +
        '</div>';
    modal.classList.add('show');
}

function closeProfileModal() {
    var modal = document.getElementById('userProfileModal');
    if (modal) modal.classList.remove('show');
}

document.addEventListener('DOMContentLoaded', function() {
    var profileModal = document.getElementById('userProfileModal');
    if (profileModal) {
        profileModal.addEventListener('click', function(e) {
            if (e.target === this) closeProfileModal();
        });
    }
    // Escape для модалки mainModal
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            var mainModal = document.getElementById('mainModal');
            if (mainModal && mainModal.classList.contains('show')) {
                closeModal();
            }
        }
    });
});

function updateSidebarState() {
    var isMobileNow = window.innerWidth <= 768;
    if (isMobileNow !== isMobile) isMobile = isMobileNow;
    if (isMobile) {
        sidebar.classList.remove('expanded');
        if (isSidebarExpanded) {
            sidebar.classList.add('open');
            sidebarOverlay.classList.add('show');
            toggleSidebarBtn.innerHTML = '<span class="nav-icon"><i class="fas fa-times"></i></span><span class="nav-label">Закрыть</span>';
        } else {
            sidebar.classList.remove('open');
            sidebarOverlay.classList.remove('show');
            toggleSidebarBtn.innerHTML = '<span class="nav-icon"><i class="fas fa-bars"></i></span><span class="nav-label">Открыть</span>';
        }
    } else {
        sidebar.classList.remove('open');
        sidebarOverlay.classList.remove('show');
        if (isSidebarExpanded) {
            sidebar.classList.add('expanded');
            toggleSidebarBtn.innerHTML = '<span class="nav-icon"><i class="fas fa-chevron-left"></i></span><span class="nav-label">Свернуть</span>';
            mainContent.style.marginLeft = '220px';
        } else {
            sidebar.classList.remove('expanded');
            toggleSidebarBtn.innerHTML = '<span class="nav-icon"><i class="fas fa-chevron-right"></i></span><span class="nav-label">Развернуть</span>';
            mainContent.style.marginLeft = '72px';
        }
    }
}

function toggleSidebar() {
    isSidebarExpanded = !isSidebarExpanded;
    updateSidebarState();
    localStorage.setItem('sidebarExpanded', isSidebarExpanded);
    if (!isMobile) mainContent.style.marginLeft = isSidebarExpanded ? '220px' : '72px';
}

function closeSidebar() {
    if (isMobile) {
        isSidebarExpanded = false;
        updateSidebarState();
        localStorage.setItem('sidebarExpanded', isSidebarExpanded);
    }
}

if (hamburgerBtn) {
    hamburgerBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        isSidebarExpanded = !isSidebarExpanded;
        updateSidebarState();
        localStorage.setItem('sidebarExpanded', isSidebarExpanded);
        if (!isMobile) mainContent.style.marginLeft = isSidebarExpanded ? '220px' : '72px';
    });
}

if (toggleSidebarBtn) {
    toggleSidebarBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        isSidebarExpanded = !isSidebarExpanded;
        updateSidebarState();
        localStorage.setItem('sidebarExpanded', isSidebarExpanded);
        if (!isMobile) mainContent.style.marginLeft = isSidebarExpanded ? '220px' : '72px';
    });
}

window.addEventListener('resize', function() {
    var newIsMobile = window.matchMedia('(max-width: 768px)').matches;
    if (newIsMobile !== isMobile) {
        isMobile = newIsMobile;
        if (isMobile) {
            mainContent.style.marginLeft = '0px';
            sidebar.classList.remove('expanded');
        } else {
            sidebar.classList.remove('open');
            sidebarOverlay.classList.remove('show');
            if (isSidebarExpanded) {
                sidebar.classList.add('expanded');
                mainContent.style.marginLeft = '220px';
            } else {
                mainContent.style.marginLeft = '72px';
            }
        }
        updateSidebarState();
    }
});

var currentPage = 'home';
var pageTitleMap = {
    'home': 'Главная', 'incidents': 'Инциденты', 'transport': 'Транспорт',
    'chat': 'Мессенджер', 'requests': 'Заявки', 'request-detail': 'Детали заявки',
    'reports': 'Отчёты', 'summaries': 'Сводки', 'settings': 'Настройки', 'tasks': 'Задачи'
};

var _pageAbortController = null;

function loadPage(page) {
    var container = document.getElementById('pageContainer');
    if (!container) return;
    
    // Отменяем предыдущий незавершённый запрос
    if (_pageAbortController) {
        try { _pageAbortController.abort(); } catch(e) {}
    }
    _pageAbortController = new AbortController();
    var signal = _pageAbortController.signal;
    
    localStorage.setItem('currentPage', page);
    currentPage = page;
    
    var oldPage = container.querySelector('.page-container');
    if (oldPage) oldPage.remove();
    
    showLoading();
    fetch('/components/pages/' + page + '.html', { signal: signal })
        .then(function(res) {
            if (!res.ok) throw new Error('Страница не найдена');
            return res.text();
        })
        .then(function(html) {
            var wrapper = document.createElement('div');
            wrapper.className = 'page-container active';
            wrapper.id = 'page-' + page;
            wrapper.innerHTML = html;
            container.appendChild(wrapper);
            currentPage = page;
            
            var initFn = window['init' + page.charAt(0).toUpperCase() + page.slice(1)];
            if (typeof initFn === 'function') {
                setTimeout(initFn, 100);
            } else if (page === 'request-detail' && typeof window.initRequestDetail === 'function') {
                setTimeout(window.initRequestDetail, 100);
            }
            hideLoading();
        })
        .catch(function(err) {
            if (err.name === 'AbortError') return; // Игнорируем отменённые запросы
            container.innerHTML = '<div class="page-container active"><p style="color:#ff4757;padding:40px;text-align:center;">❌ Ошибка: ' + err.message + '</p></div>';
            hideLoading();
        });
}

function switchPage(page) {
    if (page === 'chat' && !moduleStates.chat) { showToast('Модуль "Мессенджер" отключён', 'error'); return; }
    if (page === 'requests' && !moduleStates.requests) { showToast('Модуль "Заявки" отключён', 'error'); return; }
    if (page === 'reports' && !moduleStates.reports) { showToast('Модуль "Отчёты" отключён', 'error'); return; }
    if (page === 'summaries' && !moduleStates.summaries) { showToast('Модуль "Сводки" отключён', 'error'); return; }
    
    localStorage.setItem('currentPage', page);
    
    if (typeof logActivity === 'function' && page !== currentPage) {
        var title = pageTitleMap[page] || page;
        logActivity('view_page', 'page', null, 'Переход: ' + title);
    }
    
    document.querySelectorAll('.page-container').forEach(function(p) { p.classList.remove('active'); });
    var target = document.getElementById('page-' + page);
    if (target) {
        target.classList.add('active');
    } else {
        loadPage(page);
        setTimeout(function() {
            var newTarget = document.getElementById('page-' + page);
            if (newTarget) newTarget.classList.add('active');
        }, 200);
    }

    document.querySelectorAll('.sidebar .nav-item').forEach(function(item) {
        item.classList.remove('active');
        if (item.dataset.page === page) item.classList.add('active');
    });
    document.querySelectorAll('.nav-subitem').forEach(function(el) { el.classList.remove('active'); });
    if (isMobile) closeSidebar();
}

function toggleTheme() {
    var body = document.body;
    var icon = document.getElementById('themeIcon');
    if (body.classList.contains('theme-dark')) {
        body.classList.remove('theme-dark');
        body.classList.add('theme-light');
        if (icon) icon.className = 'fas fa-sun';
        localStorage.setItem('theme', 'light');
    } else {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark');
        if (icon) icon.className = 'fas fa-moon';
        localStorage.setItem('theme', 'dark');
    }
}

function loadTheme() {
    var theme = localStorage.getItem('theme') || 'dark';
    var body = document.body;
    var icon = document.getElementById('themeIcon');
    if (theme === 'light') {
        body.classList.remove('theme-dark');
        body.classList.add('theme-light');
        if (icon) icon.className = 'fas fa-sun';
    } else {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark');
        if (icon) icon.className = 'fas fa-moon';
    }
}

var API_BASE = '';

function apiGet(url, useCache) {
    if (useCache === undefined) useCache = true;
    var cacheKey = 'api_' + url;
    if (useCache) {
        var cached = getCachedData(cacheKey);
        if (cached) return Promise.resolve(cached);
    }
    showLoading();
    return fetch(API_BASE + url, { credentials: 'include' })
        .then(function(res) {
            if (res.status === 401) {
                _handle401();
                return null;
            }
            if (!res.ok) throw new Error('Ошибка: ' + res.status);
            return res.json();
        })
        .then(function(data) {
            hideLoading();
            if (useCache && data) {
                var ttl = CACHE_TTL_DEFAULT;
                if (url.indexOf('/api/vehicles') !== -1 || url.indexOf('/api/drivers') !== -1 ||
                    url.indexOf('/api/notes') !== -1 || url.indexOf('/api/users') !== -1) {
                    ttl = CACHE_TTL_STATIC;
                }
                setCachedData(cacheKey, data, ttl);
            }
            return data;
        })
        .catch(function(e) {
            console.error('API Error:', e);
            hideLoading();
            return null;
        });
}

function apiPost(url, data) {
    showLoading();
    return fetch(API_BASE + url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data)
    })
    .then(function(res) {
        if (res.status === 401) { _handle401(); return null; }
        if (!res.ok) throw new Error('Ошибка: ' + res.status);
        return res.json();
    })
    .then(function(result) {
        hideLoading();
        if (url.indexOf('/api/notes') !== -1) localStorage.removeItem('api_/api/notes');
        else if (url.indexOf('/api/incidents') !== -1) localStorage.removeItem('api_/api/incidents');
        else if (url.indexOf('/api/vehicles') !== -1 || url.indexOf('/api/planned-trips') !== -1) {
            localStorage.removeItem('api_/api/vehicles');
            localStorage.removeItem('api_/api/planned-trips');
        }
        return result;
    })
    .catch(function(e) {
        console.error('API Error:', e);
        hideLoading();
        return null;
    });
}

function apiDelete(url) {
    showLoading();
    return fetch(API_BASE + url, { method: 'DELETE', credentials: 'include' })
    .then(function(res) {
        if (res.status === 401) { _handle401(); return null; }
        if (!res.ok) throw new Error('Ошибка: ' + res.status);
        return res.json();
    })
    .then(function(result) {
        hideLoading();
        if (url.indexOf('/api/notes') !== -1) localStorage.removeItem('api_/api/notes');
        else if (url.indexOf('/api/incidents') !== -1) localStorage.removeItem('api_/api/incidents');
        else if (url.indexOf('/api/vehicles') !== -1 || url.indexOf('/api/planned-trips') !== -1) {
            localStorage.removeItem('api_/api/vehicles');
            localStorage.removeItem('api_/api/planned-trips');
        }
        return result;
    })
    .catch(function(e) {
        console.error('API Error:', e);
        hideLoading();
        return null;
    });
}

var toastTimeout;

function showToast(message, type) {
    if (type === undefined) type = 'info';
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = 'toast ' + type;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(function() { toast.classList.remove('show'); }, 3000);
}

// ============================================================
//  МОДАЛКА — с подтверждением закрытия
// ============================================================

var currentModalType = 'incident';
var currentEditId = null;
var _modalOriginalState = null;

function _getFormState() {
    if (currentModalType === 'incident') {
        var el = function(id) { var e = document.getElementById(id); return e ? (e.value || '') : ''; };
        return JSON.stringify({
            date: el('incidentDate'), time: el('incidentTime'),
            endDate: el('incidentEndDate'), endTime: el('incidentEndTime'),
            address: el('incidentAddress'), object: el('incidentObject'),
            reason: el('incidentReason'), failure: el('incidentFailure'),
            fixType: el('incidentFixType')
        });
    } else if (currentModalType === 'task') {
        var el2 = function(id) { var e = document.getElementById(id); return e ? (e.value || '') : ''; };
        return JSON.stringify({
            title: el2('taskTitle'), description: el2('taskDescription'),
            due: el2('taskDueDate'), priority: el2('taskPriority')
        });
    }
    return '';
}

function _hasFormChanges() {
    if (!_modalOriginalState) return false;
    return _getFormState() !== _modalOriginalState;
}

function _closeModalForce() {
    var modal = document.getElementById('mainModal');
    if (modal) modal.classList.remove('show');
    var form = document.getElementById('mainForm');
    if (form) form.reset();
    currentEditId = null;
    _modalOriginalState = null;
    var hint = document.getElementById('closeHint');
    if (hint) hint.remove();
}

function closeModal(force) {
    // force=true — без подтверждения (используется после сохранения)
    if (!force && _hasFormChanges()) {
        if (!confirm('Вы уверены, что хотите закрыть форму?\nНесохранённые изменения будут потеряны.')) {
            return;
        }
    }
    _closeModalForce();
}

function toInputDate(dateStr) {
    if (!dateStr) return '';
    var parts = dateStr.split('.');
    if (parts.length !== 3) return '';
    return parts[2] + '-' + parts[1].padStart(2, '0') + '-' + parts[0].padStart(2, '0');
}

function openModal(type, data) {
    if (data === undefined) data = null;
    currentModalType = type;
    currentEditId = data ? data.id : null;
    var modal = document.getElementById('mainModal');
    if (modal) modal.classList.add('show');

    var hint = document.getElementById('closeHint');
    if (hint) hint.remove();

    if (type === 'incident') {
        var title = document.getElementById('modalTitle');
        if (title) title.innerHTML = '<i class="fas fa-edit"></i> ' + (data ? 'Редактировать инцидент' : 'Новый инцидент');
        var fields = document.getElementById('incidentFields');
        if (fields) fields.style.display = 'block';
        var taskFields = document.getElementById('taskFields');
        if (taskFields) taskFields.style.display = 'none';
        
        var now = new Date();
        var dateStr = now.toISOString().split('T')[0];
        var timeStr = now.toTimeString().slice(0, 5);
        
        var setVal = function(id, val) { var e = document.getElementById(id); if (e) e.value = val; };
        setVal('incidentDate', data ? toInputDate(data.start_date) : dateStr);
        setVal('incidentTime', data ? data.start_time : timeStr);
        setVal('incidentEndDate', data && data.end_date ? toInputDate(data.end_date) : '');
        setVal('incidentEndTime', data && data.end_time ? data.end_time : '');
        setVal('incidentAddress', data ? data.address : '');
        setVal('incidentReason', data ? data.reason : '');
        setVal('incidentObject', data ? data.object : '');
        setVal('incidentFailure', data ? data.failure : '');
        setVal('incidentFixType', data ? data.fix_type : '');
        setVal('incidentPriority', data ? data.priority : 'medium');
        
        setTimeout(updateDurationDisplay, 50);
    } else if (type === 'task') {
        var title2 = document.getElementById('modalTitle');
        if (title2) title2.innerHTML = '<i class="fas fa-plus-circle"></i> ' + (data ? 'Редактировать задачу' : 'Новая задача');
        var fields2 = document.getElementById('incidentFields');
        if (fields2) fields2.style.display = 'none';
        var taskFields2 = document.getElementById('taskFields');
        if (taskFields2) taskFields2.style.display = 'block';
        
        var setVal2 = function(id, val) { var e = document.getElementById(id); if (e) e.value = val; };
        setVal2('taskTitle', data ? data.title : '');
        setVal2('taskDescription', data ? data.description : '');
        setVal2('taskDueDate', data ? data.due_date : '');
        setVal2('taskPriority', data ? data.priority : 'medium');
    }

    // Сохраняем исходное состояние формы после всех заполнений
    setTimeout(function() {
        _modalOriginalState = _getFormState();
    }, 120);
}

var modalOverlay = document.getElementById('mainModal');
if (modalOverlay) {
    modalOverlay.addEventListener('click', function(e) {
        if (e.target === this) closeModal();
    });
}

function updateDurationDisplay() {
    var sd = (document.getElementById('incidentDate') || {}).value || '';
    var st = (document.getElementById('incidentTime') || {}).value || '';
    var ed = (document.getElementById('incidentEndDate') || {}).value || '';
    var et = (document.getElementById('incidentEndTime') || {}).value || '';
    var display = document.getElementById('durationDisplay');
    if (!display) return;
    if (!sd || !st || !ed || !et) { display.textContent = '—'; display.style.color = '#4a8adf'; return; }
    try {
        var start = new Date(sd + 'T' + st);
        var end = new Date(ed + 'T' + et);
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
            display.textContent = '—'; display.style.color = '#4a8adf'; return;
        }
        var minutes = Math.floor((end - start) / 60000);
        var days = Math.floor(minutes / 1440);
        var hours = Math.floor((minutes % 1440) / 60);
        var mins = Math.floor(minutes % 60);
        var parts = [];
        if (days > 0) parts.push(days + 'д');
        if (hours > 0) parts.push(hours + 'ч');
        if (mins > 0 || parts.length === 0) parts.push(mins + 'м');
        display.textContent = parts.join(' ');
        display.style.color = '#2ecc71';
    } catch (e) {
        display.textContent = '—'; display.style.color = '#4a8adf';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    ['incidentDate', 'incidentTime', 'incidentEndDate', 'incidentEndTime'].forEach(function(id) {
        var el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', updateDurationDisplay);
            el.addEventListener('input', updateDurationDisplay);
        }
    });
});

function saveItem(e) {
    e.preventDefault();
    if (currentModalType === 'incident') saveIncident();
    else if (currentModalType === 'task') saveTask();
}

function saveIncident() {
    var getVal = function(id) { var e = document.getElementById(id); return e ? e.value : ''; };
    var address = getVal('incidentAddress').trim();
    var object = getVal('incidentObject');
    var reason = getVal('incidentReason').trim();
    var date = getVal('incidentDate');
    var time = getVal('incidentTime');
    var priority = getVal('incidentPriority');
    var failure = getVal('incidentFailure').trim();
    var endDate = getVal('incidentEndDate');
    var endTime = getVal('incidentEndTime');
    var fixType = getVal('incidentFixType');
    
    if (!address || !object || !reason) {
        showToast('Заполните обязательные поля', 'error');
        return;
    }
    if ((endDate || endTime) && !failure) {
        showToast('Укажите выполненные работы', 'error');
        return;
    }
    
    var data = {
        address: address, object: object, reason: reason,
        start_date: date ? new Date(date).toLocaleDateString('ru-RU') : new Date().toLocaleDateString('ru-RU'),
        start_time: time || new Date().toTimeString().slice(0, 5),
        priority: priority, failure: failure,
        end_date: endDate ? new Date(endDate).toLocaleDateString('ru-RU') : '',
        end_time: endTime || '', fix_type: fixType || ''
    };
    
    if (currentEditId) {
        apiPost('/api/incidents/' + currentEditId + '/update', data).then(function(result) {
            if (result && result.success) {
                showToast('✅ Инцидент обновлён', 'success');
                closeModal(true);
                if (typeof loadIncidents === 'function') loadIncidents();
                if (typeof updateHome === 'function') updateHome();
            } else {
                showToast('❌ Ошибка обновления', 'error');
            }
        });
    } else {
        apiPost('/api/incidents', data).then(function(result) {
            if (result && result.success) {
                showToast('✅ Инцидент создан', 'success');
                closeModal(true);
                if (typeof loadIncidents === 'function') loadIncidents();
                if (typeof updateHome === 'function') updateHome();
            } else {
                showToast('❌ Ошибка создания', 'error');
            }
        });
    }
}

function saveTask() {
    var getVal = function(id) { var e = document.getElementById(id); return e ? e.value : ''; };
    var title = getVal('taskTitle').trim();
    var description = getVal('taskDescription').trim();
    var due_date = getVal('taskDueDate');
    var priority = getVal('taskPriority');
    var assigneesSelect = document.getElementById('taskAssignees');
    var assignees = assigneesSelect ? Array.from(assigneesSelect.selectedOptions).map(function(o) { return o.value; }) : [];
    
    if (!title) { showToast('Введите название задачи', 'error'); return; }
    if (currentEditId) {
        var task = window.tasks.find(function(t) { return t.id === currentEditId; });
        if (task) {
            task.title = title;
            task.description = description;
            task.due_date = due_date || null;
            task.priority = priority;
            task.assignees = assignees.length ? assignees : ['Не назначен'];
        }
    } else {
        window.tasks.unshift({
            id: window.nextTaskId++, title: title, description: description,
            due_date: due_date || null, priority: priority,
            status: 'new', assignees: assignees.length ? assignees : ['Не назначен'],
            files: [], progress: 0,
            comments: [{ author: 'Админ', text: 'Задача создана', time: new Date().toLocaleString() }]
        });
    }
    if (typeof renderTasks === 'function') renderTasks();
    closeModal(true);
    showToast('✅ Задача сохранена', 'success');
}

function toggleIncidentsSubmenu() {
    switchPage('incidents');
    var submenu = document.getElementById('incidentsSubmenu');
    var navItem = document.getElementById('incidentsNavItem');
    if (!submenu || !navItem) return;
    var willOpen = !submenu.classList.contains('open');
    if (!isMobile && willOpen && !sidebar.classList.contains('expanded')) {
        isSidebarExpanded = true;
        localStorage.setItem('sidebarExpanded', 'true');
        updateSidebarState();
    }
    submenu.classList.toggle('open', willOpen);
    navItem.classList.toggle('submenu-open', willOpen);
}

function openIncidentsView(filter, subEl) {
    switchPage('incidents');
    var submenu = document.getElementById('incidentsSubmenu');
    var navItem = document.getElementById('incidentsNavItem');
    if (submenu) submenu.classList.add('open');
    if (navItem) navItem.classList.add('submenu-open');
    document.querySelectorAll('.nav-subitem').forEach(function(el) { el.classList.remove('active'); });
    if (subEl) subEl.classList.add('active');
    setTimeout(function() {
        if (typeof filterIncidents === 'function') filterIncidents(filter);
    }, 250);
    if (isMobile) closeSidebar();
}

function toggleTransportSubmenu() {
    switchPage('transport');
    var submenu = document.getElementById('transportSubmenu');
    var navItem = document.getElementById('transportNavItem');
    if (!submenu || !navItem) return;
    var willOpen = !submenu.classList.contains('open');
    if (!isMobile && willOpen && !sidebar.classList.contains('expanded')) {
        isSidebarExpanded = true;
        localStorage.setItem('sidebarExpanded', 'true');
        updateSidebarState();
    }
    submenu.classList.toggle('open', willOpen);
    navItem.classList.toggle('submenu-open', willOpen);
}

function openTransportView(tab, subEl) {
    switchPage('transport');
    var submenu = document.getElementById('transportSubmenu');
    var navItem = document.getElementById('transportNavItem');
    if (submenu) submenu.classList.add('open');
    if (navItem) navItem.classList.add('submenu-open');
    document.querySelectorAll('.nav-subitem').forEach(function(el) { el.classList.remove('active'); });
    if (subEl) subEl.classList.add('active');
    setTimeout(function() {
        if (typeof switchTransportTab === 'function') switchTransportTab(tab);
    }, 250);
    if (isMobile) closeSidebar();
}

window.switchPage = switchPage;
window.loadPage = loadPage;
window.toggleSidebar = toggleSidebar;
window.closeSidebar = closeSidebar;
window.toggleTheme = toggleTheme;
window.loadTheme = loadTheme;
window.openModal = openModal;
window.closeModal = closeModal;
window.saveItem = saveItem;
window.saveIncident = saveIncident;
window.saveTask = saveTask;
window.showToast = showToast;
window.apiGet = apiGet;
window.apiPost = apiPost;
window.apiDelete = apiDelete;
window.updateSidebarState = updateSidebarState;
window.updateDurationDisplay = updateDurationDisplay;
window.toggleIncidentsSubmenu = toggleIncidentsSubmenu;
window.openIncidentsView = openIncidentsView;
window.toggleTransportSubmenu = toggleTransportSubmenu;
window.openTransportView = openTransportView;
window.isSidebarExpanded = isSidebarExpanded;
window.checkAuth = checkAuth;
window.logout = logout;
window.showLoading = showLoading;
window.hideLoading = hideLoading;
window.getCachedData = getCachedData;
window.setCachedData = setCachedData;
window.loadModuleSettings = loadModuleSettings;
window.applyModuleVisibility = applyModuleVisibility;
window.moduleStates = moduleStates;
window.logActivity = logActivity;
window.openProfileModal = openProfileModal;
window.closeProfileModal = closeProfileModal;

console.log('✅ app.js загружен');