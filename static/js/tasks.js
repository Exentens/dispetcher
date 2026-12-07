// ============================================================
//  tasks.js — Логика задач
// ============================================================

window.tasks = [];
window.nextTaskId = 4;

// Начальные задачи
window.tasks = [
    { id: 1, title: 'Заменить трубу на ул. Советской', description: 'Необходимо заменить участок трубы Дн-40', due_date: '2024-02-10', priority: 'high', status: 'new', assignees: ['Иванов И.И.', 'Петров П.П.'], files: [], progress: 0, comments: [{ author: 'Админ', text: 'Задача создана', time: '02.02.2024' }] },
    { id: 2, title: 'Проверить отчёты за январь', description: 'Сверить все отчёты по инцидентам', due_date: '2024-02-05', priority: 'medium', status: 'in_progress', assignees: ['Сидоров С.С.'], files: [], progress: 60, comments: [{ author: 'Сидоров С.С.', text: 'Начал проверку', time: '03.02.2024' }] },
    { id: 3, title: 'Обновить документацию', description: 'Актуализировать документацию по тепловым сетям', due_date: '2024-02-15', priority: 'low', status: 'done', assignees: ['Кузнецов К.К.'], files: [], progress: 100, comments: [{ author: 'Кузнецов К.К.', text: 'Готово', time: '01.02.2024' }] }
];

function initTasks() {
    renderTasks();
}

function loadTasks() {
    renderTasks();
}

function renderTasks() {
    const grid = document.getElementById('tasksGrid');
    const count = document.getElementById('taskCount');
    const activeCount = document.getElementById('taskActiveCount');
    const badge = document.getElementById('sidebarTaskBadge');

    if (count) count.textContent = window.tasks.length;
    const active = window.tasks.filter(t => t.status !== 'done').length;
    if (activeCount) activeCount.textContent = active;
    if (badge) badge.textContent = active;

    if (!grid) return;

    if (window.tasks.length === 0) {
        grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:#4a5a70;">
            <i class="fas fa-clipboard-list" style="font-size:36px;opacity:0.3;"></i>
            <p style="margin-top:12px;">Нет задач</p>
        </div>`;
        return;
    }

    const priorityLabels = { critical: 'Критический', high: 'Высокий', medium: 'Средний', low: 'Низкий' };
    const statusLabels = { new: 'Новая', in_progress: 'В работе', review: 'На проверке', done: 'Выполнена' };
    const statusDots = { new: 'dot-new', in_progress: 'dot-progress', review: 'dot-progress', done: 'dot-closed' };

    grid.innerHTML = window.tasks.map(task => `
        <div class="card-item animate-in">
            <span class="priority-badge priority-${task.priority}">${priorityLabels[task.priority]}</span>
            <div class="card-header">
                <span class="id">#${String(task.id).padStart(3, '0')}</span>
                <span class="time"><i class="far fa-calendar"></i> ${task.due_date || 'Без срока'}</span>
            </div>
            <div class="title">${task.title}</div>
            <div class="desc">${task.description || ''}</div>
            <div class="task-progress"><div class="fill" style="width:${task.progress}%;"></div></div>
            <div class="card-footer">
                <div class="status">
                    <span class="dot ${statusDots[task.status]}"></span> ${statusLabels[task.status]}
                </div>
                <div style="font-size:11px;color:#4a5a70;">${task.assignees.length} исполнителей</div>
            </div>
            <div class="task-assignees">${task.assignees.map(a => `<span class="assignee">${a}</span>`).join('')}</div>
            <div style="display:flex;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid var(--border-color);flex-wrap:wrap;">
                <button class="btn-success-sm" onclick="changeTaskStatus(${task.id}, 'new')">Новая</button>
                <button class="btn-success-sm" onclick="changeTaskStatus(${task.id}, 'in_progress')">В работу</button>
                <button class="btn-success-sm" onclick="changeTaskStatus(${task.id}, 'done')">Выполнена</button>
            </div>
        </div>
    `).join('');
}

function changeTaskStatus(id, status) {
    const task = window.tasks.find(t => t.id === id);
    if (task) {
        task.status = status;
        if (status === 'done') task.progress = 100;
        renderTasks();
        showToast(`✅ Статус изменен на "${status}"`, 'success');
    }
}

window.initTasks = initTasks;
window.loadTasks = loadTasks;
window.renderTasks = renderTasks;
window.changeTaskStatus = changeTaskStatus;

console.log('✅ tasks.js загружен');